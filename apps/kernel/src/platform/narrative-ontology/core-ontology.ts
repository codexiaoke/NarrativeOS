import { createHash } from 'node:crypto';

import {
  CORE_NARRATIVE_ONTOLOGY_RELEASE_ID,
  narrativeOntologyReleaseSchema,
  type NarrativeOntologyRelease,
  type OntologyFieldDefinition,
  type OntologyRelationDefinition,
  type OntologyTypeDefinition,
} from '@narrativeos/contracts';

export const CORE_NARRATIVE_ONTOLOGY_PUBLISHED_AT = '2026-08-23T00:00:00.000Z';

export const CORE_NARRATIVE_ONTOLOGY_TYPES: readonly OntologyTypeDefinition[] = [
  ontologyType('character', '角色', '具有目标、行为和认知状态的故事角色。'),
  ontologyType('concept', '概念', '主题、制度或作品内术语。'),
  ontologyType('dramatic_obligation', '戏剧义务', '需要推进、兑现或明确放弃的叙事承诺。'),
  ontologyType('evidence', '证据', '支持事实、命题或推断的可追溯依据。'),
  ontologyType('goal', '目标', '角色、组织或剧情线试图达成的状态。'),
  ontologyType('location', '地点', '故事事件能够发生或实体能够位于其中的空间。'),
  ontologyType('organization', '组织', '阵营、家庭、机构或其他成员集合。'),
  ontologyType('prop', '道具', '可被持有、转移并参与剧情的物品。'),
  ontologyType('proposition', '命题', '可被判断、相信、隐瞒或披露的稳定陈述。'),
  ontologyType('scene_contract', '场景契约', '场景目标、约束、变化和离场状态的正式合同。'),
  ontologyType('story_assertion', '故事断言', '带时态、证据和审核状态的规范事实声明。'),
  ontologyType('story_event', '故事事件', '发生在世界时间中的行动、决定、变化或揭示。'),
  ontologyType('world_rule', '世界规则', '故事世界内必须遵守的运行规则和例外。'),
];

export const CORE_NARRATIVE_ONTOLOGY_FIELDS: readonly OntologyFieldDefinition[] = [
  ontologyField('character', 'name', '名称', '角色的主要显示名称。', 'string', true),
  ontologyField('character', 'aliases', '别名', '角色使用过的其他名称。', 'string', false, 'many'),
  ontologyField(
    'character',
    'role_function',
    '角色功能',
    '角色在当前故事设计中的叙事功能。',
    'string',
    false,
  ),
  ontologyField(
    'character',
    'stable_physical_traits',
    '稳定体貌',
    '不随单一场景变化的体貌描述。',
    'string',
    false,
    'many',
  ),
  ontologyField('concept', 'name', '名称', '概念的主要名称。', 'string', true),
  ontologyField('concept', 'definition', '定义', '概念在作品内的规范含义。', 'string', true),
  ontologyField('location', 'name', '名称', '地点的主要显示名称。', 'string', true),
  ontologyField(
    'location',
    'spatial_rules',
    '空间规则',
    '地点内部结构、进入条件或空间限制。',
    'string',
    false,
    'many',
  ),
  ontologyField('organization', 'name', '名称', '组织的主要显示名称。', 'string', true),
  ontologyField(
    'organization',
    'membership_rules',
    '成员规则',
    '加入、退出和成员资格约束。',
    'string',
    false,
    'many',
  ),
  ontologyField('prop', 'name', '名称', '道具的主要显示名称。', 'string', true),
  ontologyField('prop', 'unique', '唯一物品', '该道具是否在正典范围内唯一。', 'boolean', false),
  ontologyField(
    'proposition',
    'canonical_expression',
    '规范表达',
    '命题不依赖语言表述的规范表达。',
    'string',
    true,
  ),
  ontologyField(
    'story_event',
    'event_type',
    '事件类型',
    '事件采用的受控类型标识。',
    'string',
    true,
  ),
  ontologyField('world_rule', 'name', '名称', '世界规则的主要名称。', 'string', true),
  ontologyField(
    'world_rule',
    'constraint',
    '约束',
    '规则要求、禁止或允许的行为与状态。',
    'string',
    true,
  ),
];

