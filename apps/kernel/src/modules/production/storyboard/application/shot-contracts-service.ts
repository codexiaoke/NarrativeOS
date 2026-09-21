import { sameCreativeScene, sameProductionUpstream } from '@narrativeos/contracts';
import type {
  CreativeProductionReader,
  ProductionDelivery,
  ProductionVisuals,
} from '../../source/production-context';
import type {
  DirectingKnowledgeCatalog,
  DirectingSceneWorkspace,
  DirectingWorkspace,
  ProductionCreateShotPlanRequest,
  ProductionCreateShotSequenceRequest,
  ProductionGetShotWorkspaceRequest,
  ProductionMergeShotsRequest,
  ProductionReorderShotSequenceRequest,
  ProductionSplitShotRequest,
  SceneShotAgentCandidate,
  ShotPlanDraft,
  ShotPlanVersion,
  ShotSequenceDraft,
  ShotSequenceVersion,
  ShotStructureMutationResult,
  ShotUpstreamSnapshot,
  ShotWorkspace,
} from '@narrativeos/contracts';
import { shotStructureMutationResultSchema, shotWorkspaceSchema } from '@narrativeos/contracts';
import { assertShotSplitConservation } from '../domain/shot-split-conservation';
import type { Logger } from '@narrativeos/diagnostics';

import type {
  Clock,
  DeliveryBriefReader,
  DirectingKnowledgeCatalogReader,
  IdGenerator,
  ProjectScopeResolver,
  VisualBibleReader,
} from '../../directing/application/ports';
import {
  buildShotPlanVersion,
  buildShotSequenceVersion,
  draftFromSequence,
  freshnessReport,
  ProductionShotError,
  shotIntentFingerprint,
  type SequenceBuildIds,
  type ShotIntent,
  type ShotOperation,
} from '../domain/shot-contracts';
import {
  SqliteShotContractsRepository,
  type SceneShotAdoptionVersions,
  type ShotCommandResult,
  type ShotPersistenceIds,
} from '../infrastructure/sqlite-shot-contracts-repository';
import type { DirectingPlansReader } from './ports';
import { assertShotScreenplayCoverage } from '../domain/shot-screenplay-coverage';
import { collectSceneShotSubjectEntityIds } from '../domain/shot-subjects';

export interface SceneShotAgentContextSource {
  readonly historicalStagingPlans?: DirectingWorkspace['stagingPlanVersions'];
  readonly currentShotWorkspace: ShotWorkspace;
  readonly projectShotWorkspace: ShotWorkspace;
  readonly delivery: ProductionDelivery;
  readonly directing: Awaited<ReturnType<DirectingPlansReader['getSceneDirectingAgentContext']>>;
  readonly directingKnowledge: DirectingKnowledgeCatalog;
  readonly upstream: ShotUpstreamSnapshot;
}

interface ResolvedShotUpstream {
  readonly delivery: ProductionDelivery;
  readonly directing: DirectingWorkspace;
  readonly scene: DirectingSceneWorkspace;
  readonly snapshot: ShotUpstreamSnapshot;
  readonly visualBible: ProductionVisuals;
}

export class ShotContractsService {
  readonly #inFlight = new Map<
    string,
    { readonly fingerprint: string; readonly task: Promise<ShotCommandResult> }
  >();
  readonly #sceneShotAdoptions = new Map<
    string,
    { readonly candidateId: string; readonly task: Promise<SceneShotAdoptionVersions> }
  >();

  public constructor(
    private readonly options: {
      readonly creativeSource?: CreativeProductionReader | undefined;
      readonly clock: Clock;
      readonly deliveryBriefs: DeliveryBriefReader;
      readonly directingKnowledge: DirectingKnowledgeCatalogReader;
      readonly directingPlans: DirectingPlansReader;
      readonly idGenerator: IdGenerator;
      readonly logger: Logger;
      readonly projectScopes: ProjectScopeResolver;
      readonly visualBibles: VisualBibleReader;
    },
  ) {}

