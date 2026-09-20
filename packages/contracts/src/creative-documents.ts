import { creativeSourceVersionsSchema } from './creative-source-versions';
import { projectCreativeBriefVersionSchema } from './project-creative-brief';
import { z } from 'zod';
import { characterRevisionIntentSchema } from './character-revision';

import { aiProviderProfileIdSchema, textModelIdSchema } from './ai-provider';
import { characterVisualCreativeDocumentSchema } from './character-visuals';
import {
  completeStoryDocumentSchema,
  narrativeLoglineSchema,
  narrativeTitleSchema,
  storyCoreDocumentSchema,
} from './narrative';
import {
  MAX_CHARACTER_DESIGN_COUNT,
  MAX_CHARACTER_RELATIONSHIP_COUNT,
  mainAgentCharacterDesignContentSchema,
  mainAgentCharacterDesignItemSchema,
  mainAgentCharacterRelationshipSchema,
} from './main-agent-character';
import {
  mainAgentStorylineDesignContentSchema,
  mainAgentStorylineEventSchema,
} from './main-agent-storyline';
import {
  MAX_SCREENPLAY_SCENE_ELEMENTS,
  mainAgentScreenplayElementSchema,
} from './main-agent-screenplay';
import { screenplayDurationAssessmentSchema } from './screenplay-duration';
import { creativeSettingDocumentSchema } from './creative-brief-agent';
import {
  projectAspectRatioSchema,
  projectIdSchema,
  projectLanguageSchema,
  projectQualitySchema,
  projectStructureSchema,
} from './project';
import { deliveryContentFormTermIdSchema } from './classification-vocabulary';
import {
  PROTOCOL_VERSION,
  idempotencyKeySchema,
  protocolErrorSchema,
  protocolVersionSchema,
  requestIdSchema,
} from './protocol';

export const CREATIVE_DOCUMENT_GET_SERIES_CONTEXT_OPERATION =
  'creativeDocument.getSeriesContext' as const;
export const CREATIVE_DOCUMENT_WRITE_STORY_OPERATION = 'creativeDocument.writeStory' as const;
export const CREATIVE_DOCUMENT_PATCH_STORY_OPERATION = 'creativeDocument.patchStory' as const;
export const CREATIVE_DOCUMENT_WRITE_CHARACTERS_OPERATION =
  'creativeDocument.writeCharacters' as const;
export const CREATIVE_DOCUMENT_WRITE_STORYLINE_OPERATION =
  'creativeDocument.writeStoryline' as const;
export const CREATIVE_DOCUMENT_CHECK_STORY_CONTINUITY_OPERATION =
  'creativeDocument.checkStoryContinuity' as const;
export const CREATIVE_DOCUMENT_GET_SERIES_CONTEXT_CHANNEL =
  'narrativeos:creative-document:get-series-context' as const;

export const storyDocumentSkillNameSchema = z.literal('original-series-development');
export const characterDocumentSkillNameSchema = z.enum([
  'original-series-development',
  'character-refinement',
]);
export const storyWorldDocumentSchema = creativeSettingDocumentSchema.shape.backgroundAndWorld
  .extend({
    governingRules: creativeSettingDocumentSchema.shape.backgroundAndWorld.shape.governingRules
      .min(1)
      .describe(
        '跨全片稳定成立并实际约束事件的世界事实、能力、资源或明确禁令，至少一条。不得填写目标时长、题材、叙事范围、故事发生在某动作之前或期间等项目规格或梗概；每条规则必须与正式结局和状态变化同时成立。',
      ),
    timeAndPlace:
      creativeSettingDocumentSchema.shape.backgroundAndWorld.shape.timeAndPlace.describe(
        '故事发生的具体时间、地点与空间范围。',
      ),
    worldPremise:
      creativeSettingDocumentSchema.shape.backgroundAndWorld.shape.worldPremise.describe(
        '让这个故事世界区别于普通现实的核心设定。',
      ),
  })
  .strict()
  .describe('正式世界设定；它与故事核心 storyCore 平级。');
export const storyDocumentContentSchema = z
  .object({
    completeStory: completeStoryDocumentSchema,
    logline: narrativeLoglineSchema,
    storyCore: storyCoreDocumentSchema,
    themeDirection: z.string().trim().min(1).max(500),
    title: narrativeTitleSchema,
    world: storyWorldDocumentSchema
      .nullable()
      .default(null)
      .describe('与 storyCore 平级的正式世界设定；不得嵌套到 storyCore 中。'),
  })
  .strict();
