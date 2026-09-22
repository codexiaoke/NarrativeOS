import { Type, ReferenceSchema } from '../common/index.js';
export const SourceDataSchema = Type.Object({
  title: Type.String({ minLength: 1, maxLength: 200 }), kind: Type.Union([Type.Literal('web'), Type.Literal('user'), Type.Literal('inference')]),
  excerpt: Type.String({ minLength: 1, maxLength: 16000 }), url: Type.Optional(Type.String({ minLength: 1, maxLength: 2048 })),
  locator: Type.Optional(Type.String({ minLength: 1, maxLength: 1000 })), accessedAt: Type.Optional(Type.String({ minLength: 1, maxLength: 40 })),
}, { additionalProperties: false });
export const IntentDataSchema = Type.Object({ title: Type.String({ minLength: 1, maxLength: 200 }), text: Type.String({ minLength: 1, maxLength: 8000 }) }, { additionalProperties: false });
export const UserDecisionDataSchema = Type.Object({ title: Type.String({ minLength: 1, maxLength: 200 }), text: Type.String({ minLength: 1, maxLength: 8000 }), sourceRef: ReferenceSchema }, { additionalProperties: false });
export const OpenQuestionDataSchema = Type.Object({ question: Type.String({ minLength: 1, maxLength: 2000 }), options: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: 2000 }), { maxItems: 8 })), status: Type.Union([Type.Literal('open'), Type.Literal('resolved')]), resolution: Type.Optional(Type.String({ minLength: 1, maxLength: 4000 })), decisionRef: Type.Optional(ReferenceSchema) }, { additionalProperties: false });