  public createPlan(input: ProductionCreateShotPlanRequest['payload']): Promise<ShotPlanVersion> {
    return this.#once('createShotPlan', input, async () => {
      const repository = await this.#open(input.projectId);
      const fingerprint = shotIntentFingerprint('createShotPlan', input);
      try {
        const replay = repository.replay('createShotPlan', input.idempotencyKey, fingerprint);
        if (replay !== undefined) return requirePlan(replay);
        const upstream = await this.#resolve(
          input.projectId,
          input.draft.scriptSceneRef.scriptSceneId,
        );
        this.#validatePlan(input.draft, upstream);
        const current = repository.getCurrentPlan(input.draft.shotId);
        const result = buildShotPlanVersion({
          createdAt: this.options.clock.now(),
          current,
          draft: input.draft,
          ids: this.#versionIds(),
          lineage: current?.lineage ?? { kind: 'original', sourceShotIds: [] },
          projectId: input.projectId,
          reason: input.reason,
        });
        return requirePlan(
          repository.save({
            fingerprint,
            idempotencyKey: input.idempotencyKey,
            operation: 'createShotPlan',
            persistenceIds: [this.#persistenceIds(result)],
            result,
          }),
        );
      } finally {
        await repository.close();
      }
    });
  }

  public createSequence(
    input: ProductionCreateShotSequenceRequest['payload'],
  ): Promise<ShotSequenceVersion> {
    return this.#once('createShotSequence', input, async () => {
      const repository = await this.#open(input.projectId);
      const fingerprint = shotIntentFingerprint('createShotSequence', input);
      try {
        const replay = repository.replay('createShotSequence', input.idempotencyKey, fingerprint);
        if (replay !== undefined) return requireSequence(replay);
        const upstream = await this.#resolve(
          input.projectId,
          input.draft.scriptSceneRef.scriptSceneId,
        );
        const plans = this.#plansForDraft(repository, input.draft);
        this.#validateSequence(input.draft, plans, upstream);
        const result = buildShotSequenceVersion({
          createdAt: this.options.clock.now(),
          current: repository.getCurrentSequence(input.draft.scriptSceneRef.scriptSceneId),
          draft: input.draft,
          frameRate: upstream.delivery.deliverySpecification.frameRate,
          ids: this.#sequenceIds(input.draft.items.length),
          projectId: input.projectId,
          reason: input.reason,
        });
        return requireSequence(
          repository.save({
            fingerprint,
            idempotencyKey: input.idempotencyKey,
            operation: 'createShotSequence',
            persistenceIds: [this.#persistenceIds(result)],
            result,
          }),
        );
      } finally {
        await repository.close();
      }
    });
  }

  public reorder(
    input: ProductionReorderShotSequenceRequest['payload'],
  ): Promise<ShotSequenceVersion> {
    return this.#once('reorderShotSequence', input, async () => {
      const repository = await this.#open(input.projectId);
      const fingerprint = shotIntentFingerprint('reorderShotSequence', input);
      try {
        const replay = repository.replay('reorderShotSequence', input.idempotencyKey, fingerprint);
        if (replay !== undefined) return requireSequence(replay);
        const expected = repository.getSequenceVersion(input.expectedCurrentVersionId);
        const current = repository.getCurrentSequence(expected.scriptSceneRef.scriptSceneId);
        if (
          current?.shotSequenceVersionId !== expected.shotSequenceVersionId ||
          current.shotSequenceId !== input.shotSequenceId
        ) {
          conflict('Shot Sequence changed concurrently.');
        }
        assertSameSet(
          input.orderedSequenceItemIds,
          current.items.map((item) => item.sequenceItemId),
          'Reorder must contain every current Sequence Item exactly once.',
        );
        const byId = new Map(current.items.map((item) => [item.sequenceItemId, item]));
        const ordered = input.orderedSequenceItemIds.map((id) => {
          const item = byId.get(id);
          if (item === undefined)
            throw new ProductionShotError('NOT_FOUND', 'Sequence Item not found.');
          return item;
        });
        const draft = draftFromSequence(current, ordered);
        const upstream = await this.#resolve(input.projectId, current.scriptSceneRef.scriptSceneId);
        const plans = this.#plansForDraft(repository, draft);
        this.#validateSequence(draft, plans, upstream);
        const result = buildShotSequenceVersion({
          createdAt: this.options.clock.now(),
          current,
          draft,
          frameRate: upstream.delivery.deliverySpecification.frameRate,
          ids: this.#sequenceIds(draft.items.length),
          projectId: input.projectId,
          reason: input.reason,
        });
        return requireSequence(
          repository.save({
            fingerprint,
            idempotencyKey: input.idempotencyKey,
            operation: 'reorderShotSequence',
            persistenceIds: [this.#persistenceIds(result)],
            result,
          }),
        );
      } finally {
        await repository.close();
      }
    });
  }

  public split(input: ProductionSplitShotRequest['payload']): Promise<ShotStructureMutationResult> {
    return this.#once('splitShot', input, async () => {
      const repository = await this.#open(input.projectId);
      const fingerprint = shotIntentFingerprint('splitShot', input);
      try {
        const replay = repository.replay('splitShot', input.idempotencyKey, fingerprint);
        if (replay !== undefined) return requireStructure(replay);
        const current = repository.getSequenceVersion(input.expectedCurrentSequenceVersionId);
        this.#assertCurrentSequence(repository, current);
        const sourceIndex = current.items.findIndex(
          (item) => item.sequenceItemId === input.sourceSequenceItemId,
        );
        if (sourceIndex < 0)
          throw new ProductionShotError('NOT_FOUND', 'Source Sequence Item not found.');
        const sourceItem = required(current.items[sourceIndex], 'Source Sequence Item not found.');
        const sourcePlan = repository.getPlanVersion(sourceItem.shotPlanVersionId);
        if (
          repository.getCurrentPlan(sourcePlan.shotId)?.shotPlanVersionId !==
          sourcePlan.shotPlanVersionId
        ) {
          conflict('Split source must reference the current Shot Plan.');
        }
        const upstream = await this.#resolve(input.projectId, current.scriptSceneRef.scriptSceneId);
        if (input.childDrafts[0].shotId === input.childDrafts[1].shotId) {
          conflict('Split children require distinct new Shot identities.');
        }
        const createdAt = this.options.clock.now();
        const children = input.childDrafts.map((draft) => {
          if (
            draft.expectedCurrentVersionId !== null ||
            draft.baseSequenceVersionId !== current.shotSequenceVersionId
          ) {
            conflict('Split child must be new and lock the current base Sequence.');
          }
          this.#validatePlan(draft, upstream);
          return buildShotPlanVersion({
            createdAt,
            current: null,
            draft,
            ids: this.#versionIds(),
            lineage: { kind: 'split', sourceShotIds: [sourcePlan.shotId] },
            projectId: input.projectId,
            reason: input.reason,
          });
        }) as [ShotPlanVersion, ShotPlanVersion];
        const draft: ShotSequenceDraft = {
          expectedCurrentVersionId: current.shotSequenceVersionId,
          items: [
            ...current.items.slice(0, sourceIndex).map(existingItemDraft),
            ...children.map(newItemDraft),
            ...current.items.slice(sourceIndex + 1).map(existingItemDraft),
          ],
          scriptSceneRef: current.scriptSceneRef,
          shotSequenceId: current.shotSequenceId,
        };
        this.#validateSequence(draft, this.#plansForDraft(repository, draft, children), upstream);
        const sequence = buildShotSequenceVersion({
          createdAt,
          current,
          draft,
          frameRate: upstream.delivery.deliverySpecification.frameRate,
          ids: this.#sequenceIds(draft.items.length),
          projectId: input.projectId,
          reason: input.reason,
        });
        const result = shotStructureMutationResultSchema.parse({
          createdPlans: children,
          sequence,
        });
        return requireStructure(
          repository.save({
            fingerprint,
            idempotencyKey: input.idempotencyKey,
            operation: 'splitShot',
            persistenceIds: [
              ...children.map((plan) => this.#persistenceIds(plan)),
              this.#persistenceIds(sequence),
            ],
            result,
          }),
        );
      } finally {
        await repository.close();
      }
    });
  }

  public merge(
    input: ProductionMergeShotsRequest['payload'],
  ): Promise<ShotStructureMutationResult> {
    return this.#once('mergeShots', input, async () => {
      const repository = await this.#open(input.projectId);
      const fingerprint = shotIntentFingerprint('mergeShots', input);
      try {
        const replay = repository.replay('mergeShots', input.idempotencyKey, fingerprint);
        if (replay !== undefined) return requireStructure(replay);
        const current = repository.getSequenceVersion(input.expectedCurrentSequenceVersionId);
        this.#assertCurrentSequence(repository, current);
        const indexes = input.sourceSequenceItemIds.map((id) =>
          current.items.findIndex((item) => item.sequenceItemId === id),
        );
        if (indexes.some((index) => index < 0)) {
          throw new ProductionShotError('NOT_FOUND', 'Merge source Sequence Item not found.');
        }
        const firstIndex = required(indexes[0], 'First merge source was not resolved.');
        const secondIndex = required(indexes[1], 'Second merge source was not resolved.');
        if (secondIndex !== firstIndex + 1)
          conflict('Merge source items must be consecutive and ordered.');
        const sourcePlans = indexes.map((index) =>
          repository.getPlanVersion(
            required(current.items[index], 'Merge source Sequence Item not found.')
              .shotPlanVersionId,
          ),
        );
        const upstream = await this.#resolve(input.projectId, current.scriptSceneRef.scriptSceneId);
        if (
          input.mergedDraft.expectedCurrentVersionId !== null ||
          input.mergedDraft.baseSequenceVersionId !== current.shotSequenceVersionId
        ) {
          conflict('Merged Shot must be new and lock the current base Sequence.');
        }
        this.#validatePlan(input.mergedDraft, upstream);
        const createdAt = this.options.clock.now();
        const merged = buildShotPlanVersion({
          createdAt,
          current: null,
          draft: input.mergedDraft,
          ids: this.#versionIds(),
          lineage: { kind: 'merge', sourceShotIds: sourcePlans.map((plan) => plan.shotId) },
          projectId: input.projectId,
          reason: input.reason,
        });
        const draft: ShotSequenceDraft = {
          expectedCurrentVersionId: current.shotSequenceVersionId,
          items: [
            ...current.items.slice(0, firstIndex).map(existingItemDraft),
            newItemDraft(merged),
            ...current.items.slice(secondIndex + 1).map(existingItemDraft),
          ],
          scriptSceneRef: current.scriptSceneRef,
          shotSequenceId: current.shotSequenceId,
        };
        this.#validateSequence(draft, this.#plansForDraft(repository, draft, [merged]), upstream);
        const sequence = buildShotSequenceVersion({
          createdAt,
          current,
          draft,
          frameRate: upstream.delivery.deliverySpecification.frameRate,
          ids: this.#sequenceIds(draft.items.length),
          projectId: input.projectId,
          reason: input.reason,
        });
        const result = shotStructureMutationResultSchema.parse({
          createdPlans: [merged],
          sequence,
        });
        return requireStructure(
          repository.save({
            fingerprint,
            idempotencyKey: input.idempotencyKey,
            operation: 'mergeShots',
            persistenceIds: [this.#persistenceIds(merged), this.#persistenceIds(sequence)],
            result,
          }),
        );
      } finally {
        await repository.close();
      }
    });
  }

  public async getWorkspace(
    input: ProductionGetShotWorkspaceRequest['payload'],
  ): Promise<ShotWorkspace> {
    const repository = await this.#open(input.projectId);
    try {
      const plans = repository.listPlans(input.scriptSceneId);
      const sequences = repository.listSequences(input.scriptSceneId);
      const assessedAt = this.options.clock.now();
      if (input.scriptSceneId === null) {
        return shotWorkspaceSchema.parse({
          currentSequence: null,
          currentSequences: repository.listCurrentSequences(),
          freshness: freshnessReport(
            assessedAt,
            plans.length === 0 ? 'blocked' : 'unknown',
            plans.length === 0
              ? 'Select a released Script Scene.'
              : 'Select one Scene to assess freshness.',
          ),
          planVersions: plans,
          projectId: input.projectId,
          sceneRef: null,
          sequenceVersions: sequences,
          state: plans.length === 0 ? 'empty' : 'blocked',
          upstream: null,
        });
      }
      const currentSequence = repository.getCurrentSequence(input.scriptSceneId);
      let resolved: ResolvedShotUpstream | null = null;
      try {
        resolved = await this.#resolve(input.projectId, input.scriptSceneId);
      } catch {
        resolved = null;
      }
      const currentSequencePlanIds = new Set(
        currentSequence?.items.map((item) => item.shotPlanVersionId) ?? [],
      );
      const currentPlans = plans.filter(
        (plan) =>
          repository.getCurrentPlan(plan.shotId)?.shotPlanVersionId === plan.shotPlanVersionId &&
          (currentSequence === null || currentSequencePlanIds.has(plan.shotPlanVersionId)),
      );
      const stale =
        resolved !== null &&
        currentPlans.some(
          (plan) =>
            !sameProductionUpstream(
              plan.upstream,
              resolved.snapshot,
              plan.scriptSceneRef.scriptSceneId,
            ),
        );
      const readiness = resolved === null ? 'blocked' : stale ? 'stale' : 'ready';
      const freshness = freshnessReport(
        assessedAt,
        readiness,
        resolved === null
          ? 'Current directing, delivery and visual releases are required.'
          : stale
            ? 'One or more current Shot Plans lock stale upstream versions.'
            : undefined,
      );
      return shotWorkspaceSchema.parse({
        currentSequence,
        freshness,
        planVersions: plans,
        projectId: input.projectId,
        sceneRef:
          resolved === null
            ? (currentSequence?.scriptSceneRef ?? null)
            : {
                scriptSceneId: resolved.scene.scene.scriptSceneId,
                version: resolved.scene.scene.version,
              },
        sequenceVersions: sequences,
        state:
          resolved === null ? 'blocked' : stale ? 'stale' : plans.length === 0 ? 'empty' : 'ready',
        upstream: resolved?.snapshot ?? null,
      });
    } finally {
      await repository.close();
    }
  }

  public async getSceneShotAgentContext(
    projectId: string,
    scriptSceneId: string,
  ): Promise<SceneShotAgentContextSource> {
    const [resolved, directing, currentShotWorkspace, projectShotWorkspace] = await Promise.all([
      this.#resolve(projectId, scriptSceneId),
      this.options.directingPlans.getSceneDirectingAgentContext(projectId, scriptSceneId),
      this.getWorkspace({ projectId, scriptSceneId }),
      this.getWorkspace({ projectId, scriptSceneId: null }),
    ]);
    if (
      directing.scene.scene.scriptSceneId !== resolved.scene.scene.scriptSceneId ||
      directing.scene.scene.version !== resolved.scene.scene.version ||
      !sameProductionUpstream(directing.upstream, resolved.snapshot)
    ) {
      throw new ProductionShotError(
        'CONFLICT',
        'Scene directing context changed while preparing the Shot Agent context.',
      );
    }
    return {
      currentShotWorkspace,
      projectShotWorkspace,
      historicalStagingPlans: resolved.directing.stagingPlanVersions,
      delivery: resolved.delivery,
      directing,
      directingKnowledge: this.options.directingKnowledge.getCatalog(
        resolved.snapshot.cinematicVocabularyReleaseId,
      ),
      upstream: resolved.snapshot,
    };
  }

  public adoptSceneShotCandidate(input: {
    readonly candidate: SceneShotAgentCandidate;
    readonly idempotencyKey: string;
    readonly projectId: string;
  }): Promise<SceneShotAdoptionVersions> {
    const key = `${input.projectId}:adoptSceneShotCandidate:${input.idempotencyKey}`;
    const running = this.#sceneShotAdoptions.get(key);
    if (running !== undefined) {
      if (running.candidateId !== input.candidate.candidateId) {
        throw new ProductionShotError(
          'CONFLICT',
          'Idempotency key was reused for another Scene Shot candidate.',
        );
      }
      return running.task;
    }
    const task = this.#adoptSceneShotCandidate(input).finally(() =>
      this.#sceneShotAdoptions.delete(key),
    );
    this.#sceneShotAdoptions.set(key, {
      candidateId: input.candidate.candidateId,
      task,
    });
    return task;
  }

  async #adoptSceneShotCandidate(input: {
    readonly candidate: SceneShotAgentCandidate;
    readonly idempotencyKey: string;
    readonly projectId: string;
  }): Promise<SceneShotAdoptionVersions> {
    const repository = await this.#open(input.projectId);
    try {
      const replay = repository.replaySceneShotAdoption(
        input.candidate.candidateId,
        input.idempotencyKey,
      );
      if (replay !== undefined) return replay;
      const upstream = await this.#resolve(input.projectId, input.candidate.sceneRef.scriptSceneId);
      if (
        input.candidate.status !== 'pending' ||
        input.candidate.sceneRef.scriptSceneId !== upstream.scene.scene.scriptSceneId ||
        input.candidate.sceneRef.version !== upstream.scene.scene.version ||
        !sameProductionUpstream(
          input.candidate.upstream,
          upstream.snapshot,
          input.candidate.sceneRef.scriptSceneId,
        )
      ) {
        conflict('Scene Shot candidate is stale or no longer pending review.');
      }
      const currentSequence = repository.getCurrentSequence(input.candidate.sceneRef.scriptSceneId);
      if (
        (currentSequence?.shotSequenceVersionId ?? null) !==
        input.candidate.baseShotSequenceVersionId
      ) {
        conflict('Shot Sequence changed after the candidate was generated.');
      }
      const createdAt = this.options.clock.now();
      const reason = '采纳场景分镜候选。';
      const currentPlansByShotId = new Map<string, ShotPlanVersion>();
      const currentItemsByShotId = new Map<
        string,
        NonNullable<typeof currentSequence>['items'][number]
      >();
      for (const item of currentSequence?.items ?? []) {
        const plan = repository.getPlanVersion(item.shotPlanVersionId);
        currentPlansByShotId.set(plan.shotId, plan);
        currentItemsByShotId.set(plan.shotId, item);
      }
      const split = input.candidate.content.split;
      if (split !== undefined) {
        const source = currentPlansByShotId.get(split.sourceShotId);
        const sourceItem = currentItemsByShotId.get(split.sourceShotId);
        if (
          source === undefined ||
          sourceItem === undefined ||
          source.shotPlanVersionId !== split.sourceShotPlanVersionId ||
          sourceItem.sequenceItemId !== split.sourceSequenceItemId ||
          repository.getCurrentPlan(source.shotId)?.shotPlanVersionId !== source.shotPlanVersionId
        )
          conflict('Split source changed after the candidate was generated.');
        const expectedOrder = [...currentPlansByShotId.keys()].flatMap((id) =>
          id === source.shotId ? split.childShotIds : [id],
        );
        if (
          JSON.stringify(expectedOrder) !==
          JSON.stringify(input.candidate.content.sequence.map((item) => item.shotId))
        )
          conflict('A split must replace only its source and preserve all other sequence items.');
        if (
          split.childShotIds.some((id) => repository.getCurrentPlan(id) !== null) ||
          input.candidate.content.shots.some(
            (draft) =>
              draft.expectedCurrentVersionId !== null ||
              draft.baseSequenceVersionId !== currentSequence?.shotSequenceVersionId,
          )
        )
          conflict('Split children must have new identities and lock the current sequence.');
        assertShotSplitConservation(
          source,
          sourceItem.targetDurationFrames,
          split.childShotIds.map((id) =>
            required(
              input.candidate.content.shots.find((draft) => draft.shotId === id),
              'Split child not found.',
            ),
          ),
        );
        for (const item of input.candidate.content.sequence) {
          if (split.childShotIds.includes(item.shotId)) continue;
          const original = currentItemsByShotId.get(item.shotId);
          if (
            original === undefined ||
            original.targetDurationFrames !== item.targetDurationFrames ||
            original.transitionIn !== item.transitionIn ||
            original.transitionOut !== item.transitionOut
          )
            conflict('Split cannot retime or change transitions of an unrelated Shot.');
        }
        const firstChild = input.candidate.content.sequence.find(
          (item) => item.shotId === split.childShotIds[0],
        );
        const lastChild = input.candidate.content.sequence.find(
          (item) => item.shotId === split.childShotIds[1],
        );
        if (
          firstChild?.transitionIn !== sourceItem.transitionIn ||
          lastChild?.transitionOut !== sourceItem.transitionOut
        )
          conflict('Split must preserve the source outer edit transitions.');
        if (
          input.candidate.content.sequence
            .filter((item) => split.childShotIds.includes(item.shotId))
            .some(
              (item) =>
                item.targetDurationFrames !==
                input.candidate.content.shots.find((draft) => draft.shotId === item.shotId)?.timing
                  .targetDurationFrames,
            )
        )
          conflict('Split child sequence durations must match their plans.');
      }
      const plans = input.candidate.content.shots.map((draft) => {
        this.#validatePlan(draft, upstream);
        const current = currentPlansByShotId.get(draft.shotId) ?? null;
        if (
          (draft.expectedCurrentVersionId === null && current !== null) ||
          (draft.expectedCurrentVersionId !== null &&
            current?.shotPlanVersionId !== draft.expectedCurrentVersionId)
        ) {
          conflict('Shot Plan changed after the candidate was generated.');
        }
        return buildShotPlanVersion({
          createdAt,
          current,
          draft,
          ids: this.#versionIds(),
          lineage:
            split === undefined
              ? (current?.lineage ?? { kind: 'original', sourceShotIds: [] })
              : { kind: 'split', sourceShotIds: [split.sourceShotId] },
          projectId: input.projectId,
          reason,
        });
      });
      const plansByShotId = new Map(plans.map((plan) => [plan.shotId, plan]));
      const sequenceDraft: ShotSequenceDraft = {
        expectedCurrentVersionId: currentSequence?.shotSequenceVersionId ?? null,
        items: input.candidate.content.sequence.map((item) => {
          const plan = plansByShotId.get(item.shotId) ?? currentPlansByShotId.get(item.shotId);
          if (plan === undefined) {
            throw new ProductionShotError(
              'INTERNAL_ERROR',
              'Scene Shot candidate sequence references an unresolved plan.',
            );
          }
          return {
            existingSequenceItemId: currentItemsByShotId.get(item.shotId)?.sequenceItemId ?? null,
            shotPlanVersionId: plan.shotPlanVersionId,
            targetDurationFrames: item.targetDurationFrames,
            transitionIn: item.transitionIn,
            transitionOut: item.transitionOut,
          };
        }),
        scriptSceneRef: input.candidate.sceneRef,
        shotSequenceId: currentSequence?.shotSequenceId ?? this.options.idGenerator.generate(),
      };
      const sequencePlans = input.candidate.content.sequence.map((item) => {
        const plan = plansByShotId.get(item.shotId) ?? currentPlansByShotId.get(item.shotId);
        if (plan === undefined) {
          throw new ProductionShotError(
            'INTERNAL_ERROR',
            'Scene Shot candidate sequence references an unresolved plan.',
          );
        }
        return plan;
      });
      this.#validateSequence(sequenceDraft, sequencePlans, upstream);
      const sequence = buildShotSequenceVersion({
        createdAt,
        current: currentSequence,
        draft: sequenceDraft,
        frameRate: upstream.delivery.deliverySpecification.frameRate,
        ids: this.#sequenceIds(sequenceDraft.items.length),
        projectId: input.projectId,
        reason,
      });
      return repository.adoptSceneShotCandidate({
        candidateId: input.candidate.candidateId,
        completedAt: createdAt,
        idempotencyKey: input.idempotencyKey,
        ids: {
          adoptionId: this.options.idGenerator.generate(),
          auditId: this.options.idGenerator.generate(),
          eventId: this.options.idGenerator.generate(),
          planEntries: plans.map((plan) => this.#persistenceIds(plan)),
          sequenceEntry: this.#persistenceIds(sequence),
        },
        versions: { plans, sequence },
      });
    } finally {
      await repository.close();
    }
  }

  async #resolve(projectId: string, scriptSceneId: string): Promise<ResolvedShotUpstream> {
    const directing = await this.options.directingPlans.getWorkspace({ projectId, scriptSceneId });
    const scene = directing.scenes.find((item) => item.scene.scriptSceneId === scriptSceneId);
    if (
      directing.upstream === null ||
      directing.currentProfile === null ||
      scene === undefined ||
      scene.freshness.freshness !== 'fresh' ||
      scene.dramaticAnalysis === null ||
      scene.stagingPlan === null ||
      scene.coveragePlan === null
    ) {
      throw new ProductionShotError(
        'DEPENDENCY_ERROR',
        '本场还没有完整且有效的导演方案，需要先完成导演意图、戏剧分析、场面调度和镜头覆盖设计，再继续分镜。',
      );
    }
    if (directing.upstream.creativeSource !== undefined) {
      const creative = await this.options.creativeSource?.read(projectId);
      if (
        creative == null ||
        !sameCreativeScene(creative.source, directing.upstream.creativeSource, scriptSceneId)
      ) {
        throw new ProductionShotError(
          'CONFLICT',
          '准备镜头时正式剧本或视觉来源已变化，请重新读取当前场。',
        );
      }
      return {
        delivery: creative.delivery,
        visualBible: creative.visuals,
        directing,
        scene,
        snapshot: {
          ...directing.upstream,
          coveragePlanVersionId: scene.coveragePlan.coveragePlanVersionId,
          directingProfileVersionId: directing.currentProfile.directingProfileVersionId,
          sceneDramaticAnalysisVersionId: scene.dramaticAnalysis.sceneDramaticAnalysisVersionId,
          stagingPlanVersionId: scene.stagingPlan.stagingPlanVersionId,
        },
      };
    }
    const [deliveries, visualWorkspace] = await Promise.all([
      this.options.deliveryBriefs.get({
        deliveryBriefReleaseId: directing.upstream.deliveryBriefReleaseId,
        projectId,
      }),
      this.options.visualBibles.get({
        projectId,
        visualBibleReleaseId: directing.upstream.visualBibleReleaseId,
        visualBibleVersionId: null,
      }),
    ]);
    const delivery = deliveries.items.find(
      (item) => item.deliveryBriefReleaseId === directing.upstream?.deliveryBriefReleaseId,
    );
    const visualRelease = visualWorkspace.releases.find(
      (item) => item.visualBibleReleaseId === directing.upstream?.visualBibleReleaseId,
    );
    const visualBible = visualWorkspace.versions.find(
      (item) => item.visualBibleVersionId === visualRelease?.visualBibleVersionId,
    );
    if (
      delivery === undefined ||
      delivery.lifecycle !== 'released' ||
      deliveries.currentReleaseId !== delivery.deliveryBriefReleaseId ||
      visualRelease === undefined ||
      visualRelease.lifecycle !== 'released' ||
      visualWorkspace.currentReleaseId !== visualRelease.visualBibleReleaseId ||
      visualBible === undefined
    ) {
      throw new ProductionShotError(
        'DEPENDENCY_ERROR',
        'Current Delivery and Visual releases are required.',
      );
    }
    return {
      delivery,
      directing,
      scene,
      snapshot: {
        ...directing.upstream,
        coveragePlanVersionId: scene.coveragePlan.coveragePlanVersionId,
        directingProfileVersionId: directing.currentProfile.directingProfileVersionId,
        sceneDramaticAnalysisVersionId: scene.dramaticAnalysis.sceneDramaticAnalysisVersionId,
        stagingPlanVersionId: scene.stagingPlan.stagingPlanVersionId,
      },
      visualBible,
    };
  }

  #validatePlan(draft: ShotPlanDraft, upstream: ResolvedShotUpstream): void {
    if (
      !sameProductionUpstream(draft.upstream, upstream.snapshot, draft.scriptSceneRef.scriptSceneId)
    ) {
      conflict('Shot Plan must lock the current exact directing upstream.');
    }
    if (
      draft.scriptSceneRef.scriptSceneId !== upstream.scene.scene.scriptSceneId ||
      draft.scriptSceneRef.version !== upstream.scene.scene.version
    ) {
      conflict('Shot Plan must lock the released Script Scene version.');
    }
    assertSubset(
      draft.anchors.scriptBeatIds,
      upstream.scene.scene.scriptBeatIds,
      'Unknown Script Beat anchor.',
    );
    assertSubset(
      draft.anchors.scriptActionBlockIds,
      upstream.scene.scene.actionBlockIds,
      'Unknown Action Block anchor.',
    );
    assertSubset(
      draft.anchors.scriptDialogueLineIds,
      upstream.scene.scene.dialogueLineIds,
      'Unknown Dialogue Line anchor.',
    );
    assertSubset(
      draft.mustCommunicatePropositionIds,
      upstream.scene.scene.propositionIds,
      'Unknown Proposition anchor.',
    );
    const coverageIds =
      upstream.scene.coveragePlan?.coverageUnits.map((item) => item.coverageUnitId) ?? [];
    assertSubset(draft.anchors.coverageUnitIds, coverageIds, 'Unknown Coverage Unit anchor.');
    const protectedCoverageUnits =
      upstream.scene.coveragePlan?.coverageUnits.filter((unit) =>
        draft.anchors.coverageUnitIds.includes(unit.coverageUnitId),
      ) ?? [];
    for (const unit of protectedCoverageUnits) {
      const supports =
        unit.coveredScriptBeatIds.some((id) => draft.anchors.scriptBeatIds.includes(id)) ||
        unit.coveredActionBlockIds.some((id) => draft.anchors.scriptActionBlockIds.includes(id)) ||
        unit.coveredDialogueLineIds.some((id) => draft.anchors.scriptDialogueLineIds.includes(id));
      if (!supports)
        throw new ProductionShotError(
          'VALIDATION_ERROR',
          'A Shot must reference actual screenplay evidence for each claimed Coverage Unit.',
        );
    }
    assertSubset(
      draft.sound.dialogueLineIds,
      draft.anchors.scriptDialogueLineIds,
      'Spoken dialogue must be anchored to this Shot.',
    );
    if (draft.sound.silenceRequired && draft.sound.dialogueLineIds.length > 0)
      throw new ProductionShotError(
        'VALIDATION_ERROR',
        'A silent Shot cannot also assign spoken dialogue.',
      );
    const spatialIds =
      upstream.scene.stagingPlan?.spatialAnchors.map((item) => item.spatialAnchorId) ?? [];
    assertSubset(draft.spatialAnchorIds, spatialIds, 'Unknown Staging spatial anchor.');
    const stagingEntityIds =
      upstream.scene.stagingPlan?.participants.map((item) => item.storyEntityId) ?? [];
    const sceneSubjectIds =
      upstream.scene.stagingPlan === null
        ? []
        : collectSceneShotSubjectEntityIds(upstream.scene.stagingPlan);
    assertSubset(
      draft.subjectBindings.map((item) => item.storyEntityId),
      sceneSubjectIds,
      'Shot subject is not a staged participant or spatial-anchor entity in the current Staging Plan.',
    );
    for (const target of [draft.camera.focusTarget, ...draft.attentionTargets]) {
      const allowed =
        target.targetKind === 'story_entity'
          ? sceneSubjectIds
          : target.targetKind === 'spatial_anchor'
            ? spatialIds
            : upstream.scene.scene.propositionIds;
      assertSubset(
        [target.targetId],
        allowed,
        'Shot attention target is outside the current Scene.',
      );
    }
    for (const eyeline of draft.eyelines) {
      assertSubset(
        [eyeline.fromStoryEntityId],
        stagingEntityIds,
        'Eyeline source is not a staged participant.',
      );
      if (eyeline.targetStoryEntityId !== null) {
        assertSubset(
          [eyeline.targetStoryEntityId],
          sceneSubjectIds,
          'Eyeline target is not a staged participant or spatial-anchor entity.',
        );
      }
      if (eyeline.targetSpatialAnchorId !== null) {
        assertSubset(
          [eyeline.targetSpatialAnchorId],
          spatialIds,
          'Eyeline target is not a staged spatial anchor.',
        );
      }
    }
    const catalog = this.options.directingKnowledge.getCatalog(
      draft.upstream.cinematicVocabularyReleaseId,
    );
    const concepts = new Set(catalog.vocabularyRelease.concepts.map((item) => item.conceptId));
    const usedConcepts = [
      draft.camera.scaleConceptId,
      ...(draft.camera.angleConceptId === null ? [] : [draft.camera.angleConceptId]),
      ...draft.camera.compositionConceptIds,
      ...draft.camera.movementConceptIds,
    ];
    if (usedConcepts.some((conceptId) => !concepts.has(conceptId))) {
      throw new ProductionShotError(
        'VALIDATION_ERROR',
        'Shot Plan references an unknown Cinematic Concept.',
      );
    }
    const looks = new Map(
      upstream.visualBible.looks.map((look) => [look.visualLookVersionId, look]),
    );
    const bindings = new Map(
      upstream.visualBible.lookBindings.map((binding) => [binding.lookBindingVersionId, binding]),
    );
    for (const subject of draft.subjectBindings) {
      const look = looks.get(subject.visualLookVersionId);
      const binding =
        subject.lookBindingVersionId === null ? null : bindings.get(subject.lookBindingVersionId);
      if (
        look?.storyEntityId !== subject.storyEntityId ||
        (subject.lookBindingVersionId !== null &&
          (binding == null ||
            binding.storyEntityId !== subject.storyEntityId ||
            binding.visualLookVersionId !== subject.visualLookVersionId ||
            binding.sceneRef.scriptSceneId !== draft.scriptSceneRef.scriptSceneId))
      ) {
        throw new ProductionShotError(
          'VALIDATION_ERROR',
          'Shot subject does not match the released Visual Bible.',
        );
      }
    }
    const output = upstream.delivery.deliverySpecification;
    if (
      draft.timing.frameRate.numerator !== output.frameRate.numerator ||
      draft.timing.frameRate.denominator !== output.frameRate.denominator
    ) {
      throw new ProductionShotError(
        'VALIDATION_ERROR',
        'Shot timing must use the Delivery frame rate.',
      );
    }
    if (
      draft.capabilityRequirement.widthPixels > output.widthPixels ||
      draft.capabilityRequirement.heightPixels > output.heightPixels
    ) {
      throw new ProductionShotError(
        'VALIDATION_ERROR',
        'Shot capability exceeds Delivery dimensions.',
      );
    }
    if (
      upstream.delivery.deliveryClassification.privacy === 'local-only' &&
      draft.capabilityRequirement.privacy !== 'local_only'
    ) {
      throw new ProductionShotError(
        'VALIDATION_ERROR',
        'Local-only Delivery forbids cloud capability.',
      );
    }
    const locked = new Set(draft.lockSet.lockedDimensions);
    const forbidden = new Set(draft.variationPolicy.forbiddenDimensions);
    const neverChange = new Set(draft.fallbackPolicy.neverChangeDimensions);
    const referencedLookIds = new Set(
      draft.subjectBindings.flatMap((subject) => [
        subject.visualLookVersionId,
        ...(subject.lookBindingVersionId === null ? [] : [subject.lookBindingVersionId]),
      ]),
    );
    if (
      !locked.has('story') ||
      draft.variationPolicy.allowedDimensions.some((item) => locked.has(item)) ||
      [...locked].some((item) => !forbidden.has(item) || !neverChange.has(item)) ||
      draft.lockSet.lockedReferenceIds.some((item) => !referencedLookIds.has(item))
    ) {
      throw new ProductionShotError(
        'VALIDATION_ERROR',
        'Shot locks must be closed across Variation, Fallback and released Look references.',
      );
    }
    if (draft.continuityIntents.some((item) => item.transition === 'unknown')) {
      throw new ProductionShotError(
        'VALIDATION_ERROR',
        'Unknown continuity cannot pass a ready Shot contract.',
      );
    }
  }

  #validateSequence(
    draft: ShotSequenceDraft,
    plans: readonly ShotPlanVersion[],
    upstream: ResolvedShotUpstream,
  ): void {
    if (plans.length !== draft.items.length) {
      throw new ProductionShotError('INTERNAL_ERROR', 'Sequence Plan resolution is incomplete.');
    }
    if (
      draft.scriptSceneRef.scriptSceneId !== upstream.scene.scene.scriptSceneId ||
      draft.scriptSceneRef.version !== upstream.scene.scene.version
    ) {
      conflict('Shot Sequence must lock the released Script Scene version.');
    }
    for (const [index, plan] of plans.entries()) {
      const item = required(draft.items[index], 'Sequence Item was not resolved.');
      if (
        plan.shotPlanVersionId !== item.shotPlanVersionId ||
        plan.scriptSceneRef.scriptSceneId !== draft.scriptSceneRef.scriptSceneId ||
        plan.reviewState !== 'approved' ||
        plan.validationReport.readiness !== 'ready' ||
        !sameProductionUpstream(plan.upstream, upstream.snapshot, plan.scriptSceneRef.scriptSceneId)
      ) {
        throw new ProductionShotError(
          'VALIDATION_ERROR',
          'Sequence requires approved, ready, current Shot Plans.',
        );
      }
      if (
        item.targetDurationFrames < plan.timing.minimumDurationFrames ||
        item.targetDurationFrames > plan.timing.maximumDurationFrames
      ) {
        throw new ProductionShotError(
          'VALIDATION_ERROR',
          'Sequence duration is outside the Shot contract range.',
        );
      }
    }
    const covered = new Set(plans.flatMap((plan) => plan.anchors.coverageUnitIds));
    const requiredCoverageIds =
      upstream.scene.coveragePlan?.coverageUnits
        .filter((unit) => unit.required)
        .map((unit) => unit.coverageUnitId) ?? [];
    if (requiredCoverageIds.some((coverageUnitId) => !covered.has(coverageUnitId))) {
      throw new ProductionShotError(
        'VALIDATION_ERROR',
        'Shot Sequence does not cover every required Coverage Unit.',
      );
    }
    this.#assertCoverageElements(plans, upstream);
  }

  #assertCoverageElements(plans: readonly ShotPlanVersion[], upstream: ResolvedShotUpstream): void {
    assertShotScreenplayCoverage(
      plans,
      upstream.scene.coveragePlan?.coverageUnits.map((unit) => ({
        coverageUnitId: unit.coverageUnitId,
        required: unit.required,
        scriptBeatIds: unit.coveredScriptBeatIds,
        actionBlockIds: unit.coveredActionBlockIds,
        dialogueLineIds: unit.coveredDialogueLineIds,
      })) ?? [],
    );
  }

  #plansForDraft(
    repository: SqliteShotContractsRepository,
    draft: ShotSequenceDraft,
    staged: readonly ShotPlanVersion[] = [],
  ): readonly ShotPlanVersion[] {
    const stagedById = new Map(staged.map((plan) => [plan.shotPlanVersionId, plan]));
    return draft.items.map((item) => {
      const plan =
        stagedById.get(item.shotPlanVersionId) ?? repository.getPlanVersion(item.shotPlanVersionId);
      const current = stagedById.has(item.shotPlanVersionId)
        ? plan
        : repository.getCurrentPlan(plan.shotId);
      if (current?.shotPlanVersionId !== plan.shotPlanVersionId) {
        conflict('Sequence cannot reference a superseded Shot Plan.');
      }
      return plan;
    });
  }

  #assertCurrentSequence(
    repository: SqliteShotContractsRepository,
    sequence: ShotSequenceVersion,
  ): void {
    if (
      repository.getCurrentSequence(sequence.scriptSceneRef.scriptSceneId)
        ?.shotSequenceVersionId !== sequence.shotSequenceVersionId
    ) {
      conflict('Shot Sequence changed concurrently.');
    }
  }

  async #open(projectId: string): Promise<SqliteShotContractsRepository> {
    return SqliteShotContractsRepository.open(
      await this.options.projectScopes.resolveProjectScope(projectId),
    );
  }

  #versionIds() {
    return {
      changeSetId: this.options.idGenerator.generate(),
      impactAssessmentId: this.options.idGenerator.generate(),
      versionId: this.options.idGenerator.generate(),
    };
  }

  #sequenceIds(itemCount: number): SequenceBuildIds {
    return {
      ...this.#versionIds(),
      sequenceItemIds: Array.from({ length: itemCount }, () => this.options.idGenerator.generate()),
    };
  }

  #persistenceIds(target: ShotPlanVersion | ShotSequenceVersion): ShotPersistenceIds {
    return {
      auditId: this.options.idGenerator.generate(),
      eventId: this.options.idGenerator.generate(),
      impactItemIds: target.impactAssessment.items.map(() => this.options.idGenerator.generate()),
      targetVersionId:
        'shotPlanVersionId' in target ? target.shotPlanVersionId : target.shotSequenceVersionId,
    };
  }

  #once<T extends ShotCommandResult>(
    operation: ShotOperation,
    input: ShotIntent,
    action: () => Promise<T>,
  ): Promise<T> {
    const fingerprint = shotIntentFingerprint(operation, input);
    const key = `${input.projectId}:${operation}:${input.idempotencyKey}`;
    const running = this.#inFlight.get(key);
    if (running !== undefined) {
      if (running.fingerprint !== fingerprint) {
        return Promise.reject(
          new ProductionShotError(
            'CONFLICT',
            'Idempotency key was used for another Shot contract intent.',
          ),
        );
      }
      return running.task as Promise<T>;
    }
    const task = action().finally(() => this.#inFlight.delete(key));
    this.#inFlight.set(key, { fingerprint, task });
    return task;
  }
}

