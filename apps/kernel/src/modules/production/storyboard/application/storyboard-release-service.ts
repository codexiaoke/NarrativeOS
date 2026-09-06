import {
  storyboardReleaseWorkspaceSchema,
  type AnimaticTimelineVersion,
  type ArtifactRecord,
  type ContinuityEvaluationReport,
  type IntentionalContinuityDeviationVersion,
  type ProductionCreateAnimaticTimelineRequest,
  type ProductionEvaluateStoryboardContinuityRequest,
  type ProductionGetStoryboardReleaseWorkspaceRequest,
  type ProductionPublishStoryboardReleaseRequest,
  type ProductionRecordContinuityDeviationRequest,
  type ProductionRevokeStoryboardReleaseRequest,
  type StoryboardPanelVersion,
  type StoryboardRelease,
  type StoryboardReleaseWorkspace,
  type StoryboardTimingPlanVersion,
} from '@narrativeos/contracts';
import type { Logger } from '@narrativeos/diagnostics';

import type { Clock, IdGenerator, ProjectScopeResolver } from '../../directing/application/ports';
import {
  buildAnimaticTimeline,
  buildContinuityReport,
  buildIntentionalDeviation,
  buildStoryboardRelease,
  revokeStoryboardRelease,
  storyboardReleaseIntentFingerprint,
  type StoryboardReleaseIntent,
} from '../domain/storyboard-release';
import { ProductionStoryboardError } from '../domain/storyboard-panels';
import {
  SqliteStoryboardReleaseRepository,
  type StoryboardReleaseCommandResult,
  type StoryboardReleasePersistenceIds,
} from '../infrastructure/sqlite-storyboard-release-repository';
import type { ShotContractsReader, StoryboardArtifactReader } from './ports';

const PREVIEW_MEDIA_TYPES = new Set([
  'audio/mpeg',
  'audio/wav',
  'image/gif',
  'image/jpeg',
  'image/png',
  'image/webp',
  'video/mp4',
  'video/quicktime',
]);

interface StoryboardFormalReader {
  getWorkspace(input: {
    readonly projectId: string;
    readonly scriptSceneId: string | null;
  }): Promise<{
    readonly currentDraft: { readonly draftSessionId: string } | null;
    readonly currentTimingPlan: StoryboardTimingPlanVersion | null;
    readonly panelVersions: readonly StoryboardPanelVersion[];
    readonly state: 'blocked' | 'empty' | 'ready' | 'stale';
  }>;
}

export class StoryboardReleaseService {
  readonly #inFlight = new Map<
    string,
    { readonly fingerprint: string; readonly task: Promise<StoryboardReleaseCommandResult> }
  >();

  public constructor(
    private readonly options: {
      readonly artifacts: StoryboardArtifactReader;
      readonly clock: Clock;
      readonly idGenerator: IdGenerator;
      readonly logger: Logger;
      readonly panels: StoryboardFormalReader;
      readonly projectScopes: ProjectScopeResolver;
      readonly shots: ShotContractsReader;
    },
  ) {}

