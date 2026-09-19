import { createHash } from 'node:crypto';

import {
  CORE_CINEMATIC_VOCABULARY_RELEASE_ID,
  DIRECTING_RULE_EVALUATOR_VERSION,
  FOUNDATION_DIRECTING_RULE_PACK_V1_RELEASE_ID,
  FOUNDATION_DIRECTING_RULE_PACK_V2_RELEASE_ID,
  cinematicVocabularyReleaseSchema,
  directingKnowledgeCatalogSchema,
  directingRulePackReleaseSchema,
  type CinematicConcept,
  type CinematicVocabularyRelease,
  type DirectingCondition,
  type DirectingEvidenceLevel,
  type DirectingFieldDefinition,
  type DirectingKnowledgeCatalog,
  type DirectingRulePackRelease,
  type DirectingRuleVersion,
} from '@narrativeos/contracts';

export const CORE_DIRECTING_KNOWLEDGE_PUBLISHED_AT = '2026-08-24T00:00:00.000Z';

const SOURCES = {
  afi: [
    'nos.evidence.afi.directing',
    'AFI 导演学习成果',
    'industry-practice',
    'https://conservatory.afi.com/learning-outcomes/',
  ],
  asc: [
    'nos.evidence.asc.script_analysis',
    'ASC 剧本分析与覆盖规划',
    'industry-practice',
    'https://theasc.com/article/shot-craft-analyzing-a-script/',
  ],
  continuity: [
    'nos.evidence.research.attentional_continuity',
    '电影连续性的注意理论',
    'empirical',
    'https://ualresearchonline.arts.ac.uk/id/eprint/21187/',
  ],
  dmn: [
    'nos.evidence.omg.dmn_1_5',
    'OMG DMN 1.5',
    'standard',
    'https://www.omg.org/spec/DMN/1.5/PDF',
  ],
  movielabs: [
    'nos.evidence.movielabs.omc',
    'MovieLabs Ontology for Media Creation',
    'standard',
    'https://mc.movielabs.com/docs/ontology/v2.0/assets/introduction/',
  ],
  skos: [
    'nos.evidence.w3c.skos',
    'W3C SKOS Reference',
    'standard',
    'https://www.w3.org/TR/skos-reference/',
  ],
} as const satisfies Record<string, readonly [string, string, DirectingEvidenceLevel, string]>;

export const CORE_DIRECTING_FIELD_REGISTRY: readonly DirectingFieldDefinition[] = [
  field('coverage.beat_coverage_complete', 'boolean', 'Production Storyboard', 'production'),
  field('coverage.has_master', 'boolean', 'Production Storyboard', 'production'),
  field('delivery.aspect_ratio', 'string', 'Workspace & Project', 'workspace-project', [
    '1:1',
    '4:3',
    '9:16',
    '16:9',
    'other',
  ]),
  field('delivery.content_form_term_id', 'string', 'Workspace & Project', 'workspace-project'),
  field('scene.character_count', 'number', 'Narrative', 'narrative'),
  field('scene.has_dialogue', 'boolean', 'Narrative', 'narrative'),
  field('scene.spatial_axis_defined', 'boolean', 'Production Storyboard', 'production'),
  field('shot.duration_frames', 'number', 'Production Storyboard', 'production'),
  field('shot.has_attention_target', 'boolean', 'Production Storyboard', 'production'),
  field('shot.rights_status', 'string', 'Workspace & Project', 'workspace-project', [
    'blocked',
    'cleared',
    'unknown',
  ]),
  field('shot.technical_capability_satisfied', 'boolean', 'Production Storyboard', 'production'),
];

