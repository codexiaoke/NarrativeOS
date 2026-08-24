import { createHash } from 'node:crypto';

import type {
  DeliveryBriefRelease,
  DialogueFlowSnapshot,
  ScriptRelease,
  ScriptReleaseChangeSet,
  ScriptReleaseImpactAssessment,
  StructuredScriptVersion,
  VersionDependency,
} from '@narrativeos/contracts';

import { NarrativeError } from './narrative';

const COMPATIBILITY_POLICY_VERSION = 'nos.release.compatibility:v1' as const;

export function scriptReleaseManifestHash(value: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(canonicalize(value)))
    .digest('hex');
}

export function scriptReleaseIntentFingerprint(operation: string, payload: unknown): string {
  return scriptReleaseManifestHash({ operation, payload });
}

export function scriptMemberVersionRefs(
  script: StructuredScriptVersion,
): ScriptRelease['memberVersionRefs'] {
  return [
    ...script.scenes.map((item) => ({
      memberId: item.scriptSceneId,
      memberKind: 'scene' as const,
      version: item.version,
    })),
    ...script.scriptBeats.map((item) => ({
      memberId: item.scriptBeatId,
      memberKind: 'beat' as const,
      version: item.version,
    })),
    ...script.actionBlocks.map((item) => ({
      memberId: item.scriptActionBlockId,
      memberKind: 'action' as const,
      version: item.version,
    })),
    ...script.dialogueLines.map((item) => ({
      memberId: item.dialogueLineId,
      memberKind: 'dialogue' as const,
      version: item.version,
    })),
  ].sort((left, right) =>
    `${left.memberKind}:${left.memberId}`.localeCompare(`${right.memberKind}:${right.memberId}`),
  );
}

export function dialogueFlowMemberVersionRefs(
  script: StructuredScriptVersion,
): NonNullable<ScriptRelease['dialogueFlowLock']>['memberVersionRefs'] {
  return [
    ...script.dialogueInteractions.map((item) => ({
      memberId: item.dialogueInteractionId,
      memberKind: 'dialogue_interaction' as const,
      version: item.version,
    })),
    ...script.performanceBeats.map((item) => ({
      memberId: item.scriptPerformanceBeatId,
      memberKind: 'performance_beat' as const,
      version: item.version,
    })),
  ].sort((left, right) =>
    `${left.memberKind}:${left.memberId}`.localeCompare(`${right.memberKind}:${right.memberId}`),
  );
}

export function dialogueFlowLock(
  flow: DialogueFlowSnapshot,
  script: StructuredScriptVersion,
): NonNullable<ScriptRelease['dialogueFlowLock']> {
  return {
    contentHash: flow.contentHash,
    memberVersionRefs: dialogueFlowMemberVersionRefs(script),
    ruleVersion: flow.ruleVersion,
    structuredScriptVersionId: flow.structuredScriptVersionId,
  };
}

