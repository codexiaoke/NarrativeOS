import { z } from 'zod';

import { projectIdSchema } from './project';
import {
  PROTOCOL_VERSION,
  protocolErrorSchema,
  protocolVersionSchema,
  requestIdSchema,
  type ProtocolError,
} from './protocol';

export const CORE_NARRATIVE_ONTOLOGY_RELEASE_ID = 'core:narrative:v1' as const;
export const NARRATIVE_GET_ONTOLOGY_OPERATION = 'narrative.getOntology' as const;
export const NARRATIVE_GET_ONTOLOGY_CHANNEL = 'narrativeos:narrative:get-ontology' as const;

export const ontologyDefinitionIdSchema = z
  .string()
  .min(5)
  .max(160)
  .regex(/^nos\.[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+$/u);
export const ontologyCanonicalKeySchema = z
  .string()
  .min(1)
  .max(80)
  .regex(/^[a-z][a-z0-9_]*$/u);
const ontologyLabelSchema = z.string().trim().min(1).max(80);
const ontologyDescriptionSchema = z.string().trim().min(1).max(500);

export const ontologyTypeDefinitionSchema = z
  .object({
    baseTypeId: ontologyDefinitionIdSchema.nullable(),
    canonicalKey: ontologyCanonicalKeySchema,
    description: ontologyDescriptionSchema,
    label: ontologyLabelSchema,
    status: z.literal('published'),
    typeId: ontologyDefinitionIdSchema,
  })
  .strict();

export const ontologyFieldDefinitionSchema = z
  .object({
    canonicalKey: ontologyCanonicalKeySchema,
    cardinality: z.enum(['many', 'one']),
    description: ontologyDescriptionSchema,
    fieldId: ontologyDefinitionIdSchema,
    label: ontologyLabelSchema,
    ownerTypeId: ontologyDefinitionIdSchema,
    required: z.boolean(),
    status: z.literal('published'),
    valueKind: z.enum(['boolean', 'decimal', 'entity_ref', 'integer', 'string']),
  })
  .strict();

export const ontologyRelationDefinitionSchema = z
  .object({
    canonicalKey: ontologyCanonicalKeySchema,
    cardinality: z.enum(['many_to_many', 'many_to_one', 'one_to_many', 'one_to_one']),
    conflictStrategy: z.enum(['allow_conflict_set', 'reject_overlap', 'replace_current']),
    description: ontologyDescriptionSchema,
    direction: z.enum(['directed', 'symmetric']),
    domainTypeIds: z.array(ontologyDefinitionIdSchema).min(1).max(16),
    inverseRelationId: ontologyDefinitionIdSchema.nullable(),
    label: ontologyLabelSchema,
    rangeTypeIds: z.array(ontologyDefinitionIdSchema).min(1).max(16),
    relationId: ontologyDefinitionIdSchema,
    status: z.literal('published'),
    temporal: z.boolean(),
  })
  .strict();

function uniqueDefinitions<T extends z.ZodType>(schema: T, key: (value: z.infer<T>) => string) {
  return z
    .array(schema)
    .max(200)
    .superRefine((values, context) => {
      const seen = new Set<string>();
      for (const [index, value] of values.entries()) {
        const id = key(value);
        if (seen.has(id)) {
          context.addIssue({
            code: 'custom',
            message: 'Ontology definition IDs must be unique.',
            path: [index],
          });
        }
        seen.add(id);
      }
    });
}

export const narrativeOntologyReleaseSchema = z
  .object({
    contentHash: z.string().regex(/^[a-f0-9]{64}$/u),
    fields: uniqueDefinitions(ontologyFieldDefinitionSchema, (field) => field.fieldId),
    ontologyReleaseId: z.literal(CORE_NARRATIVE_ONTOLOGY_RELEASE_ID),
    packageId: z.literal('core:narrative'),
    publishedAt: z.iso.datetime(),
    relations: uniqueDefinitions(
      ontologyRelationDefinitionSchema,
      (relation) => relation.relationId,
    ),
    schemaVersion: z.literal(1),
    status: z.literal('published'),
    types: uniqueDefinitions(ontologyTypeDefinitionSchema, (type) => type.typeId),
    version: z.literal(1),
  })
  .strict();

export const projectOntologyBindingVersionSchema = z
  .object({
    boundAt: z.iso.datetime(),
    boundBy: z.literal('system'),
    narrativeProjectId: z.uuid(),
    ontologyBindingVersionId: z.uuid(),
    ontologyReleaseId: z.literal(CORE_NARRATIVE_ONTOLOGY_RELEASE_ID),
    projectId: projectIdSchema,
    reason: z.string().trim().min(1).max(500),
    version: z.number().int().min(1),
  })
  .strict();

export const narrativeOntologySnapshotSchema = z.discriminatedUnion('state', [
  z
    .object({
      projectId: projectIdSchema,
      state: z.literal('not_initialized'),
    })
    .strict(),
  z
    .object({
      binding: projectOntologyBindingVersionSchema,
      projectId: projectIdSchema,
      release: narrativeOntologyReleaseSchema,
      state: z.literal('ready'),
    })
    .strict(),
]);

export const narrativeGetOntologyRequestSchema = z
  .object({
    operation: z.literal(NARRATIVE_GET_ONTOLOGY_OPERATION),
    payload: z.object({ projectId: projectIdSchema }).strict(),
    protocolVersion: protocolVersionSchema,
    requestId: requestIdSchema,
  })
  .strict();

export const narrativeGetOntologyResponseSchema = z.discriminatedUnion('ok', [
  z
    .object({
      ok: z.literal(true),
      operation: z.literal(NARRATIVE_GET_ONTOLOGY_OPERATION),
      protocolVersion: protocolVersionSchema,
      requestId: requestIdSchema,
      result: narrativeOntologySnapshotSchema,
    })
    .strict(),
  z
    .object({
      error: protocolErrorSchema,
      ok: z.literal(false),
      operation: z.literal(NARRATIVE_GET_ONTOLOGY_OPERATION),
      protocolVersion: protocolVersionSchema,
      requestId: requestIdSchema,
    })
    .strict(),
]);

export type NarrativeGetOntologyRequest = z.infer<typeof narrativeGetOntologyRequestSchema>;
export type NarrativeGetOntologyResponse = z.infer<typeof narrativeGetOntologyResponseSchema>;
export type NarrativeOntologyRelease = z.infer<typeof narrativeOntologyReleaseSchema>;
export type NarrativeOntologySnapshot = z.infer<typeof narrativeOntologySnapshotSchema>;
export type OntologyFieldDefinition = z.infer<typeof ontologyFieldDefinitionSchema>;
export type OntologyRelationDefinition = z.infer<typeof ontologyRelationDefinitionSchema>;
export type OntologyTypeDefinition = z.infer<typeof ontologyTypeDefinitionSchema>;
export type ProjectOntologyBindingVersion = z.infer<typeof projectOntologyBindingVersionSchema>;

export function createNarrativeGetOntologyRequest(
  requestId: string,
  projectId: string,
): NarrativeGetOntologyRequest {
  return narrativeGetOntologyRequestSchema.parse({
    operation: NARRATIVE_GET_ONTOLOGY_OPERATION,
    payload: { projectId },
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createNarrativeGetOntologyErrorResponse(
  requestId: string,
  error: ProtocolError,
): NarrativeGetOntologyResponse {
  return narrativeGetOntologyResponseSchema.parse({
    error,
    ok: false,
    operation: NARRATIVE_GET_ONTOLOGY_OPERATION,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}