const concepts: readonly CinematicConcept[] = [
  concept(
    'nos.cinema.dramatic.beat',
    'nos.cinema.scheme.dramatic_function',
    '戏剧节拍',
    'Dramatic beat',
    '人物目标、策略或价值状态发生可辨识变化的戏剧单元。',
    SOURCES.asc,
  ),
  concept(
    'nos.cinema.dramatic.pov',
    'nos.cinema.scheme.dramatic_function',
    '叙事视点',
    'Point of view',
    '视听信息围绕哪个人物或观察位置组织。',
    SOURCES.afi,
  ),
  concept(
    'nos.cinema.staging.blocking',
    'nos.cinema.scheme.staging_space',
    '场面调度',
    'Blocking',
    '角色与道具在空间和时间中的位置、移动、朝向与交互安排。',
    SOURCES.asc,
  ),
  concept(
    'nos.cinema.staging.axis',
    'nos.cinema.scheme.staging_space',
    '动作轴线',
    'Action axis',
    '用于描述主体空间关系和屏幕方向预期的参考轴。',
    SOURCES.continuity,
  ),
  concept(
    'nos.cinema.camera.shot_scale',
    'nos.cinema.scheme.camera',
    '景别',
    'Shot scale',
    '主体在画面中所占范围的摄影表达维度。',
    SOURCES.afi,
    {
      narrowerConceptIds: [
        'nos.cinema.camera.shot_scale.close_up',
        'nos.cinema.camera.shot_scale.wide',
      ],
    },
  ),
  concept(
    'nos.cinema.camera.shot_scale.close_up',
    'nos.cinema.scheme.camera',
    '近景／特写',
    'Close-up',
    '突出主体局部、表情或细节的较近景别。',
    SOURCES.afi,
    { broaderConceptIds: ['nos.cinema.camera.shot_scale'] },
  ),
  concept(
    'nos.cinema.camera.shot_scale.wide',
    'nos.cinema.scheme.camera',
    '全景／远景',
    'Wide shot',
    '同时呈现主体与较大空间关系的较宽景别。',
    SOURCES.afi,
    { broaderConceptIds: ['nos.cinema.camera.shot_scale'] },
  ),
  concept(
    'nos.cinema.composition.attention_target',
    'nos.cinema.scheme.composition_attention',
    '注意目标',
    'Attention target',
    '镜头希望观众优先感知的人物、动作、物体或信息区域。',
    SOURCES.afi,
  ),
  concept(
    'nos.cinema.editing.action_match',
    'nos.cinema.scheme.editing',
    '动作匹配',
    'Match on action',
    '相邻镜头通过连续动作维持时间和空间可读性的剪辑关系。',
    SOURCES.continuity,
  ),
  concept(
    'nos.cinema.editing.eyeline_match',
    'nos.cinema.scheme.editing',
    '视线匹配',
    'Eyeline match',
    '相邻镜头通过视线方向与被看对象建立空间预期。',
    SOURCES.continuity,
  ),
  concept(
    'nos.cinema.sound.pre_lap',
    'nos.cinema.scheme.sound',
    '声音先入',
    'Pre-lap',
    '下一场或下一镜的声音在画面切换前开始。',
    SOURCES.afi,
  ),
  concept(
    'nos.cinema.sound.silence',
    'nos.cinema.scheme.sound',
    '静默',
    'Silence',
    '有意减少或移除可感知声音以服务叙事与节奏。',
    SOURCES.afi,
  ),
  concept(
    'nos.cinema.audience_effect.tension',
    'nos.cinema.scheme.audience_effect',
    '紧张意图',
    'Tension intent',
    '创作者希望提升不确定、等待或风险感受的效果意图，而非已证明结果。',
    SOURCES.afi,
  ),
  concept(
    'nos.cinema.audience_effect.intimacy',
    'nos.cinema.scheme.audience_effect',
    '亲密意图',
    'Intimacy intent',
    '创作者希望缩短观众与人物心理距离的效果意图，而非已证明结果。',
    SOURCES.afi,
  ),
  concept(
    'nos.cinema.feasibility.rights_clearance',
    'nos.cinema.scheme.production_feasibility',
    '权利许可',
    'Rights clearance',
    '生产输入与输出是否具有当前用途所需权利依据。',
    SOURCES.movielabs,
  ),
  concept(
    'nos.cinema.feasibility.technical_capability',
    'nos.cinema.scheme.production_feasibility',
    '技术能力满足',
    'Technical capability',
    '当前执行能力是否满足已锁定生产合同的必要技术条件。',
    SOURCES.movielabs,
  ),
];

