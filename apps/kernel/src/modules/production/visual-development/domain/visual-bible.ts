import { createHash } from 'node:crypto';

import type {
  ContinuityGroupDraft,
  ContinuityGroupVersion,
  LookBindingDraft,
  LookBindingVersion,
  ProductionPublishVisualBibleRequest,
  ProductionRevokeVisualBibleRequest,
  ProductionSaveVisualBibleRequest,
  VisualBibleDraft,
  VisualBibleRelease,
  VisualBibleVersion,
  VisualLookDraft,
  VisualLookVersion,
} from '@narrativeos/contracts';

import { ProductionVisualError } from './visual-classification';

export interface VisualBibleBuildIds {
  readonly continuityGroupVersionId: () => string;
  readonly impactAssessmentId: string;
  readonly lookBindingVersionId: () => string;
  readonly visualBibleChangeSetId: string;
  readonly visualBibleVersionId: string;
  readonly visualLookVersionId: () => string;
  readonly visualStyleBibleVersionId: string;
}

export interface VisualBibleBuildContext {
  readonly branchId: string;
  readonly canonScopeId: string;
  readonly createdAt: string;
  readonly deliveryBriefReleaseId: string;
  readonly projectId: string;
  readonly realityFrameId: string;
  readonly referenceArtifacts: ReadonlyMap<
    string,
    { readonly mediaType: string; readonly sha256: string }
  >;
  readonly scriptReleaseId: string;
  readonly storyBaselineId: string;
  readonly visualClassificationVersionId: string;
}

export function visualBibleHash(value: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(canonicalize(value)))
    .digest('hex');
}

export function visualBibleIntentFingerprint(
  operation: 'publish' | 'revoke' | 'save',
  payload:
    | ProductionPublishVisualBibleRequest['payload']
    | ProductionRevokeVisualBibleRequest['payload']
    | ProductionSaveVisualBibleRequest['payload'],
): string {
  return visualBibleHash({ operation, payload: normalizeUnknownStrings(payload) });
}

export function normalizeVisualBibleDraft(draft: VisualBibleDraft): VisualBibleDraft {
  return normalizeUnknownStrings(draft) as VisualBibleDraft;
}

export function validateVisualBibleRelations(
  draft: VisualBibleDraft,
  subjects: ReadonlyMap<string, 'character' | 'location' | 'prop'>,
  sceneKeys: ReadonlySet<string>,
): void {
  const looks = new Map(draft.looks.map((look) => [look.visualLookId, look]));
  const groups = new Map(draft.continuityGroups.map((group) => [group.continuityGroupId, group]));
  for (const look of draft.looks) {
    assertSubject(look.storyEntityId, look.kind, subjects);
    for (const reference of look.referenceArtifacts) {
      if (reference.rightsBasis === 'unknown') {
        invalid('Visual reference rights must be declared before saving.');
      }
    }
  }
  for (const group of draft.continuityGroups) {
    assertSubject(group.storyEntityId, group.subjectKind, subjects);
    const baseline = looks.get(group.baselineVisualLookId);
    if (
      baseline === undefined ||
      baseline.storyEntityId !== group.storyEntityId ||
      baseline.kind !== group.subjectKind
    ) {
      invalid('Continuity Group baseline Look must belong to its subject.');
    }
    group.sceneRefs.forEach((scene) => assertScene(scene, sceneKeys));
  }
  for (const binding of draft.lookBindings) {
    assertSubject(binding.storyEntityId, binding.subjectKind, subjects);
    const look = looks.get(binding.visualLookId);
    const group = groups.get(binding.continuityGroupId);
    if (
      look === undefined ||
      group === undefined ||
      look.storyEntityId !== binding.storyEntityId ||
      look.kind !== binding.subjectKind ||
      group.storyEntityId !== binding.storyEntityId ||
      group.subjectKind !== binding.subjectKind ||
      group.baselineVisualLookId !== binding.visualLookId
    ) {
      invalid('Look Binding must use a matching Look and Continuity Group.');
    }
    assertScene(binding.sceneRef, sceneKeys);
    if (!group.sceneRefs.some((scene) => sceneKey(scene) === sceneKey(binding.sceneRef))) {
      invalid('Look Binding scene must be included in its Continuity Group.');
    }
    if (!rangeContains(group.worldRange, binding.worldRange)) {
      invalid('Look Binding world range must be contained by its Continuity Group.');
    }
    if (!group.allowDocumentedOverride && binding.overrideReason !== null) {
      invalid('Look Binding cannot override a Continuity Group that forbids overrides.');
    }
    if (group.allowDocumentedOverride && binding.overrideReason === null) {
      invalid('A documented override reason is required for an override-enabled binding.');
    }
  }
}

