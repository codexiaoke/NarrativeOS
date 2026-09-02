import { z } from 'zod';

import {
  PROTOCOL_VERSION,
  idempotencyKeySchema,
  protocolErrorSchema,
  protocolVersionSchema,
  requestIdSchema,
  type ProtocolError,
} from './protocol';
import { projectIdSchema } from './project';
import { mainAgentCharacterDesignSnapshotSchema } from './main-agent-character';

export const CORE_STORY_KNOWLEDGE_ONTOLOGY_PACKAGE_ID = 'nos.story-knowledge.core@1' as const;

export const STORY_KNOWLEDGE_INITIALIZE_OPERATION = 'storyKnowledge.initialize' as const;
export const STORY_KNOWLEDGE_COMMIT_CHANGE_SET_OPERATION =
  'storyKnowledge.commitChangeSet' as const;
export const STORY_KNOWLEDGE_GET_SNAPSHOT_OPERATION = 'storyKnowledge.getSnapshot' as const;

export const STORY_KNOWLEDGE_INITIALIZE_CHANNEL = 'narrativeos:story-knowledge:initialize' as const;
export const STORY_KNOWLEDGE_COMMIT_CHANGE_SET_CHANNEL =
  'narrativeos:story-knowledge:commit-change-set' as const;
export const STORY_KNOWLEDGE_GET_SNAPSHOT_CHANNEL =
  'narrativeos:story-knowledge:get-snapshot' as const;

export const storyKnowledgeOntologyTermKeySchema = z
  .string()
  .trim()
  .min(3)
  .max(160)
  .regex(/^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)+$/);

export const storyKnowledgeTimeRangeSchema = z
  .object({
    endOrdinal: z.number().int().min(0).max(2_147_483_647).nullable(),
    startOrdinal: z.number().int().min(0).max(2_147_483_647),
  })
  .strict()
  .superRefine((range, context) => {
    if (range.endOrdinal !== null && range.endOrdinal <= range.startOrdinal) {
      context.addIssue({
        code: 'custom',
        message: 'Time range must be a non-empty half-open range.',
      });
    }
  });

export const storyKnowledgeFactValueSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('boolean'), value: z.boolean() }).strict(),
  z.object({ kind: z.literal('decimal'), value: z.number().finite() }).strict(),
  z.object({ kind: z.literal('integer'), value: z.number().int() }).strict(),
  z.object({ kind: z.literal('node_ref'), nodeId: z.uuid() }).strict(),
  z.object({ kind: z.literal('string'), value: z.string().trim().min(1).max(2_000) }).strict(),
]);

const authorDecisionEvidenceInputSchema = z
  .object({
    evidenceId: z.uuid(),
    kind: z.literal('author_decision'),
    note: z.string().trim().min(1).max(1_000),
  })
  .strict();

const sourceArtifactEvidenceInputSchema = z
  .object({
    artifactRevisionId: z.uuid(),
    contentHash: z.string().regex(/^[a-f0-9]{64}$/),
    evidenceId: z.uuid(),
    kind: z.literal('source_artifact'),
    locatorLabel: z.string().trim().min(1).max(300),
  })
  .strict();

export const storyKnowledgeEvidenceInputSchema = z.discriminatedUnion('kind', [
  authorDecisionEvidenceInputSchema,
  sourceArtifactEvidenceInputSchema,
]);

export const storyKnowledgeNodeInputSchema = z
  .object({
    description: z.string().trim().max(2_000),
    displayName: z.string().trim().min(1).max(120),
    nodeId: z.uuid(),
    nodeRevisionId: z.uuid(),
    nodeTypeKey: storyKnowledgeOntologyTermKeySchema,
  })
  .strict();

export const storyKnowledgeRelationshipParticipantSchema = z
  .object({
    nodeId: z.uuid(),
    ordinal: z.number().int().min(0).max(100),
    roleKey: storyKnowledgeOntologyTermKeySchema,
  })
  .strict();