const v1Rules: readonly DirectingRuleVersion[] = [
  rule({
    condition: predicate('shot.rights_status', 'neq', 'cleared'),
    finding: finding(
      'nos.directing.finding.rights_not_cleared',
      '镜头权利尚未放行',
      'blocker',
      '权利依据必须在采用前明确为已放行。',
      '先完成权利审查或替换受限输入。',
    ),
    priority: 1000,
    requiredInputFieldIds: ['shot.rights_status'],
    ruleId: 'nos.directing.rule.rights_clearance',
    ruleType: 'hard_constraint',
    title: '镜头权利放行',
  }),
  rule({
    condition: predicate('shot.technical_capability_satisfied', 'eq', false),
    finding: finding(
      'nos.directing.finding.technical_capability_missing',
      '技术能力不满足',
      'blocker',
      '当前执行能力无法满足锁定镜头合同。',
      '更换可满足能力的工作流，或正式调整镜头合同。',
    ),
    priority: 950,
    requiredInputFieldIds: ['shot.technical_capability_satisfied'],
    ruleId: 'nos.directing.rule.technical_capability',
    ruleType: 'hard_constraint',
    title: '技术能力满足',
  }),
  rule({
    condition: predicate('shot.duration_frames', 'lte', 0),
    finding: finding(
      'nos.directing.finding.non_positive_duration',
      '镜头时长无效',
      'blocker',
      '镜头生产合同必须使用正整数帧时长。',
      '设置大于零的目标时长并重新验证。',
    ),
    priority: 900,
    requiredInputFieldIds: ['shot.duration_frames'],
    ruleId: 'nos.directing.rule.positive_duration',
    ruleType: 'domain_invariant',
    title: '镜头时长为正',
  }),
  rule({
    applicability: predicate('scene.character_count', 'gte', 2),
    condition: predicate('scene.spatial_axis_defined', 'neq', true),
    finding: finding(
      'nos.directing.finding.spatial_axis_missing',
      '多人场景缺少空间轴线',
      'warning',
      '多人调度尚未给出可用于连续性检查的空间轴线。',
      '建立轴线，或在后续记录有意破坏及保护措施。',
    ),
    priority: 600,
    requiredInputFieldIds: ['scene.character_count', 'scene.spatial_axis_defined'],
    ruleId: 'nos.directing.rule.multi_character_axis',
    ruleType: 'diagnostic',
    title: '多人场景空间轴线',
  }),
  rule({
    applicability: predicate('scene.has_dialogue', 'eq', true),
    condition: predicate('coverage.has_master', 'eq', false),
    finding: finding(
      'nos.directing.finding.dialogue_master_missing',
      '对白场景缺少 Master 覆盖',
      'warning',
      '对白场景没有提供用于空间与表演连续性的 Master 备选。',
      '评估增加 Master、双人镜头或其他可剪辑保护覆盖。',
      ['若明确采用限制性视点，可记录理由并使用替代覆盖。'],
    ),
    priority: 400,
    requiredInputFieldIds: ['coverage.has_master', 'scene.has_dialogue'],
    ruleId: 'nos.directing.rule.dialogue_master_coverage',
    ruleType: 'recommendation',
    title: '对白场景 Master 覆盖',
  }),
  rule({
    condition: predicate('coverage.beat_coverage_complete', 'eq', false),
    finding: finding(
      'nos.directing.finding.beat_coverage_incomplete',
      '戏剧节拍覆盖不完整',
      'warning',
      '存在尚未被镜头或声音计划覆盖的锁定戏剧节拍。',
      '补充覆盖或明确提交上游变更提案。',
    ),
    priority: 700,
    requiredInputFieldIds: ['coverage.beat_coverage_complete'],
    ruleId: 'nos.directing.rule.beat_coverage',
    ruleType: 'diagnostic',
    title: '戏剧节拍覆盖完整',
  }),
];

const attentionRule = rule({
  condition: predicate('shot.has_attention_target', 'eq', false),
  finding: finding(
    'nos.directing.finding.attention_target_missing',
    '镜头注意目标未明确',
    'info',
    '镜头尚未声明希望观众优先感知的对象或信息。',
    '为镜头补充注意目标，或保留为开放探索项。',
  ),
  priority: 200,
  requiredInputFieldIds: ['shot.has_attention_target'],
  ruleId: 'nos.directing.rule.attention_target',
  ruleType: 'ranking_feature',
  title: '镜头注意目标',
});