export const storyDocumentWriteContentSchema = storyDocumentContentSchema.extend({
  world: storyWorldDocumentSchema.describe(
    '首次创建故事时必填的正式世界设定；它是 content.world，不是 storyCore.worldDesign。',
  ),
});
export const characterDocumentContentSchema = z
  .object({
    characters: z.array(mainAgentCharacterDesignItemSchema).min(2).max(MAX_CHARACTER_DESIGN_COUNT),
    summary: mainAgentCharacterDesignContentSchema.shape.summary,
  })
  .strict();
export const characterRelationshipDocumentContentSchema = z
  .object({
    relationships: z
      .array(mainAgentCharacterRelationshipSchema)
      .min(1)
      .max(MAX_CHARACTER_RELATIONSHIP_COUNT),
  })
  .strict();
export const episodeStorylineDocumentContentSchema = z
  .object({
    episodeNumber: z.number().int().min(1).max(1_000),
    events: z.array(mainAgentStorylineEventSchema).min(2).max(100),
    summary: mainAgentStorylineDesignContentSchema.shape.summary,
  })
  .strict()
  .superRefine((content, context) => {
    content.events.forEach((event, index) => {
      if (event.episodeNumber !== content.episodeNumber) {
        context.addIssue({
          code: 'custom',
          message: '故事线事件集号必须与文档集号一致。',
          path: ['events', index, 'episodeNumber'],
        });
      }
    });
  });

// Stable IDs belong to formal storage. Agent draft tools accept only authoring fields.
// Optional IDs allow reading existing versions without rewriting their history.
const screenplayElementIdentity = { elementId: z.uuid().optional() };
export const episodeScreenplayElementSchema = z.discriminatedUnion('kind', [
  mainAgentScreenplayElementSchema.options[0].extend(screenplayElementIdentity),
  mainAgentScreenplayElementSchema.options[1].extend(screenplayElementIdentity),
  mainAgentScreenplayElementSchema.options[2].extend(screenplayElementIdentity),
]);
export const episodeScreenplaySceneContentSchema = z
  .object({
    elements: z.array(episodeScreenplayElementSchema).min(1).max(MAX_SCREENPLAY_SCENE_ELEMENTS),
    entryText: z.string().trim().max(4_000),
    exitText: z.string().trim().max(4_000),
    heading: z.string().trim().min(1).max(200),
    interiorExterior: z.enum(['exterior', 'interior', 'mixed']),
    location: z.string().trim().min(1).max(160),
    objective: z.string().trim().min(1).max(500),
    obstacle: z.string().trim().min(1).max(500),
    outcome: z.string().trim().min(1).max(500),
    productionNotes: z.string().trim().max(4_000),
    sceneRevision: z.number().int().min(1).optional(),
    sceneKey: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .regex(/^[a-z][a-z0-9._-]*$/u),
    storylineEventKeys: z.array(z.string().trim().min(1).max(64)).min(1).max(12),
    summary: z.string().trim().min(1).max(2_000),
    timeOfDay: z.string().trim().min(1).max(80),
    turn: z.string().trim().min(1).max(500),
  })
  .strict();
export const episodeScreenplayDocumentContentSchema = z
  .object({
    audiencePromise: z.string().trim().min(1).max(800),
    entryState: z.string().trim().min(1).max(1_200),
    episodeNumber: z.number().int().min(1).max(1_000),
    episodeObjective: z.string().trim().min(1).max(1_000),
    exitState: z.string().trim().min(1).max(1_200),
    knowledgeRevisionId: z.uuid().nullable().optional(),
    nextQuestion: z.string().trim().min(1).max(800),
    scenes: z.array(episodeScreenplaySceneContentSchema).min(1).max(200),
    seasonNumber: z.number().int().min(1).max(99),
    status: z.enum(['formal', 'frozen']).default('formal'),
    targetDurationSeconds: z.number().int().min(15).max(3_600),
    title: z.string().trim().min(1).max(120),
  })
  .strict();