export function buildScriptReleaseDependencies(input: {
  readonly createdAt: string;
  readonly dependencyIds: readonly [string, string, string, string, string, string];
  readonly deliveryBrief: DeliveryBriefRelease;
  readonly narrativeClassificationVersionId: string;
  readonly narrativeClassificationVersion: number;
  readonly ontologyReleaseId: string;
  readonly plotPlanVersionId: string;
  readonly plotPlanVersion: number;
  readonly script: StructuredScriptVersion;
}): readonly VersionDependency[] {
  const scriptMemberIds = scriptMemberVersionRefs(input.script).map((item) => item.memberId);
  return [
    dependency(
      input.dependencyIds[0],
      input.createdAt,
      'delivery_brief',
      input.deliveryBrief.deliveryBriefReleaseId,
      input.deliveryBrief.releaseSequence,
      'structural',
      {
        fieldPaths: [
          'deliveryClassification.contentFormTermId',
          'deliveryClassification.language',
          'deliveryClassification.primaryPlatform',
          'deliveryClassification.rights',
          'deliveryClassification.structure',
        ],
        memberIds: [],
        scope: 'fields',
      },
    ),
    dependency(
      input.dependencyIds[1],
      input.createdAt,
      'narrative_classification',
      input.narrativeClassificationVersionId,
      input.narrativeClassificationVersion,
      'semantic',
      { fieldPaths: [], memberIds: [], scope: 'release' },
    ),
    dependency(
      input.dependencyIds[2],
      input.createdAt,
      'ontology_release',
      input.ontologyReleaseId,
      1,
      'semantic',
      { fieldPaths: [], memberIds: [], scope: 'release' },
    ),
    dependency(
      input.dependencyIds[3],
      input.createdAt,
      'story_baseline',
      input.script.storyBaseline.storyBaselineId,
      input.script.storyBaseline.version,
      'semantic',
      { fieldPaths: [], memberIds: [], scope: 'release' },
    ),
    dependency(
      input.dependencyIds[4],
      input.createdAt,
      'plot_plan',
      input.plotPlanVersionId,
      input.plotPlanVersion,
      'structural',
      {
        fieldPaths: [],
        memberIds: [
          ...input.script.scenes.map((item) => item.sceneContractId),
          ...input.script.scriptBeats.map((item) => item.beatContractId),
        ],
        scope: 'members',
      },
    ),
    dependency(
      input.dependencyIds[5],
      input.createdAt,
      'structured_script',
      input.script.structuredScriptVersionId,
      input.script.version,
      'semantic',
      { fieldPaths: [], memberIds: scriptMemberIds, scope: 'members' },
    ),
  ];
}

export function buildScriptReleaseChangeSet(input: {
  readonly createdAt: string;
  readonly fromReleaseId: string | null;
  readonly previousScript: StructuredScriptVersion | null;
  readonly reason: string;
  readonly script: StructuredScriptVersion;
  readonly scriptReleaseChangeSetId: string;
  readonly toReleaseId: string;
}): ScriptReleaseChangeSet {
  const changeItems: ScriptReleaseChangeSet['changeItems'][number][] = [];
  if (input.previousScript === null) {
    changeItems.push({
      changeType: 'added',
      dependencyKinds: ['semantic', 'structural'],
      fieldPaths: [],
      memberId: input.script.narrativeRealizationId,
      memberKind: 'script',
    });
    for (const member of memberRecords(input.script)) {
      changeItems.push({
        changeType: 'added',
        dependencyKinds: memberKinds(member.kind, []),
        fieldPaths: [],
        memberId: member.id,
        memberKind: member.kind,
      });
    }
  } else {
    const scriptFields = changedFields(
      { language: input.previousScript.language, title: input.previousScript.title },
      { language: input.script.language, title: input.script.title },
    );
    if (scriptFields.length > 0) {
      changeItems.push({
        changeType: 'modified',
        dependencyKinds: ['audio', 'semantic'],
        fieldPaths: scriptFields.map((field) => `script.${field}`),
        memberId: input.script.narrativeRealizationId,
        memberKind: 'script',
      });
    }
    const previous = new Map(memberRecords(input.previousScript).map((item) => [key(item), item]));
    const current = new Map(memberRecords(input.script).map((item) => [key(item), item]));
    for (const [memberKey, member] of previous) {
      if (!current.has(memberKey)) {
        changeItems.push({
          changeType: 'removed',
          dependencyKinds: memberKinds(member.kind, []),
          fieldPaths: [],
          memberId: member.id,
          memberKind: member.kind,
        });
      }
    }
    for (const [memberKey, member] of current) {
      const before = previous.get(memberKey);
      if (before === undefined) {
        changeItems.push({
          changeType: 'added',
          dependencyKinds: memberKinds(member.kind, []),
          fieldPaths: [],
          memberId: member.id,
          memberKind: member.kind,
        });
        continue;
      }
      const fields = changedFields(before.value, member.value);
      if (fields.length > 0) {
        changeItems.push({
          changeType: 'modified',
          dependencyKinds: memberKinds(member.kind, fields),
          fieldPaths: fields.map((field) => `${member.kind}.${field}`),
          memberId: member.id,
          memberKind: member.kind,
        });
      }
    }
  }
  changeItems.sort((left, right) =>
    `${left.memberKind}:${left.memberId}`.localeCompare(`${right.memberKind}:${right.memberId}`),
  );
  return {
    actor: 'user',
    changeItems,
    createdAt: input.createdAt,
    fromScriptReleaseId: input.fromReleaseId,
    reason: input.reason,
    scriptReleaseChangeSetId: input.scriptReleaseChangeSetId,
    toScriptReleaseId: input.toReleaseId,
  };
}

