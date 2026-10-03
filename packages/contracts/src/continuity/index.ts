import { Type, ReferenceSchema, type Static } from '../common/index.js';
import { ClaimInputSchema, ReferenceSummarySchema } from '../changes/index.js';
export const ContinuityReportInputSchema = Type.Object({ scopeRef: ReferenceSchema, revision: Type.Optional(ReferenceSchema),
  episodeRefs: Type.Optional(Type.Array(ReferenceSchema, { minItems: 1, maxItems: 20, uniqueItems: true })),
  subjectRef: Type.Optional(ReferenceSchema), after: Type.Optional(Type.String({ minLength: 1, maxLength: 512 })),
  limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 20 })),
}, { additionalProperties: false });
const assertion = Type.Object({ claimRef: ReferenceSchema, recordRevision: ReferenceSchema, claim: ClaimInputSchema,
  episodeRefs: Type.Array(ReferenceSchema, { maxItems: 1000 }),
}, { additionalProperties: false });
const verdict = Type.Union((['locally_compatible', 'compatible', 'perspective_difference', 'temporal_difference', 'conflict', 'needs_review', 'unavailable', 'unchecked', 'stale'] as const).map(value => Type.Literal(value)));
export const ContinuityPairSchema = Type.Object({ first: assertion, second: assertion, verdict,
  method: Type.Union([Type.Literal('local'), Type.Literal('jev'), Type.Literal('none')]), message: Type.String(), decisionRef: Type.Optional(ReferenceSchema),
}, { additionalProperties: false });
export const ContinuityReportOutputSchema = Type.Object({ scopeRef: ReferenceSchema, revision: ReferenceSchema,
  coverage: Type.Object({ scenes: Type.Integer({ minimum: 0 }), scenesWithAssertions: Type.Integer({ minimum: 0 }), scenesWithoutAssertions: Type.Integer({ minimum: 0 }),
    manualAssertions: Type.Integer({ minimum: 0 }), adoptedAssertions: Type.Integer({ minimum: 0 }), pendingAssertions: Type.Integer({ minimum: 0 }), staleAssertions: Type.Integer({ minimum: 0 }), structuralRelations: Type.Integer({ minimum: 0 }),
  }, { additionalProperties: false }), pairs: Type.Array(ContinuityPairSchema, { maxItems: 20 }),
  pairCount: Type.Integer({ minimum: 0, maximum: 10000 }), pairsTruncated: Type.Boolean(),
  references: Type.Array(ReferenceSummarySchema, { maxItems: 1000 }), nextCursor: Type.Union([Type.String(), Type.Null()]),
}, { additionalProperties: false });
export const ContinuityPairCheckInputSchema = Type.Object({ scopeRef: ReferenceSchema, expectedRevision: ReferenceSchema, firstClaimRef: ReferenceSchema, secondClaimRef: ReferenceSchema }, { additionalProperties: false });
export const ContinuityPairCheckOutputSchema = Type.Object({ scopeRef: ReferenceSchema, revision: ReferenceSchema, pair: ContinuityPairSchema }, { additionalProperties: false });
export type ContinuityReportInput = Static<typeof ContinuityReportInputSchema>;
export type ContinuityReportOutput = Static<typeof ContinuityReportOutputSchema>;
export type ContinuityPair = Static<typeof ContinuityPairSchema>;
export type ContinuityPairCheckInput = Static<typeof ContinuityPairCheckInputSchema>;
export type ContinuityPairCheckOutput = Static<typeof ContinuityPairCheckOutputSchema>;
