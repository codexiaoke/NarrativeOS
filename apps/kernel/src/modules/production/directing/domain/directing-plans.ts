import { createHash } from 'node:crypto';

import {
  sameCreativeDesign,
  sameProductionUpstream,
  compatibleCinematicVocabulary,
  additiveVocabularyBindingUpgrade,
  type DirectingUpstreamSnapshot,
  coveragePlanDraftSchema,
  coveragePlanVersionSchema,
  directingProfileDraftSchema,
  directingProfileVersionSchema,
  sceneDramaticAnalysisDraftSchema,
  sceneDramaticAnalysisVersionSchema,
  stagingPlanDraftSchema,
  stagingPlanVersionSchema,
  type CoveragePlanDraft,
  type CoveragePlanVersion,
  type ProductionCreativeSource,
  type DirectingProfileDraft,
  type DirectingProfileVersion,
  type ProductionCreateCoveragePlanRequest,
  type ProductionCreateDirectingProfileRequest,
  type ProductionCreateSceneDramaticAnalysisRequest,
  type ProductionCreateStagingPlanRequest,
  type SceneDramaticAnalysisDraft,
  type SceneDramaticAnalysisVersion,
  type StagingPlanDraft,
  type StagingPlanVersion,
} from '@narrativeos/contracts';

export type ProductionDirectingErrorCode =
  'CONFLICT' | 'DEPENDENCY_ERROR' | 'INTERNAL_ERROR' | 'NOT_FOUND' | 'VALIDATION_ERROR';

export class ProductionDirectingError extends Error {
  public constructor(
    public readonly code: ProductionDirectingErrorCode,
    message: string,
    public readonly retryable = false,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'ProductionDirectingError';
  }
}

export interface DirectingPlanBuildIds {
  readonly changeSetId: string;
  readonly impactAssessmentId: string;
  readonly versionId: string;
}

export function directingPlanIntentFingerprint(
  operation:
    | 'createCoveragePlan'
    | 'createDirectingProfile'
    | 'createSceneDramaticAnalysis'
    | 'createStagingPlan',
  payload:
    | ProductionCreateCoveragePlanRequest['payload']
    | ProductionCreateDirectingProfileRequest['payload']
    | ProductionCreateSceneDramaticAnalysisRequest['payload']
    | ProductionCreateStagingPlanRequest['payload'],
): string {
  return hash({ operation, payload: normalizeStrings(payload) });
}

export function buildDirectingProfileVersion(input: {
  readonly createdAt: string;
  readonly current: DirectingProfileVersion | null;
  readonly draft: DirectingProfileDraft;
  readonly ids: DirectingPlanBuildIds;
  readonly projectId: string;
  readonly reason: string;
  readonly upstream: DirectingProfileVersion['upstream'];
}): DirectingProfileVersion {
  const draft = directingProfileDraftSchema.parse(normalizeStrings(input.draft));
  assertExpected(input.current?.directingProfileVersionId ?? null, draft.expectedCurrentVersionId);
  if (input.current !== null && input.current.directingProfileId !== draft.directingProfileId) {
    conflict('Directing Profile stable identity cannot be replaced.');
  }
  const content = {
    allowedTechniqueConceptIds: [...draft.allowedTechniqueConceptIds].sort(),
    audienceRelationship: draft.audienceRelationship,
    continuityStrategy: draft.continuityStrategy,
    forbiddenTechniqueConceptIds: [...draft.forbiddenTechniqueConceptIds].sort(),
    narrativePov: draft.narrativePov,
    performancePrinciples: draft.performancePrinciples,
    pointOfViewCharacterIds: [...draft.pointOfViewCharacterIds].sort(),
    rhythmStrategy: draft.rhythmStrategy,
    soundPrinciples: draft.soundPrinciples,
    upstream: input.upstream,
    visualPrinciples: draft.visualPrinciples,
  };
  const changedFields = changes(profileComparable(input.current), content);
  assertChanged(input.current, changedFields);
  const common = commonVersion({
    changedFields,
    createdAt: input.createdAt,
    currentVersionId: input.current?.directingProfileVersionId ?? null,
    ids: input.ids,
    planId: draft.directingProfileId,
    planKind: 'directing_profile',
    projectId: input.projectId,
    reason: input.reason,
  });
  return directingProfileVersionSchema.parse({
    ...content,
    ...common,
    contentHash: hash(content),
    dependencies: [
      dependency('cinematic_vocabulary_release', input.upstream.cinematicVocabularyReleaseId),
      ...(input.upstream.creativeSource === undefined
        ? [
            dependency('delivery_brief_release', input.upstream.deliveryBriefReleaseId),
            dependency('script_release', input.upstream.scriptReleaseId),
            dependency('visual_bible_release', input.upstream.visualBibleReleaseId),
            dependency(
              'directing_knowledge_binding',
              input.upstream.directingKnowledgeBindingVersionId,
            ),
          ]
        : [dependency('creative_source', input.upstream.creativeSource.fingerprint)]),
      dependency('directing_rule_pack_release', input.upstream.directingRulePackReleaseId),
    ],
    directingProfileId: draft.directingProfileId,
    directingProfileVersionId: input.ids.versionId,
    version: (input.current?.version ?? 0) + 1,
  });
}

