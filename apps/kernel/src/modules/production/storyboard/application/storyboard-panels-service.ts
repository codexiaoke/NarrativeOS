import { createHash } from 'node:crypto';

import {
  storyboardWorkspaceSchema,
  type ProductionCreateStoryboardDraftRequest,
  type ProductionGetStoryboardWorkspaceRequest,
  type ProductionSaveStoryboardDraftRequest,
  type ProductionSubmitStoryboardDraftRequest,
  type ShotPlanVersion,
  type ShotSequenceVersion,
  type StoryboardPanelAgentCandidate,
  type StoryboardDraftContent,
  type StoryboardDraftSession,
  type StoryboardSubmitResult,
  type StoryboardPanelVersion,
  type StoryboardTimingPlanVersion,
  type StoryboardWorkspace,
} from '@narrativeos/contracts';
import type { Logger } from '@narrativeos/diagnostics';

import type { Clock, IdGenerator, ProjectScopeResolver } from '../../directing/application/ports';
import {
  advanceStoryboardDraft,
  buildInitialStoryboardDraft,
  buildStoryboardPanelAdoption,
  buildStoryboardSubmission,
  ProductionStoryboardError,
  storyboardIntentFingerprint,
  type StoryboardPanelAdoptionVersions,
  type StoryboardVersionIds,
} from '../domain/storyboard-panels';
import { SqliteStoryboardPanelsRepository } from '../infrastructure/sqlite-storyboard-panels-repository';
import type { ShotContractsReader, StoryboardArtifactReader } from './ports';

const IMAGE_MEDIA_TYPES = new Set(['image/gif', 'image/jpeg', 'image/png', 'image/webp']);

export interface StoryboardPanelAgentContextSource {
  readonly currentPanels: readonly StoryboardPanelVersion[];
  readonly currentTiming: StoryboardTimingPlanVersion | null;
  readonly plans: readonly ShotPlanVersion[];
  readonly sequence: ShotSequenceVersion;
}

export interface GeneratedPanelArtifactAdoption {
  readonly panelVersion: StoryboardPanelVersion;
  readonly timingPlanVersion: StoryboardTimingPlanVersion;
}

export class StoryboardPanelsService {
  readonly #inFlight = new Map<
    string,
    {
      readonly fingerprint: string;
      readonly task: Promise<StoryboardDraftSession | StoryboardSubmitResult>;
    }
  >();
  readonly #panelAgentAdoptions = new Map<
    string,
    {
      readonly candidateId: string;
      readonly task: Promise<StoryboardPanelAdoptionVersions>;
    }
  >();
  readonly #generatedPanelAdoptions = new Map<
    string,
    { readonly fingerprint: string; readonly task: Promise<GeneratedPanelArtifactAdoption> }
  >();

  public constructor(
    private readonly options: {
      readonly artifacts: StoryboardArtifactReader;
      readonly clock: Clock;
      readonly idGenerator: IdGenerator;
      readonly logger: Logger;
      readonly projectScopes: ProjectScopeResolver;
      readonly shots: ShotContractsReader;
    },
  ) {}

  public createDraft(
    input: ProductionCreateStoryboardDraftRequest['payload'],
  ): Promise<StoryboardDraftSession> {
    return this.#once('createDraft', input, async () => {
      const repository = await this.#open(input.projectId);
      const fingerprint = storyboardIntentFingerprint('createDraft', input);
      try {
        const replay = repository.replay('createDraft', input.idempotencyKey, fingerprint);
        if (replay !== undefined) return requireDraft(replay);
        const { plans, sequence } = await this.#resolveCurrent(
          input.projectId,
          input.scriptSceneId,
        );
        const uniquePlanIds = [...new Set(sequence.items.map((item) => item.shotPlanVersionId))];
        const panelIds = new Map(uniquePlanIds.map((planId) => [planId, this.#id()]));
        const result = buildInitialStoryboardDraft({
          createdAt: this.options.clock.now(),
          currentPanels: repository.listCurrentPanels(input.scriptSceneId),
          currentTiming: repository.getCurrentTiming(input.scriptSceneId),
          ids: {
            checkpointId: this.#id(),
            draftSessionId: this.#id(),
            panelIds,
          },
          plans,
          projectId: input.projectId,
          reason: input.reason,
          sequence,
        });
        return repository.createDraft({
          fingerprint,
          idempotencyKey: input.idempotencyKey,
          persistenceIds: this.#commandPersistenceIds([]),
          result,
        });
      } finally {
        await repository.close();
      }
    }) as Promise<StoryboardDraftSession>;
  }

