import {
  sceneMediaGenerationWorkspaceSchema,
  type DeliveryClassificationVersion,
  type ProductionGetSceneMediaHandoffRequest,
  type ProductionPrepareSceneMediaHandoffRequest,
  type SceneMediaGenerationHandoff,
  type SceneMediaGenerationWorkspace,
} from '@narrativeos/contracts';
import type { Logger } from '@narrativeos/diagnostics';

import type { Clock, IdGenerator, ProjectScopeResolver } from '../../directing/application/ports';
import {
  compileSceneMediaGenerationHandoff,
  ProductionMediaGenerationError,
  sceneMediaHandoffIntentFingerprint,
  type SceneMediaHandoffCompilerInput,
} from '../domain/scene-media-generation-handoff';
import { SqliteSceneMediaGenerationHandoffRepository } from '../infrastructure/sqlite-scene-media-generation-handoff-repository';
import type { ProductionPromptSource } from '../domain/production-prompt-compiler';

type ScriptSceneRef = NonNullable<
  SceneMediaHandoffCompilerInput['shots']['currentSequence']
>['scriptSceneRef'];

interface ProjectPolicyReader {
  openProject(projectId: string): Promise<{
    readonly deliveryClassification: DeliveryClassificationVersion;
  }>;
}

interface ShotWorkspaceReader {
  getWorkspace(input: {
    readonly projectId: string;
    readonly scriptSceneId: string | null;
  }): Promise<
    SceneMediaHandoffCompilerInput['shots'] & {
      readonly sceneRef: ScriptSceneRef | null;
    }
  >;
}

interface StoryboardWorkspaceReader {
  getWorkspace(input: {
    readonly projectId: string;
    readonly scriptSceneId: string | null;
  }): Promise<{
    readonly currentTimingPlan: SceneMediaHandoffCompilerInput['panels']['currentTiming'];
    readonly panelVersions: SceneMediaHandoffCompilerInput['panels']['panelVersions'];
    readonly scriptSceneRef: ScriptSceneRef | null;
    readonly state: SceneMediaHandoffCompilerInput['panels']['state'];
  }>;
}

interface StoryboardReleaseWorkspaceReader {
  getWorkspace(input: {
    readonly projectId: string;
    readonly scriptSceneId: string | null;
    readonly storyboardReleaseId: string | null;
  }): Promise<{
    readonly continuityReports: readonly NonNullable<
      SceneMediaHandoffCompilerInput['continuity']['currentReport']
    >[];
    readonly currentContinuityReportVersionId: string | null;
  }>;
}

export class SceneMediaGenerationHandoffService {
  readonly #inFlight = new Map<
    string,
    { readonly fingerprint: string; readonly task: Promise<SceneMediaGenerationHandoff> }
  >();

  public constructor(
    private readonly options: {
      readonly clock: Clock;
      readonly idGenerator: IdGenerator;
      readonly logger: Logger;
      readonly panels: StoryboardWorkspaceReader;
      readonly projectPolicy: ProjectPolicyReader;
      readonly projectScopes: ProjectScopeResolver;
      readonly promptContext?: {
        getContext(
          projectId: string,
          scriptSceneId: string,
        ): Promise<{
          readonly source: ProductionPromptSource;
          readonly shotSequenceVersionId: string | null;
        }>;
      };
      readonly releases: StoryboardReleaseWorkspaceReader;
      readonly shots: ShotWorkspaceReader;
    },
  ) {}

  public prepare(
    input: ProductionPrepareSceneMediaHandoffRequest['payload'],
  ): Promise<SceneMediaGenerationHandoff> {
    const fingerprint = sceneMediaHandoffIntentFingerprint(input);
    const key = `${input.projectId}:${input.idempotencyKey}`;
    const active = this.#inFlight.get(key);
    if (active !== undefined) {
      if (active.fingerprint !== fingerprint) {
        return Promise.reject(
          new ProductionMediaGenerationError(
            'CONFLICT',
            'Idempotency key is already preparing another generation handoff.',
          ),
        );
      }
      return active.task;
    }
    const task = this.#prepare(input, fingerprint).finally(() => this.#inFlight.delete(key));
    this.#inFlight.set(key, { fingerprint, task });
    return task;
  }