export const storyKnowledgeRelationshipInputSchema = z
  .object({
    description: z.string().trim().max(2_000),
    displayName: z.string().trim().min(1).max(120),
    participants: z.array(storyKnowledgeRelationshipParticipantSchema).min(2).max(20),
    relationshipId: z.uuid(),
    relationshipNodeRevisionId: z.uuid(),
    relationshipTypeKey: storyKnowledgeOntologyTermKeySchema,
  })
  .strict()
  .superRefine((relationship, context) => {
    const ordinals = new Set<number>();
    const participants = new Set<string>();
    for (const participant of relationship.participants) {
      if (ordinals.has(participant.ordinal)) {
        context.addIssue({
          code: 'custom',
          message: 'Relationship participant ordinals must be unique.',
        });
      }
      const participantKey = `${participant.nodeId}:${participant.roleKey}`;
      if (participants.has(participantKey)) {
        context.addIssue({ code: 'custom', message: 'Relationship participants must be unique.' });
      }
      ordinals.add(participant.ordinal);
      participants.add(participantKey);
    }
  });

export const storyKnowledgeEventParticipantSchema = z
  .object({
    nodeId: z.uuid(),
    ordinal: z.number().int().min(0).max(1_000),
    roleKey: storyKnowledgeOntologyTermKeySchema,
  })
  .strict();

export const storyKnowledgeEventInputSchema = z
  .object({
    causalPredecessorIds: z.array(z.uuid()).max(100),
    discourseRange: storyKnowledgeTimeRangeSchema.nullable(),
    eventId: z.uuid(),
    eventRevisionId: z.uuid(),
    eventTypeKey: storyKnowledgeOntologyTermKeySchema,
    evidenceIds: z.array(z.uuid()).max(100),
    locationNodeId: z.uuid().nullable(),
    participants: z.array(storyKnowledgeEventParticipantSchema).min(1).max(1_000),
    summary: z.string().trim().max(2_000),
    title: z.string().trim().min(1).max(160),
    worldRange: storyKnowledgeTimeRangeSchema,
  })
  .strict()
  .superRefine((event, context) => {
    const ordinals = new Set<number>();
    const participants = new Set<string>();
    for (const participant of event.participants) {
      if (ordinals.has(participant.ordinal)) {
        context.addIssue({ code: 'custom', message: 'Event participant ordinals must be unique.' });
      }
      const participantKey = `${participant.nodeId}:${participant.roleKey}`;
      if (participants.has(participantKey)) {
        context.addIssue({ code: 'custom', message: 'Event participants must be unique.' });
      }
      ordinals.add(participant.ordinal);
      participants.add(participantKey);
    }
  });

export const storyKnowledgeFactInputSchema = z
  .object({
    assertionKind: z.enum([
      'adaptation_decision',
      'author_decision',
      'event_effect',
      'rule_derived',
      'source_explicit',
      'source_inferred',
    ]),
    confidence: z.number().min(0).max(1),
    discourseRange: storyKnowledgeTimeRangeSchema.nullable(),
    evidenceIds: z.array(z.uuid()).max(100),
    factId: z.uuid(),
    predicateKey: storyKnowledgeOntologyTermKeySchema,
    reviewStatus: z.enum(['accepted', 'proposed', 'rejected']),
    subjectNodeId: z.uuid(),
    value: storyKnowledgeFactValueSchema,
    worldRange: storyKnowledgeTimeRangeSchema,
  })
  .strict();

export const storyKnowledgeEventEffectInputSchema = z.discriminatedUnion('kind', [
  z
    .object({
      effectId: z.uuid(),
      eventId: z.uuid(),
      factId: z.uuid(),
      kind: z.literal('assert_fact'),
    })
    .strict(),
  z
    .object({
      effectId: z.uuid(),
      endWorldOrdinal: z.number().int().min(0).max(2_147_483_647),
      eventId: z.uuid(),
      factId: z.uuid(),
      kind: z.literal('end_fact'),
      terminationId: z.uuid(),
    })
    .strict(),
]);

