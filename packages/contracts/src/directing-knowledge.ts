import { z } from 'zod';

import { projectIdSchema } from './project';
import {
  PROTOCOL_VERSION,
  idempotencyKeySchema,
  protocolErrorSchema,
  protocolVersionSchema,
  requestIdSchema,
  type ProtocolError,
} from './protocol';

export const LIBRARY_GET_DIRECTING_KNOWLEDGE_CATALOG_OPERATION =
  'library.getDirectingKnowledgeCatalog' as const;
export const PROJECT_BIND_DIRECTING_KNOWLEDGE_OPERATION =
  'project.bindDirectingKnowledgeRelease' as const;
export const PROJECT_ROLLBACK_DIRECTING_KNOWLEDGE_OPERATION =
  'project.rollbackDirectingKnowledgeBinding' as const;
export const PROJECT_GET_DIRECTING_KNOWLEDGE_BINDING_OPERATION =
  'project.getDirectingKnowledgeBinding' as const;
export const LIBRARY_EVALUATE_DIRECTING_RULES_OPERATION = 'library.evaluateDirectingRules' as const;

export const LIBRARY_GET_DIRECTING_KNOWLEDGE_CATALOG_CHANNEL =
  'narrativeos:library:get-directing-knowledge-catalog' as const;
export const PROJECT_BIND_DIRECTING_KNOWLEDGE_CHANNEL =
  'narrativeos:project:bind-directing-knowledge' as const;
export const PROJECT_ROLLBACK_DIRECTING_KNOWLEDGE_CHANNEL =
  'narrativeos:project:rollback-directing-knowledge' as const;
export const PROJECT_GET_DIRECTING_KNOWLEDGE_BINDING_CHANNEL =
  'narrativeos:project:get-directing-knowledge-binding' as const;
export const LIBRARY_EVALUATE_DIRECTING_RULES_CHANNEL =
  'narrativeos:library:evaluate-directing-rules' as const;

export const CORE_CINEMATIC_VOCABULARY_RELEASE_ID = 'nos.library.cinematic-vocabulary:v2' as const;
export const FOUNDATION_DIRECTING_RULE_PACK_V1_RELEASE_ID =
  'nos.library.directing-rule-pack.foundation:v1' as const;
export const FOUNDATION_DIRECTING_RULE_PACK_V2_RELEASE_ID =
  'nos.library.directing-rule-pack.foundation:v2' as const;
export const DIRECTING_RULE_EVALUATOR_VERSION = 'nos.directing-rule-evaluator:v1' as const;

const stableIdSchema = z.uuid();
const hashSchema = z.string().regex(/^[a-f0-9]{64}$/u);
const boundedText = (maximum: number) => z.string().trim().min(1).max(maximum);
const namespacedIdSchema = z
  .string()
  .min(5)
  .max(160)
  .regex(/^nos(?:\.[a-z][a-z0-9_-]*)+(?::v[1-9][0-9]*)?$/u);
const uniqueStrings = <T extends z.ZodType<string>>(schema: T, maximum: number) =>
  z
    .array(schema)
    .max(maximum)
    .refine((items) => new Set(items).size === items.length, 'Values must be unique.');

export const cinematicConceptIdSchema = namespacedIdSchema;
export const cinematicConceptSchemeIdSchema = z.enum([
  'nos.cinema.scheme.audience_effect',
  'nos.cinema.scheme.camera',
  'nos.cinema.scheme.composition_attention',
  'nos.cinema.scheme.dramatic_function',
  'nos.cinema.scheme.editing',
  'nos.cinema.scheme.production_feasibility',
  'nos.cinema.scheme.sound',
  'nos.cinema.scheme.staging_space',
]);
export const directingEvidenceLevelSchema = z.enum([
  'empirical',
  'industry-practice',
  'project-decision',
  'standard',
]);
export const directingEvidenceRefSchema = z
  .object({
    citation: boundedText(300),
    evidenceId: namespacedIdSchema,
    level: directingEvidenceLevelSchema,
    sourceUrl: z.url().max(1_000),
  })
  .strict();