  public async getWorkspace(
    input: ProductionGetSceneMediaHandoffRequest['payload'],
  ): Promise<SceneMediaGenerationWorkspace> {
    if (input.scriptSceneId === null) {
      return sceneMediaGenerationWorkspaceSchema.parse({
        currentHandoff: null,
        history: [],
        issues: ['请选择一场已经完成正式分镜的戏。'],
        projectId: input.projectId,
        scriptSceneRef: null,
        state: 'blocked',
      });
    }
    const repository = await this.#open(input.projectId);
    try {
      const current = repository.getCurrent(input.scriptSceneId);
      const history = repository.list(input.scriptSceneId);
      if (current === null) {
        const [shots, panels] = await Promise.all([
          this.options.shots.getWorkspace({
            projectId: input.projectId,
            scriptSceneId: input.scriptSceneId,
          }),
          this.options.panels.getWorkspace({
            projectId: input.projectId,
            scriptSceneId: input.scriptSceneId,
          }),
        ]);
        return sceneMediaGenerationWorkspaceSchema.parse({
          currentHandoff: null,
          history,
          issues: ['还没有准备这场戏的图片与视频生成规格。'],
          projectId: input.projectId,
          scriptSceneRef: shots.sceneRef ?? panels.scriptSceneRef,
          state: 'empty',
        });
      }
      const [project, shots, panels, releases] = await this.#loadFormal(
        input.projectId,
        input.scriptSceneId,
      );
      const stale = isStale(current, project.deliveryClassification, shots, panels, releases);
      return sceneMediaGenerationWorkspaceSchema.parse({
        currentHandoff: current,
        history,
        issues: stale
          ? ['故事、镜头、分镜或连续性检查已经变化，请重新准备生成规格。']
          : current.blockers.map((item) => item.message),
        projectId: input.projectId,
        scriptSceneRef: current.scriptSceneRef,
        state: stale ? 'stale' : current.readiness,
      });
    } finally {
      await repository.close();
    }
  }

  async #prepare(
    input: ProductionPrepareSceneMediaHandoffRequest['payload'],
    fingerprint: string,
  ): Promise<SceneMediaGenerationHandoff> {
    const repository = await this.#open(input.projectId);
    try {
      const replay = repository.replay(input.idempotencyKey, fingerprint);
      if (replay !== undefined) return replay;
      const current = repository.getCurrent(input.scriptSceneId);
      if ((current?.generationHandoffVersionId ?? null) !== input.expectedCurrentHandoffVersionId) {
        throw new ProductionMediaGenerationError(
          'CONFLICT',
          'Current generation handoff changed before this request started.',
        );
      }
      const [project, shots, panels, releases] = await this.#loadFormal(
        input.projectId,
        input.scriptSceneId,
      );
      const currentReport =
        releases.continuityReports.find(
          (report) =>
            report.continuityReportVersionId === releases.currentContinuityReportVersionId,
        ) ?? null;
      const context =
        shots.state === 'ready' && panels.state === 'ready'
          ? await this.options.promptContext?.getContext(input.projectId, input.scriptSceneId)
          : undefined;
      if (
        context &&
        context.shotSequenceVersionId !== (shots.currentSequence?.shotSequenceVersionId ?? null)
      ) {
        throw new ProductionMediaGenerationError(
          'CONFLICT',
          'Shot sequence changed while compiling the production prompt.',
        );
      }
      const handoff = compileSceneMediaGenerationHandoff({
        creativeContext: context?.source,
        continuity: { currentReport },
        createdAt: this.options.clock.now(),
        deliveryClassification: project.deliveryClassification,
        ids: {
          generationHandoffId: this.options.idGenerator.generate(),
          generationHandoffVersionId: this.options.idGenerator.generate(),
        },
        panels: {
          currentTiming: panels.currentTimingPlan,
          panelVersions: panels.panelVersions,
          state: panels.state,
        },
        parent: current,
        projectId: input.projectId,
        reason: input.reason,
        shots: {
          currentSequence: shots.currentSequence,
          planVersions: shots.planVersions,
          state: shots.state,
        },
      });
      if (current?.contentHash === handoff.contentHash) {
        return repository.recordReplay({
          handoff: current,
          idempotencyKey: input.idempotencyKey,
          intentHash: fingerprint,
          occurredAt: this.options.clock.now(),
        });
      }
      const saved = repository.save({
        auditId: this.options.idGenerator.generate(),
        eventId: this.options.idGenerator.generate(),
        expectedCurrentVersionId: input.expectedCurrentHandoffVersionId,
        handoff,
        idempotencyKey: input.idempotencyKey,
        intentHash: fingerprint,
      });
      this.options.logger.info('production.media-generation-handoff.prepared', {
        projectId: input.projectId,
        readiness: saved.readiness,
      });
      return saved;
    } finally {
      await repository.close();
    }
  }

  #loadFormal(projectId: string, scriptSceneId: string) {
    return Promise.all([
      this.options.projectPolicy.openProject(projectId),
      this.options.shots.getWorkspace({ projectId, scriptSceneId }),
      this.options.panels.getWorkspace({ projectId, scriptSceneId }),
      this.options.releases.getWorkspace({
        projectId,
        scriptSceneId,
        storyboardReleaseId: null,
      }),
    ]);
  }

  async #open(projectId: string): Promise<SqliteSceneMediaGenerationHandoffRepository> {
    const scope = await this.options.projectScopes.resolveProjectScope(projectId);
    return SqliteSceneMediaGenerationHandoffRepository.open(scope);
  }
}

function isStale(
  handoff: SceneMediaGenerationHandoff,
  delivery: DeliveryClassificationVersion,
  shots: Awaited<ReturnType<ShotWorkspaceReader['getWorkspace']>>,
  panels: Awaited<ReturnType<StoryboardWorkspaceReader['getWorkspace']>>,
  releases: Awaited<ReturnType<StoryboardReleaseWorkspaceReader['getWorkspace']>>,
): boolean {
  return (
    shots.state === 'stale' ||
    shots.state === 'blocked' ||
    panels.state === 'stale' ||
    panels.state === 'blocked' ||
    handoff.upstream.deliveryClassificationVersionId !== delivery.deliveryClassificationVersionId ||
    handoff.upstream.shotSequenceVersionId !==
      (shots.currentSequence?.shotSequenceVersionId ?? null) ||
    handoff.upstream.timingPlanVersionId !==
      (panels.currentTimingPlan?.timingPlanVersionId ?? null) ||
    handoff.upstream.continuityReportVersionId !== releases.currentContinuityReportVersionId
  );
}