export function buildVisualBibleVersion(input: {
  readonly context: VisualBibleBuildContext;
  readonly current: VisualBibleVersion | null;
  readonly draft: VisualBibleDraft;
  readonly ids: VisualBibleBuildIds;
  readonly reason: string;
}): VisualBibleVersion {
  const { context, current, draft, ids } = input;
  if ((current?.visualBibleVersionId ?? null) !== draft.expectedCurrentVersionId) {
    conflict('Visual Bible changed concurrently.');
  }
  if (current !== null && current.visualBibleId !== draft.visualBibleId) {
    conflict('Visual Bible stable identity cannot be replaced.');
  }
  const reason = input.reason.trim();
  if (reason.length === 0 || reason.length > 500) invalid('Visual Bible reason is invalid.');

  const styleBible = versionStyle(draft, current, context.createdAt, ids);
  const looks = versionLooks(draft.looks, current?.looks ?? [], context, ids);
  const looksById = new Map(looks.map((look) => [look.visualLookId, look]));
  const continuityGroups = versionGroups(
    draft.continuityGroups,
    current?.continuityGroups ?? [],
    looksById,
    context.createdAt,
    ids,
  );
  const groupsById = new Map(continuityGroups.map((group) => [group.continuityGroupId, group]));
  const lookBindings = versionBindings(
    draft.lookBindings,
    current?.lookBindings ?? [],
    looksById,
    groupsById,
    context,
    ids,
  );
  const changeItems = createChanges(current, styleBible, looks, continuityGroups, lookBindings);
  const upstreamChanged =
    current !== null &&
    (current.deliveryBriefReleaseId !== context.deliveryBriefReleaseId ||
      current.scriptReleaseId !== context.scriptReleaseId ||
      current.visualClassificationVersionId !== context.visualClassificationVersionId);
  if (current !== null && changeItems.length === 0 && !upstreamChanged) {
    conflict('Visual Bible has no changes.');
  }
  const impactItems = assessVisualBibleChanges(changeItems, upstreamChanged, draft.visualBibleId);
  const version = (current?.version ?? 0) + 1;
  const content = {
    continuityGroups,
    deliveryBriefReleaseId: context.deliveryBriefReleaseId,
    lookBindings,
    looks,
    scriptReleaseId: context.scriptReleaseId,
    styleBible,
    visualClassificationVersionId: context.visualClassificationVersionId,
  };
  return {
    ...content,
    changeSet: {
      changeItems,
      createdAt: context.createdAt,
      fromVisualBibleVersionId: current?.visualBibleVersionId ?? null,
      reason,
      toVisualBibleVersionId: ids.visualBibleVersionId,
      visualBibleChangeSetId: ids.visualBibleChangeSetId,
    },
    contentHash: visualBibleHash(content),
    createdAt: context.createdAt,
    createdBy: 'user',
    impactAssessment: {
      createdAt: context.createdAt,
      impactAssessmentId: ids.impactAssessmentId,
      items: impactItems,
      ruleVersion: 'nos.visual-bible.impact:v1',
      visualBibleChangeSetId: ids.visualBibleChangeSetId,
    },
    projectId: context.projectId,
    reason,
    version,
    visualBibleId: draft.visualBibleId,
    visualBibleVersionId: ids.visualBibleVersionId,
  };
}