export const localizedConceptLabelSchema = z
  .object({ locale: z.enum(['en', 'zh-CN']), value: boundedText(120) })
  .strict();
export const cinematicConceptSchema = z
  .object({
    altLabels: z.array(localizedConceptLabelSchema).max(20),
    broaderConceptIds: uniqueStrings(cinematicConceptIdSchema, 20),
    conceptId: cinematicConceptIdSchema,
    definition: boundedText(1_000),
    deprecated: z.boolean(),
    evidenceRefs: z.array(directingEvidenceRefSchema).min(1).max(12),
    hiddenLabels: z.array(localizedConceptLabelSchema).max(20),
    narrowerConceptIds: uniqueStrings(cinematicConceptIdSchema, 30),
    nonMeaning: boundedText(800),
    prefLabels: z.array(localizedConceptLabelSchema).min(1).max(4),
    relatedConceptIds: uniqueStrings(cinematicConceptIdSchema, 30),
    replacedByConceptIds: uniqueStrings(cinematicConceptIdSchema, 10),
    schemeId: cinematicConceptSchemeIdSchema,
    scopeNote: boundedText(800),
  })
  .strict();
export const cinematicVocabularyReleaseSchema = z
  .object({
    concepts: z.array(cinematicConceptSchema).min(8).max(500),
    contentHash: hashSchema,
    packageId: z.literal('nos.library.cinematic-vocabulary'),
    publishedAt: z.iso.datetime(),
    schemaVersion: z.literal(1),
    shapeVersion: z.literal('nos.cinematic-vocabulary-shape:v1'),
    status: z.literal('published'),
    version: z.number().int().min(1),
    vocabularyReleaseId: namespacedIdSchema,
  })
  .strict();

export const directingFieldIdSchema = z.enum([
  'coverage.beat_coverage_complete',
  'coverage.has_master',
  'delivery.aspect_ratio',
  'delivery.content_form_term_id',
  'scene.character_count',
  'scene.has_dialogue',
  'scene.spatial_axis_defined',
  'shot.duration_frames',
  'shot.has_attention_target',
  'shot.rights_status',
  'shot.technical_capability_satisfied',
]);
export const directingFieldTypeSchema = z.enum(['boolean', 'number', 'string']);
export const directingFieldDefinitionSchema = z
  .object({
    allowedValues: z.array(z.string().max(120)).max(30),
    description: boundedText(500),
    fieldId: directingFieldIdSchema,
    fieldType: directingFieldTypeSchema,
    ownerContext: z.enum(['narrative', 'production', 'workspace-project']),
  })
  .strict();

export type DirectingScalar = boolean | number | string;
export type DirectingCondition =
  | { readonly expressions: readonly DirectingCondition[]; readonly kind: 'all' }
  | { readonly expressions: readonly DirectingCondition[]; readonly kind: 'any' }
  | { readonly expression: DirectingCondition; readonly kind: 'not' }
  | { readonly fieldId: z.infer<typeof directingFieldIdSchema>; readonly kind: 'known' }
  | {
      readonly fieldId: z.infer<typeof directingFieldIdSchema>;
      readonly kind: 'predicate';
      readonly operator: 'contains' | 'eq' | 'gt' | 'gte' | 'in' | 'lt' | 'lte' | 'neq';
      readonly value: DirectingScalar | readonly DirectingScalar[];
    };

const scalarSchema = z.union([z.boolean(), z.number().finite(), z.string().max(240)]);
export const directingConditionSchema: z.ZodType<DirectingCondition> = z.lazy(() =>
  z.discriminatedUnion('kind', [
    z
      .object({
        expressions: z.array(directingConditionSchema).min(1).max(20),
        kind: z.literal('all'),
      })
      .strict(),
    z
      .object({
        expressions: z.array(directingConditionSchema).min(1).max(20),
        kind: z.literal('any'),
      })
      .strict(),
    z.object({ expression: directingConditionSchema, kind: z.literal('not') }).strict(),
    z.object({ fieldId: directingFieldIdSchema, kind: z.literal('known') }).strict(),
    z
      .object({
        fieldId: directingFieldIdSchema,
        kind: z.literal('predicate'),
        operator: z.enum(['contains', 'eq', 'gt', 'gte', 'in', 'lt', 'lte', 'neq']),
        value: z.union([scalarSchema, z.array(scalarSchema).min(1).max(30)]),
      })
      .strict(),
  ]),
);