export const storyKnowledgeChangeSetInputSchema = z
  .object({
    baseRevisionId: z.uuid(),
    branchId: z.uuid(),
    changeSetId: z.uuid(),
    editIntentId: z.uuid(),
    effects: z.array(storyKnowledgeEventEffectInputSchema).max(2_000),
    events: z.array(storyKnowledgeEventInputSchema).max(1_000),
    evidence: z.array(storyKnowledgeEvidenceInputSchema).max(2_000),
    facts: z.array(storyKnowledgeFactInputSchema).max(2_000),
    idempotencyKey: idempotencyKeySchema,
    intent: z.string().trim().min(1).max(4_000),
    nodes: z.array(storyKnowledgeNodeInputSchema).max(1_000),
    origin: z.enum(['ai', 'import', 'user']),
    projectId: projectIdSchema,
    reason: z.string().trim().min(1).max(1_000),
    relationships: z.array(storyKnowledgeRelationshipInputSchema).max(1_000),
  })
  .strict()
  .superRefine((changeSet, context) => {
    const changeCount =
      changeSet.nodes.length +
      changeSet.relationships.length +
      changeSet.events.length +
      changeSet.facts.length +
      changeSet.effects.length;
    if (changeCount === 0) {
      context.addIssue({ code: 'custom', message: 'A Story Knowledge ChangeSet cannot be empty.' });
    }

    const nodeIds = new Set<string>();
    for (const node of changeSet.nodes) {
      if (nodeIds.has(node.nodeId)) {
        context.addIssue({ code: 'custom', message: 'Knowledge Node IDs must be unique.' });
      }
      nodeIds.add(node.nodeId);
    }
    for (const relationship of changeSet.relationships) {
      if (nodeIds.has(relationship.relationshipId)) {
        context.addIssue({
          code: 'custom',
          message: 'Relationship IDs must not collide with Knowledge Node IDs.',
        });
      }
      nodeIds.add(relationship.relationshipId);
    }
  });

export const storyKnowledgeCanonRevisionSchema = z
  .object({
    branchId: z.uuid(),
    createdAt: z.iso.datetime(),
    ontologyPackageId: z.literal(CORE_STORY_KNOWLEDGE_ONTOLOGY_PACKAGE_ID),
    parentRevisionId: z.uuid().nullable(),
    projectId: projectIdSchema,
    revisionId: z.uuid(),
    sequence: z.number().int().min(1),
    status: z.enum(['draft', 'published']),
  })
  .strict();

export const storyKnowledgeNodeSchema = storyKnowledgeNodeInputSchema.extend({
  createdRevisionId: z.uuid(),
  version: z.number().int().min(1),
});

const persistedEvidenceMetadataShape = {
  createdRevisionId: z.uuid(),
};

export const storyKnowledgeEvidenceSchema = z.discriminatedUnion('kind', [
  authorDecisionEvidenceInputSchema.extend(persistedEvidenceMetadataShape),
  sourceArtifactEvidenceInputSchema.extend(persistedEvidenceMetadataShape),
]);

export const storyKnowledgeRelationshipSchema = storyKnowledgeRelationshipInputSchema.safeExtend({
  createdRevisionId: z.uuid(),
  version: z.number().int().min(1),
});

export const storyKnowledgeEventSchema = storyKnowledgeEventInputSchema.safeExtend({
  createdRevisionId: z.uuid(),
  evidence: z.array(storyKnowledgeEvidenceSchema).max(100),
  version: z.number().int().min(1),
});

export const storyKnowledgeFactSchema = storyKnowledgeFactInputSchema.extend({
  assertedRevisionId: z.uuid(),
  effectiveEndOrdinal: z.number().int().min(0).max(2_147_483_647).nullable(),
  evidence: z.array(storyKnowledgeEvidenceSchema).max(100),
});