export const CORE_NARRATIVE_ONTOLOGY_RELATIONS: readonly OntologyRelationDefinition[] = [
  ontologyRelation('causes', '导致', ['story_event'], ['story_event', 'story_assertion'], {
    conflictStrategy: 'allow_conflict_set',
    temporal: true,
  }),
  ontologyRelation('contains', '包含', ['location'], ['character', 'prop'], {
    cardinality: 'one_to_many',
    inverseRelationId: 'nos.rel.located_at',
    temporal: true,
  }),
  ontologyRelation(
    'contradicts',
    '反驳',
    ['evidence', 'story_assertion'],
    ['proposition', 'story_assertion'],
    { conflictStrategy: 'allow_conflict_set' },
  ),
  ontologyRelation(
    'controls',
    '控制',
    ['character', 'organization'],
    ['character', 'location', 'organization', 'prop'],
    { conflictStrategy: 'allow_conflict_set', temporal: true },
  ),
  ontologyRelation('has_member', '拥有成员', ['organization'], ['character'], {
    cardinality: 'one_to_many',
    inverseRelationId: 'nos.rel.member_of',
    temporal: true,
  }),
  ontologyRelation('located_at', '位于', ['character', 'prop'], ['location'], {
    cardinality: 'many_to_one',
    inverseRelationId: 'nos.rel.contains',
    temporal: true,
  }),
  ontologyRelation('member_of', '隶属于', ['character'], ['organization'], {
    cardinality: 'many_to_one',
    inverseRelationId: 'nos.rel.has_member',
    temporal: true,
  }),
  ontologyRelation('occurs_at', '发生于', ['story_event'], ['location'], {
    cardinality: 'many_to_one',
    conflictStrategy: 'reject_overlap',
    temporal: true,
  }),
  ontologyRelation(
    'participates_in',
    '参与',
    ['character', 'organization', 'prop'],
    ['story_event'],
    { temporal: true },
  ),
  ontologyRelation('possesses', '持有', ['character', 'organization'], ['prop'], {
    conflictStrategy: 'allow_conflict_set',
    temporal: true,
  }),
  ontologyRelation(
    'prevents',
    '阻止',
    ['story_assertion', 'story_event'],
    ['goal', 'story_event'],
    { conflictStrategy: 'allow_conflict_set', temporal: true },
  ),
  ontologyRelation('related_to', '相关人物', ['character'], ['character'], {
    conflictStrategy: 'allow_conflict_set',
    direction: 'symmetric',
    inverseRelationId: 'nos.rel.related_to',
    temporal: true,
  }),
  ontologyRelation(
    'requires',
    '需要前置',
    ['dramatic_obligation', 'scene_contract', 'story_event'],
    ['story_assertion', 'story_event'],
    { conflictStrategy: 'allow_conflict_set', temporal: true },
  ),
  ontologyRelation('supports', '支持', ['evidence', 'story_event'], ['proposition'], {
    conflictStrategy: 'allow_conflict_set',
  }),
];

export function createCoreNarrativeOntologyRelease(): NarrativeOntologyRelease {
  const content = normalizeOntologyDefinitions({
    fields: CORE_NARRATIVE_ONTOLOGY_FIELDS,
    relations: CORE_NARRATIVE_ONTOLOGY_RELATIONS,
    types: CORE_NARRATIVE_ONTOLOGY_TYPES,
  });
  assertValidOntologyDefinitions(content);
  return narrativeOntologyReleaseSchema.parse({
    contentHash: narrativeOntologyContentHash(content),
    fields: content.fields,
    ontologyReleaseId: CORE_NARRATIVE_ONTOLOGY_RELEASE_ID,
    packageId: 'core:narrative',
    publishedAt: CORE_NARRATIVE_ONTOLOGY_PUBLISHED_AT,
    relations: content.relations,
    schemaVersion: 1,
    status: 'published',
    types: content.types,
    version: 1,
  });
}

export function narrativeOntologyContentHash(content: {
  readonly fields: readonly OntologyFieldDefinition[];
  readonly relations: readonly OntologyRelationDefinition[];
  readonly types: readonly OntologyTypeDefinition[];
}): string {
  return createHash('sha256')
    .update(JSON.stringify(normalizeOntologyDefinitions(content)))
    .digest('hex');
}