export const directingRuleTypeSchema = z.enum([
  'diagnostic',
  'domain_invariant',
  'hard_constraint',
  'ranking_feature',
  'recommendation',
]);
export const directingRuleHitPolicySchema = z.enum([
  'any',
  'collect',
  'first',
  'priority',
  'rule_order',
  'unique',
]);
export const directingRuleSeveritySchema = z.enum(['blocker', 'info', 'warning']);
export const directingRuleFindingSchema = z
  .object({
    alternatives: z.array(boundedText(300)).max(8),
    code: namespacedIdSchema,
    explanation: boundedText(1_000),
    rankingWeight: z.number().min(-1).max(1).nullable(),
    severity: directingRuleSeveritySchema,
    suggestion: boundedText(1_000),
    title: boundedText(160),
  })
  .strict();
export const directingRuleVersionSchema = z
  .object({
    applicability: directingConditionSchema,
    confidence: z.number().min(0).max(1),
    conflictGroupId: namespacedIdSchema.nullable(),
    conflictsWithRuleIds: uniqueStrings(namespacedIdSchema, 20),
    condition: directingConditionSchema,
    counterexamples: z.array(boundedText(500)).max(10),
    dependsOnRuleIds: uniqueStrings(namespacedIdSchema, 20),
    evidenceRefs: z.array(directingEvidenceRefSchema).min(1).max(12),
    examples: z.array(boundedText(500)).max(10),
    finding: directingRuleFindingSchema,
    hitPolicy: directingRuleHitPolicySchema,
    lastReviewedAt: z.iso.datetime(),
    limitations: z.array(boundedText(500)).max(12),
    overridePolicy: z.enum(['never', 'reason-required']),
    priority: z.number().int().min(0).max(10_000),
    requiredInputFieldIds: uniqueStrings(directingFieldIdSchema, 30),
    ruleId: namespacedIdSchema,
    ruleType: directingRuleTypeSchema,
    ruleVersionId: namespacedIdSchema,
    schemaVersion: z.literal(1),
    title: boundedText(160),
    version: z.number().int().min(1),
  })
  .strict();
export const directingRulePackReleaseSchema = z
  .object({
    changeSummary: boundedText(1_000),
    compatibilityDeclaration: boundedText(1_000),
    contentHash: hashSchema,
    packageId: z.literal('nos.library.directing-rule-pack.foundation'),
    parentReleaseId: namespacedIdSchema.nullable(),
    publishedAt: z.iso.datetime(),
    releaseId: namespacedIdSchema,
    rules: z.array(directingRuleVersionSchema).min(1).max(500),
    schemaVersion: z.literal(1),
    status: z.literal('published'),
    version: z.number().int().min(1),
  })
  .strict();
export const directingKnowledgeCatalogSchema = z
  .object({
    evaluatorVersion: z.literal(DIRECTING_RULE_EVALUATOR_VERSION),
    fieldRegistry: z.array(directingFieldDefinitionSchema).min(1).max(100),
    recommendedRulePackReleaseId: namespacedIdSchema,
    rulePackReleases: z.array(directingRulePackReleaseSchema).min(1).max(50),
    vocabularyRelease: cinematicVocabularyReleaseSchema,
  })
  .strict();

export const directingKnowledgeBindingVersionSchema = z
  .object({
    bindingId: stableIdSchema,
    bindingVersionId: stableIdSchema,
    changeKind: z.enum(['initial', 'rebind', 'rollback']),
    cinematicVocabularyReleaseId: namespacedIdSchema,
    createdAt: z.iso.datetime(),
    createdBy: z.literal('user'),
    directingRulePackReleaseId: namespacedIdSchema,
    parentBindingVersionId: stableIdSchema.nullable(),
    projectId: projectIdSchema,
    reason: boundedText(500),
    rolledBackToBindingVersionId: stableIdSchema.nullable(),
    version: z.number().int().min(1),
  })
  .strict();