export function buildSceneDramaticAnalysisVersion(input: {
  readonly reuseUnchanged?: boolean;
  readonly createdAt: string;
  readonly current: SceneDramaticAnalysisVersion | null;
  readonly draft: SceneDramaticAnalysisDraft;
  readonly ids: DirectingPlanBuildIds;
  readonly projectId: string;
  readonly reason: string;
  readonly scriptReleaseId: string | null;
  readonly creativeSource?: ProductionCreativeSource | undefined;
}): SceneDramaticAnalysisVersion {
  const draft = sceneDramaticAnalysisDraftSchema.parse(normalizeStrings(input.draft));
  assertExpected(
    input.current?.sceneDramaticAnalysisVersionId ?? null,
    draft.expectedCurrentVersionId,
  );
  if (
    input.current !== null &&
    (input.current.sceneDramaticAnalysisId !== draft.sceneDramaticAnalysisId ||
      input.current.sceneRef.scriptSceneId !== draft.sceneRef.scriptSceneId)
  ) {
    conflict('Scene Dramatic Analysis stable identity cannot be replaced.');
  }
  const content = {
    audienceInformation: [...draft.audienceInformation].sort((left, right) =>
      left.propositionId.localeCompare(right.propositionId),
    ),
    beatAnalyses: [...draft.beatAnalyses].sort((left, right) =>
      left.scriptBeatId.localeCompare(right.scriptBeatId),
    ),
    conflict: draft.conflict,
    directingProfileVersionId: draft.directingProfileVersionId,
    exitState: draft.exitState,
    mustPreserve: draft.mustPreserve,
    objective: draft.objective,
    pointOfViewCharacterIds: [...draft.pointOfViewCharacterIds].sort(),
    prohibitedEarlyDisclosurePropositionIds: [
      ...draft.prohibitedEarlyDisclosurePropositionIds,
    ].sort(),
    requiredDialogueLineIds: [...draft.requiredDialogueLineIds].sort(),
    sceneRef: draft.sceneRef,
    scriptReleaseId: input.scriptReleaseId,
    ...(input.creativeSource === undefined ? {} : { creativeSource: input.creativeSource }),
    valueShift: draft.valueShift,
  };
  const changedFields = changes(analysisComparable(input.current), content);
  if (input.reuseUnchanged && input.current !== null && changedFields.length === 0)
    return input.current;
  assertChanged(input.current, changedFields);
  const common = commonVersion({
    changedFields,
    createdAt: input.createdAt,
    currentVersionId: input.current?.sceneDramaticAnalysisVersionId ?? null,
    ids: input.ids,
    planId: draft.sceneDramaticAnalysisId,
    planKind: 'scene_dramatic_analysis',
    projectId: input.projectId,
    reason: input.reason,
  });
  return sceneDramaticAnalysisVersionSchema.parse({
    ...content,
    ...common,
    contentHash: hash(content),
    dependencies: [
      dependency(
        input.creativeSource === undefined ? 'script_release' : 'creative_source',
        input.creativeSource?.fingerprint ?? input.scriptReleaseId,
      ),
      dependency('directing_profile_version', draft.directingProfileVersionId),
    ],
    sceneDramaticAnalysisId: draft.sceneDramaticAnalysisId,
    sceneDramaticAnalysisVersionId: input.ids.versionId,
    version: (input.current?.version ?? 0) + 1,
  });
}