export function createCoreCinematicVocabularyRelease(
  version: 1 | 2 = 2,
): CinematicVocabularyRelease {
  const medium = concept(
    'nos.cinema.camera.shot_scale.medium',
    'nos.cinema.scheme.camera',
    '中景',
    'Medium shot',
    '以人物上半身及手部行动为主要范围，兼顾表情、动作与附近空间关系；不等同于展示整间空间的全景。',
    SOURCES.afi,
    { broaderConceptIds: ['nos.cinema.camera.shot_scale'] },
  );
  const released =
    version === 1
      ? concepts
      : [
          ...concepts.map((item) =>
            item.conceptId === 'nos.cinema.camera.shot_scale'
              ? { ...item, narrowerConceptIds: [...item.narrowerConceptIds, medium.conceptId] }
              : item,
          ),
          medium,
        ];
  const normalized = [...released].sort((left, right) =>
    left.conceptId.localeCompare(right.conceptId),
  );
  assertValidCinematicConcepts(normalized);
  return cinematicVocabularyReleaseSchema.parse({
    concepts: normalized,
    contentHash: hash(normalized),
    packageId: 'nos.library.cinematic-vocabulary',
    publishedAt: version === 1 ? CORE_DIRECTING_KNOWLEDGE_PUBLISHED_AT : '2026-09-20T00:00:00.000Z',
    schemaVersion: 1,
    shapeVersion: 'nos.cinematic-vocabulary-shape:v1',
    status: 'published',
    version,
    vocabularyReleaseId:
      version === 1 ? 'nos.library.cinematic-vocabulary:v1' : CORE_CINEMATIC_VOCABULARY_RELEASE_ID,
  });
}

export function createFoundationDirectingRulePackReleases(): readonly DirectingRulePackRelease[] {
  const v1 = release(
    FOUNDATION_DIRECTING_RULE_PACK_V1_RELEASE_ID,
    1,
    null,
    v1Rules,
    '建立 P0 权利、技术、时长、空间与覆盖基础规则。',
  );
  const v2 = release(
    FOUNDATION_DIRECTING_RULE_PACK_V2_RELEASE_ID,
    2,
    v1.releaseId,
    [...v1Rules, attentionRule],
    '新增镜头注意目标弱排序特征，不改变 v1 规则版本。',
  );
  assertValidRulePack(v1, CORE_DIRECTING_FIELD_REGISTRY);
  assertValidRulePack(v2, CORE_DIRECTING_FIELD_REGISTRY);
  return [v1, v2];
}

export function createCoreDirectingKnowledgeCatalog(version: 1 | 2 = 2): DirectingKnowledgeCatalog {
  return directingKnowledgeCatalogSchema.parse({
    evaluatorVersion: DIRECTING_RULE_EVALUATOR_VERSION,
    fieldRegistry: [...CORE_DIRECTING_FIELD_REGISTRY].sort((a, b) =>
      a.fieldId.localeCompare(b.fieldId),
    ),
    recommendedRulePackReleaseId: FOUNDATION_DIRECTING_RULE_PACK_V2_RELEASE_ID,
    rulePackReleases: createFoundationDirectingRulePackReleases(),
    vocabularyRelease: createCoreCinematicVocabularyRelease(version),
  });
}

