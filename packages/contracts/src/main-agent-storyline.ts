import { z } from 'zod';

import { aiProviderProfileIdSchema, textModelIdSchema } from './ai-provider';
import { characterDesignKeySchema } from './main-agent-character';
import { projectIdSchema } from './project';
import {
  PROTOCOL_VERSION,
  idempotencyKeySchema,
  protocolErrorSchema,
  protocolVersionSchema,
  requestIdSchema,
} from './protocol';

export const NARRATIVE_COMMIT_MAIN_AGENT_STORYLINE_DESIGN_OPERATION =
  'narrative.commitMainAgentStorylineDesign' as const;
export const NARRATIVE_GET_MAIN_AGENT_STORYLINE_DESIGN_OPERATION =
  'narrative.getMainAgentStorylineDesign' as const;

export const mainAgentStorylineSkillNameSchema = z.literal('storyline-design');
export const storylineEventKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-z][a-z0-9._-]*$/u);

const storylineTextSchema = z.string().trim().min(1).max(500);
const storylineTextListSchema = z.array(storylineTextSchema).max(8);

export const mainAgentStorylineParticipantSchema = z
  .object({
    characterKey: characterDesignKeySchema,
    role: z.enum(['actor', 'affected', 'beneficiary', 'source', 'target', 'witness']),
  })
  .strict();

export const mainAgentStorylineStateChangeSchema = z
  .object({
    after: storylineTextSchema,
    before: storylineTextSchema.nullable(),
    kind: z.enum([
      'authority',
      'decision',
      'information',
      'location',
      'physical',
      'promise',
      'prop',
      'relationship',
      'resource',
      'risk',
      'time',
    ]),
  })
  .strict();

export const mainAgentStorylineKnowledgeChangeSchema = z
  .object({
    audienceLearns: storylineTextListSchema,
    characterUpdates: z
      .array(
        z
          .object({
            characterKey: characterDesignKeySchema,
            discardsBeliefs: storylineTextListSchema,
            learns: storylineTextListSchema,
          })
          .strict(),
      )
      .max(12),
    withheld: z
      .array(
        z
          .object({
            fact: storylineTextSchema,
            fromCharacterKeys: z.array(characterDesignKeySchema).min(1).max(12),
          })
          .strict(),
      )
      .max(8),
  })
  .strict();

export const mainAgentStorylineEventSchema = z
  .object({
    action: storylineTextSchema,
    episodeEndHook: storylineTextSchema.nullable(),
    episodeNumber: z.number().int().min(1).max(1_000),
    eventKey: storylineEventKeySchema,
    eventType: z.enum([
      'action',
      'decision',
      'deception',
      'discovery',
      'movement',
      'relationship_change',
      'revelation',
      'rule_effect',
      'transfer',
    ]),
    knowledgeChange: mainAgentStorylineKnowledgeChangeSchema,
    objective: storylineTextSchema,
    outcome: storylineTextSchema,
    participants: z
      .array(mainAgentStorylineParticipantSchema)
      .min(1)
      .max(12)
      .describe('事件参与者，必须至少包含一名 role=actor 的实际行动者。'),
    predecessorEventKeys: z.array(storylineEventKeySchema).max(8),
    sequenceInEpisode: z.number().int().min(1).max(100),
    stakes: storylineTextSchema,
    stateChanges: z.array(mainAgentStorylineStateChangeSchema).min(1).max(8),
    title: z.string().trim().min(1).max(160),
    trigger: storylineTextSchema,
    turn: storylineTextSchema,
  })
  .strict();

export const mainAgentStorylineDesignContentSchema = z
  .object({
    events: z.array(mainAgentStorylineEventSchema).min(2).max(600),
    summary: z.string().trim().min(1).max(2_000),
  })
  .strict();

export const mainAgentStorylineDesignSnapshotSchema = z
  .object({
    committedAt: z.iso.datetime(),
    content: mainAgentStorylineDesignContentSchema,
    eventBindings: z.array(
      z
        .object({
          eventId: z.uuid(),
          eventKey: storylineEventKeySchema,
        })
        .strict(),
    ),
    version: z.number().int().min(1),
  })
  .strict();