export const screenplayQualityFindingSchema = z
  .object({
    code: z.string().trim().min(1).max(80),
    episodeNumber: z.number().int().min(1).max(1_000).nullable(),
    evidence: z.string().trim().min(1).max(1_000),
    message: z.string().trim().min(1).max(500),
    recommendation: z.string().trim().min(1).max(1_000),
    sceneKey: z.string().trim().min(1).max(64).nullable(),
    severity: z.enum(['P0', 'P1', 'P2']),
  })
  .strict();
export const screenplayContinuityLedgerKindSchema = z.enum([
  'authority',
  'character',
  'information',
  'promise',
  'prop',
  'resource',
  'time',
]);
export const screenplayContinuityLedgerEntrySchema = z
  .object({
    after: z.string().trim().min(1).max(1_000),
    before: z.string().trim().min(1).max(1_000).nullable(),
    episodeNumber: z.number().int().min(1).max(1_000),
    evidence: z.string().trim().min(1).max(1_000),
    kind: screenplayContinuityLedgerKindSchema,
    sceneKey: z.string().trim().min(1).max(64),
  })
  .strict();
export const screenplayQualityEpisodeSchema = z
  .object({
    durationAssessment: screenplayDurationAssessmentSchema,
    episodeNumber: z.number().int().min(1).max(1_000),
    findingCounts: z
      .object({
        P0: z.number().int().min(0),
        P1: z.number().int().min(0),
        P2: z.number().int().min(0),
      })
      .strict(),
    status: z.enum(['blocked', 'needs_revision', 'ready']),
    targetDurationSeconds: z.number().int().min(15).max(3_600),
  })
  .strict();
export const screenplayQualityReportSchema = z
  .object({
    coverage: z
      .object({
        completedEpisodes: z.number().int().min(0).max(1_000),
        targetEpisodes: z.number().int().min(1).max(1_000),
      })
      .strict(),
    episodeReports: z.array(screenplayQualityEpisodeSchema).max(1_000),
    findingCounts: z
      .object({
        P0: z.number().int().min(0),
        P1: z.number().int().min(0),
        P2: z.number().int().min(0),
      })
      .strict(),
    findings: z.array(screenplayQualityFindingSchema).max(10_000),
    ledgers: z.array(screenplayContinuityLedgerEntrySchema).max(20_000),
    status: z.enum(['blocked', 'empty', 'needs_revision', 'ready']),
  })
  .strict();

const storyEpisodePatchSchema = completeStoryDocumentSchema.shape.episodes.element
  .omit({ episodeNumber: true })
  .partial()
  .strict();
const storyCorePatchSchema = storyCoreDocumentSchema
  .partial()
  .extend({
    centralConflict: storyCoreDocumentSchema.shape.centralConflict.partial().optional(),
    emotionalPromise: storyCoreDocumentSchema.shape.emotionalPromise.partial().optional(),
    protagonistDrive: storyCoreDocumentSchema.shape.protagonistDrive.partial().optional(),
    stakes: storyCoreDocumentSchema.shape.stakes.partial().optional(),
    storyEngine: storyCoreDocumentSchema.shape.storyEngine.partial().optional(),
    thematicArgument: storyCoreDocumentSchema.shape.thematicArgument.partial().optional(),
  })
  .strict();
export const storyDocumentPatchSchema = z
  .object({
    completeStory: z
      .object({
        causalSpine: completeStoryDocumentSchema.shape.causalSpine.partial().strict().optional(),
        ending: completeStoryDocumentSchema.shape.ending.partial().strict().optional(),
        episodeChanges: z
          .array(
            z
              .object({
                episodeNumber: z.number().int().min(1).max(1_000),
                updates: storyEpisodePatchSchema,
              })
              .strict(),
          )
          .max(1_000)
          .optional(),
        episodes: completeStoryDocumentSchema.shape.episodes
          .optional()
          .describe('整体重做或扩展项目体量时，完整替换全部逐集故事大纲。'),
        seasons: completeStoryDocumentSchema.shape.seasons,
        synopsis: completeStoryDocumentSchema.shape.synopsis.optional(),
      })
      .strict()
      .superRefine((value, context) => {
        if (value.episodes !== undefined && value.episodeChanges !== undefined) {
          context.addIssue({
            code: 'custom',
            message: '完整替换逐集大纲时不能同时提交局部分集修改。',
            path: ['episodeChanges'],
          });
        }
      })
      .optional(),
    logline: narrativeLoglineSchema.optional(),
    storyCore: storyCorePatchSchema.optional(),
    themeDirection: z.string().trim().min(1).max(500).optional(),
    title: narrativeTitleSchema.optional(),
    world: storyWorldDocumentSchema
      .partial()
      .strict()
      .optional()
      .describe(
        '正式世界设定的局部修改。当前 world 为空时，首次补建必须同时提交 timeAndPlace、worldPremise、governingRules。',
      ),
  })
  .strict();