export const storyKnowledgeChangeSummarySchema = z
  .object({
    effectIds: z.array(z.uuid()),
    eventIds: z.array(z.uuid()),
    evidenceIds: z.array(z.uuid()),
    factIds: z.array(z.uuid()),
    nodeIds: z.array(z.uuid()),
    relationshipIds: z.array(z.uuid()),
  })
  .strict();

export const storyKnowledgeCommitResultSchema = z
  .object({
    changeSetId: z.uuid(),
    changed: storyKnowledgeChangeSummarySchema,
    revision: storyKnowledgeCanonRevisionSchema,
  })
  .strict();

export const storyKnowledgeProjectHeadSchema = z
  .object({
    branchId: z.uuid(),
    currentRevision: storyKnowledgeCanonRevisionSchema,
  })
  .strict();

export const storyKnowledgeSnapshotSchema = z
  .object({
    characterDesign: mainAgentCharacterDesignSnapshotSchema.nullable().optional(),
    events: z.array(storyKnowledgeEventSchema).max(5_000),
    facts: z.array(storyKnowledgeFactSchema).max(10_000),
    nodes: z.array(storyKnowledgeNodeSchema).max(5_000),
    relationships: z.array(storyKnowledgeRelationshipSchema).max(5_000),
    revision: storyKnowledgeCanonRevisionSchema,
    worldOrdinal: z.number().int().min(0).max(2_147_483_647),
  })
  .strict();

function requestSchema<T extends string, P extends z.ZodType>(operation: T, payload: P) {
  return z
    .object({
      operation: z.literal(operation),
      payload,
      protocolVersion: protocolVersionSchema,
      requestId: requestIdSchema,
    })
    .strict();
}