export function assessDeliveryBriefImpact(input: {
  readonly assessedAt: string;
  readonly candidate: DeliveryBriefRelease;
  readonly dependencies: readonly VersionDependency[];
  readonly impactAssessmentId: string;
  readonly locked: DeliveryBriefRelease;
  readonly projectId: string;
  readonly scriptReleaseId: string;
}): ScriptReleaseImpactAssessment {
  const dependency = input.dependencies.find(
    (item) => item.upstreamVersionRef.kind === 'delivery_brief',
  );
  if (dependency === undefined) {
    throw new NarrativeError('INTERNAL_ERROR', 'Script Release has no Delivery Brief dependency.');
  }
  const items: ScriptReleaseImpactAssessment['items'][number][] = [];
  if (input.candidate.lifecycle === 'revoked') {
    items.push({
      dependencyKind: 'rights',
      fieldPath: 'lifecycle',
      reason: 'Candidate Delivery Brief is revoked.',
      result: 'blocked',
    });
  } else {
    const before = input.locked.deliveryClassification;
    const after = input.candidate.deliveryClassification;
    impact(
      items,
      'deliveryClassification.contentFormTermId',
      before.contentFormTermId,
      after.contentFormTermId,
      'structural',
      'regeneration_required',
    );
    impact(
      items,
      'deliveryClassification.structure',
      before.structure,
      after.structure,
      'timing',
      'regeneration_required',
    );
    impact(
      items,
      'deliveryClassification.language',
      before.language,
      after.language,
      'audio',
      'regeneration_required',
    );
    impact(
      items,
      'deliveryClassification.primaryPlatform',
      before.primaryPlatform,
      after.primaryPlatform,
      'semantic',
      'review_required',
    );
    impact(
      items,
      'deliveryClassification.rights',
      before.rights,
      after.rights,
      'rights',
      after.rights === 'original' || after.rights === 'authorized' ? 'review_required' : 'blocked',
    );
    const technicalChanged =
      JSON.stringify(canonicalize(input.locked.deliverySpecification)) !==
        JSON.stringify(canonicalize(input.candidate.deliverySpecification)) ||
      JSON.stringify(canonicalize(input.locked.budget)) !==
        JSON.stringify(canonicalize(input.candidate.budget));
    if (technicalChanged) {
      items.push({
        dependencyKind: 'technical',
        fieldPath: 'deliverySpecification',
        reason: 'Technical delivery or budget constraints changed outside Script selectors.',
        result: 'compatible',
      });
    }
  }
  const rank = {
    unaffected: 0,
    compatible: 1,
    review_required: 2,
    regeneration_required: 3,
    blocked: 4,
  } as const;
  const overallResult =
    items.length === 0
      ? input.locked.deliveryBriefReleaseId === input.candidate.deliveryBriefReleaseId
        ? 'unaffected'
        : 'compatible'
      : items.reduce<ScriptReleaseImpactAssessment['overallResult']>(
          (current, item) => (rank[item.result] > rank[current] ? item.result : current),
          'unaffected',
        );
  return {
    assessedAt: input.assessedAt,
    assessedBy: 'user',
    candidateDeliveryBriefReleaseId: input.candidate.deliveryBriefReleaseId,
    evidenceDependencyIds: [dependency.versionDependencyId],
    freshness:
      overallResult === 'blocked'
        ? 'blocked'
        : overallResult === 'review_required' || overallResult === 'regeneration_required'
          ? 'stale'
          : 'current',
    impactAssessmentId: input.impactAssessmentId,
    items,
    lockedDeliveryBriefReleaseId: input.locked.deliveryBriefReleaseId,
    overallResult,
    projectId: input.projectId,
    ruleVersion: COMPATIBILITY_POLICY_VERSION,
    scriptReleaseId: input.scriptReleaseId,
  };
}