export const directingKnowledgeBindingCollectionSchema = z
  .object({
    currentBindingVersionId: stableIdSchema.nullable(),
    items: z.array(directingKnowledgeBindingVersionSchema).max(100),
    projectId: projectIdSchema,
    state: z.enum(['empty', 'ready']),
  })
  .strict()
  .superRefine((collection, context) => {
    if (collection.state === 'empty') {
      if (collection.currentBindingVersionId !== null || collection.items.length !== 0) {
        context.addIssue({
          code: 'custom',
          message: 'Empty binding history must not contain items.',
        });
      }
    } else if (collection.currentBindingVersionId === null || collection.items.length === 0) {
      context.addIssue({
        code: 'custom',
        message: 'Ready binding history requires a current item.',
      });
    }
  });

export const directingFactSchema = z.discriminatedUnion('state', [
  z
    .object({ fieldId: directingFieldIdSchema, state: z.literal('known'), value: scalarSchema })
    .strict(),
  z
    .object({
      fieldId: directingFieldIdSchema,
      reason: boundedText(300),
      state: z.literal('unknown'),
    })
    .strict(),
]);
export const directingRuleEvaluationStatusSchema = z.enum([
  'conflict',
  'error',
  'insufficient_evidence',
  'matched',
  'not_applicable',
]);
export const directingTruthValueSchema = z.enum(['false', 'true', 'unknown']);
export const directingRuleEvaluationItemSchema = z
  .object({
    conditionTruth: directingTruthValueSchema,
    conflictRuleIds: uniqueStrings(namespacedIdSchema, 30),
    explanation: boundedText(1_000),
    finding: directingRuleFindingSchema.nullable(),
    missingInputFieldIds: uniqueStrings(directingFieldIdSchema, 30),
    priority: z.number().int().min(0).max(10_000),
    ruleId: namespacedIdSchema,
    ruleType: directingRuleTypeSchema,
    ruleVersionId: namespacedIdSchema,
    status: directingRuleEvaluationStatusSchema,
  })
  .strict();
export const directingRuleEvaluationResultSchema = z
  .object({
    bindingVersionId: stableIdSchema,
    evaluatedAt: z.iso.datetime(),
    evaluatorVersion: z.literal(DIRECTING_RULE_EVALUATOR_VERSION),
    inputHash: hashSchema,
    items: z.array(directingRuleEvaluationItemSchema).max(500),
    projectId: projectIdSchema,
    rulePackReleaseId: namespacedIdSchema,
  })
  .strict();

function requestSchema<T extends z.ZodRawShape, O extends string>(operation: O, payload: T) {
  return z
    .object({
      operation: z.literal(operation),
      payload: z.object(payload).strict(),
      protocolVersion: protocolVersionSchema,
      requestId: requestIdSchema,
    })
    .strict();
}
function responseSchema<O extends string, R extends z.ZodType>(operation: O, result: R) {
  return z.discriminatedUnion('ok', [
    z
      .object({
        ok: z.literal(true),
        operation: z.literal(operation),
        protocolVersion: protocolVersionSchema,
        requestId: requestIdSchema,
        result,
      })
      .strict(),
    z
      .object({
        error: protocolErrorSchema,
        ok: z.literal(false),
        operation: z.literal(operation),
        protocolVersion: protocolVersionSchema,
        requestId: requestIdSchema,
      })
      .strict(),
  ]);
}