export function assertValidCinematicConcepts(values: readonly CinematicConcept[]): void {
  const byId = uniqueMap(values, (item) => item.conceptId, 'Cinematic Concept');
  for (const conceptValue of values) {
    const preferredLocales = conceptValue.prefLabels.map((label) => label.locale);
    if (
      !preferredLocales.includes('zh-CN') ||
      new Set(preferredLocales).size !== preferredLocales.length
    ) {
      throw new Error('Cinematic Concept preferred labels must contain unique zh-CN labels.');
    }
    for (const relatedId of [
      ...conceptValue.broaderConceptIds,
      ...conceptValue.narrowerConceptIds,
      ...conceptValue.relatedConceptIds,
      ...conceptValue.replacedByConceptIds,
    ]) {
      if (!byId.has(relatedId) || relatedId === conceptValue.conceptId) {
        throw new Error('Cinematic Concept contains an invalid relation.');
      }
    }
    for (const broaderId of conceptValue.broaderConceptIds) {
      if (!byId.get(broaderId)?.narrowerConceptIds.includes(conceptValue.conceptId)) {
        throw new Error('Cinematic Concept broader/narrower relations must be symmetric.');
      }
    }
    for (const narrowerId of conceptValue.narrowerConceptIds) {
      if (!byId.get(narrowerId)?.broaderConceptIds.includes(conceptValue.conceptId)) {
        throw new Error('Cinematic Concept narrower/broader relations must be symmetric.');
      }
    }
    if (!conceptValue.deprecated && conceptValue.replacedByConceptIds.length > 0) {
      throw new Error('Only deprecated Cinematic Concepts can declare replacements.');
    }
  }
}

export function assertValidRulePack(
  releaseValue: DirectingRulePackRelease,
  fields: readonly DirectingFieldDefinition[],
): void {
  const fieldById = uniqueMap(fields, (item) => item.fieldId, 'Directing Field');
  const ruleById = uniqueMap(releaseValue.rules, (item) => item.ruleId, 'Directing Rule');
  uniqueMap(releaseValue.rules, (item) => item.ruleVersionId, 'Directing Rule Version');
  for (const ruleValue of releaseValue.rules) {
    if (
      (ruleValue.ruleType === 'hard_constraint' || ruleValue.ruleType === 'domain_invariant') &&
      ruleValue.overridePolicy !== 'never'
    ) {
      throw new Error('Hard constraints and domain invariants cannot allow creative overrides.');
    }
    const referencedFields = new Set<string>();
    validateCondition(ruleValue.applicability, fieldById, referencedFields, 0);
    validateCondition(ruleValue.condition, fieldById, referencedFields, 0);
    for (const fieldId of ruleValue.requiredInputFieldIds) {
      if (!fieldById.has(fieldId)) throw new Error('Directing Rule requires an unknown field.');
    }
    for (const fieldId of referencedFields) {
      if (!ruleValue.requiredInputFieldIds.includes(fieldId as never)) {
        throw new Error('Directing Rule condition field must be declared as required input.');
      }
    }
    for (const otherRuleId of [...ruleValue.dependsOnRuleIds, ...ruleValue.conflictsWithRuleIds]) {
      if (!ruleById.has(otherRuleId) || otherRuleId === ruleValue.ruleId) {
        throw new Error('Directing Rule contains an invalid rule relation.');
      }
    }
  }
  assertAcyclicDependencies(ruleById);
  const expectedHash = directingRulePackContentHash(releaseValue.rules);
  if (releaseValue.contentHash !== expectedHash)
    throw new Error('RulePack content hash is invalid.');
}

