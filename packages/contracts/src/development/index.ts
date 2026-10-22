import { StyleSelectionSchema } from '../styles/index.js';
import { Type, ReferenceSchema, type Static } from '../common/index.js';
const text = () => Type.Optional(Type.String({ minLength: 1, maxLength: 12000 }));
const refs = () => Type.Optional(Type.Array(ReferenceSchema, { maxItems: 40, uniqueItems: true }));
export const AdaptationPlanDataSchema = Type.Object({
  title: Type.String({ minLength: 1, maxLength: 200 }), medium: text(), scope: text(), brief: text(), retained: text(), changes: text(),
  sourceRefs: refs(),
  mappings: Type.Optional(Type.Array(Type.Object({
    sourceRef: ReferenceSchema,
    targetRefs: Type.Array(ReferenceSchema, { minItems: 1, maxItems: 40, uniqueItems: true }),
    approach: Type.Optional(Type.String({ minLength: 1, maxLength: 4000 })),
  }, { additionalProperties: false }), { maxItems: 100, description: '客户端明确记录的原文与剧本对应；一章可对应多场，一场可来自多段，不由软件推断。' })),
}, { additionalProperties: false });
export const DevelopmentProposalDataSchema = Type.Object({
  title: Type.String({ minLength: 1, maxLength: 200 }),
  status: Type.Optional(Type.Union(['draft', 'proposed', 'adopted', 'rejected'].map(value => Type.Literal(value)))),
  description: text(), rationale: text(), consequences: text(), openIssues: text(),
  contextRefs: refs(), sourceRefs: refs(), resultRefs: refs(),
  styleSelection: Type.Optional(StyleSelectionSchema),
}, { additionalProperties: false, description: '每个研发方向独立保存；状态由授权的客户端或用户明确填写，不以保存、生成或评分自动采用，也不自动重写关联正文。' });
export type AdaptationPlanData = Static<typeof AdaptationPlanDataSchema>;
export type DevelopmentProposalData = Static<typeof DevelopmentProposalDataSchema>;