const creativeDocumentDependencySchema = z
  .object({
    dependencyKind: z.string().min(1).max(128),
    targetDocumentId: z.uuid(),
    targetVersionId: z.uuid(),
  })
  .strict();
export const storyDocumentVersionSchema = z
  .object({
    authorType: z.enum(['agent', 'system', 'user']),
    changeSet: z.record(z.string(), z.json()),
    changeSummary: z.string().min(1).max(1_000),
    content: storyDocumentContentSchema,
    createdAt: z.iso.datetime(),
    dependencies: z.array(creativeDocumentDependencySchema),
    documentId: z.uuid(),
    modelId: textModelIdSchema.nullable(),
    parentVersionId: z.uuid().nullable(),
    providerId: aiProviderProfileIdSchema.nullable(),
    skillName: z.string().min(1).max(128).nullable(),
    skillVersion: z.string().min(1).max(128).nullable(),
    versionId: z.uuid(),
    versionNumber: z.number().int().min(1),
  })
  .strict();
export const storyCreativeDocumentSchema = z
  .object({
    createdAt: z.iso.datetime(),
    current: storyDocumentVersionSchema,
    documentId: z.uuid(),
    documentKey: z.literal('main'),
    documentType: z.literal('story_design'),
    projectId: projectIdSchema,
    updatedAt: z.iso.datetime(),
  })
  .strict();
const characterDocumentVersionSchema = storyDocumentVersionSchema.extend({
  content: characterDocumentContentSchema,
});
const characterRelationshipDocumentVersionSchema = storyDocumentVersionSchema.extend({
  content: characterRelationshipDocumentContentSchema,
});
export const characterCreativeDocumentSchema = storyCreativeDocumentSchema.extend({
  current: characterDocumentVersionSchema,
  documentType: z.literal('character_design'),
});
export const characterRelationshipCreativeDocumentSchema = storyCreativeDocumentSchema.extend({
  current: characterRelationshipDocumentVersionSchema,
  documentType: z.literal('character_relationships'),
});
const episodeDocumentKeySchema = z.string().regex(/^episode:[0-9]{4}$/u);
const episodeStorylineDocumentVersionSchema = storyDocumentVersionSchema.extend({
  content: episodeStorylineDocumentContentSchema,
});
const episodeScreenplayDocumentVersionSchema = storyDocumentVersionSchema.extend({
  content: episodeScreenplayDocumentContentSchema,
});
export const episodeStorylineCreativeDocumentSchema = storyCreativeDocumentSchema
  .extend({
    current: episodeStorylineDocumentVersionSchema,
    documentKey: episodeDocumentKeySchema,
    documentType: z.literal('episode_storyline'),
  })
  .superRefine((document, context) => {
    const expectedKey = `episode:${document.current.content.episodeNumber.toString().padStart(4, '0')}`;
    if (document.documentKey !== expectedKey) {
      context.addIssue({
        code: 'custom',
        message: '故事线文档键与集号不一致。',
        path: ['documentKey'],
      });
    }
  });
export const episodeScreenplayCreativeDocumentSchema = storyCreativeDocumentSchema
  .extend({
    current: episodeScreenplayDocumentVersionSchema,
    documentKey: episodeDocumentKeySchema,
    documentType: z.literal('episode_screenplay'),
  })
  .superRefine((document, context) => {
    const expectedKey = `episode:${document.current.content.episodeNumber.toString().padStart(4, '0')}`;
    if (document.documentKey !== expectedKey) {
      context.addIssue({
        code: 'custom',
        message: '剧本文档键与集号不一致。',
        path: ['documentKey'],
      });
    }
  });
export const episodeScreenplayVersionSummarySchema = z
  .object({
    changeSummary: z.string().min(1).max(1_000),
    createdAt: z.iso.datetime(),
    documentId: z.uuid(),
    episodeNumber: z.number().int().min(1).max(1_000),
    parentVersionId: z.uuid().nullable(),
    versionId: z.uuid(),
    versionNumber: z.number().int().min(1),
  })
  .strict();