export function createCoreDirectingKnowledgeSeedSql(): string {
  // Historical migration bytes stay immutable; v2 is installed by a later migration.
  const catalog = createCoreDirectingKnowledgeCatalog(1);
  const vocabulary = catalog.vocabularyRelease;
  const conceptRows = vocabulary.concepts
    .map(
      (item) =>
        `(${sql(item.conceptId)}, ${sql(item.schemeId)}, ${sql(vocabulary.vocabularyReleaseId)})`,
    )
    .join(',\n        ');
  const conceptVersionRows = vocabulary.concepts
    .map(
      (item) =>
        `(${sql(vocabulary.vocabularyReleaseId)}, ${sql(item.conceptId)}, ${sql(JSON.stringify(item))})`,
    )
    .join(',\n        ');
  const fieldRows = catalog.fieldRegistry
    .map(
      (item) =>
        `(${sql(item.fieldId)}, ${sql(item.fieldType)}, ${sql(item.ownerContext)}, ${sql(JSON.stringify(item))})`,
    )
    .join(',\n        ');
  const releaseRows = catalog.rulePackReleases
    .map(
      (item) =>
        `(${sql(item.releaseId)}, ${sql(item.packageId)}, ${item.version}, ${sql(item.parentReleaseId)}, ${item.schemaVersion}, ${sql(item.status)}, ${sql(item.contentHash)}, ${sql(item.changeSummary)}, ${sql(item.compatibilityDeclaration)}, ${sql(item.publishedAt)})`,
    )
    .join(',\n        ');
  const allRuleVersions = [
    ...new Map(
      catalog.rulePackReleases
        .flatMap((item) => item.rules)
        .map((item) => [item.ruleVersionId, item]),
    ).values(),
  ];
  const ruleRows = allRuleVersions
    .map(
      (item) =>
        `(${sql(item.ruleVersionId)}, ${sql(item.ruleId)}, ${item.version}, ${sql(item.ruleType)}, ${sql(JSON.stringify(item))})`,
    )
    .join(',\n        ');
  const memberRows = catalog.rulePackReleases
    .flatMap((releaseValue) =>
      releaseValue.rules.map(
        (item, ordinal) =>
          `(${sql(releaseValue.releaseId)}, ${sql(item.ruleVersionId)}, ${ordinal})`,
      ),
    )
    .join(',\n        ');
  return `
    INSERT INTO library_cinematic_vocabulary_releases (
      vocabulary_release_id, package_id, version, schema_version, shape_version,
      status, content_hash, published_at
    ) VALUES (
      ${sql(vocabulary.vocabularyReleaseId)}, ${sql(vocabulary.packageId)}, ${vocabulary.version},
      ${vocabulary.schemaVersion}, ${sql(vocabulary.shapeVersion)}, ${sql(vocabulary.status)},
      ${sql(vocabulary.contentHash)}, ${sql(vocabulary.publishedAt)}
    );

    INSERT INTO library_cinematic_concepts (
      concept_id, scheme_id, created_in_vocabulary_release_id
    ) VALUES
      ${conceptRows};

    INSERT INTO library_cinematic_concept_versions (
      vocabulary_release_id, concept_id, snapshot_json
    ) VALUES
      ${conceptVersionRows};

    INSERT INTO library_directing_field_registry (
      field_id, field_type, owner_context, definition_json
    ) VALUES
      ${fieldRows};

    INSERT INTO library_directing_rule_pack_releases (
      release_id, package_id, version, parent_release_id, schema_version,
      status, content_hash, change_summary, compatibility_declaration, published_at
    ) VALUES
      ${releaseRows};

    INSERT INTO library_directing_rule_versions (
      rule_version_id, rule_id, version, rule_type, snapshot_json
    ) VALUES
      ${ruleRows};

    INSERT INTO library_directing_rule_pack_members (
      release_id, rule_version_id, ordinal
    ) VALUES
      ${memberRows};
  `;
}

export function createCinematicVocabularyV2SeedSql(): string {
  const release = createCoreCinematicVocabularyRelease(2);
  return `
    INSERT INTO library_cinematic_vocabulary_releases (vocabulary_release_id, package_id, version, schema_version, shape_version, status, content_hash, published_at)
    VALUES (${sql(release.vocabularyReleaseId)}, ${sql(release.packageId)}, ${release.version}, ${release.schemaVersion}, ${sql(release.shapeVersion)}, ${sql(release.status)}, ${sql(release.contentHash)}, ${sql(release.publishedAt)});
    INSERT OR IGNORE INTO library_cinematic_concepts (concept_id, scheme_id, created_in_vocabulary_release_id) VALUES ${release.concepts.map((item) => `(${sql(item.conceptId)}, ${sql(item.schemeId)}, ${sql(release.vocabularyReleaseId)})`).join(',')};
    INSERT INTO library_cinematic_concept_versions (vocabulary_release_id, concept_id, snapshot_json) VALUES ${release.concepts.map((item) => `(${sql(release.vocabularyReleaseId)}, ${sql(item.conceptId)}, ${sql(JSON.stringify(item))})`).join(',')};
  `;
}