  public saveDraft(
    input: ProductionSaveStoryboardDraftRequest['payload'],
  ): Promise<StoryboardDraftSession> {
    return this.#once('saveDraft', input, async () => {
      const repository = await this.#open(input.projectId);
      const fingerprint = storyboardIntentFingerprint('saveDraft', input);
      try {
        const replay = repository.replay('saveDraft', input.idempotencyKey, fingerprint);
        if (replay !== undefined) return requireDraft(replay);
        const current = repository.getDraft(input.draftSessionId);
        const { plans, sequence } = await this.#resolveCurrent(
          input.projectId,
          current.scriptSceneRef.scriptSceneId,
        );
        this.#assertDraftBase(current, sequence);
        await this.#validateContent(input.projectId, input.content, sequence, plans);
        const result = advanceStoryboardDraft({
          checkpointId: this.#id(),
          content: input.content,
          current,
          expectedRevision: input.expectedRevision,
          updatedAt: this.options.clock.now(),
        });
        return repository.saveDraft({
          expectedRevision: input.expectedRevision,
          fingerprint,
          idempotencyKey: input.idempotencyKey,
          persistenceIds: this.#commandPersistenceIds([]),
          result,
        });
      } finally {
        await repository.close();
      }
    }) as Promise<StoryboardDraftSession>;
  }

  public submitDraft(
    input: ProductionSubmitStoryboardDraftRequest['payload'],
  ): Promise<StoryboardSubmitResult> {
    return this.#once('submitDraft', input, async () => {
      const repository = await this.#open(input.projectId);
      const fingerprint = storyboardIntentFingerprint('submitDraft', input);
      try {
        const replay = repository.replay('submitDraft', input.idempotencyKey, fingerprint);
        if (replay !== undefined) return requireSubmit(replay);
        const draft = repository.getDraft(input.draftSessionId);
        const { plans, sequence } = await this.#resolveCurrent(
          input.projectId,
          draft.scriptSceneRef.scriptSceneId,
        );
        this.#assertDraftBase(draft, sequence);
        const artifacts = await this.#validateContent(
          input.projectId,
          draft.currentCheckpoint.content,
          sequence,
          plans,
        );
        const currentPanels = new Map(
          draft.currentCheckpoint.content.panels.flatMap((panel) => {
            const current = repository.getCurrentPanel(panel.panelId);
            return current === null ? [] : [[panel.panelId, current] as const];
          }),
        );
        const currentTiming = repository.getCurrentTiming(draft.scriptSceneRef.scriptSceneId);
        const panelIds = new Map(
          draft.currentCheckpoint.content.panels.map((panel) => [
            panel.panelId,
            this.#versionIds(),
          ]),
        );
        const timingIds = {
          ...this.#versionIds(),
          timingPlanId: currentTiming?.timingPlanId ?? this.#id(),
        };
        const result = buildStoryboardSubmission({
          artifacts,
          createdAt: this.options.clock.now(),
          currentPanels,
          currentTiming,
          draft,
          expectedRevision: input.expectedRevision,
          panelIds,
          projectId: input.projectId,
          reason: input.reason,
          sequence,
          timingIds,
        });
        const changedVersions = [
          ...result.panelVersions.filter(
            (panel) => currentPanels.get(panel.panelId)?.panelVersionId !== panel.panelVersionId,
          ),
          result.timingPlanVersion,
        ];
        return repository.submitDraft({
          expectedRevision: input.expectedRevision,
          fingerprint,
          idempotencyKey: input.idempotencyKey,
          persistenceIds: this.#commandPersistenceIds(
            changedVersions.map((version) => ({
              impactCount: version.impactAssessment.items.length,
              versionId:
                'panelVersionId' in version ? version.panelVersionId : version.timingPlanVersionId,
            })),
          ),
          result,
        });
      } finally {
        await repository.close();
      }
    }) as Promise<StoryboardSubmitResult>;
  }

  public adoptStoryboardPanelAgentCandidate(input: {
    readonly candidate: StoryboardPanelAgentCandidate;
    readonly idempotencyKey: string;
    readonly projectId: string;
  }): Promise<StoryboardPanelAdoptionVersions> {
    const key = `${input.projectId}:adoptStoryboardPanelAgentCandidate:${input.idempotencyKey}`;
    const running = this.#panelAgentAdoptions.get(key);
    if (running !== undefined) {
      if (running.candidateId !== input.candidate.candidateId) {
        throw new ProductionStoryboardError(
          'CONFLICT',
          'Idempotency key was reused for another Storyboard Panel candidate.',
        );
      }
      return running.task;
    }
    const task = this.#adoptStoryboardPanelAgentCandidate(input).finally(() =>
      this.#panelAgentAdoptions.delete(key),
    );
    this.#panelAgentAdoptions.set(key, {
      candidateId: input.candidate.candidateId,
      task,
    });
    return task;
  }

  public bindGeneratedPanelArtifact(input: {
    readonly artifactId: string;
    readonly expectedArtifactSha256: string;
    readonly expectedCurrentPanelVersionId: string;
    readonly expectedCurrentTimingPlanVersionId: string;
    readonly generationRunId: string | null;
    readonly idempotencyKey: string;
    readonly projectId: string;
    readonly scriptSceneId: string;
    readonly unitId: string;
  }): Promise<GeneratedPanelArtifactAdoption> {
    const fingerprint = createHash('sha256').update(JSON.stringify(input)).digest('hex');
    const key = `${input.projectId}:generated-panel:${input.idempotencyKey}`;
    const running = this.#generatedPanelAdoptions.get(key);
    if (running !== undefined) {
      if (running.fingerprint !== fingerprint) {
        return Promise.reject(
          new ProductionStoryboardError(
            'CONFLICT',
            'Generated Panel idempotency key is already in use.',
          ),
        );
      }
      return running.task;
    }
    const task = this.#bindGeneratedPanelArtifact(input, fingerprint).finally(() =>
      this.#generatedPanelAdoptions.delete(key),
    );
    this.#generatedPanelAdoptions.set(key, { fingerprint, task });
    return task;
  }

  async #bindGeneratedPanelArtifact(
    input: {
      readonly artifactId: string;
      readonly expectedArtifactSha256: string;
      readonly expectedCurrentPanelVersionId: string;
      readonly expectedCurrentTimingPlanVersionId: string;
      readonly generationRunId: string | null;
      readonly idempotencyKey: string;
      readonly projectId: string;
      readonly scriptSceneId: string;
      readonly unitId: string;
    },
    fingerprint: string,
  ): Promise<GeneratedPanelArtifactAdoption> {
    const repository = await this.#open(input.projectId);
    try {
      const replay = repository.replayGeneratedPanelArtifact(input.idempotencyKey, fingerprint);
      if (replay !== undefined) {
        return generatedAdoptionResult(replay, input.expectedCurrentPanelVersionId);
      }
      const currentTiming = repository.getCurrentTiming(input.scriptSceneId);
      if (currentTiming?.timingPlanVersionId !== input.expectedCurrentTimingPlanVersionId) {
        throw new ProductionStoryboardError(
          'CONFLICT',
          'Storyboard Timing changed before the generated image was ready.',
        );
      }
      const currentPanels = repository.listCurrentPanels(input.scriptSceneId);
      const target = currentPanels.find(
        (panel) => panel.panelVersionId === input.expectedCurrentPanelVersionId,
      );
      if (target === undefined) {
        throw new ProductionStoryboardError(
          'CONFLICT',
          'The target Storyboard Panel changed before the generated image was ready.',
        );
      }
      const artifact = await this.options.artifacts.resolveActiveArtifactRef(
        input.projectId,
        input.artifactId,
      );
      if (
        artifact.sha256 !== input.expectedArtifactSha256 ||
        !IMAGE_MEDIA_TYPES.has(artifact.mediaType)
      ) {
        throw new ProductionStoryboardError(
          'VALIDATION_ERROR',
          'Generated Panel Artifact is unavailable or has an unexpected digest.',
        );
      }
      const { sequence } = await this.#resolveCurrent(input.projectId, input.scriptSceneId);
      if (currentTiming.shotSequenceVersionId !== sequence.shotSequenceVersionId) {
        throw new ProductionStoryboardError(
          'CONFLICT',
          'Shot Sequence changed before the generated image was ready.',
        );
      }
      const panelsByVersion = new Map(
        currentPanels.map((panel) => [panel.panelVersionId, panel] as const),
      );
      const content: StoryboardDraftContent = {
        panels: currentPanels.map((panel) => ({
          actionState: panel.actionState,
          anchors: panel.anchors,
          artifact:
            panel.panelVersionId === input.expectedCurrentPanelVersionId
              ? {
                  artifactId: artifact.artifactId,
                  expectedSha256: artifact.sha256,
                  source: 'ai_generated' as const,
                }
              : panel.artifact === null
                ? null
                : {
                    artifactId: panel.artifact.artifactId,
                    expectedSha256: panel.artifact.sha256,
                    source: panel.artifact.source,
                  },
          caption: panel.caption,
          expectedCurrentVersionId: panel.panelVersionId,
          framing: panel.framing,
          kind: panel.kind,
          panelId: panel.panelId,
          relativeFrame: panel.relativeFrame,
          shotId: panel.shotId,
          shotPlanVersionId: panel.shotPlanVersionId,
        })),
        timingItems: currentTiming.items.map((item) => ({
          durationFrames: item.durationFrames,
          panelIds: item.panelVersionIds.map((panelVersionId) => {
            const panel = panelsByVersion.get(panelVersionId);
            if (panel === undefined) {
              throw new ProductionStoryboardError(
                'INTERNAL_ERROR',
                'Current Storyboard Timing references an unavailable Panel.',
              );
            }
            return panel.panelId;
          }),
          sequenceItemId: item.sequenceItemId,
          shotPlanVersionId: item.shotPlanVersionId,
          transitionInFrames: item.transitionInFrames,
          transitionOutFrames: item.transitionOutFrames,
        })),
      };
      const panelIds = new Map(
        content.panels.map((panel) => [panel.panelId, this.#versionIds()] as const),
      );
      const resolvedArtifacts = new Map<string, ResolvedImageArtifact>([
        [
          artifact.artifactId,
          {
            mediaType: artifact.mediaType as ResolvedImageArtifact['mediaType'],
            sha256: artifact.sha256,
          },
        ],
      ]);
      for (const panel of currentPanels) {
        if (panel.artifact === null || resolvedArtifacts.has(panel.artifact.artifactId)) continue;
        const existing = await this.options.artifacts.resolveActiveArtifactRef(
          input.projectId,
          panel.artifact.artifactId,
        );
        if (
          existing.sha256 !== panel.artifact.sha256 ||
          !IMAGE_MEDIA_TYPES.has(existing.mediaType)
        ) {
          throw new ProductionStoryboardError(
            'CONFLICT',
            'An existing Storyboard Panel image changed before the generated image was ready.',
          );
        }
        resolvedArtifacts.set(existing.artifactId, {
          mediaType: existing.mediaType as ResolvedImageArtifact['mediaType'],
          sha256: existing.sha256,
        });
      }
      const createdAt = this.options.clock.now();
      const versions = buildStoryboardPanelAdoption({
        artifacts: resolvedArtifacts,
        content,
        createdAt,
        currentPanels: new Map(currentPanels.map((panel) => [panel.panelId, panel] as const)),
        currentTiming,
        panelIds,
        projectId: input.projectId,
        reason: 'AI 生成图片已通过校验并绑定到分镜。',
        sequence,
        timingIds: {
          ...this.#versionIds(),
          timingPlanId: currentTiming.timingPlanId,
        },
      });
      const changedVersions = [
        ...versions.panelVersions.filter(
          (panel) =>
            currentPanels.find((current) => current.panelId === panel.panelId)?.panelVersionId !==
            panel.panelVersionId,
        ),
        versions.timingPlanVersion,
      ];
      const saved = repository.adoptGeneratedPanelArtifact({
        artifactId: artifact.artifactId,
        createdAt,
        expectedCurrentPanelVersionId: input.expectedCurrentPanelVersionId,
        expectedCurrentTimingPlanVersionId: input.expectedCurrentTimingPlanVersionId,
        generationRunId: input.generationRunId,
        idempotencyKey: input.idempotencyKey,
        ids: {
          adoptionId: this.#id(),
          auditId: this.#id(),
          eventId: this.#id(),
          versions: changedVersions.map((version) => ({
            impactItemIds: Array.from({ length: version.impactAssessment.items.length }, () =>
              this.#id(),
            ),
            versionId:
              'panelVersionId' in version ? version.panelVersionId : version.timingPlanVersionId,
          })),
        },
        intentHash: fingerprint,
        unitId: input.unitId,
        versions,
      });
      return generatedAdoptionResult(saved, input.expectedCurrentPanelVersionId);
    } finally {
      await repository.close();
    }
  }

  async #adoptStoryboardPanelAgentCandidate(input: {
    readonly candidate: StoryboardPanelAgentCandidate;
    readonly idempotencyKey: string;
    readonly projectId: string;
  }): Promise<StoryboardPanelAdoptionVersions> {
    const repository = await this.#open(input.projectId);
    try {
      const replay = repository.replayStoryboardPanelAgentAdoption(
        input.candidate.candidateId,
        input.idempotencyKey,
      );
      if (replay !== undefined) return replay;
      const { plans, sequence } = await this.#resolveCurrent(
        input.projectId,
        input.candidate.sceneRef.scriptSceneId,
      );
      const currentTiming = repository.getCurrentTiming(input.candidate.sceneRef.scriptSceneId);
      const lockedPlanIds = [...new Set(sequence.items.map((item) => item.shotPlanVersionId))];
      if (
        input.candidate.status !== 'pending' ||
        input.candidate.sceneRef.scriptSceneId !== sequence.scriptSceneRef.scriptSceneId ||
        input.candidate.sceneRef.version !== sequence.scriptSceneRef.version ||
        input.candidate.upstream.shotSequenceVersionId !== sequence.shotSequenceVersionId ||
        input.candidate.upstream.baseTimingPlanVersionId !==
          (currentTiming?.timingPlanVersionId ?? null) ||
        !sameValues(input.candidate.upstream.shotPlanVersionIds, lockedPlanIds) ||
        plans.some((plan) => !sameValue(plan.upstream, input.candidate.upstream.shotUpstream))
      ) {
        throw new ProductionStoryboardError(
          'CONFLICT',
          'Storyboard Panel candidate is stale or no longer pending review.',
        );
      }
      const artifacts = await this.#validateContent(
        input.projectId,
        input.candidate.content,
        sequence,
        plans,
      );
      const currentPanels = new Map(
        input.candidate.content.panels.flatMap((panel) => {
          const current = repository.getCurrentPanel(panel.panelId);
          return current === null ? [] : [[panel.panelId, current] as const];
        }),
      );
      const panelIds = new Map(
        input.candidate.content.panels.map((panel) => [panel.panelId, this.#versionIds()]),
      );
      const createdAt = this.options.clock.now();
      const versions = buildStoryboardPanelAdoption({
        artifacts,
        content: input.candidate.content,
        createdAt,
        currentPanels,
        currentTiming,
        panelIds,
        projectId: input.projectId,
        reason: '采纳分镜板候选。',
        sequence,
        timingIds: {
          ...this.#versionIds(),
          timingPlanId: currentTiming?.timingPlanId ?? this.#id(),
        },
      });
      const changedVersions = [
        ...versions.panelVersions.filter(
          (panel) => currentPanels.get(panel.panelId)?.panelVersionId !== panel.panelVersionId,
        ),
        versions.timingPlanVersion,
      ];
      return repository.adoptStoryboardPanelAgentCandidate({
        candidateId: input.candidate.candidateId,
        completedAt: createdAt,
        idempotencyKey: input.idempotencyKey,
        ids: {
          adoptionId: this.#id(),
          auditId: this.#id(),
          eventId: this.#id(),
          versions: changedVersions.map((version) => ({
            impactItemIds: Array.from({ length: version.impactAssessment.items.length }, () =>
              this.#id(),
            ),
            versionId:
              'panelVersionId' in version ? version.panelVersionId : version.timingPlanVersionId,
          })),
        },
        versions,
      });
    } finally {
      await repository.close();
    }
  }

  public async getWorkspace(
    input: ProductionGetStoryboardWorkspaceRequest['payload'],
  ): Promise<StoryboardWorkspace> {
    const repository = await this.#open(input.projectId);
    try {
      const draftSessions = repository.listDrafts(input.scriptSceneId);
      const panelVersions = repository.listPanels(input.scriptSceneId);
      const timingPlanVersions = repository.listTimings(input.scriptSceneId);
      if (input.scriptSceneId === null) {
        return storyboardWorkspaceSchema.parse({
          checkpoints: repository.listCheckpoints(null),
          currentDraft: null,
          currentTimingPlan: null,
          draftSessions,
          issues: ['请选择一个已拆镜的剧本场景。'],
          panelVersions,
          projectId: input.projectId,
          scriptSceneRef: null,
          state: panelVersions.length === 0 ? 'empty' : 'blocked',
          timingPlanVersions,
        });
      }
      let sequence: ShotSequenceVersion | null = null;
      let sceneRef: StoryboardWorkspace['scriptSceneRef'] = null;
      const issues: string[] = [];
      try {
        const current = await this.#resolveCurrent(input.projectId, input.scriptSceneId);
        sequence = current.sequence;
        sceneRef = current.sequence.scriptSceneRef;
      } catch (error) {
        issues.push(error instanceof Error ? error.message : '当前镜头顺序不可用。');
      }
      const currentDraft = repository.getOpenDraft(input.scriptSceneId);
      const currentTimingPlan = repository.getCurrentTiming(input.scriptSceneId);
      if (
        sequence !== null &&
        currentDraft !== null &&
        currentDraft.baseShotSequenceVersionId !== sequence.shotSequenceVersionId
      ) {
        issues.push('当前分镜草稿基于旧的镜头顺序。');
      }
      if (
        sequence !== null &&
        currentTimingPlan !== null &&
        currentTimingPlan.shotSequenceVersionId !== sequence.shotSequenceVersionId
      ) {
        issues.push('当前 Timing 基于旧的镜头顺序。');
      }
      for (const panel of currentPanelsOnly(panelVersions)) {
        if (panel.artifact === null) continue;
        try {
          const artifact = await this.options.artifacts.resolveActiveArtifactRef(
            input.projectId,
            panel.artifact.artifactId,
          );
          if (artifact.sha256 !== panel.artifact.sha256) {
            issues.push(`Panel ${panel.panelId} 的规划图摘要不匹配。`);
          }
        } catch {
          issues.push(`Panel ${panel.panelId} 的规划图当前不可用。`);
        }
      }
      const stale = issues.some((issue) => issue.includes('旧的'));
      return storyboardWorkspaceSchema.parse({
        checkpoints: repository.listCheckpoints(input.scriptSceneId),
        currentDraft,
        currentTimingPlan,
        draftSessions,
        issues,
        panelVersions,
        projectId: input.projectId,
        scriptSceneRef:
          sceneRef ?? currentDraft?.scriptSceneRef ?? currentTimingPlan?.scriptSceneRef ?? null,
        state:
          sequence === null
            ? 'blocked'
            : stale
              ? 'stale'
              : draftSessions.length === 0 && panelVersions.length === 0
                ? 'empty'
                : issues.length > 0
                  ? 'blocked'
                  : 'ready',
        timingPlanVersions,
      });
    } finally {
      await repository.close();
    }
  }

  public async getStoryboardPanelAgentContext(
    projectId: string,
    scriptSceneId: string,
  ): Promise<StoryboardPanelAgentContextSource> {
    const repository = await this.#open(projectId);
    try {
      const { plans, sequence } = await this.#resolveCurrent(projectId, scriptSceneId);
      return {
        currentPanels: repository.listCurrentPanels(scriptSceneId),
        currentTiming: repository.getCurrentTiming(scriptSceneId),
        plans,
        sequence,
      };
    } finally {
      await repository.close();
    }
  }

  async #resolveCurrent(
    projectId: string,
    scriptSceneId: string,
  ): Promise<{
    readonly plans: readonly ShotPlanVersion[];
    readonly sequence: ShotSequenceVersion;
  }> {
    const workspace = await this.options.shots.getWorkspace({ projectId, scriptSceneId });
    if (workspace.state !== 'ready' || workspace.currentSequence === null) {
      throw new ProductionStoryboardError(
        'DEPENDENCY_ERROR',
        'A fresh and ready current Shot Sequence is required.',
      );
    }
    const planIds = new Set(workspace.currentSequence.items.map((item) => item.shotPlanVersionId));
    const plans = workspace.planVersions.filter((plan) => planIds.has(plan.shotPlanVersionId));
    if (
      plans.length !== planIds.size ||
      plans.some((plan) => plan.validationReport.readiness !== 'ready')
    ) {
      throw new ProductionStoryboardError(
        'DEPENDENCY_ERROR',
        'Every Sequence Item requires a ready Shot Plan.',
      );
    }
    return { plans, sequence: workspace.currentSequence };
  }

  async #validateContent(
    projectId: string,
    content: StoryboardDraftContent,
    sequence: ShotSequenceVersion,
    plans: readonly ShotPlanVersion[],
  ): Promise<ReadonlyMap<string, ResolvedImageArtifact>> {
    const sequenceById = new Map(sequence.items.map((item) => [item.sequenceItemId, item]));
    if (
      content.timingItems.length !== sequence.items.length ||
      content.timingItems.some(
        (item, index) =>
          item.sequenceItemId !== sequence.items[index]?.sequenceItemId ||
          item.shotPlanVersionId !== sequence.items[index]?.shotPlanVersionId,
      )
    ) {
      invalid('Timing must cover every current Sequence occurrence in order.');
    }
    const plansById = new Map(plans.map((plan) => [plan.shotPlanVersionId, plan]));
    for (const timing of content.timingItems) {
      const occurrence = sequenceById.get(timing.sequenceItemId);
      const plan = plansById.get(timing.shotPlanVersionId);
      if (occurrence === undefined || plan === undefined)
        invalid('Timing references an unknown Shot.');
      if (
        timing.durationFrames < plan.timing.minimumDurationFrames ||
        timing.durationFrames > plan.timing.maximumDurationFrames
      ) {
        invalid('Timing duration is outside the Shot Plan contract.');
      }
    }
    for (const panel of content.panels) {
      const plan = plansById.get(panel.shotPlanVersionId);
      if (plan === undefined || panel.shotId !== plan.shotId) {
        invalid('Panel and Shot Plan identities do not match.');
      }
      assertSubset(panel.anchors.scriptBeatIds, plan.anchors.scriptBeatIds, 'Beat');
      assertSubset(panel.anchors.scriptActionBlockIds, plan.anchors.scriptActionBlockIds, 'Action');
      assertSubset(
        panel.anchors.scriptDialogueLineIds,
        plan.anchors.scriptDialogueLineIds,
        'Dialogue',
      );
      if (
        panel.anchors.soundIntentOrdinals.some(
          (ordinal) => plan.sound.soundIntents[ordinal] === undefined,
        )
      ) {
        invalid('Panel references an unknown Shot sound intent.');
      }
      if (
        panel.framing.scaleConceptId !== plan.camera.scaleConceptId ||
        panel.framing.angleConceptId !== plan.camera.angleConceptId ||
        panel.framing.compositionConceptIds.some(
          (conceptId) => !plan.camera.compositionConceptIds.includes(conceptId),
        )
      ) {
        invalid('Panel framing is outside the locked Shot camera contract.');
      }
    }
    const artifacts = new Map<string, ResolvedImageArtifact>();
    for (const panel of content.panels) {
      if (panel.artifact === null || artifacts.has(panel.artifact.artifactId)) continue;
      const artifact = await this.options.artifacts.resolveActiveArtifactRef(
        projectId,
        panel.artifact.artifactId,
      );
      if (
        artifact.sha256 !== panel.artifact.expectedSha256 ||
        !IMAGE_MEDIA_TYPES.has(artifact.mediaType)
      ) {
        invalid('Panel Artifact must be an active image with the expected digest.');
      }
      artifacts.set(panel.artifact.artifactId, {
        mediaType: artifact.mediaType as ResolvedImageArtifact['mediaType'],
        sha256: artifact.sha256,
      });
    }
    return artifacts;
  }

  #assertDraftBase(draft: StoryboardDraftSession, sequence: ShotSequenceVersion): void {
    if (draft.baseShotSequenceVersionId !== sequence.shotSequenceVersionId) {
      throw new ProductionStoryboardError(
        'CONFLICT',
        'Storyboard Draft is based on a stale Shot Sequence.',
      );
    }
  }

  async #open(projectId: string): Promise<SqliteStoryboardPanelsRepository> {
    return SqliteStoryboardPanelsRepository.open(
      await this.options.projectScopes.resolveProjectScope(projectId),
    );
  }

  #once<T extends StoryboardDraftSession | StoryboardSubmitResult>(
    operation: 'createDraft' | 'saveDraft' | 'submitDraft',
    input: { readonly idempotencyKey: string; readonly projectId: string },
    run: () => Promise<T>,
  ): Promise<T> {
    const key = `${input.projectId}:${input.idempotencyKey}`;
    const fingerprint = storyboardIntentFingerprint(operation, input as never);
    const running = this.#inFlight.get(key);
    if (running !== undefined) {
      if (running.fingerprint !== fingerprint) {
        return Promise.reject(
          new ProductionStoryboardError(
            'CONFLICT',
            'Idempotency key is already in use by another Storyboard intent.',
          ),
        );
      }
      return running.task as Promise<T>;
    }
    const task = run()
      .catch((error: unknown) => {
        this.options.logger.error('storyboard.command-failed', {
          operation,
          projectId: input.projectId,
        });
        throw error;
      })
      .finally(() => this.#inFlight.delete(key));
    this.#inFlight.set(key, { fingerprint, task });
    return task;
  }

  #id(): string {
    return this.options.idGenerator.generate();
  }

  #versionIds(): StoryboardVersionIds {
    return {
      changeSetId: this.#id(),
      impactAssessmentId: this.#id(),
      versionId: this.#id(),
    };
  }

  #commandPersistenceIds(
    versions: readonly { readonly impactCount: number; readonly versionId: string }[],
  ) {
    return {
      auditId: this.#id(),
      eventId: this.#id(),
      versions: versions.map((version) => ({
        impactItemIds: Array.from({ length: version.impactCount }, () => this.#id()),
        versionId: version.versionId,
      })),
    };
  }
}