export const creativeDocumentCommittedEventSchema = z
  .object({
    documentId: z.uuid(),
    documentKey: z.literal('main'),
    documentType: z.literal('story_design'),
    eventId: z.uuid(),
    eventType: z.literal('creative-document.committed'),
    occurredAt: z.iso.datetime(),
    projectId: projectIdSchema,
    versionId: z.uuid(),
    versionNumber: z.number().int().min(1),
  })
  .strict();
export const CREATIVE_DOCUMENT_CHANGES_CHANNEL = 'narrativeos:creative-document:changes';
export const creativeDocumentChangeSchema = creativeDocumentCommittedEventSchema.extend({
  documentKey: z.string().regex(/^(?:main|episode:[0-9]{4})$/u),
  documentType: z.enum([
    'project_brief',
    'story_design',
    'character_design',
    'character_relationships',
    'episode_storyline',
    'episode_screenplay',
    'character_visual',
    'directing_plan',
    'storyboard_plan',
    'production_prompt',
    'production_design',
  ]),
});
export const creativeDocumentNotificationSchema = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('creative-documents.committed'),
      events: z.array(creativeDocumentChangeSchema).min(1).max(1_000),
    })
    .strict(),
  z.object({ type: z.literal('creative-documents.resync') }).strict(),
]);
export type CreativeDocumentNotification = z.infer<typeof creativeDocumentNotificationSchema>;
export const storyDocumentCommitResultSchema = z
  .object({
    document: storyCreativeDocumentSchema,
    event: creativeDocumentCommittedEventSchema,
    replayed: z.boolean(),
  })
  .strict();
const characterDocumentCommittedEventSchema = creativeDocumentCommittedEventSchema.extend({
  documentType: z.literal('character_design'),
});
const characterRelationshipDocumentCommittedEventSchema =
  creativeDocumentCommittedEventSchema.extend({
    documentType: z.literal('character_relationships'),
  });
const episodeStorylineDocumentCommittedEventSchema = creativeDocumentCommittedEventSchema.extend({
  documentKey: episodeDocumentKeySchema,
  documentType: z.literal('episode_storyline'),
});
const characterDocumentCommitResultSchema = z
  .object({
    document: characterCreativeDocumentSchema,
    event: characterDocumentCommittedEventSchema,
    replayed: z.boolean(),
  })
  .strict();
const characterRelationshipDocumentCommitResultSchema = z
  .object({
    document: characterRelationshipCreativeDocumentSchema,
    event: characterRelationshipDocumentCommittedEventSchema,
    replayed: z.boolean(),
  })
  .strict();
export const characterPackageCommitResultSchema = z
  .object({
    characters: characterDocumentCommitResultSchema,
    relationships: characterRelationshipDocumentCommitResultSchema,
  })
  .strict();
const episodeStorylineDocumentCommitResultSchema = z
  .object({
    document: episodeStorylineCreativeDocumentSchema,
    event: episodeStorylineDocumentCommittedEventSchema,
    replayed: z.boolean(),
  })
  .strict();
export const storylinePackageCommitResultSchema = z
  .object({
    affectedEpisodeNumbers: z.array(z.number().int().min(1).max(1_000)).default([]),
    episodes: z.array(episodeStorylineDocumentCommitResultSchema).min(1).max(1_000),
  })
  .strict();

const requestBaseShape = {
  protocolVersion: protocolVersionSchema,
  requestId: requestIdSchema,
};
const storyWriteMetadataShape = {
  changeSummary: z.string().trim().min(1).max(1_000),
  idempotencyKey: idempotencyKeySchema,
  modelId: textModelIdSchema,
  providerId: aiProviderProfileIdSchema,
  skillName: storyDocumentSkillNameSchema,
  skillVersion: z.string().trim().min(1).max(80),
};

export const creativeDocumentGetSeriesContextRequestSchema = z
  .object({
    operation: z.literal(CREATIVE_DOCUMENT_GET_SERIES_CONTEXT_OPERATION),
    payload: z.object({ projectId: projectIdSchema }).strict(),
    ...requestBaseShape,
  })
  .strict();
