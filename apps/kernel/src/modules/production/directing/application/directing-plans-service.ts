import type {
  CoveragePlanVersion,
  DirectingProfileVersion,
  DirectingKnowledgeCatalog,
  DirectingSceneWorkspace,
  DirectingSceneOption,
  DirectingUpstreamSnapshot,
  DirectingWorkspace,
  ProductionCreateCoveragePlanRequest,
  ProductionCreateDirectingProfileRequest,
  ProductionCreateSceneDramaticAnalysisRequest,
  ProductionCreateStagingPlanRequest,
  ProductionGetDirectingWorkspaceRequest,
  SceneDirectingAgentCandidate,
  SceneDirectingAgentAdoptionResult,
  SceneDramaticAnalysisVersion,
  ScriptRelease,
  StagingPlanVersion,
  StructuredScriptVersion,
} from '@narrativeos/contracts';
import {
  sameProductionUpstream,
  sameCreativeDesign,
  sameCreativeScene,
  FOUNDATION_DIRECTING_RULE_PACK_V2_RELEASE_ID,
  coveragePlanVersionSchema,
  directingProfileVersionSchema,
  directingWorkspaceSchema,
  sceneDramaticAnalysisVersionSchema,
  stagingPlanVersionSchema,
} from '@narrativeos/contracts';
import type { Logger } from '@narrativeos/diagnostics';

import {
  buildCoveragePlanVersion,
  buildDirectingProfileVersion,
  buildSceneDramaticAnalysisVersion,
  buildStagingPlanVersion,
  directingPlanIntentFingerprint,
  ProductionDirectingError,
} from '../domain/directing-plans';
import {
  SqliteDirectingPlansRepository,
  type DirectingPlanOperation,
  type DirectingPlanVersion,
} from '../infrastructure/sqlite-directing-plans-repository';
import type {
  Clock,
  DeliveryBriefReader,
  DirectingKnowledgeBindingReader,
  DirectingKnowledgeCatalogReader,
  IdGenerator,
  ProjectScopeResolver,
  ScriptReleaseReader,
  StructuredScriptReader,
  VisualBibleReader,
  WorldStateReader,
} from './ports';

import type {
  CreativeProductionReader,
  ProductionScript,
  ProductionVisuals,
  ProductionWorld,
} from '../../source/production-context';

interface ResolvedUpstream {
  readonly script: ProductionScript;
  readonly scriptRelease: ScriptRelease | null;
  readonly world?: ProductionWorld;
  readonly snapshot: DirectingUpstreamSnapshot;
  readonly visualBible: ProductionVisuals;
}

export interface SceneDirectingAgentContextSource {
  readonly catalog: DirectingKnowledgeCatalog;
  readonly currentProfile: DirectingProfileVersion | null;
  readonly scene: DirectingSceneWorkspace;
  readonly script: ProductionScript;
  readonly upstream: DirectingUpstreamSnapshot;
  readonly visualBible: ProductionVisuals;
  readonly world: ProductionWorld;
}

type DirectingPlanIntent =
  | ProductionCreateCoveragePlanRequest['payload']
  | ProductionCreateDirectingProfileRequest['payload']
  | ProductionCreateSceneDramaticAnalysisRequest['payload']
  | ProductionCreateStagingPlanRequest['payload'];

export class DirectingPlansService {
  readonly #inFlight = new Map<
    string,
    { readonly fingerprint: string; readonly task: Promise<DirectingPlanVersion> }
  >();

  public constructor(
    private readonly options: {
      readonly creativeSource?: CreativeProductionReader | undefined;
      readonly clock: Clock;
      readonly deliveryBriefs: DeliveryBriefReader;
      readonly directingBindings: DirectingKnowledgeBindingReader;
      readonly directingKnowledge: DirectingKnowledgeCatalogReader;
      readonly idGenerator: IdGenerator;
      readonly logger: Logger;
      readonly projectScopes: ProjectScopeResolver;
      readonly scriptReleases: ScriptReleaseReader;
      readonly structuredScripts: StructuredScriptReader;
      readonly visualBibles: VisualBibleReader;
      readonly worldState: WorldStateReader;
    },
  ) {}