function dependency(
  versionDependencyId: string,
  createdAt: string,
  kind: VersionDependency['upstreamVersionRef']['kind'],
  id: string,
  version: number,
  dependencyKind: VersionDependency['dependencyKind'],
  selector: VersionDependency['selector'],
): VersionDependency {
  return {
    compatibilityPolicyVersion: COMPATIBILITY_POLICY_VERSION,
    createdAt,
    createdFrom: 'release_compilation',
    dependencyKind,
    selector,
    upstreamVersionRef: { id, kind, version },
    versionDependencyId,
  };
}

type MemberRecord = {
  readonly id: string;
  readonly kind:
    | 'action'
    | 'beat'
    | 'dialogue'
    | 'dialogue_interaction'
    | 'performance_beat'
    | 'scene';
  readonly value: Readonly<Record<string, unknown>>;
};

function memberRecords(script: StructuredScriptVersion): readonly MemberRecord[] {
  return [
    ...script.scenes.map((item) => record('scene', item.scriptSceneId, item)),
    ...script.scriptBeats.map((item) => record('beat', item.scriptBeatId, item)),
    ...script.actionBlocks.map((item) => record('action', item.scriptActionBlockId, item)),
    ...script.dialogueLines.map((item) => record('dialogue', item.dialogueLineId, item)),
    ...script.dialogueInteractions.map((item) =>
      record('dialogue_interaction', item.dialogueInteractionId, item),
    ),
    ...script.performanceBeats.map((item) =>
      record('performance_beat', item.scriptPerformanceBeatId, item),
    ),
  ];
}

function record(
  kind: MemberRecord['kind'],
  id: string,
  value: Readonly<Record<string, unknown>>,
): MemberRecord {
  const content = Object.fromEntries(
    Object.entries(value).filter(
      ([field]) => field !== 'createdAt' && field !== 'createdBy' && field !== 'version',
    ),
  );
  return { id, kind, value: content };
}

function key(member: MemberRecord): string {
  return `${member.kind}:${member.id}`;
}

function changedFields(
  before: Readonly<Record<string, unknown>>,
  after: Readonly<Record<string, unknown>>,
): readonly string[] {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter(
      (field) =>
        JSON.stringify(canonicalize(before[field])) !== JSON.stringify(canonicalize(after[field])),
    )
    .sort();
}

function memberKinds(
  kind: MemberRecord['kind'],
  fields: readonly string[],
): ScriptReleaseChangeSet['changeItems'][number]['dependencyKinds'] {
  const kinds = new Set<VersionDependency['dependencyKind']>(['semantic']);
  if (kind === 'scene' || kind === 'beat' || fields.includes('order')) kinds.add('structural');
  if (kind === 'dialogue' || kind === 'dialogue_interaction') {
    kinds.add('audio');
    kinds.add('timing');
  }
  if (kind === 'performance_beat') kinds.add('timing');
  if (kind === 'action' && fields.includes('order')) kinds.add('timing');
  return [...kinds].sort();
}

function impact(
  items: ScriptReleaseImpactAssessment['items'][number][],
  fieldPath: string,
  before: unknown,
  after: unknown,
  dependencyKind: VersionDependency['dependencyKind'],
  result: ScriptReleaseImpactAssessment['overallResult'],
): void {
  if (JSON.stringify(canonicalize(before)) === JSON.stringify(canonicalize(after))) return;
  items.push({
    dependencyKind,
    fieldPath,
    reason: `${fieldPath} changed in the candidate Delivery Brief.`,
    result,
  });
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, item]) => [key, canonicalize(item)]),
    );
  }
  return value;
}