export const creativeDocumentWriteStoryRequestSchema = z
  .object({
    operation: z.literal(CREATIVE_DOCUMENT_WRITE_STORY_OPERATION),
    payload: z
      .object({
        expectedSourceVersions: creativeSourceVersionsSchema.optional(),
        ...storyWriteMetadataShape,
        content: storyDocumentWriteContentSchema,
        expectedCurrentVersionId: z.uuid().nullable(),
        projectId: projectIdSchema,
      })
      .strict(),
    ...requestBaseShape,
  })
  .strict();
export const creativeDocumentPatchStoryRequestSchema = z
  .object({
    operation: z.literal(CREATIVE_DOCUMENT_PATCH_STORY_OPERATION),
    payload: z
      .object({
        ...storyWriteMetadataShape,
        changes: storyDocumentPatchSchema,
        documentId: z.uuid(),
        expectedCurrentVersionId: z.uuid(),
        projectId: projectIdSchema,
      })
      .strict(),
    ...requestBaseShape,
  })
  .strict();
export const creativeDocumentWriteCharactersRequestSchema = z
  .object({
    operation: z.literal(CREATIVE_DOCUMENT_WRITE_CHARACTERS_OPERATION),
    payload: z
      .object({
        expectedSourceVersions: creativeSourceVersionsSchema.optional(),
        changeSummary: z.string().trim().min(1).max(1_000),
        content: mainAgentCharacterDesignContentSchema.optional(),
        changes: characterRevisionIntentSchema.optional(),
        expectedCharacterVersionId: z.uuid().nullable().optional(),
        expectedRelationshipVersionId: z.uuid().nullable().optional(),
        idempotencyKey: idempotencyKeySchema,
        modelId: textModelIdSchema,
        projectId: projectIdSchema,
        providerId: aiProviderProfileIdSchema,
        skillName: characterDocumentSkillNameSchema,
        skillVersion: z.string().trim().min(1).max(80),
      })
      .strict(),
    ...requestBaseShape,
  })
  .strict()
  .refine(
    ({ payload }) => (payload.content === undefined) !== (payload.changes === undefined),
    'Provide either full character content or a revision.',
  );
export const creativeDocumentWriteStorylineRequestSchema = z
  .object({
    operation: z.literal(CREATIVE_DOCUMENT_WRITE_STORYLINE_OPERATION),
    payload: z
      .object({
        expectedSourceVersions: creativeSourceVersionsSchema.optional(),
        changeSummary: z.string().trim().min(1).max(1_000),
        content: mainAgentStorylineDesignContentSchema,
        episodeNumbers: z.array(z.number().int().min(1).max(1_000)).min(1).max(1_000),
        expectedEpisodes: z
          .array(
            z
              .object({
                episodeNumber: z.number().int().min(1).max(1_000),
                versionId: z.uuid().nullable(),
              })
              .strict(),
          )
          .min(1)
          .max(1_000),
        idempotencyKey: idempotencyKeySchema,
        modelId: textModelIdSchema,
        mode: z.enum(['append', 'replace_all', 'revise']),
        projectId: projectIdSchema,
        providerId: aiProviderProfileIdSchema,
        skillName: z.literal('episode-storyline'),
        skillVersion: z.string().trim().min(1).max(80),
      })
      .strict(),
    ...requestBaseShape,
  })
  .strict();
export const creativeDocumentCheckStoryContinuityRequestSchema = z
  .object({
    operation: z.literal(CREATIVE_DOCUMENT_CHECK_STORY_CONTINUITY_OPERATION),
    payload: z.object({ projectId: projectIdSchema }).strict(),
    ...requestBaseShape,
  })
  .strict();

export const seriesCreativeDocumentContextSchema = z
  .object({
    characterVisual: characterVisualCreativeDocumentSchema.nullable().optional(),
    characterRelationships: characterRelationshipCreativeDocumentSchema.nullable(),
    characters: characterCreativeDocumentSchema.nullable(),
    project: z
      .object({
        creativeBrief: projectCreativeBriefVersionSchema.optional(),
        aspectRatio: projectAspectRatioSchema,
        contentFormTermId: deliveryContentFormTermIdSchema,
        language: projectLanguageSchema,
        name: z.string().min(1).max(80),
        projectId: projectIdSchema,
        quality: projectQualitySchema,
        structure: projectStructureSchema,
      })
      .strict(),
    story: storyCreativeDocumentSchema.nullable(),
    storylines: z.array(episodeStorylineCreativeDocumentSchema).max(1_000).default([]),
    screenplayQuality: screenplayQualityReportSchema,
    screenplayVersions: z.array(episodeScreenplayVersionSummarySchema).max(10_000).default([]),
    screenplays: z.array(episodeScreenplayCreativeDocumentSchema).max(1_000).default([]),
  })
  .strict();