export const libraryGetDirectingKnowledgeCatalogRequestSchema = requestSchema(
  LIBRARY_GET_DIRECTING_KNOWLEDGE_CATALOG_OPERATION,
  {},
);
export const projectBindDirectingKnowledgeRequestSchema = requestSchema(
  PROJECT_BIND_DIRECTING_KNOWLEDGE_OPERATION,
  {
    cinematicVocabularyReleaseId: namespacedIdSchema,
    directingRulePackReleaseId: namespacedIdSchema,
    expectedCurrentBindingVersionId: stableIdSchema.nullable(),
    idempotencyKey: idempotencyKeySchema,
    projectId: projectIdSchema,
    reason: boundedText(500),
  },
);
export const projectRollbackDirectingKnowledgeRequestSchema = requestSchema(
  PROJECT_ROLLBACK_DIRECTING_KNOWLEDGE_OPERATION,
  {
    expectedCurrentBindingVersionId: stableIdSchema,
    idempotencyKey: idempotencyKeySchema,
    projectId: projectIdSchema,
    reason: boundedText(500),
    targetBindingVersionId: stableIdSchema,
  },
);
export const projectGetDirectingKnowledgeBindingRequestSchema = requestSchema(
  PROJECT_GET_DIRECTING_KNOWLEDGE_BINDING_OPERATION,
  { bindingVersionId: stableIdSchema.nullable(), projectId: projectIdSchema },
);
export const libraryEvaluateDirectingRulesRequestSchema = requestSchema(
  LIBRARY_EVALUATE_DIRECTING_RULES_OPERATION,
  {
    bindingVersionId: stableIdSchema,
    facts: z
      .array(directingFactSchema)
      .max(100)
      .refine(
        (facts) => new Set(facts.map((fact) => fact.fieldId)).size === facts.length,
        'Fact field IDs must be unique.',
      ),
    projectId: projectIdSchema,
  },
);

export const libraryGetDirectingKnowledgeCatalogResponseSchema = responseSchema(
  LIBRARY_GET_DIRECTING_KNOWLEDGE_CATALOG_OPERATION,
  directingKnowledgeCatalogSchema,
);
export const projectBindDirectingKnowledgeResponseSchema = responseSchema(
  PROJECT_BIND_DIRECTING_KNOWLEDGE_OPERATION,
  directingKnowledgeBindingVersionSchema,
);
export const projectRollbackDirectingKnowledgeResponseSchema = responseSchema(
  PROJECT_ROLLBACK_DIRECTING_KNOWLEDGE_OPERATION,
  directingKnowledgeBindingVersionSchema,
);
export const projectGetDirectingKnowledgeBindingResponseSchema = responseSchema(
  PROJECT_GET_DIRECTING_KNOWLEDGE_BINDING_OPERATION,
  directingKnowledgeBindingCollectionSchema,
);
export const libraryEvaluateDirectingRulesResponseSchema = responseSchema(
  LIBRARY_EVALUATE_DIRECTING_RULES_OPERATION,
  directingRuleEvaluationResultSchema,
);

export type CinematicConcept = z.infer<typeof cinematicConceptSchema>;
export type CinematicVocabularyRelease = z.infer<typeof cinematicVocabularyReleaseSchema>;
export type DirectingEvidenceLevel = z.infer<typeof directingEvidenceLevelSchema>;
export type DirectingFieldDefinition = z.infer<typeof directingFieldDefinitionSchema>;
export type DirectingFact = z.infer<typeof directingFactSchema>;
export type DirectingRuleVersion = z.infer<typeof directingRuleVersionSchema>;
export type DirectingRulePackRelease = z.infer<typeof directingRulePackReleaseSchema>;
export type DirectingKnowledgeCatalog = z.infer<typeof directingKnowledgeCatalogSchema>;
export type DirectingKnowledgeBindingVersion = z.infer<
  typeof directingKnowledgeBindingVersionSchema
>;
export type DirectingKnowledgeBindingCollection = z.infer<
  typeof directingKnowledgeBindingCollectionSchema
>;
export type DirectingRuleEvaluationResult = z.infer<typeof directingRuleEvaluationResultSchema>;
export type LibraryGetDirectingKnowledgeCatalogRequest = z.infer<
  typeof libraryGetDirectingKnowledgeCatalogRequestSchema
>;
export type ProjectBindDirectingKnowledgeRequest = z.infer<
  typeof projectBindDirectingKnowledgeRequestSchema