function responseSchema<T extends string, R extends z.ZodType>(operation: T, result: R) {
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

export const storyKnowledgeInitializeRequestSchema = requestSchema(
  STORY_KNOWLEDGE_INITIALIZE_OPERATION,
  z.object({ projectId: projectIdSchema }).strict(),
);
export const storyKnowledgeCommitChangeSetRequestSchema = requestSchema(
  STORY_KNOWLEDGE_COMMIT_CHANGE_SET_OPERATION,
  storyKnowledgeChangeSetInputSchema,
);
export const storyKnowledgeGetSnapshotRequestSchema = requestSchema(
  STORY_KNOWLEDGE_GET_SNAPSHOT_OPERATION,
  z
    .object({
      branchId: z.uuid(),
      projectId: projectIdSchema,
      revisionId: z.uuid().optional(),
      worldOrdinal: z.number().int().min(0).max(2_147_483_647),
    })
    .strict(),
);

export const storyKnowledgeInitializeResponseSchema = responseSchema(
  STORY_KNOWLEDGE_INITIALIZE_OPERATION,
  storyKnowledgeProjectHeadSchema,
);
export const storyKnowledgeCommitChangeSetResponseSchema = responseSchema(
  STORY_KNOWLEDGE_COMMIT_CHANGE_SET_OPERATION,
  storyKnowledgeCommitResultSchema,
);
export const storyKnowledgeGetSnapshotResponseSchema = responseSchema(
  STORY_KNOWLEDGE_GET_SNAPSHOT_OPERATION,
  storyKnowledgeSnapshotSchema,
);

export type StoryKnowledgeCanonRevision = z.infer<typeof storyKnowledgeCanonRevisionSchema>;
export type StoryKnowledgeChangeSetInput = z.infer<typeof storyKnowledgeChangeSetInputSchema>;
export type StoryKnowledgeChangeSummary = z.infer<typeof storyKnowledgeChangeSummarySchema>;
export type StoryKnowledgeCommitResult = z.infer<typeof storyKnowledgeCommitResultSchema>;
export type StoryKnowledgeEvent = z.infer<typeof storyKnowledgeEventSchema>;
export type StoryKnowledgeEvidence = z.infer<typeof storyKnowledgeEvidenceSchema>;
export type StoryKnowledgeEvidenceInput = z.infer<typeof storyKnowledgeEvidenceInputSchema>;
export type StoryKnowledgeFact = z.infer<typeof storyKnowledgeFactSchema>;
export type StoryKnowledgeFactInput = z.infer<typeof storyKnowledgeFactInputSchema>;
export type StoryKnowledgeFactValue = z.infer<typeof storyKnowledgeFactValueSchema>;
export type StoryKnowledgeNode = z.infer<typeof storyKnowledgeNodeSchema>;
export type StoryKnowledgeNodeInput = z.infer<typeof storyKnowledgeNodeInputSchema>;
export type StoryKnowledgeProjectHead = z.infer<typeof storyKnowledgeProjectHeadSchema>;
export type StoryKnowledgeRelationship = z.infer<typeof storyKnowledgeRelationshipSchema>;
export type StoryKnowledgeRelationshipInput = z.infer<typeof storyKnowledgeRelationshipInputSchema>;
export type StoryKnowledgeSnapshot = z.infer<typeof storyKnowledgeSnapshotSchema>;
export type StoryKnowledgeInitializeRequest = z.infer<typeof storyKnowledgeInitializeRequestSchema>;
export type StoryKnowledgeCommitChangeSetRequest = z.infer<
  typeof storyKnowledgeCommitChangeSetRequestSchema
>;
export type StoryKnowledgeGetSnapshotRequest = z.infer<
  typeof storyKnowledgeGetSnapshotRequestSchema
>;
export type StoryKnowledgeResponse =
  | z.infer<typeof storyKnowledgeInitializeResponseSchema>
  | z.infer<typeof storyKnowledgeCommitChangeSetResponseSchema>
  | z.infer<typeof storyKnowledgeGetSnapshotResponseSchema>;
export type StoryKnowledgeOperation =
  | typeof STORY_KNOWLEDGE_INITIALIZE_OPERATION
  | typeof STORY_KNOWLEDGE_COMMIT_CHANGE_SET_OPERATION
  | typeof STORY_KNOWLEDGE_GET_SNAPSHOT_OPERATION;

export function createStoryKnowledgeInitializeRequest(
  requestId: string,
  projectId: string,
): StoryKnowledgeInitializeRequest {
  return storyKnowledgeInitializeRequestSchema.parse({
    operation: STORY_KNOWLEDGE_INITIALIZE_OPERATION,
    payload: { projectId },
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createStoryKnowledgeCommitChangeSetRequest(
  requestId: string,
  payload: StoryKnowledgeCommitChangeSetRequest['payload'],
): StoryKnowledgeCommitChangeSetRequest {
  return storyKnowledgeCommitChangeSetRequestSchema.parse({
    operation: STORY_KNOWLEDGE_COMMIT_CHANGE_SET_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createStoryKnowledgeGetSnapshotRequest(
  requestId: string,
  payload: StoryKnowledgeGetSnapshotRequest['payload'],
): StoryKnowledgeGetSnapshotRequest {
  return storyKnowledgeGetSnapshotRequestSchema.parse({
    operation: STORY_KNOWLEDGE_GET_SNAPSHOT_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createStoryKnowledgeErrorResponse(
  operation: StoryKnowledgeOperation,
  requestId: string,
  error: ProtocolError,
): StoryKnowledgeResponse {
  const schemas = {
    [STORY_KNOWLEDGE_COMMIT_CHANGE_SET_OPERATION]: storyKnowledgeCommitChangeSetResponseSchema,
    [STORY_KNOWLEDGE_GET_SNAPSHOT_OPERATION]: storyKnowledgeGetSnapshotResponseSchema,
    [STORY_KNOWLEDGE_INITIALIZE_OPERATION]: storyKnowledgeInitializeResponseSchema,
  } as const;
  return schemas[operation].parse({
    error,
    ok: false,
    operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  }) as StoryKnowledgeResponse;
}