function newItemDraft(plan: ShotPlanVersion): ShotSequenceDraft['items'][number] {
  return {
    existingSequenceItemId: null,
    shotPlanVersionId: plan.shotPlanVersionId,
    targetDurationFrames: plan.timing.targetDurationFrames,
    transitionIn: plan.editorial.transitionIn,
    transitionOut: plan.editorial.transitionOut,
  };
}

function existingItemDraft(
  item: ShotSequenceVersion['items'][number],
): ShotSequenceDraft['items'][number] {
  return {
    existingSequenceItemId: item.sequenceItemId,
    shotPlanVersionId: item.shotPlanVersionId,
    targetDurationFrames: item.targetDurationFrames,
    transitionIn: item.transitionIn,
    transitionOut: item.transitionOut,
  };
}

function assertSubset(
  actual: readonly string[],
  allowed: readonly string[],
  message: string,
): void {
  const allowedSet = new Set(allowed);
  if (actual.some((item) => !allowedSet.has(item))) {
    throw new ProductionShotError('VALIDATION_ERROR', message);
  }
}

function assertSameSet(
  actual: readonly string[],
  expected: readonly string[],
  message: string,
): void {
  if (
    actual.length !== expected.length ||
    new Set([...actual, ...expected]).size !== expected.length
  ) {
    throw new ProductionShotError('VALIDATION_ERROR', message);
  }
}

function conflict(message: string): never {
  throw new ProductionShotError('CONFLICT', message);
}

function required<T>(value: T | undefined, message: string): T {
  if (value === undefined) throw new ProductionShotError('NOT_FOUND', message);
  return value;
}

function requirePlan(result: ShotCommandResult): ShotPlanVersion {
  if ('shotPlanVersionId' in result) return result;
  throw new ProductionShotError('INTERNAL_ERROR', 'Shot Plan receipt is invalid.');
}

function requireSequence(result: ShotCommandResult): ShotSequenceVersion {
  if ('shotSequenceVersionId' in result) return result;
  throw new ProductionShotError('INTERNAL_ERROR', 'Shot Sequence receipt is invalid.');
}

function requireStructure(result: ShotCommandResult): ShotStructureMutationResult {
  if ('createdPlans' in result) return result;
  throw new ProductionShotError('INTERNAL_ERROR', 'Shot structure receipt is invalid.');
}