export function buildVisualBibleRelease(input: {
  readonly changeSummary: string;
  readonly compatibilityDeclaration: string;
  readonly createdAt: string;
  readonly current: VisualBibleRelease | null;
  readonly releaseId: string;
  readonly version: VisualBibleVersion;
}): VisualBibleRelease {
  const version = input.version;
  if (
    !version.looks.some((look) => look.kind === 'character') ||
    !version.looks.some((look) => look.kind === 'location') ||
    version.continuityGroups.length === 0 ||
    version.lookBindings.length === 0 ||
    version.styleBible.palette.length === 0
  ) {
    conflict('Visual Bible is incomplete and cannot be released.');
  }
  const manifest = {
    continuityGroupVersionIds: version.continuityGroups.map(
      (item) => item.continuityGroupVersionId,
    ),
    deliveryBriefReleaseId: version.deliveryBriefReleaseId,
    lookBindingVersionIds: version.lookBindings.map((item) => item.lookBindingVersionId),
    scriptReleaseId: version.scriptReleaseId,
    styleBibleVersionId: version.styleBible.visualStyleBibleVersionId,
    visualBibleVersionId: version.visualBibleVersionId,
    visualClassificationVersionId: version.visualClassificationVersionId,
    visualLookVersionIds: version.looks.map((item) => item.visualLookVersionId),
  };
  return {
    ...manifest,
    approvedAt: input.createdAt,
    approvedBy: 'user',
    changeSummary: input.changeSummary.trim(),
    compatibilityDeclaration: input.compatibilityDeclaration.trim(),
    createdAt: input.createdAt,
    createdBy: 'user',
    lifecycle: 'released',
    manifestHash: visualBibleHash(manifest),
    ownerModule: 'production-visual-development',
    projectId: version.projectId,
    provenance: 'user-approved',
    releaseSequence: (input.current?.releaseSequence ?? 0) + 1,
    releasedAt: input.createdAt,
    releasedBy: 'user',
    revokedAt: null,
    revokedBy: null,
    revocationReason: null,
    schemaVersion: 1,
    supersededAt: null,
    supersededByReleaseId: null,
    visualBibleReleaseId: input.releaseId,
  };
}

function versionStyle(
  draft: VisualBibleDraft,
  current: VisualBibleVersion | null,
  createdAt: string,
  ids: VisualBibleBuildIds,
): VisualBibleVersion['styleBible'] {
  const { expectedCurrentVersionId, ...content } = draft.styleBible;
  const previous = current?.styleBible ?? null;
  assertExpected(
    previous?.visualStyleBibleVersionId ?? null,
    expectedCurrentVersionId,
    'Style Bible',
  );
  if (previous !== null && previous.visualStyleBibleId !== content.visualStyleBibleId) {
    conflict('Style Bible stable identity cannot be replaced.');
  }
  const contentHash = visualBibleHash(content);
  if (previous?.contentHash === contentHash) return previous;
  return {
    ...content,
    contentHash,
    createdAt,
    createdBy: 'user',
    version: (previous?.version ?? 0) + 1,
    visualStyleBibleVersionId: ids.visualStyleBibleVersionId,
  };
}

function versionLooks(
  drafts: readonly VisualLookDraft[],
  previousItems: readonly VisualLookVersion[],
  context: VisualBibleBuildContext,
  ids: VisualBibleBuildIds,
): VisualLookVersion[] {
  const previousById = new Map(previousItems.map((item) => [item.visualLookId, item]));
  return drafts.map((draft) => {
    const previous = previousById.get(draft.visualLookId) ?? null;
    assertExpected(previous?.visualLookVersionId ?? null, draft.expectedCurrentVersionId, 'Look');
    if (
      previous !== null &&
      (previous.storyEntityId !== draft.storyEntityId || previous.kind !== draft.kind)
    ) {
      conflict('Look stable identity cannot change subject or kind.');
    }
    const { expectedCurrentVersionId: _expected, referenceArtifacts, ...base } = draft;
    void _expected;
    const resolvedReferences = referenceArtifacts.map((reference) => {
      const artifact = context.referenceArtifacts.get(reference.artifactId);
      if (artifact === undefined) invalid('Visual reference Artifact was not resolved.');
      return { ...reference, mediaType: artifact.mediaType, sha256: artifact.sha256 };
    });
    const content = { ...base, referenceArtifacts: resolvedReferences };
    const contentHash = visualBibleHash(content);
    if (previous?.contentHash === contentHash) return previous;
    return {
      ...content,
      contentHash,
      createdAt: context.createdAt,
      createdBy: 'user' as const,
      version: (previous?.version ?? 0) + 1,
      visualLookVersionId: ids.visualLookVersionId(),
    } as VisualLookVersion;
  });
}