export const storyContinuityIssueSchema = z
  .object({
    code: z.enum([
      'EPISODE_COUNT_MISMATCH',
      'EPISODE_NUMBER_GAP',
      'SETUP_PAYOFF_RANGE',
      'STORY_DOCUMENT_MISSING',
      'STORY_WORLD_MISSING',
      'CHARACTER_DOCUMENT_MISSING',
      'CHARACTER_RELATIONSHIP_DOCUMENT_MISSING',
      'CHARACTER_PACKAGE_INVALID',
      'SEASON_PLAN_MISSING',
      'STORYLINE_GRAPH_INVALID',
    ]),
    message: z.string().min(1).max(500),
    path: z.string().min(1).max(200),
    severity: z.enum(['error', 'warning']),
  })
  .strict();
export const storyContinuityReportSchema = z
  .object({
    checkedVersionId: z.uuid().nullable(),
    issues: z.array(storyContinuityIssueSchema).max(2_000),
    knowledgeGraph: z
      .object({
        causalEdges: z.number().int().min(0).max(20_000),
        characterNodes: z.number().int().min(0).max(1_000),
        coveredEpisodes: z.number().int().min(0).max(1_000),
        eventNodes: z.number().int().min(0).max(20_000),
        relationshipEdges: z.number().int().min(0).max(5_000),
        status: z.enum(['building', 'conflict', 'foundation_ready', 'not_ready', 'ready']),
        targetEpisodes: z.number().int().min(1).max(1_000),
      })
      .strict(),
    valid: z.boolean(),
  })
  .strict();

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

export const creativeDocumentGetSeriesContextResponseSchema = responseSchema(
  CREATIVE_DOCUMENT_GET_SERIES_CONTEXT_OPERATION,
  seriesCreativeDocumentContextSchema,
);
export const creativeDocumentWriteStoryResponseSchema = responseSchema(
  CREATIVE_DOCUMENT_WRITE_STORY_OPERATION,
  storyDocumentCommitResultSchema,
);
export const creativeDocumentPatchStoryResponseSchema = responseSchema(
  CREATIVE_DOCUMENT_PATCH_STORY_OPERATION,
  storyDocumentCommitResultSchema,
);
export const creativeDocumentWriteCharactersResponseSchema = responseSchema(
  CREATIVE_DOCUMENT_WRITE_CHARACTERS_OPERATION,
  characterPackageCommitResultSchema,
);
export const creativeDocumentWriteStorylineResponseSchema = responseSchema(
  CREATIVE_DOCUMENT_WRITE_STORYLINE_OPERATION,
  storylinePackageCommitResultSchema,
);
export const creativeDocumentCheckStoryContinuityResponseSchema = responseSchema(
  CREATIVE_DOCUMENT_CHECK_STORY_CONTINUITY_OPERATION,
  storyContinuityReportSchema,
);

export type StoryDocumentContent = z.infer<typeof storyDocumentContentSchema>;
export type StoryDocumentWriteContent = z.infer<typeof storyDocumentWriteContentSchema>;
export type StoryDocumentPatch = z.infer<typeof storyDocumentPatchSchema>;
export type StoryCreativeDocument = z.infer<typeof storyCreativeDocumentSchema>;
export type StoryDocumentCommitResult = z.infer<typeof storyDocumentCommitResultSchema>;
export type CharacterDocumentContent = z.infer<typeof characterDocumentContentSchema>;
export type CharacterRelationshipDocumentContent = z.infer<
  typeof characterRelationshipDocumentContentSchema
>;
export type CharacterCreativeDocument = z.infer<typeof characterCreativeDocumentSchema>;
export type CharacterRelationshipCreativeDocument = z.infer<
  typeof characterRelationshipCreativeDocumentSchema
>;
export type CharacterPackageCommitResult = z.infer<typeof characterPackageCommitResultSchema>;
export type EpisodeStorylineDocumentContent = z.infer<typeof episodeStorylineDocumentContentSchema>;
export type EpisodeStorylineCreativeDocument = z.infer<
  typeof episodeStorylineCreativeDocumentSchema
