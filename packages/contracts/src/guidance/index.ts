import { Type, ReferenceSchema, type Static } from '../common/index.js';
const object = { additionalProperties: false } as const;
export const McpProfileSchema = Type.Union([Type.Literal('creation'), Type.Literal('full')]);
export type McpProfile = Static<typeof McpProfileSchema>;
export const GuidanceTopicSchema = Type.Union((['overview', 'start', 'script', 'shots', 'assets', 'recycle', 'review', 'video', 'editing', 'research', 'series', 'styles', 'operations'] as const).map(value => Type.Literal(value)));
export const GuideSummarySchema = Type.Object({ guideRef: ReferenceSchema, title: Type.String(), purpose: Type.String() }, object);
export const GuidanceTopicRecordSchema = Type.Object({ topic: GuidanceTopicSchema, title: Type.String(), purpose: Type.String(), guideRef: ReferenceSchema, actions: Type.Array(Type.String()) }, object);
export const GuidanceCatalogSchema = Type.Object({ resourceVersion: Type.String(), topics: Type.Array(GuidanceTopicRecordSchema, { minItems: 1, maxItems: 20 }) }, object);
export const GuidanceReadInputSchema = Type.Object({ topic: GuidanceTopicSchema,
  guideRef: Type.Optional(ReferenceSchema), resourceVersion: Type.Optional(Type.String({ description: '翻页时复用首次读取返回的资源版本。' })), offset: Type.Optional(Type.Integer({ minimum: 0 })),
  limit: Type.Optional(Type.Integer({ minimum: 1000, maximum: 16000 })) }, object);
export const GuidanceReadOutputSchema = Type.Object({ resourceVersion: Type.String(), topic: GuidanceTopicSchema, profile: McpProfileSchema,
  guideRef: ReferenceSchema, title: Type.String(), content: Type.String({ maxLength: 16000 }), offset: Type.Integer(), totalCharacters: Type.Integer(),
  nextOffset: Type.Union([Type.Integer(), Type.Null()]), relatedGuides: Type.Array(GuideSummarySchema), topics: Type.Array(GuidanceTopicRecordSchema),
  actions: Type.Array(Type.Object({ name: Type.String(), inCurrentProfile: Type.Boolean() }, object)), message: Type.String() }, object);
export const GuidanceHintSchema = Type.Object({ tool: Type.Literal('narrativeos_guide'), topic: GuidanceTopicSchema, message: Type.String() }, object);
export type GuidanceTopic = Static<typeof GuidanceTopicSchema>;
export type GuidanceCatalogData = Static<typeof GuidanceCatalogSchema>;
export type GuideSummary = Static<typeof GuideSummarySchema>;
export type GuidanceReadInput = Static<typeof GuidanceReadInputSchema>;
export type GuidanceReadOutput = Static<typeof GuidanceReadOutputSchema>;

export type GuidanceHint = Static<typeof GuidanceHintSchema>;