>;
export type ProjectRollbackDirectingKnowledgeRequest = z.infer<
  typeof projectRollbackDirectingKnowledgeRequestSchema
>;
export type ProjectGetDirectingKnowledgeBindingRequest = z.infer<
  typeof projectGetDirectingKnowledgeBindingRequestSchema
>;
export type LibraryEvaluateDirectingRulesRequest = z.infer<
  typeof libraryEvaluateDirectingRulesRequestSchema
>;
export type DirectingKnowledgeResponse =
  | z.infer<typeof libraryEvaluateDirectingRulesResponseSchema>
  | z.infer<typeof libraryGetDirectingKnowledgeCatalogResponseSchema>
  | z.infer<typeof projectBindDirectingKnowledgeResponseSchema>
  | z.infer<typeof projectGetDirectingKnowledgeBindingResponseSchema>
  | z.infer<typeof projectRollbackDirectingKnowledgeResponseSchema>;

export function createLibraryGetDirectingKnowledgeCatalogRequest(requestId: string) {
  return libraryGetDirectingKnowledgeCatalogRequestSchema.parse({
    operation: LIBRARY_GET_DIRECTING_KNOWLEDGE_CATALOG_OPERATION,
    payload: {},
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}
export function createProjectBindDirectingKnowledgeRequest(
  requestId: string,
  payload: ProjectBindDirectingKnowledgeRequest['payload'],
) {
  return projectBindDirectingKnowledgeRequestSchema.parse({
    operation: PROJECT_BIND_DIRECTING_KNOWLEDGE_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}
export function createProjectRollbackDirectingKnowledgeRequest(
  requestId: string,
  payload: ProjectRollbackDirectingKnowledgeRequest['payload'],
) {
  return projectRollbackDirectingKnowledgeRequestSchema.parse({
    operation: PROJECT_ROLLBACK_DIRECTING_KNOWLEDGE_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}
export function createProjectGetDirectingKnowledgeBindingRequest(
  requestId: string,
  payload: ProjectGetDirectingKnowledgeBindingRequest['payload'],
) {
  return projectGetDirectingKnowledgeBindingRequestSchema.parse({
    operation: PROJECT_GET_DIRECTING_KNOWLEDGE_BINDING_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}
export function createLibraryEvaluateDirectingRulesRequest(
  requestId: string,
  payload: LibraryEvaluateDirectingRulesRequest['payload'],
) {
  return libraryEvaluateDirectingRulesRequestSchema.parse({
    operation: LIBRARY_EVALUATE_DIRECTING_RULES_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export type DirectingKnowledgeOperation =
  | typeof LIBRARY_EVALUATE_DIRECTING_RULES_OPERATION
  | typeof LIBRARY_GET_DIRECTING_KNOWLEDGE_CATALOG_OPERATION
  | typeof PROJECT_BIND_DIRECTING_KNOWLEDGE_OPERATION
  | typeof PROJECT_GET_DIRECTING_KNOWLEDGE_BINDING_OPERATION
  | typeof PROJECT_ROLLBACK_DIRECTING_KNOWLEDGE_OPERATION;

export function createDirectingKnowledgeErrorResponse(
  operation: DirectingKnowledgeOperation,
  requestId: string,
  error: ProtocolError,
) {
  const schema =
    operation === LIBRARY_GET_DIRECTING_KNOWLEDGE_CATALOG_OPERATION
      ? libraryGetDirectingKnowledgeCatalogResponseSchema
      : operation === PROJECT_BIND_DIRECTING_KNOWLEDGE_OPERATION
        ? projectBindDirectingKnowledgeResponseSchema
        : operation === PROJECT_ROLLBACK_DIRECTING_KNOWLEDGE_OPERATION
          ? projectRollbackDirectingKnowledgeResponseSchema
          : operation === PROJECT_GET_DIRECTING_KNOWLEDGE_BINDING_OPERATION
            ? projectGetDirectingKnowledgeBindingResponseSchema
            : libraryEvaluateDirectingRulesResponseSchema;
  return schema.parse({
    error,
    ok: false,
    operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}
