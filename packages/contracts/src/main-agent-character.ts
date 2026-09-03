import { z } from 'zod';

import { aiProviderProfileIdSchema, textModelIdSchema } from './ai-provider';
import { projectIdSchema } from './project';
import {
  PROTOCOL_VERSION,
  idempotencyKeySchema,
  protocolErrorSchema,
  protocolVersionSchema,
  requestIdSchema,
} from './protocol';

export const NARRATIVE_COMMIT_MAIN_AGENT_CHARACTER_DESIGN_OPERATION =
  'narrative.commitMainAgentCharacterDesign' as const;

export const mainAgentCharacterSkillNameSchema = z.literal('character-design');
export const MAX_CHARACTER_DESIGN_COUNT = 200;
export const MAX_CHARACTER_RELATIONSHIP_COUNT = 2_000;
export const characterDesignKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(48)
  .regex(/^[a-z][a-z0-9._-]*$/u);

const characterTextSchema = z.string().trim().min(1).max(1_000);
const characterTextListSchema = z.array(z.string().trim().min(1).max(500)).min(1).max(12);

export const mainAgentCharacterEpisodeStateSchema = z
  .object({
    action: characterTextSchema,
    consequence: characterTextSchema,
    episodeNumber: z.number().int().min(1).max(1_000),
    knownFacts: characterTextListSchema,
    mistakenBeliefs: z.array(z.string().trim().min(1).max(500)).max(8),
    relationshipPosition: characterTextSchema,
    resistance: characterTextSchema,
    resources: characterTextListSchema,
    trigger: characterTextSchema,
  })
  .strict();

export const mainAgentCharacterDesignItemSchema = z
  .object({
    aliases: z.array(z.string().trim().min(1).max(120)).max(12),
    appearance: z
      .object({
        everydayStyle: characterTextSchema,
        hairAndMakeup: characterTextSchema,
        identityMarkers: characterTextListSchema,
        stablePhysicalTraits: characterTextListSchema,
      })
      .strict(),
    arcDirection: characterTextSchema,
    blindSpot: characterTextSchema,
    bottomLine: characterTextSchema,
    characterKey: characterDesignKeySchema,
    centralConflict: characterTextSchema,
    description: z.string().trim().min(1).max(2_000),
    desire: characterTextSchema,
    episodeStates: z.array(mainAgentCharacterEpisodeStateSchema).min(1).max(1_000),
    externalGoal: characterTextSchema,
    fear: characterTextSchema,
    internalNeed: characterTextSchema,
    limitations: characterTextListSchema,
    name: z.string().trim().min(1).max(120),
    personalityTraits: characterTextListSchema,
    prohibitedBehaviors: characterTextListSchema,
    resources: characterTextListSchema,
    role: z.enum(['protagonist', 'opponent', 'pressure', 'supporting', 'mentor']),
    secrets: z.array(z.string().trim().min(1).max(500)).max(12),
    speechStyle: characterTextSchema,
    storyFunction: characterTextSchema.describe(
      '必填。用一句话说明该人物在故事中推动什么，不得省略。',
    ),
  })
  .strict();

export const mainAgentCharacterRelationshipChangeSchema = z
  .object({
    after: characterTextSchema,
    before: characterTextSchema,
    cause: characterTextSchema,
    episodeNumber: z.number().int().min(1).max(1_000),
  })
  .strict();

export const mainAgentCharacterRelationshipSchema = z
  .object({
    changes: z.array(mainAgentCharacterRelationshipChangeSchema).min(1).max(24),
    coreTension: characterTextSchema,
    finalState: characterTextSchema,
    fromCharacterKey: characterDesignKeySchema.describe(
      '必须存在于 characters。方向角色为 parent/manager/protector/provider/creditor/trustor；debt 中 creditor 是被欠债方。',
    ),
    fromWants: characterTextSchema,
    label: z.string().trim().min(1).max(120),
    relationshipKey: characterDesignKeySchema,
    startState: characterTextSchema,
    toCharacterKey: characterDesignKeySchema.describe(
      '必须存在于 characters。方向角色为 child/report/protected/dependent/debtor/trustee；debt 中 debtor 是欠债方。',
    ),
    toWants: characterTextSchema,
    type: z
      .enum([
        'alliance',
        'debt',
        'dependency',
        'opposition',
        'parent_child',
        'protection',
        'reporting',
        'sibling',
        'spouse',
        'trust',
      ])
      .describe('精确关系类型。debt 的 from 必须是被欠债的 creditor，to 必须是欠债的 debtor。'),
    withheldTruth: z.array(z.string().trim().min(1).max(500)).max(8),
  })
  .strict();