  public createProfile(
    input: ProductionCreateDirectingProfileRequest['payload'],
  ): Promise<DirectingProfileVersion> {
    return this.#once('createDirectingProfile', input, async () => {
      const repository = await this.#open(input.projectId);
      const fingerprint = directingPlanIntentFingerprint('createDirectingProfile', input);
      try {
        const replay = repository.replay(
          'createDirectingProfile',
          input.idempotencyKey,
          fingerprint,
        );
        if (replay !== undefined) return requireProfile(replay);
        const upstream = await this.#resolveUpstream(input.projectId);
        if (!sameUpstream(input.upstream, upstream.snapshot)) {
          throw new ProductionDirectingError(
            'CONFLICT',
            'Directing Profile must lock the current exact upstream releases.',
          );
        }
        this.#validateConcepts(input.draft.allowedTechniqueConceptIds);
        this.#validateConcepts(input.draft.forbiddenTechniqueConceptIds);
        await this.#requireEntities(input.projectId, upstream, input.draft.pointOfViewCharacterIds);
        const result = buildDirectingProfileVersion({
          createdAt: this.options.clock.now(),
          current: repository.getCurrentProfile(),
          draft: input.draft,
          ids: this.#buildIds(),
          projectId: input.projectId,
          reason: input.reason,
          upstream: upstream.snapshot,
        });
        return requireProfile(
          repository.save(
            'createDirectingProfile',
            input.idempotencyKey,
            result,
            fingerprint,
            this.#persistenceIds(result),
          ),
        );
      } finally {
        await repository.close();
      }
    });
  }

  public createAnalysis(
    input: ProductionCreateSceneDramaticAnalysisRequest['payload'],
  ): Promise<SceneDramaticAnalysisVersion> {
    return this.#once('createSceneDramaticAnalysis', input, async () => {
      const repository = await this.#open(input.projectId);
      const fingerprint = directingPlanIntentFingerprint('createSceneDramaticAnalysis', input);
      try {
        const replay = repository.replay(
          'createSceneDramaticAnalysis',
          input.idempotencyKey,
          fingerprint,
        );
        if (replay !== undefined) return requireAnalysis(replay);
        const upstream = await this.#resolveUpstream(input.projectId);
        const profile = repository.getCurrentProfile();
        if (
          profile === null ||
          profile.directingProfileVersionId !== input.draft.directingProfileVersionId ||
          !sameProfileUpstream(profile.upstream, upstream.snapshot)
        ) {
          throw new ProductionDirectingError(
            'CONFLICT',
            'Current fresh Directing Profile is required.',
          );
        }
        const scene = sceneOption(
          upstream.script,
          input.draft.sceneRef.scriptSceneId,
          upstream.snapshot,
        );
        if (scene.version !== input.draft.sceneRef.version) {
          throw new ProductionDirectingError(
            'CONFLICT',
            'Scene Dramatic Analysis must lock the released Scene version.',
          );
        }
        validateAnalysisAnchors(input.draft, scene);
        await this.#requireEntities(input.projectId, upstream, input.draft.pointOfViewCharacterIds);
        const result = buildSceneDramaticAnalysisVersion({
          createdAt: this.options.clock.now(),
          current: repository.getCurrentAnalysis(scene.scriptSceneId),
          draft: input.draft,
          ids: this.#buildIds(),
          projectId: input.projectId,
          reason: input.reason,
          scriptReleaseId: upstream.snapshot.scriptReleaseId,
          creativeSource: upstream.snapshot.creativeSource,
        });
        return requireAnalysis(
          repository.save(
            'createSceneDramaticAnalysis',
            input.idempotencyKey,
            result,
            fingerprint,
            this.#persistenceIds(result),
          ),
        );
      } finally {
        await repository.close();
      }
    });
  }

  public createStaging(
    input: ProductionCreateStagingPlanRequest['payload'],
  ): Promise<StagingPlanVersion> {
    return this.#once('createStagingPlan', input, async () => {
      const repository = await this.#open(input.projectId);
      const fingerprint = directingPlanIntentFingerprint('createStagingPlan', input);
      try {
        const replay = repository.replay('createStagingPlan', input.idempotencyKey, fingerprint);
        if (replay !== undefined) return requireStaging(replay);
        const upstream = await this.#resolveUpstream(input.projectId);
        const analysis = requireAnalysis(
          repository.getVersion(input.draft.sceneDramaticAnalysisVersionId),
        );
        const currentAnalysis = repository.getCurrentAnalysis(analysis.sceneRef.scriptSceneId);
        if (
          currentAnalysis?.sceneDramaticAnalysisVersionId !==
            analysis.sceneDramaticAnalysisVersionId ||
          analysis.scriptReleaseId !== upstream.snapshot.scriptReleaseId ||
          (upstream.snapshot.creativeSource !== undefined &&
            !sameCreativeScene(
              analysis.creativeSource,
              upstream.snapshot.creativeSource,
              analysis.sceneRef.scriptSceneId,
            )) ||
          input.visualBibleReleaseId !== upstream.snapshot.visualBibleReleaseId
        ) {
          throw new ProductionDirectingError(
            'CONFLICT',
            'Staging Plan requires current Analysis and Visual Bible releases.',
          );
        }
        const scene = sceneOption(upstream.script, analysis.sceneRef.scriptSceneId);
        validateStagingAnchors(input.draft, scene);
        const entityIds = [
          ...input.draft.participants.map((item) => item.storyEntityId),
          ...input.draft.movements.flatMap((item) => [
            item.storyEntityId,
            ...(item.interactionEntityId === null ? [] : [item.interactionEntityId]),
          ]),
        ];
        await this.#requireEntities(input.projectId, upstream, entityIds);
        const releasedLooks = new Set(upstream.visualBible.looks.map((look) => look.storyEntityId));
        if (entityIds.some((entityId) => !releasedLooks.has(entityId))) {
          throw new ProductionDirectingError(
            'VALIDATION_ERROR',
            'Staging subject must have a Look in the released Visual Bible.',
          );
        }
        const result = buildStagingPlanVersion({
          createdAt: this.options.clock.now(),
          current: repository.getCurrentStaging(scene.scriptSceneId),
          draft: input.draft,
          ids: this.#buildIds(),
          projectId: input.projectId,
          reason: input.reason,
          scriptReleaseId: upstream.snapshot.scriptReleaseId,
          creativeSource: upstream.snapshot.creativeSource,
          scriptSceneId: scene.scriptSceneId,
          visualBibleReleaseId: upstream.snapshot.visualBibleReleaseId,
        });
        return requireStaging(
          repository.save(
            'createStagingPlan',
            input.idempotencyKey,
            result,
            fingerprint,
            this.#persistenceIds(result),
          ),
        );
      } finally {
        await repository.close();
      }
    });
  }

  public createCoverage(
    input: ProductionCreateCoveragePlanRequest['payload'],
  ): Promise<CoveragePlanVersion> {
    return this.#once('createCoveragePlan', input, async () => {
      const repository = await this.#open(input.projectId);
      const fingerprint = directingPlanIntentFingerprint('createCoveragePlan', input);
      try {
        const replay = repository.replay('createCoveragePlan', input.idempotencyKey, fingerprint);
        if (replay !== undefined) return requireCoverage(replay);
        const upstream = await this.#resolveUpstream(input.projectId);
        const analysis = requireAnalysis(
          repository.getVersion(input.draft.sceneDramaticAnalysisVersionId),
        );
        const staging = requireStaging(repository.getVersion(input.draft.stagingPlanVersionId));
        const currentAnalysis = repository.getCurrentAnalysis(analysis.sceneRef.scriptSceneId);
        const currentStaging = repository.getCurrentStaging(analysis.sceneRef.scriptSceneId);
        if (
          currentAnalysis?.sceneDramaticAnalysisVersionId !==
            analysis.sceneDramaticAnalysisVersionId ||
          currentStaging?.stagingPlanVersionId !== staging.stagingPlanVersionId ||
          staging.sceneDramaticAnalysisVersionId !== analysis.sceneDramaticAnalysisVersionId ||
          analysis.scriptReleaseId !== upstream.snapshot.scriptReleaseId ||
          (upstream.snapshot.creativeSource !== undefined &&
            !sameCreativeScene(
              analysis.creativeSource,
              upstream.snapshot.creativeSource,
              analysis.sceneRef.scriptSceneId,
            ))
        ) {
          throw new ProductionDirectingError(
            'CONFLICT',
            'Coverage Plan requires current matching Analysis and Staging versions.',
          );
        }
        const scene = sceneOption(upstream.script, analysis.sceneRef.scriptSceneId);
        validateCoverage(input.draft, analysis, staging, scene);
        const result = buildCoveragePlanVersion({
          createdAt: this.options.clock.now(),
          current: repository.getCurrentCoverage(scene.scriptSceneId),
          draft: input.draft,
          ids: this.#buildIds(),
          projectId: input.projectId,
          reason: input.reason,
          scriptReleaseId: upstream.snapshot.scriptReleaseId,
          creativeSource: upstream.snapshot.creativeSource,
          scriptSceneId: scene.scriptSceneId,
        });
        return requireCoverage(
          repository.save(
            'createCoveragePlan',
            input.idempotencyKey,
            result,
            fingerprint,
            this.#persistenceIds(result),
          ),
        );
      } finally {
        await repository.close();
      }
    });
  }

  public async getWorkspace(
    input: ProductionGetDirectingWorkspaceRequest['payload'],
  ): Promise<DirectingWorkspace> {
    const repository = await this.#open(input.projectId);
    try {
      const upstream = await this.#tryResolveUpstream(input.projectId);
      const currentProfile = repository.getCurrentProfile();
      const assessedAt = this.options.clock.now();
      const scenes =
        upstream === null
          ? []
          : upstream.script.scenes
              .filter(
                (scene) =>
                  input.scriptSceneId === null || scene.scriptSceneId === input.scriptSceneId,
              )
              .sort((left, right) => left.order - right.order)
              .map((scene) => {
                const option = sceneOption(upstream.script, scene.scriptSceneId, upstream.snapshot);
                const analysis = repository.getCurrentAnalysis(scene.scriptSceneId);
                const staging = repository.getCurrentStaging(scene.scriptSceneId);
                const coverage = repository.getCurrentCoverage(scene.scriptSceneId);
                return {
                  coveragePlan: coverage,
                  dramaticAnalysis: analysis,
                  freshness: sceneFreshness({
                    analysis,
                    assessedAt,
                    coverage,
                    profile: currentProfile,
                    staging,
                    upstream: upstream.snapshot,
                  }),
                  scene: option,
                  stagingPlan: staging,
                };
              });
      const profileFreshness = profileAssessment(
        currentProfile,
        upstream?.snapshot ?? null,
        assessedAt,
      );
      const hasStaleScene = scenes.some((scene) => scene.freshness.freshness === 'stale');
      const state =
        upstream === null
          ? 'blocked'
          : currentProfile === null
            ? 'empty'
            : profileFreshness.freshness === 'stale' || hasStaleScene
              ? 'stale'
              : 'ready';
      return directingWorkspaceSchema.parse({
        coveragePlanVersions: repository.list('coverage_plan', input.scriptSceneId),
        currentProfile,
        dramaticAnalysisVersions: repository.list('scene_dramatic_analysis', input.scriptSceneId),
        freshness: profileFreshness,
        profileVersions: repository.list('directing_profile', null),
        projectId: input.projectId,
        scenes,
        stagingPlanVersions: repository.list('staging_plan', input.scriptSceneId),
        state,
        upstream: upstream?.snapshot ?? null,
      });
    } finally {
      await repository.close();
    }
  }

  public async adoptSceneDirectingCandidate(input: {
    readonly candidate: SceneDirectingAgentCandidate;
    readonly idempotencyKey: string;
    readonly projectId: string;
  }): Promise<Omit<SceneDirectingAgentAdoptionResult, 'workspace'>> {
    const { candidate } = input;
    const repository = await this.#open(input.projectId);
    try {
      const replay = repository.replaySceneDirectingAdoption(
        candidate.candidateId,
        input.idempotencyKey,
      );
      if (replay !== undefined) return replay;
      const upstream = await this.#resolveUpstream(input.projectId);
      const scene = sceneOption(
        upstream.script,
        candidate.sceneRef.scriptSceneId,
        upstream.snapshot,
      );
      if (
        candidate.status !== 'pending' ||
        scene.version !== candidate.sceneRef.version ||
        !sameProductionUpstream(
          candidate.upstream,
          upstream.snapshot,
          candidate.sceneRef.scriptSceneId,
        )
      ) {
        throw new ProductionDirectingError(
          'CONFLICT',
          'Scene directing candidate no longer matches the released scene inputs.',
        );
      }
      const currentProfile = repository.getCurrentProfile();
      const currentAnalysis = repository.getCurrentAnalysis(scene.scriptSceneId);
      const currentStaging = repository.getCurrentStaging(scene.scriptSceneId);
      const currentCoverage = repository.getCurrentCoverage(scene.scriptSceneId);
      if (
        (currentProfile?.directingProfileVersionId ?? null) !==
          candidate.baseDirectingProfileVersionId ||
        (currentAnalysis?.sceneDramaticAnalysisVersionId ?? null) !==
          candidate.baseSceneDramaticAnalysisVersionId ||
        (currentStaging?.stagingPlanVersionId ?? null) !== candidate.baseStagingPlanVersionId ||
        (currentCoverage?.coveragePlanVersionId ?? null) !== candidate.baseCoveragePlanVersionId
      ) {
        const concurrentReplay = repository.replaySceneDirectingAdoption(
          candidate.candidateId,
          input.idempotencyKey,
        );
        if (concurrentReplay !== undefined) return concurrentReplay;
        throw new ProductionDirectingError(
          'CONFLICT',
          'Scene directing candidate is stale because the directing baseline changed.',
        );
      }
      const createdAt = this.options.clock.now();
      const reason = `采用导演候选：${candidate.content.summary}`.slice(0, 500);
      const profileContent = candidate.content.profile;
      if (profileContent === null && currentProfile === null) {
        throw new ProductionDirectingError(
          'DEPENDENCY_ERROR',
          'The first scene directing candidate must establish a Directing Profile.',
        );
      }
      let profile = currentProfile;
      if (profileContent !== null) {
        this.#validateConcepts(profileContent.allowedTechniqueConceptIds);
        this.#validateConcepts(profileContent.forbiddenTechniqueConceptIds);
        await this.#requireEntities(
          input.projectId,
          upstream,
          profileContent.pointOfViewCharacterIds,
        );
        profile = buildDirectingProfileVersion({
          createdAt,
          current: currentProfile,
          draft: {
            ...profileContent,
            directingProfileId:
              currentProfile?.directingProfileId ?? this.options.idGenerator.generate(),
            expectedCurrentVersionId: currentProfile?.directingProfileVersionId ?? null,
          },
          ids: this.#buildIds(),
          projectId: input.projectId,
          reason,
          upstream: upstream.snapshot,
        });
      }
      if (profile === null) {
        throw new ProductionDirectingError('INTERNAL_ERROR', 'Directing Profile was not resolved.');
      }
      validateAnalysisAnchors(candidate.content.analysis, scene);
      await this.#requireEntities(
        input.projectId,
        upstream,
        candidate.content.analysis.pointOfViewCharacterIds,
      );
      const analysis = buildSceneDramaticAnalysisVersion({
        createdAt,
        current: currentAnalysis,
        draft: {
          ...candidate.content.analysis,
          directingProfileVersionId: profile.directingProfileVersionId,
          expectedCurrentVersionId: currentAnalysis?.sceneDramaticAnalysisVersionId ?? null,
          sceneDramaticAnalysisId:
            currentAnalysis?.sceneDramaticAnalysisId ?? this.options.idGenerator.generate(),
          sceneRef: candidate.sceneRef,
        },
        ids: this.#buildIds(),
        projectId: input.projectId,
        reason,
        scriptReleaseId: upstream.snapshot.scriptReleaseId,
        creativeSource: upstream.snapshot.creativeSource,
      });
      validateStagingAnchors(candidate.content.staging, scene);
      const stagingEntityIds = [
        ...candidate.content.staging.participants.map((item) => item.storyEntityId),
        ...candidate.content.staging.movements.flatMap((item) => [
          item.storyEntityId,
          ...(item.interactionEntityId === null ? [] : [item.interactionEntityId]),
        ]),
      ];
      await this.#requireEntities(input.projectId, upstream, stagingEntityIds);
      const releasedLooks = new Set(upstream.visualBible.looks.map((look) => look.storyEntityId));
      if (stagingEntityIds.some((entityId) => !releasedLooks.has(entityId))) {
        throw new ProductionDirectingError(
          'VALIDATION_ERROR',
          'Staging subject must have a Look in the released Visual Bible.',
        );
      }
      const staging = buildStagingPlanVersion({
        createdAt,
        current: currentStaging,
        draft: {
          ...candidate.content.staging,
          expectedCurrentVersionId: currentStaging?.stagingPlanVersionId ?? null,
          sceneDramaticAnalysisVersionId: analysis.sceneDramaticAnalysisVersionId,
          stagingPlanId: currentStaging?.stagingPlanId ?? this.options.idGenerator.generate(),
        },
        ids: this.#buildIds(),
        projectId: input.projectId,
        reason,
        scriptReleaseId: upstream.snapshot.scriptReleaseId,
        creativeSource: upstream.snapshot.creativeSource,
        scriptSceneId: scene.scriptSceneId,
        visualBibleReleaseId: upstream.snapshot.visualBibleReleaseId,
      });
      const coverageDraft = {
        ...candidate.content.coverage,
        coveragePlanId: currentCoverage?.coveragePlanId ?? this.options.idGenerator.generate(),
        expectedCurrentVersionId: currentCoverage?.coveragePlanVersionId ?? null,
        sceneDramaticAnalysisVersionId: analysis.sceneDramaticAnalysisVersionId,
        stagingPlanVersionId: staging.stagingPlanVersionId,
      };
      validateCoverage(coverageDraft, analysis, staging, scene);
      const coverage = buildCoveragePlanVersion({
        createdAt,
        current: currentCoverage,
        draft: coverageDraft,
        ids: this.#buildIds(),
        projectId: input.projectId,
        reason,
        scriptReleaseId: upstream.snapshot.scriptReleaseId,
        creativeSource: upstream.snapshot.creativeSource,
        scriptSceneId: scene.scriptSceneId,
      });
      const versions = { analysis, coverage, profile, staging };
      return repository.adoptSceneDirectingCandidate({
        candidateId: candidate.candidateId,
        completedAt: createdAt,
        idempotencyKey: input.idempotencyKey,
        ids: {
          adoptionId: this.options.idGenerator.generate(),
          auditId: this.options.idGenerator.generate(),
          eventId: this.options.idGenerator.generate(),
          planEntries: [
            this.#adoptionPersistenceIds(profile),
            this.#adoptionPersistenceIds(analysis),
            this.#adoptionPersistenceIds(staging),
            this.#adoptionPersistenceIds(coverage),
          ],
        },
        persistProfile: profileContent !== null,
        versions,
      });
    } finally {
      await repository.close();
    }
  }

  public async getSceneDirectingAgentContext(
    projectId: string,
    scriptSceneId: string,
  ): Promise<SceneDirectingAgentContextSource> {
    const upstream = await this.#resolveUpstream(projectId);
    const repository = await this.#open(projectId);
    try {
      const scene = sceneOption(upstream.script, scriptSceneId, upstream.snapshot);
      const world = await this.#readWorld(projectId, upstream, []);
      const assessedAt = this.options.clock.now();
      const profile = repository.getCurrentProfile();
      const analysis = repository.getCurrentAnalysis(scriptSceneId);
      const staging = repository.getCurrentStaging(scriptSceneId);
      const coverage = repository.getCurrentCoverage(scriptSceneId);
      return {
        catalog: this.options.directingKnowledge.getCatalog(),
        currentProfile: profile,
        scene: {
          coveragePlan: coverage,
          dramaticAnalysis: analysis,
          freshness: sceneFreshness({
            analysis,
            assessedAt,
            coverage,
            profile,
            staging,
            upstream: upstream.snapshot,
          }),
          scene,
          stagingPlan: staging,
        },
        script: upstream.script,
        upstream: upstream.snapshot,
        visualBible: upstream.visualBible,
        world,
      };
    } finally {
      await repository.close();
    }
  }

  async #resolveUpstream(projectId: string): Promise<ResolvedUpstream> {
    const resolved = await this.#tryResolveUpstream(projectId);
    if (resolved === null) {
      throw new ProductionDirectingError(
        'DEPENDENCY_ERROR',
        'Current Script, Visual Bible, Delivery and Directing Knowledge releases are required.',
      );
    }
    return resolved;
  }

  async #tryResolveUpstream(projectId: string): Promise<ResolvedUpstream | null> {
    const creative = await this.options.creativeSource?.read(projectId);
    if (creative != null) {
      const catalog = this.options.directingKnowledge.getCatalog();
      const bindings = await this.options.directingBindings.get({
        projectId,
        bindingVersionId: null,
      });
      const binding = bindings.items.find(
        (item) => item.bindingVersionId === bindings.currentBindingVersionId,
      );
      const packId =
        binding?.directingRulePackReleaseId ??
        catalog.rulePackReleases.find(
          (pack) => pack.releaseId === FOUNDATION_DIRECTING_RULE_PACK_V2_RELEASE_ID,
        )?.releaseId ??
        catalog.rulePackReleases[0]?.releaseId;
      if (
        packId === undefined ||
        !catalog.rulePackReleases.some((pack) => pack.releaseId === packId) ||
        (binding !== undefined &&
          binding.cinematicVocabularyReleaseId !== catalog.vocabularyRelease.vocabularyReleaseId)
      ) {
        throw new ProductionDirectingError('DEPENDENCY_ERROR', '当前导演知识版本不可用。');
      }
      return {
        script: creative.script,
        scriptRelease: null,
        visualBible: creative.visuals,
        world: creative.world,
        snapshot: {
          cinematicVocabularyReleaseId: catalog.vocabularyRelease.vocabularyReleaseId,
          directingRulePackReleaseId: packId,
          directingKnowledgeBindingVersionId: binding?.bindingVersionId ?? null,
          deliveryBriefReleaseId: null,
          scriptReleaseId: null,
          visualBibleReleaseId: null,
          creativeSource: creative.source,
        },
      };
    }
    try {
      const [scripts, visualWorkspace, bindings] = await Promise.all([
        this.options.scriptReleases.get({ projectId, scriptReleaseId: null }),
        this.options.visualBibles.get({
          projectId,
          visualBibleReleaseId: null,
          visualBibleVersionId: null,
        }),
        this.options.directingBindings.get({ bindingVersionId: null, projectId }),
      ]);
      const scriptRelease = scripts.items.find(
        (item) => item.scriptReleaseId === scripts.currentReleaseId,
      );
      const visualRelease = visualWorkspace.releases.find(
        (item) => item.visualBibleReleaseId === visualWorkspace.currentReleaseId,
      );
      const visualBible = visualWorkspace.versions.find(
        (item) => item.visualBibleVersionId === visualRelease?.visualBibleVersionId,
      );
      const binding = bindings.items.find(
        (item) => item.bindingVersionId === bindings.currentBindingVersionId,
      );
      if (
        scriptRelease === undefined ||
        scriptRelease.lifecycle !== 'released' ||
        visualRelease === undefined ||
        visualRelease.lifecycle !== 'released' ||
        visualBible === undefined ||
        binding === undefined ||
        visualRelease.scriptReleaseId !== scriptRelease.scriptReleaseId ||
        visualRelease.deliveryBriefReleaseId !== scriptRelease.deliveryBriefReleaseId
      ) {
        return null;
      }
      const [delivery, script] = await Promise.all([
        this.options.deliveryBriefs.get({
          deliveryBriefReleaseId: scriptRelease.deliveryBriefReleaseId,
          projectId,
        }),
        this.#releasedScript(projectId, scriptRelease),
      ]);
      const deliveryRelease = delivery.items[0];
      const catalog = this.options.directingKnowledge.getCatalog();
      if (
        deliveryRelease === undefined ||
        delivery.currentReleaseId !== deliveryRelease.deliveryBriefReleaseId ||
        deliveryRelease.lifecycle !== 'released' ||
        binding.cinematicVocabularyReleaseId !== catalog.vocabularyRelease.vocabularyReleaseId ||
        !catalog.rulePackReleases.some(
          (release) => release.releaseId === binding.directingRulePackReleaseId,
        )
      ) {
        return null;
      }
      return {
        script,
        scriptRelease,
        snapshot: {
          cinematicVocabularyReleaseId: binding.cinematicVocabularyReleaseId,
          deliveryBriefReleaseId: deliveryRelease.deliveryBriefReleaseId,
          directingKnowledgeBindingVersionId: binding.bindingVersionId,
          directingRulePackReleaseId: binding.directingRulePackReleaseId,
          scriptReleaseId: scriptRelease.scriptReleaseId,
          visualBibleReleaseId: visualRelease.visualBibleReleaseId,
        },
        visualBible,
      };
    } catch {
      return null;
    }
  }

  async #releasedScript(
    projectId: string,
    release: ScriptRelease,
  ): Promise<StructuredScriptVersion> {
    const scripts = await this.options.structuredScripts.get({
      narrativeRealizationId: null,
      projectId,
      structuredScriptVersionId: release.structuredScriptVersionId,
    });
    const script = scripts.items[0];
    if (script === undefined) {
      throw new ProductionDirectingError('DEPENDENCY_ERROR', 'Released Script was not found.');
    }
    return script;
  }

  async #requireEntities(
    projectId: string,
    upstream: ResolvedUpstream,
    entityIds: readonly string[],
  ): Promise<void> {
    const uniqueIds = [...new Set(entityIds)];
    if (uniqueIds.length === 0) return;
    const world = await this.#readWorld(projectId, upstream, uniqueIds);
    const found = new Set(world.entities.map((entity) => entity.storyEntityId));
    if (uniqueIds.some((entityId) => !found.has(entityId))) {
      throw new ProductionDirectingError(
        'VALIDATION_ERROR',
        'Directing plan references an unknown Story Entity.',
      );
    }
  }

  async #readWorld(
    projectId: string,
    upstream: ResolvedUpstream,
    entityIds: readonly string[],
  ): Promise<ProductionWorld> {
    if (upstream.world !== undefined)
      return {
        entities: upstream.world.entities.filter(
          (entity) => entityIds.length === 0 || entityIds.includes(entity.storyEntityId),
        ),
      };
    const release = upstream.scriptRelease;
    if (release === null)
      throw new ProductionDirectingError('DEPENDENCY_ERROR', '正式人物来源缺失。');
    return this.options.worldState.getWorldState({
      branchId: release.branchId,
      canonScopeId: release.canonScopeId,
      entityIds,
      projectId,
      realityFrameId: release.realityFrameId,
      reviewScope: 'accepted',
      storyBaselineId: release.storyBaselineId,
      worldOrdinal: 2_147_483_647,
    });
  }

  #validateConcepts(conceptIds: readonly string[]): void {
    const known = new Set(
      this.options.directingKnowledge
        .getCatalog()
        .vocabularyRelease.concepts.map((concept) => concept.conceptId),
    );
    if (conceptIds.some((conceptId) => !known.has(conceptId))) {
      throw new ProductionDirectingError(
        'VALIDATION_ERROR',
        'Directing Profile references an unknown Cinematic Concept.',
      );
    }
  }

  async #open(projectId: string): Promise<SqliteDirectingPlansRepository> {
    const scope = await this.options.projectScopes.resolveProjectScope(projectId);
    return SqliteDirectingPlansRepository.open(scope);
  }

  #buildIds() {
    return {
      changeSetId: this.options.idGenerator.generate(),
      impactAssessmentId: this.options.idGenerator.generate(),
      versionId: this.options.idGenerator.generate(),
    };
  }

  #persistenceIds(version: DirectingPlanVersion) {
    return {
      auditId: this.options.idGenerator.generate(),
      eventId: this.options.idGenerator.generate(),
      impactItemIds: version.impactAssessment.items.map(() => this.options.idGenerator.generate()),
    };
  }

  #adoptionPersistenceIds(version: DirectingPlanVersion) {
    return {
      ...this.#persistenceIds(version),
      idempotencyKey: this.options.idGenerator.generate(),
    };
  }

  #once<T extends DirectingPlanVersion>(
    operation: DirectingPlanOperation,
    input: DirectingPlanIntent,
    action: () => Promise<T>,
  ): Promise<T> {
    const fingerprint = directingPlanIntentFingerprint(operation, input);
    const key = `${input.projectId}:${operation}:${input.idempotencyKey}`;
    const running = this.#inFlight.get(key);
    if (running !== undefined) {
      if (running.fingerprint !== fingerprint) {
        return Promise.reject(
          new ProductionDirectingError(
            'CONFLICT',
            'Idempotency key was used for another directing plan intent.',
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

function sceneOption(
  script: ProductionScript,
  scriptSceneId: string,
  upstream?: DirectingUpstreamSnapshot,
): DirectingSceneOption {
  const scene = script.scenes.find((item) => item.scriptSceneId === scriptSceneId);
  if (scene === undefined) {
    throw new ProductionDirectingError('NOT_FOUND', 'Released Script Scene was not found.');
  }
  const beats = script.scriptBeats.filter((beat) => beat.scriptSceneId === scriptSceneId);
  const beatIds = new Set(beats.map((beat) => beat.scriptBeatId));
  const actionBlocks = script.actionBlocks.filter((block) => beatIds.has(block.scriptBeatId));
  const dialogueLines = script.dialogueLines.filter((line) => beatIds.has(line.scriptBeatId));
  return {
    actionBlockIds: actionBlocks.map((item) => item.scriptActionBlockId).sort(),
    dialogueLineIds: dialogueLines.map((item) => item.dialogueLineId).sort(),
    heading: scene.heading,
    summary: scene.summary,
    order: scene.order,
    propositionIds: [
      ...new Set(dialogueLines.flatMap((item) => item.communicatedPropositionIds)),
    ].sort(),
    scriptBeatIds: beats.map((item) => item.scriptBeatId).sort(),
    scriptSceneId,
    storyEntityIds: [
      ...new Set([
        ...(scene.storyEntityIds ?? []),
        ...dialogueLines.map((item) => item.speakerCharacterId),
      ]),
    ].sort(),
    ...sceneLocator(upstream, scriptSceneId),
    version: scene.version,
  };
}

function validateAnalysisAnchors(
  draft: Pick<
    ProductionCreateSceneDramaticAnalysisRequest['payload']['draft'],
    | 'audienceInformation'
    | 'beatAnalyses'
    | 'prohibitedEarlyDisclosurePropositionIds'
    | 'requiredDialogueLineIds'
  >,
  scene: DirectingSceneOption,
): void {
  assertSameSet(
    draft.beatAnalyses.map((item) => item.scriptBeatId),
    scene.scriptBeatIds,
    'Dramatic Analysis must cover every released Script Beat exactly once.',
  );
  assertSubset(
    draft.requiredDialogueLineIds,
    scene.dialogueLineIds,
    'Dramatic Analysis references a Dialogue Line outside its Scene.',
  );
  assertSubset(
    [
      ...draft.prohibitedEarlyDisclosurePropositionIds,
      ...draft.audienceInformation.map((item) => item.propositionId),
    ],
    scene.propositionIds,
    'Dramatic Analysis references a Proposition not communicated in its Scene.',
  );
}

function validateStagingAnchors(
  draft: Pick<ProductionCreateStagingPlanRequest['payload']['draft'], 'movements'>,
  scene: DirectingSceneOption,
): void {
  assertSubset(
    draft.movements.map((item) => item.scriptBeatId),
    scene.scriptBeatIds,
    'Staging Movement references a Beat outside its Scene.',
  );
  assertSubset(
    draft.movements.flatMap((item) =>
      item.scriptActionBlockId === null ? [] : [item.scriptActionBlockId],
    ),
    scene.actionBlockIds,
    'Staging Movement references an Action Block outside its Scene.',
  );
}

function validateCoverage(
  draft: ProductionCreateCoveragePlanRequest['payload']['draft'],
  analysis: SceneDramaticAnalysisVersion,
  staging: StagingPlanVersion,
  scene: DirectingSceneOption,
): void {
  const requiredUnits = draft.coverageUnits.filter((unit) => unit.required);
  const coveredBeats = requiredUnits.flatMap((unit) => unit.coveredScriptBeatIds);
  const coveredDialogue = requiredUnits.flatMap((unit) => unit.coveredDialogueLineIds);
  const coveredActions = requiredUnits.flatMap((unit) => unit.coveredActionBlockIds);
  assertSubset(
    draft.coverageUnits.flatMap((item) => item.coveredScriptBeatIds),
    scene.scriptBeatIds,
    'Coverage references a Beat outside its Scene.',
  );
  assertSubset(
    draft.coverageUnits.flatMap((item) => item.coveredDialogueLineIds),
    scene.dialogueLineIds,
    'Coverage references a Dialogue Line outside its Scene.',
  );
  assertSubset(
    draft.coverageUnits.flatMap((item) => item.coveredActionBlockIds),
    scene.actionBlockIds,
    'Coverage references an Action Block outside its Scene.',
  );
  assertSubset(
    analysis.beatAnalyses.map((item) => item.scriptBeatId),
    coveredBeats,
    'Required Coverage must protect every analyzed Beat.',
  );
  assertSubset(
    analysis.requiredDialogueLineIds,
    coveredDialogue,
    'Required Coverage must protect every required Dialogue Line.',
  );
  assertSubset(
    staging.movements.flatMap((item) =>
      item.scriptActionBlockId === null ? [] : [item.scriptActionBlockId],
    ),
    coveredActions,
    'Required Coverage must protect every staged Action Block.',
  );
}

function profileAssessment(
  profile: DirectingProfileVersion | null,
  upstream: DirectingUpstreamSnapshot | null,
  assessedAt: string,
) {
  if (upstream === null) {
    return { assessedAt, freshness: 'blocked' as const, reasons: ['导演计划上游未就绪。'] };
  }
  if (profile === null) {
    return { assessedAt, freshness: 'unknown' as const, reasons: ['尚未创建导演档案。'] };
  }
  if (!sameProfileUpstream(profile.upstream, upstream)) {
    return { assessedAt, freshness: 'stale' as const, reasons: ['导演档案锁定的上游已变化。'] };
  }
  return { assessedAt, freshness: 'fresh' as const, reasons: [] };
}

function sceneFreshness(input: {
  readonly analysis: SceneDramaticAnalysisVersion | null;
  readonly assessedAt: string;
  readonly coverage: CoveragePlanVersion | null;
  readonly profile: DirectingProfileVersion | null;
  readonly staging: StagingPlanVersion | null;
  readonly upstream: DirectingUpstreamSnapshot;
}) {
  if (input.profile === null || !sameProfileUpstream(input.profile.upstream, input.upstream)) {
    return {
      assessedAt: input.assessedAt,
      freshness: 'stale' as const,
      reasons: ['需要先建立当前上游对应的导演档案。'],
    };
  }
  if (input.analysis === null) {
    return {
      assessedAt: input.assessedAt,
      freshness: 'unknown' as const,
      reasons: ['尚未完成戏剧分析。'],
    };
  }
  const reasons: string[] = [];
  if (
    input.analysis.directingProfileVersionId !== input.profile.directingProfileVersionId ||
    input.analysis.scriptReleaseId !== input.upstream.scriptReleaseId ||
    (input.upstream.creativeSource !== undefined &&
      !sameCreativeScene(
        input.analysis.creativeSource,
        input.upstream.creativeSource,
        input.analysis.sceneRef.scriptSceneId,
      ))
  )
    reasons.push('戏剧分析的 Profile 或 Script Release 已过期。');
  if (
    input.staging !== null &&
    (input.staging.sceneDramaticAnalysisVersionId !==
      input.analysis.sceneDramaticAnalysisVersionId ||
      input.staging.visualBibleReleaseId !== input.upstream.visualBibleReleaseId ||
      (input.upstream.creativeSource !== undefined &&
        !sameCreativeScene(
          input.staging.creativeSource,
          input.upstream.creativeSource,
          input.analysis.sceneRef.scriptSceneId,
        )))
  )
    reasons.push('场面调度的 Analysis 或 Visual Bible 已过期。');
  if (
    input.coverage !== null &&
    (input.staging === null ||
      input.coverage.sceneDramaticAnalysisVersionId !==
        input.analysis.sceneDramaticAnalysisVersionId ||
      input.coverage.stagingPlanVersionId !== input.staging.stagingPlanVersionId)
  )
    reasons.push('覆盖计划的 Analysis 或 Staging 已过期。');
  return {
    assessedAt: input.assessedAt,
    freshness: reasons.length === 0 ? ('fresh' as const) : ('stale' as const),
    reasons,
  };
}

function sameUpstream(left: DirectingUpstreamSnapshot, right: DirectingUpstreamSnapshot): boolean {
  return sameProductionUpstream(left, right);
}

function sameProfileUpstream(
  left: DirectingUpstreamSnapshot,
  right: DirectingUpstreamSnapshot,
): boolean {
  if (left.creativeSource === undefined && right.creativeSource === undefined)
    return sameUpstream(left, right);
  return (
    sameCreativeDesign(left.creativeSource, right.creativeSource) &&
    left.cinematicVocabularyReleaseId === right.cinematicVocabularyReleaseId &&
    left.directingRulePackReleaseId === right.directingRulePackReleaseId &&
    left.directingKnowledgeBindingVersionId === right.directingKnowledgeBindingVersionId
  );
}

function sceneLocator(upstream: DirectingUpstreamSnapshot | undefined, scriptSceneId: string) {
  const source = upstream?.creativeSource?.scenes.find(
    (scene) => scene.scriptSceneId === scriptSceneId,
  );
  return source === undefined
    ? {}
    : {
        episodeNumber: source.episodeNumber,
        episodeTitle: source.episodeTitle,
        sceneNumber: source.sceneNumber,
        sceneKey: source.sceneKey,
      };
}

function assertSubset(
  values: readonly string[],
  allowed: readonly string[],
  message: string,
): void {
  const allowedSet = new Set(allowed);
  if (values.some((value) => !allowedSet.has(value))) {
    throw new ProductionDirectingError('VALIDATION_ERROR', message);
  }
}

function assertSameSet(left: readonly string[], right: readonly string[], message: string): void {
  if (
    left.length !== right.length ||
    [...left].sort().some((value, index) => value !== [...right].sort()[index])
  ) {
    throw new ProductionDirectingError('VALIDATION_ERROR', message);
  }
}

function requireProfile(version: DirectingPlanVersion): DirectingProfileVersion {
  if (version.changeSet.planKind !== 'directing_profile') wrongKind();
  return directingProfileVersionSchema.parse(version);
}
function requireAnalysis(version: DirectingPlanVersion): SceneDramaticAnalysisVersion {
  if (version.changeSet.planKind !== 'scene_dramatic_analysis') wrongKind();
  return sceneDramaticAnalysisVersionSchema.parse(version);
}
function requireStaging(version: DirectingPlanVersion): StagingPlanVersion {
  if (version.changeSet.planKind !== 'staging_plan') wrongKind();
  return stagingPlanVersionSchema.parse(version);
}
function requireCoverage(version: DirectingPlanVersion): CoveragePlanVersion {
  if (version.changeSet.planKind !== 'coverage_plan') wrongKind();
  return coveragePlanVersionSchema.parse(version);
}
function wrongKind(): never {
  throw new ProductionDirectingError('VALIDATION_ERROR', 'Directing plan version kind is invalid.');
}