function concept(
  conceptId: string,
  schemeId: CinematicConcept['schemeId'],
  zhLabel: string,
  enLabel: string,
  definition: string,
  source: (typeof SOURCES)[keyof typeof SOURCES],
  relations: Partial<
    Pick<CinematicConcept, 'broaderConceptIds' | 'narrowerConceptIds' | 'relatedConceptIds'>
  > = {},
): CinematicConcept {
  return {
    altLabels: [],
    broaderConceptIds: relations.broaderConceptIds ?? [],
    conceptId,
    definition,
    deprecated: false,
    evidenceRefs: [evidence(source)],
    hiddenLabels: [],
    narrowerConceptIds: relations.narrowerConceptIds ?? [],
    nonMeaning: '该术语只描述电影语言概念，不自动规定项目选择、观众实际效果或叙事正典。',
    prefLabels: [
      { locale: 'zh-CN', value: zhLabel },
      { locale: 'en', value: enLabel },
    ],
    relatedConceptIds: relations.relatedConceptIds ?? [],
    replacedByConceptIds: [],
    schemeId,
    scopeNote: '用于导演分析、镜头计划、检索、解释和规则引用。',
  };
}

function evidence(source: (typeof SOURCES)[keyof typeof SOURCES]) {
  return { citation: source[1], evidenceId: source[0], level: source[2], sourceUrl: source[3] };
}

function field(
  fieldId: DirectingFieldDefinition['fieldId'],
  fieldType: DirectingFieldDefinition['fieldType'],
  label: string,
  ownerContext: DirectingFieldDefinition['ownerContext'],
  allowedValues: readonly string[] = [],
): DirectingFieldDefinition {
  return {
    allowedValues: [...allowedValues],
    description: `${label} 提供的版本化规则输入字段。`,
    fieldId,
    fieldType,
    ownerContext,
  };
}

function predicate(
  fieldId: DirectingFieldDefinition['fieldId'],
  operator: Extract<DirectingCondition, { kind: 'predicate' }>['operator'],
  value: boolean | number | string,
): DirectingCondition {
  return { fieldId, kind: 'predicate', operator, value };
}

function finding(
  code: string,
  title: string,
  severity: DirectingRuleVersion['finding']['severity'],
  explanation: string,
  suggestion: string,
  alternatives: readonly string[] = [],
): DirectingRuleVersion['finding'] {
  return {
    alternatives: [...alternatives],
    code,
    explanation,
    rankingWeight: null,
    severity,
    suggestion,
    title,
  };
}

function rule(input: {
  readonly applicability?: DirectingCondition;
  readonly condition: DirectingCondition;
  readonly finding: DirectingRuleVersion['finding'];
  readonly priority: number;
  readonly requiredInputFieldIds: DirectingRuleVersion['requiredInputFieldIds'];
  readonly ruleId: string;
  readonly ruleType: DirectingRuleVersion['ruleType'];
  readonly title: string;
}): DirectingRuleVersion {
  return {
    applicability: input.applicability ?? {
      fieldId: input.requiredInputFieldIds[0]!,
      kind: 'known',
    },
    confidence:
      input.ruleType === 'hard_constraint' || input.ruleType === 'domain_invariant' ? 1 : 0.75,
    conflictGroupId: null,
    conflictsWithRuleIds: [],
    condition: input.condition,
    counterexamples: [],
    dependsOnRuleIds: [],
    evidenceRefs: [
      evidence(input.ruleType === 'hard_constraint' ? SOURCES.movielabs : SOURCES.asc),
    ],
    examples: [],
    finding: input.finding,
    hitPolicy: 'collect',
    lastReviewedAt: CORE_DIRECTING_KNOWLEDGE_PUBLISHED_AT,
    limitations: ['规则只评估已注册结构化输入，不推断缺失项目事实。'],
    overridePolicy:
      input.ruleType === 'hard_constraint' || input.ruleType === 'domain_invariant'
        ? 'never'
        : 'reason-required',
    priority: input.priority,
    requiredInputFieldIds: input.requiredInputFieldIds,
    ruleId: input.ruleId,
    ruleType: input.ruleType,
    ruleVersionId: `${input.ruleId}:v1`,
    schemaVersion: 1,
    title: input.title,
    version: 1,
  };
}