  public evaluate(
    input: ProductionEvaluateStoryboardContinuityRequest['payload'],
  ): Promise<ContinuityEvaluationReport> {
    return this.#once('evaluate', input, async () => {
      const repository = await this.#open(input.projectId);
      const fingerprint = storyboardReleaseIntentFingerprint('evaluate', input);
      try {
        const replay = repository.replay('evaluate', input.idempotencyKey, fingerprint);
        if (replay !== undefined) return requireReport(replay);
        const formal = await this.#resolveFormal(input.projectId, input.scriptSceneId);
        const current = repository.getCurrentReport(input.scriptSceneId);
        if ((current?.continuityReportVersionId ?? null) !== input.expectedCurrentReportVersionId) {
          throw new ProductionStoryboardError('CONFLICT', 'Continuity Report current has changed.');
        }
        const result = buildContinuityReport({
          createdAt: this.options.clock.now(),
          current,
          deviations: repository.listDeviations(input.scriptSceneId),
          id: () => this.#id(),
          plans: formal.plans,
          projectId: input.projectId,
          reason: input.reason,
          timing: formal.timing,
        });
        return repository.saveReport({
          fingerprint,
          idempotencyKey: input.idempotencyKey,
          persistenceIds: this.#persistenceIds(),
          result,
        });
      } finally {
        await repository.close();
      }
    }) as Promise<ContinuityEvaluationReport>;
  }

  public recordDeviation(
    input: ProductionRecordContinuityDeviationRequest['payload'],
  ): Promise<IntentionalContinuityDeviationVersion> {
    return this.#once('deviation', input, async () => {
      const repository = await this.#open(input.projectId);
      const fingerprint = storyboardReleaseIntentFingerprint('deviation', input);
      try {
        const replay = repository.replay('deviation', input.idempotencyKey, fingerprint);
        if (replay !== undefined) return requireDeviation(replay);
        const report = repository.getReport(input.continuityReportVersionId);
        const currentReport = repository.getCurrentReport(report.scriptSceneRef.scriptSceneId);
        if (currentReport?.continuityReportVersionId !== report.continuityReportVersionId) {
          throw new ProductionStoryboardError(
            'CONFLICT',
            'Continuity Report is no longer current.',
          );
        }
        const obligation = report.continuityObligations.find(
          (item) => item.continuityObligationVersionId === input.continuityObligationVersionId,
        );
        if (obligation === undefined) {
          throw new ProductionStoryboardError('NOT_FOUND', 'Continuity Obligation was not found.');
        }
        const current = repository.getCurrentDeviation(obligation.continuityObligationId);
        const result = buildIntentionalDeviation({
          createdAt: this.options.clock.now(),
          current,
          id: () => this.#id(),
          payload: input,
          report,
        });
        return repository.saveDeviation({
          continuityObligationId: obligation.continuityObligationId,
          fingerprint,
          idempotencyKey: input.idempotencyKey,
          persistenceIds: this.#persistenceIds(),
          result,
        });
      } finally {
        await repository.close();
      }
    }) as Promise<IntentionalContinuityDeviationVersion>;
  }

  public createAnimatic(
    input: ProductionCreateAnimaticTimelineRequest['payload'],
  ): Promise<AnimaticTimelineVersion> {
    return this.#once('animatic', input, async () => {
      const repository = await this.#open(input.projectId);
      const fingerprint = storyboardReleaseIntentFingerprint('animatic', input);
      try {
        const replay = repository.replay('animatic', input.idempotencyKey, fingerprint);
        if (replay !== undefined) return requireAnimatic(replay);
        const formal = await this.#resolveFormal(input.projectId, input.scriptSceneId);
        const timing = formal.timing;
        if (timing.timingPlanVersionId !== input.draft.timingPlanVersionId) {
          throw new ProductionStoryboardError(
            'DEPENDENCY_ERROR',
            'Animatic requires the current formal Timing Plan.',
          );
        }
        const current = repository.getCurrentAnimatic(timing.scriptSceneRef.scriptSceneId);
        const artifact = await this.#resolvePreview(input.projectId, input.draft.previewArtifact);
        const result = buildAnimaticTimeline({
          artifact,
          createdAt: this.options.clock.now(),
          current,
          draft: input.draft,
          id: () => this.#id(),
          panels: formal.panels,
          plans: formal.plans,
          projectId: input.projectId,
          reason: input.reason,
          timing,
        });
        return repository.saveAnimatic({
          fingerprint,
          idempotencyKey: input.idempotencyKey,
          persistenceIds: this.#persistenceIds(),
          result,
        });
      } finally {
        await repository.close();
      }
    }) as Promise<AnimaticTimelineVersion>;
  }

  public publish(
    input: ProductionPublishStoryboardReleaseRequest['payload'],
  ): Promise<StoryboardRelease> {
    return this.#once('publish', input, async () => {
      const repository = await this.#open(input.projectId);
      const fingerprint = storyboardReleaseIntentFingerprint('publish', input);
      try {
        const replay = repository.replay('publish', input.idempotencyKey, fingerprint);
        if (replay !== undefined) return requireRelease(replay);
        const report = repository.getReport(input.continuityReportVersionId);
        const animatic = repository.getAnimatic(input.animaticTimelineVersionId);
        const sceneId = report.scriptSceneRef.scriptSceneId;
        const currentReport = repository.getCurrentReport(sceneId);
        const currentAnimatic = repository.getCurrentAnimatic(sceneId);
        const currentRelease = repository.getCurrentRelease(sceneId);
        if ((currentRelease?.storyboardReleaseId ?? null) !== input.expectedCurrentReleaseId) {
          throw new ProductionStoryboardError(
            'CONFLICT',
            'Storyboard Release current has changed.',
          );
        }
        if (
          currentReport?.continuityReportVersionId !== report.continuityReportVersionId ||
          currentAnimatic?.animaticTimelineVersionId !== animatic.animaticTimelineVersionId ||
          report.overallResult !== 'pass' ||
          report.timingPlanVersionId !== animatic.timingPlanVersionId
        ) {
          throw new ProductionStoryboardError(
            'DEPENDENCY_ERROR',
            'Storyboard Release requires current passing Continuity and Animatic versions.',
          );
        }
        const formal = await this.#resolveFormal(input.projectId, sceneId);
        if (
          formal.openDraft ||
          formal.timing.timingPlanVersionId !== report.timingPlanVersionId ||
          formal.timing.timingPlanVersionId !== animatic.timingPlanVersionId
        ) {
          throw new ProductionStoryboardError(
            'DEPENDENCY_ERROR',
            'Storyboard Release cannot publish stale Timing or an open Draft.',
          );
        }
        const deviations = repository
          .listDeviations(sceneId)
          .filter((item) =>
            report.intentionalDeviationVersionIds.includes(item.intentionalDeviationVersionId),
          );
        const result = buildStoryboardRelease({
          animatic,
          changeSummary: input.changeSummary,
          compatibilityDeclaration: input.compatibilityDeclaration,
          createdAt: this.options.clock.now(),
          current: currentRelease,
          deviations,
          id: () => this.#id(),
          panels: formal.panels,
          plans: formal.plans,
          projectId: input.projectId,
          report,
          sequenceItemIds: formal.timing.items.map((item) => item.sequenceItemId),
          timing: formal.timing,
        });
        return repository.publish({
          current: currentRelease,
          fingerprint,
          idempotencyKey: input.idempotencyKey,
          persistenceIds: this.#persistenceIds(),
          result,
        });
      } finally {
        await repository.close();
      }
    }) as Promise<StoryboardRelease>;
  }

  public revoke(
    input: ProductionRevokeStoryboardReleaseRequest['payload'],
  ): Promise<StoryboardRelease> {
    return this.#once('revoke', input, async () => {
      const repository = await this.#open(input.projectId);
      const fingerprint = storyboardReleaseIntentFingerprint('revoke', input);
      try {
        const replay = repository.replay('revoke', input.idempotencyKey, fingerprint);
        if (replay !== undefined) return requireRelease(replay);
        const release = repository.getRelease(input.storyboardReleaseId);
        const current = repository.getCurrentRelease(release.scriptSceneRef.scriptSceneId);
        if (current?.storyboardReleaseId !== release.storyboardReleaseId) {
          throw new ProductionStoryboardError('CONFLICT', 'Storyboard Release is not current.');
        }
        const result = revokeStoryboardRelease(release, input.reason, this.options.clock.now());
        return repository.revoke({
          fingerprint,
          idempotencyKey: input.idempotencyKey,
          persistenceIds: this.#persistenceIds(),
          result,
        });
      } finally {
        await repository.close();
      }
    }) as Promise<StoryboardRelease>;
  }

  public async hasCurrentFormalStoryboard(
    projectId: string,
    scriptSceneId: string,
  ): Promise<boolean> {
    try {
      await this.#resolveFormal(projectId, scriptSceneId);
      return true;
    } catch (error) {
      if (error instanceof ProductionStoryboardError && error.code === 'DEPENDENCY_ERROR')
        return false;
      throw error;
    }
  }

  public async getWorkspace(
    input: ProductionGetStoryboardReleaseWorkspaceRequest['payload'],
  ): Promise<StoryboardReleaseWorkspace> {
    const repository = await this.#open(input.projectId);
    try {
      let sceneId = input.scriptSceneId;
      if (input.storyboardReleaseId !== null) {
        const selected = repository.getRelease(input.storyboardReleaseId);
        if (sceneId !== null && sceneId !== selected.scriptSceneRef.scriptSceneId) {
          throw new ProductionStoryboardError(
            'VALIDATION_ERROR',
            'Storyboard Release does not belong to the selected Scene.',
          );
        }
        sceneId = selected.scriptSceneRef.scriptSceneId;
      }
      if (sceneId === null) {
        return storyboardReleaseWorkspaceSchema.parse({
          animaticTimelineVersions: [],
          continuityReports: [],
          currentAnimaticTimelineVersionId: null,
          currentContinuityReportVersionId: null,
          currentReleaseId: null,
          intentionalDeviations: [],
          issues: ['请选择一个已提交正式 Panel/Timing 的场景。'],
          projectId: input.projectId,
          releases: [],
          scriptSceneRef: null,
          state: 'blocked',
        });
      }
      const panels = await this.options.panels.getWorkspace({
        projectId: input.projectId,
        scriptSceneId: sceneId,
      });
      const reports = repository.listReports(sceneId);
      const animatics = repository.listAnimatics(sceneId);
      const releases = repository.listReleases(sceneId);
      const currentReport = repository.getCurrentReport(sceneId);
      const currentAnimatic = repository.getCurrentAnimatic(sceneId);
      const currentRelease = repository.getCurrentRelease(sceneId);
      const timing = panels.currentTimingPlan;
      const issues: string[] = [];
      if (timing === null) issues.push('请先提交正式 Storyboard Panel/Timing。');
      if (panels.state === 'stale' || panels.state === 'blocked')
        issues.push('正式分镜尚未与当前镜头和创作来源同步，请先更新受影响分镜与时间规划。');
      if (panels.currentDraft !== null) issues.push('存在开放分镜草稿，发布前必须显式提交。');
      if (timing !== null && currentReport?.timingPlanVersionId !== timing.timingPlanVersionId) {
        issues.push('连续性报告缺失或已过期。');
      }
      if (timing !== null && currentAnimatic?.timingPlanVersionId !== timing.timingPlanVersionId) {
        issues.push('Animatic 缺失或已过期。');
      }
      if (currentReport !== null && currentReport.overallResult !== 'pass') {
        issues.push(`连续性报告当前为 ${currentReport.overallResult}，不能发布。`);
      }
      const releaseFresh =
        panels.state === 'ready' &&
        panels.currentDraft === null &&
        currentRelease !== null &&
        currentRelease.lifecycle === 'released' &&
        timing !== null &&
        currentRelease.timingPlanVersionId === timing.timingPlanVersionId &&
        currentRelease.continuityReportVersionId === currentReport?.continuityReportVersionId &&
        currentRelease.animaticTimelineVersionId === currentAnimatic?.animaticTimelineVersionId;
      const state =
        timing === null
          ? 'empty'
          : releaseFresh
            ? 'released'
            : currentRelease !== null
              ? 'stale'
              : issues.length === 0
                ? 'ready'
                : 'blocked';
      return storyboardReleaseWorkspaceSchema.parse({
        animaticTimelineVersions: animatics,
        continuityReports: reports,
        currentAnimaticTimelineVersionId: currentAnimatic?.animaticTimelineVersionId ?? null,
        currentContinuityReportVersionId: currentReport?.continuityReportVersionId ?? null,
        currentReleaseId: currentRelease?.storyboardReleaseId ?? null,
        intentionalDeviations: repository.listDeviations(sceneId),
        issues,
        projectId: input.projectId,
        releases,
        scriptSceneRef: timing?.scriptSceneRef ?? null,
        state,
      });
    } finally {
      await repository.close();
    }
  }

  async #resolveFormal(projectId: string, scriptSceneId: string) {
    const [panels, shots] = await Promise.all([
      this.options.panels.getWorkspace({ projectId, scriptSceneId }),
      this.options.shots.getWorkspace({ projectId, scriptSceneId }),
    ]);
    const timing = panels.currentTimingPlan;
    const sequence = shots.currentSequence;
    if (
      timing === null ||
      sequence === null ||
      timing.shotSequenceVersionId !== sequence.shotSequenceVersionId ||
      panels.state === 'stale' ||
      panels.state === 'blocked'
    ) {
      throw new ProductionStoryboardError(
        'DEPENDENCY_ERROR',
        'Current formal Storyboard and Shot Sequence are required.',
      );
    }
    const planIds = new Set(timing.items.map((item) => item.shotPlanVersionId));
    const plans = shots.planVersions.filter((plan) => planIds.has(plan.shotPlanVersionId));
    if (plans.length !== planIds.size) {
      throw new ProductionStoryboardError(
        'DEPENDENCY_ERROR',
        'Storyboard Shot Plans are incomplete.',
      );
    }
    return {
      openDraft: panels.currentDraft !== null,
      panels: currentTimingPanels(timing, panels.panelVersions),
      plans,
      timing,
    };
  }

  async #resolvePreview(
    projectId: string,
    draft: { readonly artifactId: string; readonly expectedSha256: string } | null,
  ): Promise<ArtifactRecord | null> {
    if (draft === null) return null;
    const artifact = await this.options.artifacts.resolveActiveArtifactRef(
      projectId,
      draft.artifactId,
    );
    if (artifact.sha256 !== draft.expectedSha256 || !PREVIEW_MEDIA_TYPES.has(artifact.mediaType)) {
      throw new ProductionStoryboardError(
        'VALIDATION_ERROR',
        'Animatic preview Artifact is invalid or has changed.',
      );
    }
    return artifact;
  }

  async #open(projectId: string): Promise<SqliteStoryboardReleaseRepository> {
    const scope = await this.options.projectScopes.resolveProjectScope(projectId);
    return SqliteStoryboardReleaseRepository.open(scope);
  }

  #once(
    operation: 'animatic' | 'deviation' | 'evaluate' | 'publish' | 'revoke',
    input: StoryboardReleaseIntent,
    action: () => Promise<StoryboardReleaseCommandResult>,
  ): Promise<StoryboardReleaseCommandResult> {
    const key = `${operation}:${input.idempotencyKey}`;
    const fingerprint = storyboardReleaseIntentFingerprint(operation, input);
    const current = this.#inFlight.get(key);
    if (current !== undefined) {
      if (current.fingerprint !== fingerprint) {
        return Promise.reject(
          new ProductionStoryboardError(
            'CONFLICT',
            'Idempotency key is already executing another Storyboard Release intent.',
          ),
        );
      }
      return current.task;
    }
    const task = action().finally(() => this.#inFlight.delete(key));
    this.#inFlight.set(key, { fingerprint, task });
    return task;
  }

  #id(): string {
    return this.options.idGenerator.generate();
  }

  #persistenceIds(): StoryboardReleasePersistenceIds {
    return { auditId: this.#id(), eventId: this.#id() };
  }
}