export function assertValidOntologyDefinitions(content: {
  readonly fields: readonly OntologyFieldDefinition[];
  readonly relations: readonly OntologyRelationDefinition[];
  readonly types: readonly OntologyTypeDefinition[];
}): void {
  const typeById = uniqueMap(content.types, (definition) => definition.typeId, 'Ontology Type');
  const fieldById = uniqueMap(content.fields, (definition) => definition.fieldId, 'Ontology Field');
  const relationById = uniqueMap(
    content.relations,
    (definition) => definition.relationId,
    'Ontology Relation',
  );
  void fieldById;

  for (const type of content.types) {
    if (type.baseTypeId !== null && !typeById.has(type.baseTypeId)) {
      throw new Error('Ontology Type references an unknown base Type.');
    }
  }
  assertAcyclicTypeHierarchy(typeById);

  const ownerKeys = new Set<string>();
  for (const field of content.fields) {
    if (!typeById.has(field.ownerTypeId)) {
      throw new Error('Ontology Field references an unknown owner Type.');
    }
    const ownerKey = `${field.ownerTypeId}:${field.canonicalKey}`;
    if (ownerKeys.has(ownerKey)) throw new Error('Ontology Type has a duplicate Field key.');
    ownerKeys.add(ownerKey);
  }

  for (const relation of content.relations) {
    assertUniqueList(relation.domainTypeIds, 'Ontology Relation has duplicate domain Types.');
    assertUniqueList(relation.rangeTypeIds, 'Ontology Relation has duplicate range Types.');
    for (const typeId of [...relation.domainTypeIds, ...relation.rangeTypeIds]) {
      if (!typeById.has(typeId)) {
        throw new Error('Ontology Relation references an unknown Type.');
      }
    }
    if (relation.inverseRelationId !== null) {
      const inverse = relationById.get(relation.inverseRelationId);
      if (inverse === undefined || inverse.inverseRelationId !== relation.relationId) {
        throw new Error('Ontology Relation has an invalid inverse Relation.');
      }
      if (
        !sameMembers(relation.domainTypeIds, inverse.rangeTypeIds) ||
        !sameMembers(relation.rangeTypeIds, inverse.domainTypeIds)
      ) {
        throw new Error('Ontology inverse Relation must swap domain and range Types.');
      }
    }
    if (relation.direction === 'symmetric' && relation.inverseRelationId !== relation.relationId) {
      throw new Error('Symmetric Ontology Relation must reference itself as inverse.');
    }
  }
}

export function createCoreNarrativeOntologySeedSql(): string {
  const release = createCoreNarrativeOntologyRelease();
  const types = release.types
    .map(
      (type) =>
        `(${sql(release.ontologyReleaseId)}, ${sql(type.typeId)}, ${sql(type.baseTypeId)}, ${sql(type.canonicalKey)}, ${sql(type.label)}, ${sql(type.description)}, ${sql(type.status)})`,
    )
    .join(',\n        ');
  const fields = release.fields
    .map(
      (field) =>
        `(${sql(release.ontologyReleaseId)}, ${sql(field.fieldId)}, ${sql(field.ownerTypeId)}, ${sql(field.canonicalKey)}, ${sql(field.label)}, ${sql(field.description)}, ${sql(field.valueKind)}, ${sql(field.cardinality)}, ${field.required ? 1 : 0}, ${sql(field.status)})`,
    )
    .join(',\n        ');
  const relations = release.relations
    .map(
      (relation) =>
        `(${sql(release.ontologyReleaseId)}, ${sql(relation.relationId)}, ${sql(relation.canonicalKey)}, ${sql(relation.label)}, ${sql(relation.description)}, ${sql(relation.direction)}, ${sql(relation.cardinality)}, ${relation.temporal ? 1 : 0}, ${sql(relation.inverseRelationId)}, ${sql(relation.conflictStrategy)}, ${sql(relation.status)})`,
    )
    .join(',\n        ');
  const domains = release.relations
    .flatMap((relation) =>
      relation.domainTypeIds.map(
        (typeId, ordinal) =>
          `(${sql(release.ontologyReleaseId)}, ${sql(relation.relationId)}, ${sql(typeId)}, ${ordinal})`,
      ),
    )
    .join(',\n        ');
  const ranges = release.relations
    .flatMap((relation) =>
      relation.rangeTypeIds.map(
        (typeId, ordinal) =>
          `(${sql(release.ontologyReleaseId)}, ${sql(relation.relationId)}, ${sql(typeId)}, ${ordinal})`,
      ),
    )
    .join(',\n        ');

  return `
      INSERT INTO narrative_ontology_releases (
        ontology_release_id, package_id, version, schema_version, status,
        content_hash, published_at
      ) VALUES (
        ${sql(release.ontologyReleaseId)}, ${sql(release.packageId)}, ${release.version},
        ${release.schemaVersion}, ${sql(release.status)}, ${sql(release.contentHash)},
        ${sql(release.publishedAt)}
      );

      INSERT INTO narrative_ontology_type_definitions (
        ontology_release_id, type_id, base_type_id, canonical_key, label, description, status
      ) VALUES
        ${types};

      INSERT INTO narrative_ontology_field_definitions (
        ontology_release_id, field_id, owner_type_id, canonical_key, label, description,
        value_kind, cardinality, required, status
      ) VALUES
        ${fields};

      INSERT INTO narrative_ontology_relation_definitions (
        ontology_release_id, relation_id, canonical_key, label, description, direction,
        cardinality, temporal, inverse_relation_id, conflict_strategy, status
      ) VALUES
        ${relations};

      INSERT INTO narrative_ontology_relation_domains (
        ontology_release_id, relation_id, type_id, ordinal
      ) VALUES
        ${domains};

      INSERT INTO narrative_ontology_relation_ranges (
        ontology_release_id, relation_id, type_id, ordinal
      ) VALUES
        ${ranges};
    `;
}