export function buildStagingPlanVersion(input: {
  readonly createdAt: string;
  readonly current: StagingPlanVersion | null;
  readonly draft: StagingPlanDraft;
  readonly ids: DirectingPlanBuildIds;
  readonly projectId: string;
  readonly reason: string;
  readonly scriptSceneId: string;
  readonly scriptReleaseId: string | null;
  readonly creativeSource?: ProductionCreativeSource | undefined;
  readonly visualBibleReleaseId: string | null;
}): StagingPlanVersion {
  const draft = stagingPlanDraftSchema.parse(normalizeStrings(input.draft));
  assertExpected(input.current?.stagingPlanVersionId ?? null, draft.expectedCurrentVersionId);
  if (input.current !== null && input.current.stagingPlanId !== draft.stagingPlanId) {
    conflict('Staging Plan stable identity cannot be replaced.');
  }
  const content = {
    movements: [...draft.movements].sort((left, right) => left.order - right.order),
    participants: [...draft.participants].sort((left, right) =>
      left.storyEntityId.localeCompare(right.storyEntityId),
    ),
    sceneDramaticAnalysisVersionId: draft.sceneDramaticAnalysisVersionId,
    scriptSceneId: input.scriptSceneId,
    spatialAnchors: [...draft.spatialAnchors].sort((left, right) =>
      left.spatialAnchorId.localeCompare(right.spatialAnchorId),
    ),
    spatialAxis: draft.spatialAxis,
    visualBibleReleaseId: input.visualBibleReleaseId,
    ...(input.creativeSource === undefined ? {} : { creativeSource: input.creativeSource }),
  };
  const changedFields = changes(stagingComparable(input.current), content);
  assertChanged(input.current, changedFields);
  const common = commonVersion({
    changedFields,
    createdAt: input.createdAt,
    currentVersionId: input.current?.stagingPlanVersionId ?? null,
    ids: input.ids,
    planId: draft.stagingPlanId,
    planKind: 'staging_plan',
    projectId: input.projectId,
    reason: input.reason,
  });
  return stagingPlanVersionSchema.parse({
    ...content,
    ...common,
    contentHash: hash(content),
    dependencies: [
      dependency(
        input.creativeSource === undefined ? 'script_release' : 'creative_source',
        input.creativeSource?.fingerprint ?? input.scriptReleaseId,
      ),
      ...(input.creativeSource === undefined
        ? [dependency('visual_bible_release', input.visualBibleReleaseId)]
        : []),
      dependency('scene_dramatic_analysis_version', draft.sceneDramaticAnalysisVersionId),
    ],
    stagingPlanId: draft.stagingPlanId,
    stagingPlanVersionId: input.ids.versionId,
    scriptSceneId: input.scriptSceneId,
    version: (input.current?.version ?? 0) + 1,
  });
}

export function buildCoveragePlanVersion(input: {
  readonly createdAt: string;
  readonly current: CoveragePlanVersion | null;
  readonly draft: CoveragePlanDraft;
  readonly ids: DirectingPlanBuildIds;
  readonly projectId: string;
  readonly reason: string;
  readonly scriptSceneId: string;
  readonly scriptReleaseId: string | null;
  readonly creativeSource?: ProductionCreativeSource | undefined;
}): CoveragePlanVersion {
  const draft = coveragePlanDraftSchema.parse(normalizeStrings(input.draft));
  assertExpected(input.current?.coveragePlanVersionId ?? null, draft.expectedCurrentVersionId);
  if (input.current !== null && input.current.coveragePlanId !== draft.coveragePlanId) {
    conflict('Coverage Plan stable identity cannot be replaced.');
  }
  const content = {
    coverageUnits: [...draft.coverageUnits].sort((left, right) =>
      left.coverageUnitId.localeCompare(right.coverageUnitId),
    ),
    editorialRiskNotes: draft.editorialRiskNotes,
    sceneDramaticAnalysisVersionId: draft.sceneDramaticAnalysisVersionId,
    scriptSceneId: input.scriptSceneId,
    stagingPlanVersionId: draft.stagingPlanVersionId,
  };
  const changedFields = changes(coverageComparable(input.current), content);
  assertChanged(input.current, changedFields);
  const common = commonVersion({
    changedFields,
    createdAt: input.createdAt,
    currentVersionId: input.current?.coveragePlanVersionId ?? null,
    ids: input.ids,
    planId: draft.coveragePlanId,
    planKind: 'coverage_plan',
    projectId: input.projectId,
    reason: input.reason,
  });
  return coveragePlanVersionSchema.parse({
    ...content,
    ...common,
    contentHash: hash(content),
    coveragePlanId: draft.coveragePlanId,
    coveragePlanVersionId: input.ids.versionId,
    dependencies: [
      dependency(
        input.creativeSource === undefined ? 'script_release' : 'creative_source',
        input.creativeSource?.fingerprint ?? input.scriptReleaseId,
      ),
      dependency('scene_dramatic_analysis_version', draft.sceneDramaticAnalysisVersionId),
      dependency('staging_plan_version', draft.stagingPlanVersionId),
    ],
    scriptSceneId: input.scriptSceneId,
    version: (input.current?.version ?? 0) + 1,
  });
}