function versionGroups(
  drafts: readonly ContinuityGroupDraft[],
  previousItems: readonly ContinuityGroupVersion[],
  looks: ReadonlyMap<string, VisualLookVersion>,
  createdAt: string,
  ids: VisualBibleBuildIds,
): ContinuityGroupVersion[] {
  const previousById = new Map(previousItems.map((item) => [item.continuityGroupId, item]));
  return drafts.map((draft) => {
    const previous = previousById.get(draft.continuityGroupId) ?? null;
    assertExpected(
      previous?.continuityGroupVersionId ?? null,
      draft.expectedCurrentVersionId,
      'Continuity Group',
    );
    if (
      previous !== null &&
      (previous.storyEntityId !== draft.storyEntityId || previous.subjectKind !== draft.subjectKind)
    ) {
      conflict('Continuity Group stable identity cannot change subject or kind.');
    }
    const { expectedCurrentVersionId: _expected, ...base } = draft;
    void _expected;
    const look = looks.get(draft.baselineVisualLookId);
    if (look === undefined) invalid('Continuity Group baseline Look was not found.');
    const content = { ...base, baselineVisualLookVersionId: look.visualLookVersionId };
    const contentHash = visualBibleHash(content);
    if (previous?.contentHash === contentHash) return previous;
    return {
      ...content,
      contentHash,
      continuityGroupVersionId: ids.continuityGroupVersionId(),
      createdAt,
      createdBy: 'user',
      version: (previous?.version ?? 0) + 1,
    };
  });
}

function versionBindings(
  drafts: readonly LookBindingDraft[],
  previousItems: readonly LookBindingVersion[],
  looks: ReadonlyMap<string, VisualLookVersion>,
  groups: ReadonlyMap<string, ContinuityGroupVersion>,
  context: VisualBibleBuildContext,
  ids: VisualBibleBuildIds,
): LookBindingVersion[] {
  const previousById = new Map(previousItems.map((item) => [item.lookBindingId, item]));
  return drafts.map((draft) => {
    const previous = previousById.get(draft.lookBindingId) ?? null;
    assertExpected(
      previous?.lookBindingVersionId ?? null,
      draft.expectedCurrentVersionId,
      'Look Binding',
    );
    if (
      previous !== null &&
      (previous.storyEntityId !== draft.storyEntityId || previous.subjectKind !== draft.subjectKind)
    ) {
      conflict('Look Binding stable identity cannot change subject or kind.');
    }
    const { expectedCurrentVersionId: _expected, ...base } = draft;
    void _expected;
    const look = looks.get(draft.visualLookId);
    const group = groups.get(draft.continuityGroupId);
    if (look === undefined || group === undefined)
      invalid('Look Binding dependencies were not found.');
    const content = {
      ...base,
      continuityGroupVersionId: group.continuityGroupVersionId,
      narrativeStateRef: {
        branchId: context.branchId,
        canonScopeId: context.canonScopeId,
        realityFrameId: context.realityFrameId,
        storyBaselineId: context.storyBaselineId,
      },
      visualLookVersionId: look.visualLookVersionId,
    };
    const contentHash = visualBibleHash(content);
    if (previous?.contentHash === contentHash) return previous;
    return {
      ...content,
      contentHash,
      createdAt: context.createdAt,
      createdBy: 'user',
      lookBindingVersionId: ids.lookBindingVersionId(),
      version: (previous?.version ?? 0) + 1,
    };
  });
}

function createChanges(
  current: VisualBibleVersion | null,
  style: VisualBibleVersion['styleBible'],
  looks: readonly VisualLookVersion[],
  groups: readonly ContinuityGroupVersion[],
  bindings: readonly LookBindingVersion[],
): VisualBibleVersion['changeSet']['changeItems'] {
  const changes: VisualBibleVersion['changeSet']['changeItems'] = [];
  addChange(
    changes,
    'style_bible',
    style.visualStyleBibleId,
    current?.styleBible ?? null,
    style,
    (item) => item.visualStyleBibleVersionId,
  );
  addCollectionChanges(
    changes,
    'look',
    current?.looks ?? [],
    looks,
    (item) => item.visualLookId,
    (item) => item.visualLookVersionId,
  );
  addCollectionChanges(
    changes,
    'continuity_group',
    current?.continuityGroups ?? [],
    groups,
    (item) => item.continuityGroupId,
    (item) => item.continuityGroupVersionId,
  );
  addCollectionChanges(
    changes,
    'look_binding',
    current?.lookBindings ?? [],
    bindings,
    (item) => item.lookBindingId,
    (item) => item.lookBindingVersionId,
  );
  return changes;
}