function ontologyType(
  canonicalKey: string,
  label: string,
  description: string,
): OntologyTypeDefinition {
  return {
    baseTypeId: null,
    canonicalKey,
    description,
    label,
    status: 'published',
    typeId: `nos.core.${canonicalKey}`,
  };
}

function ontologyField(
  ownerTypeKey: string,
  canonicalKey: string,
  label: string,
  description: string,
  valueKind: OntologyFieldDefinition['valueKind'],
  required: boolean,
  cardinality: OntologyFieldDefinition['cardinality'] = 'one',
): OntologyFieldDefinition {
  return {
    canonicalKey,
    cardinality,
    description,
    fieldId: `nos.field.${ownerTypeKey}.${canonicalKey}`,
    label,
    ownerTypeId: `nos.core.${ownerTypeKey}`,
    required,
    status: 'published',
    valueKind,
  };
}

function ontologyRelation(
  canonicalKey: string,
  label: string,
  domainKeys: readonly string[],
  rangeKeys: readonly string[],
  overrides: Partial<
    Pick<
      OntologyRelationDefinition,
      'cardinality' | 'conflictStrategy' | 'direction' | 'inverseRelationId' | 'temporal'
    >
  > = {},
): OntologyRelationDefinition {
  return {
    canonicalKey,
    cardinality: overrides.cardinality ?? 'many_to_many',
    conflictStrategy: overrides.conflictStrategy ?? 'reject_overlap',
    description: `${label}关系，受 domain、range、基数、时间性和冲突策略约束。`,
    direction: overrides.direction ?? 'directed',
    domainTypeIds: domainKeys.map((key) => `nos.core.${key}`),
    inverseRelationId: overrides.inverseRelationId ?? null,
    label,
    rangeTypeIds: rangeKeys.map((key) => `nos.core.${key}`),
    relationId: `nos.rel.${canonicalKey}`,
    status: 'published',
    temporal: overrides.temporal ?? false,
  };
}

function normalizeOntologyDefinitions(content: {
  readonly fields: readonly OntologyFieldDefinition[];
  readonly relations: readonly OntologyRelationDefinition[];
  readonly types: readonly OntologyTypeDefinition[];
}) {
  return {
    fields: [...content.fields].sort((left, right) => left.fieldId.localeCompare(right.fieldId)),
    relations: [...content.relations]
      .map((relation) => ({
        ...relation,
        domainTypeIds: [...relation.domainTypeIds].sort(),
        rangeTypeIds: [...relation.rangeTypeIds].sort(),
      }))
      .sort((left, right) => left.relationId.localeCompare(right.relationId)),
    types: [...content.types].sort((left, right) => left.typeId.localeCompare(right.typeId)),
  };
}

function uniqueMap<T>(
  values: readonly T[],
  key: (value: T) => string,
  label: string,
): Map<string, T> {
  const result = new Map<string, T>();
  for (const value of values) {
    const id = key(value);
    if (result.has(id)) throw new Error(`${label} IDs must be unique.`);
    result.set(id, value);
  }
  return result;
}

function assertAcyclicTypeHierarchy(typeById: ReadonlyMap<string, OntologyTypeDefinition>): void {
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (typeId: string): void => {
    if (visiting.has(typeId)) throw new Error('Ontology Type hierarchy must be acyclic.');
    if (visited.has(typeId)) return;
    visiting.add(typeId);
    const baseTypeId = typeById.get(typeId)?.baseTypeId;
    if (baseTypeId !== null && baseTypeId !== undefined) visit(baseTypeId);
    visiting.delete(typeId);
    visited.add(typeId);
  };
  for (const typeId of typeById.keys()) visit(typeId);
}

function assertUniqueList(values: readonly string[], message: string): void {
  if (new Set(values).size !== values.length) throw new Error(message);
}

function sameMembers(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value) => right.includes(value));
}

function sql(value: string | null): string {
  if (value === null) return 'NULL';
  return `'${value.replaceAll("'", "''")}'`;
}
