import { Type, ReferenceSchema, LocalRefSchema, IdempotencyKeySchema, type Static, type TObject } from '../common/index.js';
import { OntologySchema, EntityTypeSchema } from '../ontology/index.js';
import { StoryDataSchema } from '../story/index.js';
import { CharacterDataSchema } from '../characters/index.js';
import { LocationDataSchema } from '../world/index.js';
import { EventDataSchema, PlotlineDataSchema } from '../plot/index.js';
import { SceneDataSchema, EpisodeDataSchema, SceneEditOperationSchema } from '../script/index.js';
import { SourceDataSchema, IntentDataSchema, UserDecisionDataSchema, OpenQuestionDataSchema } from '../knowledge/index.js';
import { IPBibleDataSchema, SeasonDataSchema, CharacterStateDataSchema, StoryThreadDataSchema } from '../series/index.js';
import { AdaptationPlanDataSchema, DevelopmentProposalDataSchema } from '../development/index.js';
export const entitySchemas = { AdaptationPlan: AdaptationPlanDataSchema, DevelopmentProposal: DevelopmentProposalDataSchema, IPBible: IPBibleDataSchema, Season: SeasonDataSchema, CharacterState: CharacterStateDataSchema, StoryThread: StoryThreadDataSchema, StoryPlan: StoryDataSchema, Character: CharacterDataSchema, Location: LocationDataSchema, Event: EventDataSchema, Plotline: PlotlineDataSchema, Scene: SceneDataSchema, Episode: EpisodeDataSchema, Source: SourceDataSchema, CreativeIntent: IntentDataSchema, UserDecision: UserDecisionDataSchema, OpenQuestion: OpenQuestionDataSchema };
const variant = <K extends string, S extends TObject>(entityType: K, data: S) => Type.Object({ entityType: Type.Literal(entityType), data }, { additionalProperties: false });
export const EntityPayloadSchema = Type.Union([
  variant('AdaptationPlan', AdaptationPlanDataSchema), variant('DevelopmentProposal', DevelopmentProposalDataSchema),
  variant('IPBible', IPBibleDataSchema), variant('Season', SeasonDataSchema), variant('CharacterState', CharacterStateDataSchema), variant('StoryThread', StoryThreadDataSchema),
  variant('StoryPlan', StoryDataSchema), variant('Character', CharacterDataSchema), variant('Location', LocationDataSchema), variant('Event', EventDataSchema), variant('Plotline', PlotlineDataSchema), variant('Scene', SceneDataSchema), variant('Episode', EpisodeDataSchema), variant('Source', SourceDataSchema), variant('CreativeIntent', IntentDataSchema), variant('UserDecision', UserDecisionDataSchema), variant('OpenQuestion', OpenQuestionDataSchema),
]);
export type EntityPayload = Static<typeof EntityPayloadSchema>;
// Each update is still a discriminated business schema, never an arbitrary JSON patch.
export const EntityUpdateSchema = Type.Union([
  variant('AdaptationPlan', Type.Partial(AdaptationPlanDataSchema)), variant('DevelopmentProposal', Type.Partial(DevelopmentProposalDataSchema)),
  variant('IPBible', Type.Partial(IPBibleDataSchema)), variant('Season', Type.Partial(SeasonDataSchema)),
  variant('CharacterState', Type.Partial(CharacterStateDataSchema)), variant('StoryThread', Type.Partial(StoryThreadDataSchema)),
  variant('StoryPlan', Type.Partial(StoryDataSchema)), variant('Character', Type.Partial(CharacterDataSchema)),
  variant('Location', Type.Partial(LocationDataSchema)), variant('Event', Type.Partial(EventDataSchema)),
  variant('Plotline', Type.Partial(PlotlineDataSchema)), variant('Scene', Type.Partial(SceneDataSchema)),
  variant('Episode', Type.Partial(EpisodeDataSchema)),
  variant('Source', Type.Partial(SourceDataSchema)), variant('CreativeIntent', Type.Partial(IntentDataSchema)),
  variant('UserDecision', Type.Partial(UserDecisionDataSchema)), variant('OpenQuestion', Type.Partial(OpenQuestionDataSchema)),
]);
export const EntityRecordSchema = Type.Object({ entityRef: ReferenceSchema, recordRevision: ReferenceSchema, payload: EntityPayloadSchema,
  coverage: Type.Union([Type.Literal('unlinked'), Type.Literal('partial')]), clientId: ReferenceSchema,
  contextVersions: Type.Optional(Type.Array(Type.Object({ entityRef: ReferenceSchema, recordRevision: ReferenceSchema }, { additionalProperties: false }))),
  // Legacy judgment metadata is decoded for history only.
  confirmation: Type.Optional(Type.Union([
    Type.Object({ decisionRef: ReferenceSchema, evidenceVersions: Type.Array(Type.Object({ entityRef: ReferenceSchema, recordRevision: ReferenceSchema }, { additionalProperties: false })) }, { additionalProperties: false }),
    Type.Object({ ruleId: Type.Union([Type.Literal('literal_discussion_scope@1'), Type.Literal('literal_explicit_decision@1')]), evidenceVersions: Type.Array(Type.Object({ entityRef: ReferenceSchema, recordRevision: ReferenceSchema }, { additionalProperties: false })) }, { additionalProperties: false }),
  ])),
  pendingReview: Type.Optional(Type.Object({
    reason: Type.Union([Type.Literal('uncertain'), Type.Literal('unavailable'), Type.Literal('not_confirmed'), Type.Literal('decision_pending')]),
    decisionRef: Type.Optional(ReferenceSchema),
    evidenceVersions: Type.Array(Type.Object({ entityRef: ReferenceSchema, recordRevision: ReferenceSchema }, { additionalProperties: false })),
  }, { additionalProperties: false })),
}, { additionalProperties: false });
export const ClaimInputSchema = Type.Object({
  subjectRef: ReferenceSchema, predicate: Type.String({ minLength: 1, maxLength: 100 }),
  object: Type.Union([Type.Object({ kind: Type.Literal('reference'), entityRef: ReferenceSchema }, { additionalProperties: false }), Type.Object({ kind: Type.Literal('text'), value: Type.String({ minLength: 1, maxLength: 4000 }) }, { additionalProperties: false })]),
  text: Type.String({ minLength: 1, maxLength: 4000, description: '这条具体断言的完整文字，供阅读及证据检查使用。' }),
  perspective: Type.Object({ kind: Type.Union([Type.Literal('world'), Type.Literal('belief'), Type.Literal('hypothesis'), Type.Literal('rumor'), Type.Literal('dream')]), characterRef: Type.Optional(ReferenceSchema) }, { additionalProperties: false }),
  narrativeScope: Type.Object({ sceneRef: Type.Optional(ReferenceSchema), eventRef: Type.Optional(ReferenceSchema), timeLabel: Type.Optional(Type.String({ minLength: 1, maxLength: 500 })) }, { additionalProperties: false }),
  status: Type.Union([Type.Literal('draft'), Type.Literal('proposed'), Type.Literal('adopted'), Type.Literal('rejected')]),
  evidenceRefs: Type.Array(ReferenceSchema, { maxItems: 12, uniqueItems: true, description: '仅引用 Source 或 UserDecision 作为文字依据，不能引用 OpenQuestion、人物或其他业务对象。业务对象之间的依赖写在断言主客体；来源原文另存为 Source。虚构创作可以引用 inference 来源，由客户端 LLM 判断采用；不得冒充真实用户原话或网页摘录。' }),
}, { additionalProperties: false });
export const ClaimRecordSchema = Type.Object({ claimRef: ReferenceSchema, recordRevision: ReferenceSchema, claim: ClaimInputSchema,
  origin: Type.Optional(Type.Union([
    Type.Object({ kind: Type.Literal('scene_structure'), sceneRef: ReferenceSchema }, { additionalProperties: false }),
    Type.Object({ kind: Type.Literal('entity_structure'), entityRef: ReferenceSchema }, { additionalProperties: false }),
  ])),
  evidenceVersions: Type.Array(Type.Object({ entityRef: ReferenceSchema, recordRevision: ReferenceSchema }, { additionalProperties: false })),
  decisionRefs: Type.Array(ReferenceSchema), clientId: ReferenceSchema,
}, { additionalProperties: false });
export const ContentSnapshotSchema = Type.Object({ scopeRef: ReferenceSchema, revision: ReferenceSchema, ontology: OntologySchema, entities: Type.Array(EntityRecordSchema), claims: Type.Array(ClaimRecordSchema) }, { additionalProperties: false });
const LocalRef = LocalRefSchema;
export const ChangesCommitInputSchema = Type.Object({ scopeRef: ReferenceSchema, expectedRevision: ReferenceSchema, idempotencyKey: IdempotencyKeySchema,
  summary: Type.String({ minLength: 1, maxLength: 1000 }),
  operations: Type.Array(Type.Union([
    SceneEditOperationSchema,
    Type.Object({ action: Type.Literal('ontology_upgrade'), namespace: Type.Literal('narrativeos.filmmaking'), version: Type.Union([Type.Literal('0.2.0'), Type.Literal('0.3.0'), Type.Literal('0.4.0')]) }, { additionalProperties: false, description: '显式采用服务已安装的新版本体；须单独提交，不改写旧版本。' }),
    Type.Object({ action: Type.Literal('restore_revision'), revision: ReferenceSchema }, { additionalProperties: false }),
    Type.Object({ action: Type.Literal('entity_create'), localRef: LocalRef, payload: EntityPayloadSchema }, { additionalProperties: false }),
    Type.Object({ action: Type.Literal('entity_replace'), entityRef: ReferenceSchema, payload: EntityPayloadSchema, description: Type.Optional(Type.String({ maxLength: 500 })) }, { additionalProperties: false }),
    Type.Object({ action: Type.Literal('entity_update'), entityRef: ReferenceSchema, changes: EntityUpdateSchema }, { additionalProperties: false }),
    Type.Object({ action: Type.Literal('claim_create'), localRef: LocalRef, claim: ClaimInputSchema }, { additionalProperties: false }),
    Type.Object({ action: Type.Literal('claim_replace'), claimRef: ReferenceSchema, claim: ClaimInputSchema }, { additionalProperties: false }),
  ]), { minItems: 1, maxItems: 64 }),
}, { additionalProperties: false });
export const ChangesCommitOutputSchema = Type.Object({ scopeRef: ReferenceSchema, revision: ReferenceSchema, created: Type.Array(Type.Object({ localRef: LocalRef, ref: ReferenceSchema }, { additionalProperties: false })), changedRefs: Type.Array(ReferenceSchema), reviewRefs: Type.Array(ReferenceSchema), replayed: Type.Boolean() }, { additionalProperties: false });
export const ContentReadInputSchema = Type.Object({ scopeRef: ReferenceSchema, revision: Type.Optional(ReferenceSchema), entityRef: Type.Optional(ReferenceSchema), after: Type.Optional(ReferenceSchema), limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 20 })),
  episodeRef: Type.Optional(Type.Union([ReferenceSchema, Type.Null()], { description: '只读本集场次；null 只读未分集场次。' })),
  relatedToRef: Type.Optional(ReferenceSchema), entityTypes: Type.Optional(Type.Array(EntityTypeSchema, { minItems: 1, maxItems: 17, uniqueItems: true })),
  query: Type.Optional(Type.String({ minLength: 1, maxLength: 200, description: '已存正文的逐字检索，不作语义补写。' })),
  detail: Type.Optional(Type.Union([Type.Literal('compact'), Type.Literal('full')], { description: '默认 compact 只返回本体标识及本页复核引用；full 包含完整本体。' })),
  claimsLimit: Type.Optional(Type.Integer({ minimum: 0, maximum: 200, description: '附带关联断言数量：默认 compact 为 10、full 为 200；只读正文可设 0。完整关系用 graph_query 按同一 revision 分页。' })),
}, { additionalProperties: false });
export const ReferenceSummarySchema = Type.Object({ entityRef: ReferenceSchema, entityType: Type.String(), title: Type.String() }, { additionalProperties: false });
export type ReferenceSummary = Static<typeof ReferenceSummarySchema>;
export const ContentReadOutputSchema = Type.Object({ scopeRef: ReferenceSchema, revision: ReferenceSchema, ontology: Type.Union([OntologySchema, Type.Pick(OntologySchema, ['namespace', 'version'])]), entities: Type.Array(EntityRecordSchema), references: Type.Array(ReferenceSummarySchema), nextCursor: Type.Union([ReferenceSchema, Type.Null()]), total: Type.Integer(), claims: Type.Array(ClaimRecordSchema), claimsTruncated: Type.Boolean(), claimsTotal: Type.Integer({ minimum: 0 }), reviewRefs: Type.Array(ReferenceSchema) }, { additionalProperties: false });
// Existing connected MCP clients retain their pre-upgrade output validators.
export const ConnectedContentReadOutputSchema = Type.Object({
  ...Type.Omit(ContentReadOutputSchema, ['claimsTotal']).properties, ontology: OntologySchema,
}, { additionalProperties: false });
export const ImpactInputSchema = Type.Object({ scopeRef: ReferenceSchema, entityRef: ReferenceSchema, maxDepth: Type.Optional(Type.Integer({ minimum: 1, maximum: 5 })) }, { additionalProperties: false });
export const ImpactOutputSchema = Type.Object({
  revision: ReferenceSchema,
  affected: Type.Array(Type.Object({ entityRef: ReferenceSchema, viaClaimRef: ReferenceSchema, depth: Type.Integer() }, { additionalProperties: false }), { description: '仅沿本体声明的显式依赖传播的对象。' }),
  truncated: Type.Boolean({ description: '显式依赖超出深度或数量上限。' }),
  evidenceAffected: Type.Array(Type.Object({ claimRef: ReferenceSchema, subjectRef: ReferenceSchema }, { additionalProperties: false }), { maxItems: 200, description: '直接在 evidenceRefs 中引用查询对象的非拒绝断言，来源修改时需要复核。不是自动认定断言错误，也不代表其主语和后续对象均须修改。' }),
  evidenceTruncated: Type.Boolean({ description: '直接证据引用超过 200 条，可用 graph_query 按查询对象的 entityRef 和本次 revision 分页读取相关断言，再按 evidenceRefs 核对。' }),
}, { additionalProperties: false });
export type EntityRecord = Static<typeof EntityRecordSchema>;
export type ClaimInput = Static<typeof ClaimInputSchema>;
export type ClaimRecord = Static<typeof ClaimRecordSchema>;
export type ContentSnapshot = Static<typeof ContentSnapshotSchema>;
export type ChangesCommitInput = Static<typeof ChangesCommitInputSchema>;
export type ChangesCommitOutput = Static<typeof ChangesCommitOutputSchema>;
export type ContentReadInput = Static<typeof ContentReadInputSchema>;
export type ContentReadOutput = Static<typeof ContentReadOutputSchema>;
export type ImpactInput = Static<typeof ImpactInputSchema>;
export type ImpactOutput = Static<typeof ImpactOutputSchema>;
export const GraphReadInputSchema = Type.Object({ scopeRef: ReferenceSchema, revision: Type.Optional(ReferenceSchema), entityRef: Type.Optional(ReferenceSchema), after: Type.Optional(ReferenceSchema), limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })) }, { additionalProperties: false });
export const GraphReadOutputSchema = Type.Object({ scopeRef: ReferenceSchema, revision: ReferenceSchema, claims: Type.Array(ClaimRecordSchema), references: Type.Array(ReferenceSummarySchema), nextCursor: Type.Union([ReferenceSchema, Type.Null()]), total: Type.Integer(), reviewRefs: Type.Array(ReferenceSchema) }, { additionalProperties: false });
export type GraphReadInput = Static<typeof GraphReadInputSchema>;
export type GraphReadOutput = Static<typeof GraphReadOutputSchema>;