function release(
  releaseId: string,
  version: number,
  parentReleaseId: string | null,
  rules: readonly DirectingRuleVersion[],
  changeSummary: string,
): DirectingRulePackRelease {
  const normalized = normalizeRules(rules);
  return directingRulePackReleaseSchema.parse({
    changeSummary,
    compatibilityDeclaration: '只新增或复用稳定 RuleVersion；旧 Release 和既有评估结果保持可解释。',
    contentHash: directingRulePackContentHash(normalized),
    packageId: 'nos.library.directing-rule-pack.foundation',
    parentReleaseId,
    publishedAt: CORE_DIRECTING_KNOWLEDGE_PUBLISHED_AT,
    releaseId,
    rules: normalized,
    schemaVersion: 1,
    status: 'published',
    version,
  });
}

function normalizeRules(values: readonly DirectingRuleVersion[]): DirectingRuleVersion[] {
  return [...values].sort((left, right) => left.ruleId.localeCompare(right.ruleId));
}

export function directingRulePackContentHash(values: readonly DirectingRuleVersion[]): string {
  return hash(normalizeRules(values));
}

function validateCondition(
  condition: DirectingCondition,
  fieldById: ReadonlyMap<string, DirectingFieldDefinition>,
  referencedFields: Set<string>,
  depth: number,
): void {
  if (depth > 12) throw new Error('Directing Rule condition nesting is too deep.');
  if (condition.kind === 'all' || condition.kind === 'any') {
    for (const child of condition.expressions)
      validateCondition(child, fieldById, referencedFields, depth + 1);
    return;
  }
  if (condition.kind === 'not') {
    validateCondition(condition.expression, fieldById, referencedFields, depth + 1);
    return;
  }
  const fieldValue = fieldById.get(condition.fieldId);
  if (fieldValue === undefined) throw new Error('Directing Rule references an unknown field.');
  referencedFields.add(condition.fieldId);
  if (condition.kind === 'known') return;
  validatePredicate(fieldValue, condition.operator, condition.value);
}

function validatePredicate(
  fieldValue: DirectingFieldDefinition,
  operator: Extract<DirectingCondition, { kind: 'predicate' }>['operator'],
  expected: boolean | number | string | readonly (boolean | number | string)[],
): void {
  if (
    (operator === 'gt' || operator === 'gte' || operator === 'lt' || operator === 'lte') &&
    fieldValue.fieldType !== 'number'
  ) {
    throw new Error('Ordered Directing Rule comparison requires a number field.');
  }
  if (operator === 'in' && !Array.isArray(expected))
    throw new Error('The in operator requires an array.');
  if (operator === 'contains' && fieldValue.fieldType !== 'string')
    throw new Error('The contains operator requires a string field.');
  const values = Array.isArray(expected) ? expected : [expected];
  if (values.some((item) => typeof item !== fieldValue.fieldType)) {
    throw new Error('Directing Rule predicate value does not match its field type.');
  }
  if (
    fieldValue.allowedValues.length > 0 &&
    values.some((item) => typeof item !== 'string' || !fieldValue.allowedValues.includes(item))
  ) {
    throw new Error('Directing Rule predicate uses a value outside the field registry.');
  }
}

function assertAcyclicDependencies(ruleById: ReadonlyMap<string, DirectingRuleVersion>): void {
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (ruleId: string): void => {
    if (visiting.has(ruleId)) throw new Error('Directing Rule dependencies must be acyclic.');
    if (visited.has(ruleId)) return;
    visiting.add(ruleId);
    for (const dependency of ruleById.get(ruleId)?.dependsOnRuleIds ?? []) visit(dependency);
    visiting.delete(ruleId);
    visited.add(ruleId);
  };
  for (const ruleId of ruleById.keys()) visit(ruleId);
}

function uniqueMap<T>(
  values: readonly T[],
  key: (value: T) => string,
  label: string,
): Map<string, T> {
  const result = new Map<string, T>();
  for (const value of values) {
    const itemKey = key(value);
    if (result.has(itemKey)) throw new Error(`${label} IDs must be unique.`);
    result.set(itemKey, value);
  }
  return result;
}

function hash(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function sql(value: string | null): string {
  return value === null ? 'NULL' : `'${value.replaceAll("'", "''")}'`;
}