function addCollectionChanges<T>(
  changes: VisualBibleVersion['changeSet']['changeItems'],
  kind: VisualBibleVersion['changeSet']['changeItems'][number]['memberKind'],
  previous: readonly T[],
  next: readonly T[],
  identity: (item: T) => string,
  versionId: (item: T) => string,
): void {
  const oldById = new Map(previous.map((item) => [identity(item), item]));
  const nextById = new Map(next.map((item) => [identity(item), item]));
  for (const [id, item] of nextById) {
    addChange(changes, kind, id, oldById.get(id) ?? null, item, versionId);
  }
  for (const [id, item] of oldById) {
    if (!nextById.has(id)) {
      changes.push({
        changeType: 'removed',
        fromVersionId: versionId(item),
        memberId: id,
        memberKind: kind,
        toVersionId: null,
      });
    }
  }
}

function addChange<T>(
  changes: VisualBibleVersion['changeSet']['changeItems'],
  kind: VisualBibleVersion['changeSet']['changeItems'][number]['memberKind'],
  id: string,
  previous: T | null,
  next: T,
  versionId: (item: T) => string,
): void {
  const from = previous === null ? null : versionId(previous);
  const to = versionId(next);
  if (from === to) return;
  changes.push({
    changeType: previous === null ? 'added' : 'modified',
    fromVersionId: from,
    memberId: id,
    memberKind: kind,
    toVersionId: to,
  });
}

function assessVisualBibleChanges(
  changes: VisualBibleVersion['changeSet']['changeItems'],
  upstreamChanged: boolean,
  visualBibleId: string,
): VisualBibleVersion['impactAssessment']['items'] {
  const memberIds = [...new Set(changes.map((item) => item.memberId))].slice(0, 500);
  const affected = memberIds.length === 0 ? [visualBibleId] : memberIds;
  const review = changes.some(
    (item) => item.memberKind === 'continuity_group' || item.memberKind === 'look_binding',
  );
  const areas: VisualBibleVersion['impactAssessment']['items'][number]['area'][] = review
    ? ['assets', 'continuity', 'prompts', 'quality-control', 'storyboard', 'workflows']
    : ['assets', 'prompts', 'quality-control', 'storyboard', 'workflows'];
  return areas.map((area) => ({
    area,
    memberIds: affected,
    reason: upstreamChanged
      ? '上游正式版本或视觉圣经成员变化，需要复核对应生产输入。'
      : review
        ? '连续性或绑定变化，需要复核对应生产资产与镜头实现。'
        : '视觉规则或造型变化，需要复核对应生产资产与生成语境。',
    requiresReview: review || upstreamChanged,
    severity: review || upstreamChanged ? 'review' : 'advisory',
  }));
}

function assertExpected(current: string | null, expected: string | null, label: string): void {
  if (current !== expected) conflict(`${label} changed concurrently.`);
}

function assertSubject(
  id: string,
  kind: 'character' | 'location' | 'prop',
  subjects: ReadonlyMap<string, 'character' | 'location' | 'prop'>,
): void {
  if (subjects.get(id) !== kind) invalid('Visual subject does not exist or has another type.');
}

function assertScene(
  scene: { readonly scriptSceneId: string; readonly version: number },
  keys: ReadonlySet<string>,
): void {
  if (!keys.has(sceneKey(scene)))
    invalid('Visual binding Scene is not a member of Script Release.');
}

function sceneKey(scene: { readonly scriptSceneId: string; readonly version: number }): string {
  return `${scene.scriptSceneId}:${scene.version}`;
}

function rangeContains(
  outer: { readonly endOrdinal: number | null; readonly startOrdinal: number },
  inner: { readonly endOrdinal: number | null; readonly startOrdinal: number },
): boolean {
  return (
    inner.startOrdinal >= outer.startOrdinal &&
    (outer.endOrdinal === null ||
      (inner.endOrdinal !== null && inner.endOrdinal <= outer.endOrdinal))
  );
}

function normalizeUnknownStrings(value: unknown): unknown {
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value)) return value.map(normalizeUnknownStrings);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, normalizeUnknownStrings(item)]),
    );
  }
  return value;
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

function invalid(message: string): never {
  throw new ProductionVisualError('VALIDATION_ERROR', message);
}

function conflict(message: string): never {
  throw new ProductionVisualError('CONFLICT', message);
}