export function hash(value: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(canonicalize(value)))
    .digest('hex');
}

function commonVersion(input: {
  readonly changedFields: readonly string[];
  readonly createdAt: string;
  readonly currentVersionId: string | null;
  readonly ids: DirectingPlanBuildIds;
  readonly planId: string;
  readonly planKind:
    'coverage_plan' | 'directing_profile' | 'scene_dramatic_analysis' | 'staging_plan';
  readonly projectId: string;
  readonly reason: string;
}) {
  const reason = input.reason.trim();
  if (reason.length === 0 || reason.length > 500) invalid('Directing plan reason is invalid.');
  const impactItems = impact(input.planKind, input.currentVersionId !== null);
  return {
    changeSet: {
      changedFieldIds: [...input.changedFields].sort(),
      createdAt: input.createdAt,
      directingPlanChangeSetId: input.ids.changeSetId,
      fromVersionId: input.currentVersionId,
      planId: input.planId,
      planKind: input.planKind,
      reason,
      toVersionId: input.ids.versionId,
    },
    createdAt: input.createdAt,
    createdBy: 'user' as const,
    impactAssessment: {
      createdAt: input.createdAt,
      directingPlanChangeSetId: input.ids.changeSetId,
      impactAssessmentId: input.ids.impactAssessmentId,
      items: impactItems,
      ruleVersion: 'nos.directing-plan.impact:v1' as const,
    },
    parentVersionId: input.currentVersionId,
    projectId: input.projectId,
    reason,
  };
}

function impact(
  kind: 'coverage_plan' | 'directing_profile' | 'scene_dramatic_analysis' | 'staging_plan',
  update: boolean,
) {
  const reason = `${kind} ${update ? '变化' : '建立'}后，下游必须按确切版本复核。`;
  const areas =
    kind === 'directing_profile'
      ? (['dramatic-analysis', 'prompts', 'rule-evaluation', 'shot-plans'] as const)
      : kind === 'scene_dramatic_analysis'
        ? (['coverage', 'prompts', 'shot-plans', 'staging'] as const)
        : kind === 'staging_plan'
          ? (['coverage', 'prompts', 'shot-plans'] as const)
          : (['prompts', 'shot-plans'] as const);
  return areas.map((area) => ({
    area,
    reason,
    requiresReview: update,
    severity: update ? ('review' as const) : ('advisory' as const),
  }));
}

function dependency(
  dependencyKind: DirectingProfileVersion['dependencies'][number]['dependencyKind'],
  dependencyId: string | null,
) {
  if (dependencyId === null)
    throw new ProductionDirectingError('DEPENDENCY_ERROR', '导演计划缺少真实来源。');
  return { dependencyId, dependencyKind };
}

function changes(previous: unknown, next: Record<string, unknown>): readonly string[] {
  if (previous === null) return Object.keys(next).sort();
  const prior = previous as Record<string, unknown>;
  return Object.keys(next)
    .filter(
      (key) => JSON.stringify(canonicalize(prior[key])) !== JSON.stringify(canonicalize(next[key])),
    )
    .sort();
}