>;
export type EpisodeScreenplayDocumentContent = z.infer<
  typeof episodeScreenplayDocumentContentSchema
>;
export type EpisodeScreenplayCreativeDocument = z.infer<
  typeof episodeScreenplayCreativeDocumentSchema
>;
export type ScreenplayQualityReport = z.infer<typeof screenplayQualityReportSchema>;
export type EpisodeScreenplayVersionSummary = z.infer<typeof episodeScreenplayVersionSummarySchema>;
export type StorylinePackageCommitResult = z.infer<typeof storylinePackageCommitResultSchema>;
export type SeriesCreativeDocumentContext = z.infer<typeof seriesCreativeDocumentContextSchema>;
export type StoryContinuityReport = z.infer<typeof storyContinuityReportSchema>;
export type CreativeDocumentGetSeriesContextResponse = z.infer<
  typeof creativeDocumentGetSeriesContextResponseSchema
>;
export type CreativeDocumentGetSeriesContextRequest = z.infer<
  typeof creativeDocumentGetSeriesContextRequestSchema
>;
export type CreativeDocumentWriteStoryRequest = z.infer<
  typeof creativeDocumentWriteStoryRequestSchema
>;
export type CreativeDocumentPatchStoryRequest = z.infer<
  typeof creativeDocumentPatchStoryRequestSchema
>;
export type CreativeDocumentWriteCharactersRequest = z.infer<
  typeof creativeDocumentWriteCharactersRequestSchema
>;
export type CreativeDocumentWriteStorylineRequest = z.infer<
  typeof creativeDocumentWriteStorylineRequestSchema
>;
export type CreativeDocumentCheckStoryContinuityRequest = z.infer<
  typeof creativeDocumentCheckStoryContinuityRequestSchema
>;

function createRequest<O extends string, T>(operation: O, requestId: string, payload: T) {
  return { operation, payload, protocolVersion: PROTOCOL_VERSION, requestId };
}

export function createCreativeDocumentGetSeriesContextRequest(
  requestId: string,
  payload: z.infer<typeof creativeDocumentGetSeriesContextRequestSchema>['payload'],
) {
  return creativeDocumentGetSeriesContextRequestSchema.parse(
    createRequest(CREATIVE_DOCUMENT_GET_SERIES_CONTEXT_OPERATION, requestId, payload),
  );
}

export function createCreativeDocumentWriteStoryRequest(
  requestId: string,
  payload: z.infer<typeof creativeDocumentWriteStoryRequestSchema>['payload'],
) {
  return creativeDocumentWriteStoryRequestSchema.parse(
    createRequest(CREATIVE_DOCUMENT_WRITE_STORY_OPERATION, requestId, payload),
  );
}

export function createCreativeDocumentPatchStoryRequest(
  requestId: string,
  payload: z.infer<typeof creativeDocumentPatchStoryRequestSchema>['payload'],
) {
  return creativeDocumentPatchStoryRequestSchema.parse(
    createRequest(CREATIVE_DOCUMENT_PATCH_STORY_OPERATION, requestId, payload),
  );
}

export function createCreativeDocumentWriteCharactersRequest(
  requestId: string,
  payload: z.infer<typeof creativeDocumentWriteCharactersRequestSchema>['payload'],
) {
  return creativeDocumentWriteCharactersRequestSchema.parse(
    createRequest(CREATIVE_DOCUMENT_WRITE_CHARACTERS_OPERATION, requestId, payload),
  );
}

export function createCreativeDocumentWriteStorylineRequest(
  requestId: string,
  payload: z.infer<typeof creativeDocumentWriteStorylineRequestSchema>['payload'],
) {
  return creativeDocumentWriteStorylineRequestSchema.parse(
    createRequest(CREATIVE_DOCUMENT_WRITE_STORYLINE_OPERATION, requestId, payload),
  );
}

export function createCreativeDocumentCheckStoryContinuityRequest(
  requestId: string,
  payload: z.infer<typeof creativeDocumentCheckStoryContinuityRequestSchema>['payload'],
) {
  return creativeDocumentCheckStoryContinuityRequestSchema.parse(
    createRequest(CREATIVE_DOCUMENT_CHECK_STORY_CONTINUITY_OPERATION, requestId, payload),
  );
}
