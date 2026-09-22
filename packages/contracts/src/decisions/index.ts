import { Type, type Static } from '../common/index.js';
const Text = Type.String({ minLength: 1, maxLength: 12000 });
export const DecisionRequestSchema = Type.Union([
  Type.Object({ scenario: Type.Literal('intent'), message: Text, context: Type.Optional(Text) }, { additionalProperties: false }),
  Type.Object({ scenario: Type.Literal('information_sufficiency'), nextStep: Text, knownContext: Text, unknowns: Type.Array(Text, { maxItems: 20 }) }, { additionalProperties: false }),
  Type.Object({ scenario: Type.Literal('evidence_support'), claim: Text, sourceExcerpt: Text }, { additionalProperties: false }),
  Type.Object({ scenario: Type.Literal('feedback_routing'), feedback: Text, targetText: Text }, { additionalProperties: false }),
]);
export type DecisionRequest = Static<typeof DecisionRequestSchema>;