function assertExpected(actual: string | null, expected: string | null): void {
  if (actual !== expected) conflict('Directing plan changed concurrently.');
}

function assertChanged(current: unknown, changedFields: readonly string[]): void {
  if (current !== null && changedFields.length === 0) conflict('Directing plan has no changes.');
}

function profileComparable(value: DirectingProfileVersion | null): Record<string, unknown> | null {
  if (value === null) return null;
  return {
    allowedTechniqueConceptIds: value.allowedTechniqueConceptIds,
    audienceRelationship: value.audienceRelationship,
    continuityStrategy: value.continuityStrategy,
    forbiddenTechniqueConceptIds: value.forbiddenTechniqueConceptIds,
    narrativePov: value.narrativePov,
    performancePrinciples: value.performancePrinciples,
    pointOfViewCharacterIds: value.pointOfViewCharacterIds,
    rhythmStrategy: value.rhythmStrategy,
    soundPrinciples: value.soundPrinciples,
    upstream: value.upstream,
    visualPrinciples: value.visualPrinciples,
  };
}

function analysisComparable(
  value: SceneDramaticAnalysisVersion | null,
): Record<string, unknown> | null {
  if (value === null) return null;
  return {
    audienceInformation: value.audienceInformation,
    beatAnalyses: value.beatAnalyses,
    conflict: value.conflict,
    directingProfileVersionId: value.directingProfileVersionId,
    exitState: value.exitState,
    mustPreserve: value.mustPreserve,
    objective: value.objective,
    pointOfViewCharacterIds: value.pointOfViewCharacterIds,
    prohibitedEarlyDisclosurePropositionIds: value.prohibitedEarlyDisclosurePropositionIds,
    requiredDialogueLineIds: value.requiredDialogueLineIds,
    sceneRef: value.sceneRef,
    scriptReleaseId: value.scriptReleaseId,
    ...(value.creativeSource === undefined ? {} : { creativeSource: value.creativeSource }),
    valueShift: value.valueShift,
  };
}

function stagingComparable(value: StagingPlanVersion | null): Record<string, unknown> | null {
  if (value === null) return null;
  return {
    movements: value.movements,
    participants: value.participants,
    sceneDramaticAnalysisVersionId: value.sceneDramaticAnalysisVersionId,
    scriptSceneId: value.scriptSceneId,
    spatialAnchors: value.spatialAnchors,
    spatialAxis: value.spatialAxis,
    visualBibleReleaseId: value.visualBibleReleaseId,
    ...(value.creativeSource === undefined ? {} : { creativeSource: value.creativeSource }),
  };
}

function coverageComparable(value: CoveragePlanVersion | null): Record<string, unknown> | null {
  if (value === null) return null;
  return {
    coverageUnits: value.coverageUnits,
    editorialRiskNotes: value.editorialRiskNotes,
    sceneDramaticAnalysisVersionId: value.sceneDramaticAnalysisVersionId,
    scriptSceneId: value.scriptSceneId,
    stagingPlanVersionId: value.stagingPlanVersionId,
  };
}

function normalizeStrings(value: unknown): unknown {
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value)) return value.map(normalizeStrings);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [key, normalizeStrings(entry)]),
  );
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => [key, canonicalize(entry)]),
  );
}

function conflict(message: string): never {
  throw new ProductionDirectingError('CONFLICT', message);
}

function invalid(message: string): never {
  throw new ProductionDirectingError('VALIDATION_ERROR', message);
}

export function sameProfileUpstream(
  left: DirectingUpstreamSnapshot,
  right: DirectingUpstreamSnapshot,
): boolean {
  if (left.creativeSource === undefined && right.creativeSource === undefined)
    return sameProductionUpstream(left, right);
  return (
    sameCreativeDesign(left.creativeSource, right.creativeSource) &&
    compatibleCinematicVocabulary(
      left.cinematicVocabularyReleaseId,
      right.cinematicVocabularyReleaseId,
    ) &&
    left.directingRulePackReleaseId === right.directingRulePackReleaseId &&
    (left.directingKnowledgeBindingVersionId === right.directingKnowledgeBindingVersionId ||
      additiveVocabularyBindingUpgrade(left, right))
  );
}