interface ResolvedImageArtifact {
  readonly mediaType: 'image/gif' | 'image/jpeg' | 'image/png' | 'image/webp';
  readonly sha256: string;
}

function assertSubset(actual: readonly string[], expected: readonly string[], label: string): void {
  if (actual.some((value) => !expected.includes(value))) {
    invalid(`Panel references an unknown ${label} anchor.`);
  }
}

function sameValues(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function sameValue(left: unknown, right: unknown): boolean {
  return JSON.stringify(canonical(left)) === JSON.stringify(canonical(right));
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, item]) => [key, canonical(item)]),
    );
  }
  return value;
}

function currentPanelsOnly(panelVersions: readonly StoryboardWorkspace['panelVersions'][number][]) {
  const latest = new Map<string, StoryboardWorkspace['panelVersions'][number]>();
  for (const panel of panelVersions) {
    const current = latest.get(panel.panelId);
    if (current === undefined || current.version < panel.version) latest.set(panel.panelId, panel);
  }
  return [...latest.values()];
}

function invalid(message: string): never {
  throw new ProductionStoryboardError('VALIDATION_ERROR', message);
}

function requireDraft(result: StoryboardDraftSession | StoryboardSubmitResult) {
  if ('draftSessionId' in result) return result;
  throw new ProductionStoryboardError('INTERNAL_ERROR', 'Stored Storyboard result is invalid.');
}

function requireSubmit(result: StoryboardDraftSession | StoryboardSubmitResult) {
  if ('timingPlanVersion' in result) return result;
  throw new ProductionStoryboardError('INTERNAL_ERROR', 'Stored Storyboard result is invalid.');
}

function generatedAdoptionResult(
  versions: StoryboardPanelAdoptionVersions,
  expectedParentVersionId: string,
): GeneratedPanelArtifactAdoption {
  const panelVersion = versions.panelVersions.find(
    (panel) => panel.parentVersionId === expectedParentVersionId,
  );
  if (panelVersion === undefined || panelVersion.artifact?.source !== 'ai_generated') {
    throw new ProductionStoryboardError(
      'INTERNAL_ERROR',
      'Generated Panel adoption receipt is incomplete.',
    );
  }
  return { panelVersion, timingPlanVersion: versions.timingPlanVersion };
}