export const mainAgentStorylineCommitResultSchema = z
  .object({
    committedAt: z.iso.datetime(),
    completionLevel: z.literal('formal_storyline'),
    episodeCount: z.number().int().min(1).max(1_000),
    eventCount: z.number().int().min(2).max(600),
    skillName: mainAgentStorylineSkillNameSchema,
    skillVersion: z.string().trim().min(1).max(80),
    version: z.number().int().min(1),
  })
  .strict();

export const narrativeCommitMainAgentStorylineDesignRequestSchema = z
  .object({
    operation: z.literal(NARRATIVE_COMMIT_MAIN_AGENT_STORYLINE_DESIGN_OPERATION),
    payload: z
      .object({
        content: mainAgentStorylineDesignContentSchema,
        idempotencyKey: idempotencyKeySchema,
        instruction: z.string().trim().min(1).max(4_000),
        modelId: textModelIdSchema,
        projectId: projectIdSchema,
        providerId: aiProviderProfileIdSchema,
        skillName: mainAgentStorylineSkillNameSchema,
        skillVersion: z.string().trim().min(1).max(80),
      })
      .strict(),
    protocolVersion: protocolVersionSchema,
    requestId: requestIdSchema,
  })
  .strict();

export const narrativeCommitMainAgentStorylineDesignResponseSchema = z.discriminatedUnion('ok', [
  z
    .object({
      ok: z.literal(true),
      operation: z.literal(NARRATIVE_COMMIT_MAIN_AGENT_STORYLINE_DESIGN_OPERATION),
      protocolVersion: protocolVersionSchema,
      requestId: requestIdSchema,
      result: mainAgentStorylineCommitResultSchema,
    })
    .strict(),
  z
    .object({
      error: protocolErrorSchema,
      ok: z.literal(false),
      operation: z.literal(NARRATIVE_COMMIT_MAIN_AGENT_STORYLINE_DESIGN_OPERATION),
      protocolVersion: protocolVersionSchema,
      requestId: requestIdSchema,
    })
    .strict(),
]);

export const narrativeGetMainAgentStorylineDesignRequestSchema = z
  .object({
    operation: z.literal(NARRATIVE_GET_MAIN_AGENT_STORYLINE_DESIGN_OPERATION),
    payload: z.object({ projectId: projectIdSchema }).strict(),
    protocolVersion: protocolVersionSchema,
    requestId: requestIdSchema,
  })
  .strict();

export const narrativeGetMainAgentStorylineDesignResponseSchema = z.discriminatedUnion('ok', [
  z
    .object({
      ok: z.literal(true),
      operation: z.literal(NARRATIVE_GET_MAIN_AGENT_STORYLINE_DESIGN_OPERATION),
      protocolVersion: protocolVersionSchema,
      requestId: requestIdSchema,
      result: z
        .object({ storylineDesign: mainAgentStorylineDesignSnapshotSchema.nullable() })
        .strict(),
    })
    .strict(),
  z
    .object({
      error: protocolErrorSchema,
      ok: z.literal(false),
      operation: z.literal(NARRATIVE_GET_MAIN_AGENT_STORYLINE_DESIGN_OPERATION),
      protocolVersion: protocolVersionSchema,
      requestId: requestIdSchema,
    })
    .strict(),
]);

export type MainAgentStorylineCommitResult = z.infer<typeof mainAgentStorylineCommitResultSchema>;
export type MainAgentStorylineDesignContent = z.infer<typeof mainAgentStorylineDesignContentSchema>;
export type MainAgentStorylineDesignSnapshot = z.infer<
  typeof mainAgentStorylineDesignSnapshotSchema
>;
export type NarrativeCommitMainAgentStorylineDesignRequest = z.infer<
  typeof narrativeCommitMainAgentStorylineDesignRequestSchema
>;

export function createNarrativeCommitMainAgentStorylineDesignRequest(
  requestId: string,
  payload: NarrativeCommitMainAgentStorylineDesignRequest['payload'],
): NarrativeCommitMainAgentStorylineDesignRequest {
  return narrativeCommitMainAgentStorylineDesignRequestSchema.parse({
    operation: NARRATIVE_COMMIT_MAIN_AGENT_STORYLINE_DESIGN_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createNarrativeGetMainAgentStorylineDesignRequest(
  requestId: string,
  payload: z.infer<typeof narrativeGetMainAgentStorylineDesignRequestSchema>['payload'],
) {
  return narrativeGetMainAgentStorylineDesignRequestSchema.parse({
    operation: NARRATIVE_GET_MAIN_AGENT_STORYLINE_DESIGN_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}
