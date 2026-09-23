import { Type, ReferenceSchema, type Static } from '../common/index.js';
import { ClaimInputSchema, ReferenceSummarySchema } from '../changes/index.js';
const Text = Type.String({ minLength: 1, maxLength: 12000 });
const ContinuityClaimSchema = Type.Object({ claimRef: ReferenceSchema, recordRevision: ReferenceSchema, claim: ClaimInputSchema }, { additionalProperties: false });
export const DecisionRequestSchema = Type.Union([
  Type.Object({ scenario: Type.Literal('continuity'), first: ContinuityClaimSchema, second: ContinuityClaimSchema,
    references: Type.Array(ReferenceSummarySchema, { maxItems: 40 }),
    predicates: Type.Array(Type.Object({ name: Type.String(), description: Text }, { additionalProperties: false }), { minItems: 1, maxItems: 2 }),
  }, { additionalProperties: false }),
  Type.Object({ scenario: Type.Literal('intent'), message: Text, context: Type.Optional(Text) }, { additionalProperties: false }),
  Type.Object({ scenario: Type.Literal('information_sufficiency'), nextStep: Text, knownContext: Text, unknowns: Type.Array(Text, { maxItems: 20 }) }, { additionalProperties: false }),
  Type.Object({ scenario: Type.Literal('evidence_support'), claim: Text, sourceExcerpt: Type.String({ minLength: 1, maxLength: 48000 }) }, { additionalProperties: false }),
  Type.Object({ scenario: Type.Literal('feedback_routing'), feedback: Text, targetText: Text }, { additionalProperties: false }),
  Type.Object({ scenario: Type.Literal('user_confirmation'), decision: Text, originalUtterance: Type.String({ minLength: 1, maxLength: 16000 }),
    context: Type.Optional(Type.String({ minLength: 1, maxLength: 66000 })),
    question: Type.Optional(Type.Object({ text: Text, resolution: Text }, { additionalProperties: false })),
  }, { additionalProperties: false }),
]);
export type DecisionRequest = Static<typeof DecisionRequestSchema>;

const ProbabilitySchema = Type.Number({ minimum: 0, maximum: 1 });
export const ChoiceAnswerSchema = Type.Object({
  choice: Type.String(), probabilities: Type.Record(Type.String(), ProbabilitySchema), confidence: ProbabilitySchema,
}, { additionalProperties: false });
export const ProviderEvaluationSchema = Type.Union([
  Type.Object({
    status: Type.Literal('answered'), model: Type.String(), answer: ChoiceAnswerSchema,
    usage: Type.Object({ inputTokens: Type.Integer({ minimum: 0 }), outputTokens: Type.Integer({ minimum: 0 }) }, { additionalProperties: false }),
    elapsedMs: Type.Integer({ minimum: 0 }), attempts: Type.Integer({ minimum: 0 }),
  }, { additionalProperties: false }),
  Type.Object({
    status: Type.Literal('unavailable'),
    reason: Type.Union((['not_configured', 'invalid_credentials', 'invalid_request', 'rate_limited', 'timeout', 'network_error', 'invalid_response', 'provider_error'] as const).map(value => Type.Literal(value))),
    retryable: Type.Boolean(), elapsedMs: Type.Integer({ minimum: 0 }), attempts: Type.Integer({ minimum: 0 }),
  }, { additionalProperties: false }),
]);
export type ChoiceAnswer = Static<typeof ChoiceAnswerSchema>;
export type ProviderEvaluation = Static<typeof ProviderEvaluationSchema>;
export type DecisionFailure = Extract<ProviderEvaluation, { status: 'unavailable' }>['reason'];

export const DecisionEvaluateInputSchema = Type.Object({
  scopeRef: ReferenceSchema, expectedRevision: ReferenceSchema, request: DecisionRequestSchema,
}, { additionalProperties: false });
export const DecisionReadInputSchema = Type.Object({ scopeRef: ReferenceSchema, decisionRef: ReferenceSchema }, { additionalProperties: false });
export const DecisionRecordSchema = Type.Object({
  decisionRef: ReferenceSchema, scopeRef: ReferenceSchema, sourceRevision: ReferenceSchema,
  request: DecisionRequestSchema, profileVersion: Type.String(), createdAt: Type.String(),
  status: Type.Union([Type.Literal('decided'), Type.Literal('uncertain'), Type.Literal('unavailable')]),
  provider: ProviderEvaluationSchema,
}, { additionalProperties: false });
export const DecisionOutputSchema = Type.Object({
  record: DecisionRecordSchema, currentRevision: ReferenceSchema, isCurrent: Type.Boolean(), reused: Type.Boolean(),
}, { additionalProperties: false });
export type DecisionEvaluateInput = Static<typeof DecisionEvaluateInputSchema>;
export type DecisionReadInput = Static<typeof DecisionReadInputSchema>;
export type DecisionRecord = Static<typeof DecisionRecordSchema>;
export type DecisionOutput = Static<typeof DecisionOutputSchema>;

export const ResearchClaimCheckInputSchema = Type.Object({
  scopeRef: ReferenceSchema, expectedRevision: ReferenceSchema,
  claim: Text, sourceExcerpt: Type.String({ minLength: 1, maxLength: 16000 }),
}, { additionalProperties: false });
export const ResearchClaimCheckOutputSchema = Type.Object({
  revision: ReferenceSchema,
  verdict: Type.Union([Type.Literal('supported'), Type.Literal('needs_review'), Type.Literal('unavailable')]),
  reason: Type.Union([
    Type.Literal('direct_support'), Type.Literal('not_in_excerpt'), Type.Literal('conflicts_with_excerpt'),
    Type.Literal('low_confidence'), Type.Literal('provider_unavailable'),
  ]),
}, { additionalProperties: false });
export type ResearchClaimCheckInput = Static<typeof ResearchClaimCheckInputSchema>;
export type ResearchClaimCheckOutput = Static<typeof ResearchClaimCheckOutputSchema>;