export const mainAgentCharacterDesignContentSchema = z
  .object({
    characters: z.array(mainAgentCharacterDesignItemSchema).min(2).max(MAX_CHARACTER_DESIGN_COUNT),
    relationships: z
      .array(mainAgentCharacterRelationshipSchema)
      .min(1)
      .max(MAX_CHARACTER_RELATIONSHIP_COUNT),
    summary: z.string().trim().min(1).max(2_000),
  })
  .strict();

export const mainAgentCharacterDesignSnapshotSchema = z
  .object({
    characterBindings: z.array(
      z
        .object({
          characterKey: characterDesignKeySchema,
          storyEntityId: z.uuid(),
        })
        .strict(),
    ),
    committedAt: z.iso.datetime(),
    content: mainAgentCharacterDesignContentSchema,
    version: z.number().int().min(1),
  })
  .strict();

export const mainAgentCharacterCommitResultSchema = z
  .object({
    characterCount: z.number().int().min(2).max(MAX_CHARACTER_DESIGN_COUNT),
    committedAt: z.iso.datetime(),
    completionLevel: z.literal('full_character_design'),
    relationshipCount: z.number().int().min(1).max(MAX_CHARACTER_RELATIONSHIP_COUNT),
    skillName: mainAgentCharacterSkillNameSchema,
    skillVersion: z.string().trim().min(1).max(80),
    version: z.number().int().min(1),
  })
  .strict();

export const narrativeCommitMainAgentCharacterDesignRequestSchema = z
  .object({
    operation: z.literal(NARRATIVE_COMMIT_MAIN_AGENT_CHARACTER_DESIGN_OPERATION),
    payload: z
      .object({
        content: mainAgentCharacterDesignContentSchema,
        idempotencyKey: idempotencyKeySchema,
        instruction: z.string().trim().min(1).max(4_000),
        modelId: textModelIdSchema,
        projectId: projectIdSchema,
        providerId: aiProviderProfileIdSchema,
        skillName: mainAgentCharacterSkillNameSchema,
        skillVersion: z.string().trim().min(1).max(80),
      })
      .strict(),
    protocolVersion: protocolVersionSchema,
    requestId: requestIdSchema,
  })
  .strict();

export const narrativeCommitMainAgentCharacterDesignResponseSchema = z.discriminatedUnion('ok', [
  z
    .object({
      ok: z.literal(true),
      operation: z.literal(NARRATIVE_COMMIT_MAIN_AGENT_CHARACTER_DESIGN_OPERATION),
      protocolVersion: protocolVersionSchema,
      requestId: requestIdSchema,
      result: mainAgentCharacterCommitResultSchema,
    })
    .strict(),
  z
    .object({
      error: protocolErrorSchema,
      ok: z.literal(false),
      operation: z.literal(NARRATIVE_COMMIT_MAIN_AGENT_CHARACTER_DESIGN_OPERATION),
      protocolVersion: protocolVersionSchema,
      requestId: requestIdSchema,
    })
    .strict(),
]);

export type MainAgentCharacterCommitResult = z.infer<typeof mainAgentCharacterCommitResultSchema>;
export type MainAgentCharacterDesignItem = z.infer<typeof mainAgentCharacterDesignItemSchema>;
export type MainAgentCharacterDesignContent = z.infer<typeof mainAgentCharacterDesignContentSchema>;
export type MainAgentCharacterDesignSnapshot = z.infer<
  typeof mainAgentCharacterDesignSnapshotSchema
>;
export type NarrativeCommitMainAgentCharacterDesignRequest = z.infer<
  typeof narrativeCommitMainAgentCharacterDesignRequestSchema
>;
export type NarrativeCommitMainAgentCharacterDesignResponse = z.infer<
  typeof narrativeCommitMainAgentCharacterDesignResponseSchema
>;

export function createNarrativeCommitMainAgentCharacterDesignRequest(
  requestId: string,
  payload: NarrativeCommitMainAgentCharacterDesignRequest['payload'],
): NarrativeCommitMainAgentCharacterDesignRequest {
  return narrativeCommitMainAgentCharacterDesignRequestSchema.parse({
    operation: NARRATIVE_COMMIT_MAIN_AGENT_CHARACTER_DESIGN_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}