function currentTimingPanels(
  timing: StoryboardTimingPlanVersion,
  panelVersions: readonly StoryboardPanelVersion[],
): readonly StoryboardPanelVersion[] {
  const ids = new Set(timing.items.flatMap((item) => item.panelVersionIds));
  const panels = panelVersions.filter((panel) => ids.has(panel.panelVersionId));
  if (panels.length !== ids.size) {
    throw new ProductionStoryboardError(
      'DEPENDENCY_ERROR',
      'Formal Storyboard Panels are incomplete.',
    );
  }
  return panels;
}

function requireReport(result: StoryboardReleaseCommandResult): ContinuityEvaluationReport {
  if ('continuityEdges' in result) return result;
  throw new ProductionStoryboardError(
    'INTERNAL_ERROR',
    'Stored result is not a Continuity Report.',
  );
}
function requireDeviation(
  result: StoryboardReleaseCommandResult,
): IntentionalContinuityDeviationVersion {
  if ('intentionalDeviationVersionId' in result) return result;
  throw new ProductionStoryboardError('INTERNAL_ERROR', 'Stored result is not a Deviation.');
}
function requireAnimatic(result: StoryboardReleaseCommandResult): AnimaticTimelineVersion {
  if ('animaticTimelineVersionId' in result && !('storyboardReleaseId' in result)) return result;
  throw new ProductionStoryboardError('INTERNAL_ERROR', 'Stored result is not an Animatic.');
}
function requireRelease(result: StoryboardReleaseCommandResult): StoryboardRelease {
  if ('storyboardReleaseId' in result) return result;
  throw new ProductionStoryboardError('INTERNAL_ERROR', 'Stored result is not a Release.');
}
