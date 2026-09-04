import { z } from 'zod';

import {
  artifactIdSchema,
  artifactMediaTypeSchema,
  artifactSha256Schema,
  artifactStoreIdSchema,
} from './artifact';
import { projectIdSchema } from './project';
import {
  PROTOCOL_VERSION,
  idempotencyKeySchema,
  protocolErrorSchema,
  protocolVersionSchema,
  requestIdSchema,
  type ProtocolError,
} from './protocol';

export const NARRATIVE_INITIALIZE_OPERATION = 'narrative.initialize' as const;
export const NARRATIVE_GET_OVERVIEW_OPERATION = 'narrative.getOverview' as const;
export const NARRATIVE_REGISTER_SOURCE_DOCUMENT_OPERATION =
  'narrative.registerSourceDocument' as const;
export const NARRATIVE_REGISTER_TARGET_REALIZATION_OPERATION =
  'narrative.registerTargetRealization' as const;

export const NARRATIVE_INITIALIZE_CHANNEL = 'narrativeos:narrative:initialize' as const;
export const NARRATIVE_GET_OVERVIEW_CHANNEL = 'narrativeos:narrative:get-overview' as const;
export const NARRATIVE_REGISTER_SOURCE_DOCUMENT_CHANNEL =
  'narrativeos:narrative:register-source-document' as const;
export const NARRATIVE_REGISTER_TARGET_REALIZATION_CHANNEL =
  'narrativeos:narrative:register-target-realization' as const;

export const narrativeModeSchema = z.enum(['adaptation', 'original']);
export const canonKindSchema = z.enum(['source', 'target']);
export const sourceDocumentTypeSchema = z.enum(['novel', 'reference', 'screenplay']);
export const narrativeRealizationTypeSchema = z.enum(['prose', 'screenplay']);
export const narrativeTitleSchema = z.string().trim().min(1).max(120);
export const narrativeLoglineSchema = z.string().trim().min(1).max(500);

export const narrativeArtifactRefSchema = z
  .object({
    artifactId: artifactIdSchema,
    byteSize: z.number().int().min(1).max(2_147_483_648),
    displayName: z.string().min(1).max(255),
    mediaType: artifactMediaTypeSchema,
    sha256: artifactSha256Schema,
    storeId: artifactStoreIdSchema,
  })
  .strict();

export const canonScopeSchema = z
  .object({
    canonScopeId: z.uuid(),
    kind: canonKindSchema,
    label: narrativeTitleSchema,
  })
  .strict();

export const storyCoreDocumentSchema = z
  .object({
    centralConflict: z
      .object({
        dilemma: z.string().trim().min(1).max(1_200),
        opposition: z.string().trim().min(1).max(1_200),
      })
      .strict(),
    dramaticQuestion: z.string().trim().min(1).max(800),
    emotionalPromise: z
      .object({
        audienceExperience: z.string().trim().min(1).max(1_000),
        endingDirection: z.string().trim().min(1).max(1_000),
      })
      .strict(),
    premise: z.string().trim().min(1).max(2_000),
    protagonistDrive: z
      .object({
        externalGoal: z.string().trim().min(1).max(1_000),
        innerNeed: z.string().trim().min(1).max(1_000),
        role: z.string().trim().min(1).max(500),
      })
      .strict(),
    stakes: z
      .object({
        personal: z.string().trim().min(1).max(800),
        relational: z.string().trim().min(1).max(800),
        wider: z.string().trim().min(1).max(800),
      })
      .strict(),
    storyEngine: z
      .object({
        escalationPattern: z.string().trim().min(1).max(1_200),
        recurringMechanism: z.string().trim().min(1).max(1_200),
      })
      .strict(),
    thematicArgument: z
      .object({
        counterPosition: z.string().trim().min(1).max(800),
        position: z.string().trim().min(1).max(800),
        transformation: z.string().trim().min(1).max(1_000),
      })
      .strict(),
  })
  .strict();

export const completeStoryEpisodeSchema = z
  .object({
    closingHook: z.string().trim().min(4).max(800).describe('本集结束时推动下一集的具体钩子。'),
    complication: z.string().trim().min(6).max(1_200).describe('阻碍本集目标的现实困难。'),
    decision: z.string().trim().min(6).max(1_200).describe('人物基于本集新信息作出的决定。'),
    episodeGoal: z.string().trim().min(6).max(1_000).describe('本集必须解决或推进的目标。'),
    episodeNumber: z.number().int().min(1).max(1_000).describe('从 1 开始连续编号。'),
    seasonNumber: z
      .number()
      .int()
      .min(1)
      .max(99)
      .optional()
      .describe('本集所属季，从 1 开始；集数仍按全剧连续编号。'),
    openingHook: z.string().trim().min(4).max(800).describe('本集开场立刻可见的事件或疑问。'),
    revelation: z.string().trim().min(6).max(1_200).describe('本集新增并改变判断的信息。'),
    stateChange: z
      .string()
      .trim()
      .min(6)
      .max(1_200)
      .describe('本集结束后发生的决定、关系、资源或信息状态变化，不得与其他集重复。'),
    synopsis: z
      .string()
      .trim()
      .min(30)
      .max(3_000)
      .describe('包含目标、阻力、揭示、决定和结果的本集完整因果梗概。'),
    title: narrativeTitleSchema.describe('本集标题。'),
  })
  .strict()
  .describe('一集完整故事大纲；completeStory.episodes 必须提供且集数与项目设置完全一致。');

export const completeStorySeasonSchema = z
  .object({
    centralConflict: z.string().trim().min(10).max(1_500).describe('本季持续升级的核心冲突。'),
    climax: z.string().trim().min(10).max(1_500).describe('本季季终不可逆的高潮行动与结果。'),
    endingState: z
      .string()
      .trim()
      .min(10)
      .max(1_500)
      .describe('季终时人物、关系、资源和信息的明确新状态。'),
    endEpisodeNumber: z.number().int().min(1).max(1_000).describe('本季最后一集的全剧集号。'),
    nextSeasonHook: z
      .string()
      .trim()
      .min(6)
      .max(1_000)
      .nullable()
      .describe('推动下一季的具体未解问题；最后一季必须为 null。'),
    seasonGoal: z.string().trim().min(10).max(1_200).describe('本季可验证的主角目标。'),
    seasonNumber: z.number().int().min(1).max(99).describe('从 1 开始连续编号。'),
    startEpisodeNumber: z.number().int().min(1).max(1_000).describe('本季第一集的全剧集号。'),
    title: narrativeTitleSchema.describe('本季标题。'),
  })
  .strict()
  .describe('长篇作品的分季蓝图，用于约束本季目标、高潮、状态转换和跨季钩子。');

export const completeStoryDocumentSchema = z
  .object({
    causalSpine: z
      .object({
        causalChain: z
          .array(
            z
              .object({
                cause: z.string().trim().min(6).max(800).describe('已发生的明确原因。'),
                effect: z.string().trim().min(6).max(800).describe('由该原因直接产生的结果。'),
              })
              .strict(),
          )
          .min(3)
          .max(16),
        setupPayoffs: z
          .array(
            z
              .object({
                introducedInEpisode: z
                  .number()
                  .int()
                  .min(1)
                  .max(1_000)
                  .describe('伏笔首次出现的集数，必填。'),
                payoff: z.string().trim().min(4).max(800).describe('伏笔兑现后的具体结果。'),
                payoffEpisode: z
                  .number()
                  .int()
                  .min(1)
                  .max(1_000)
                  .describe('伏笔完成回收的集数，必填且不能早于出现集。'),
                setup: z.string().trim().min(4).max(800).describe('观众实际看到或听到的伏笔。'),
              })
              .strict(),
          )
          .min(1)
          .max(24),
        storyTruth: z
          .string()
          .trim()
          .min(40)
          .max(3_000)
          .describe('直接陈述全剧真实发生了什么以及为什么，不能只保留悬念。'),
      })
      .strict(),
    ending: z
      .object({
        centralQuestionAnswer: z
          .string()
          .trim()
          .min(20)
          .max(2_000)
          .describe('对故事核心问题的明确答案，不能是疑问或开放状态。'),
        cost: z.string().trim().min(6).max(1_000).describe('主角为最终选择实际付出的代价。'),
        finalState: z.string().trim().min(10).max(1_500).describe('故事结束时的具体新状态。'),
        protagonistChoice: z
          .string()
          .trim()
          .min(10)
          .max(1_500)
          .describe('主角在结局主动作出的不可回避选择。'),
        relationshipOutcome: z
          .string()
          .trim()
          .min(10)
          .max(1_500)
          .describe('主要人物关系在结局的明确结果。'),
      })
      .strict(),
    episodes: z
      .array(completeStoryEpisodeSchema)
      .min(1)
      .max(1_000)
      .describe('必填。按 episodeNumber 从 1 连续排列，数量必须等于项目目标集数。'),
    seasons: z
      .array(completeStorySeasonSchema)
      .min(1)
      .max(99)
      .optional()
      .describe('系列项目必填。按全剧集号连续覆盖所有分集，不得重叠或留空档。'),
    synopsis: z
      .string()
      .trim()
      .min(80)
      .max(8_000)
      .describe('从开端写到真相、选择、代价和明确结局的全剧梗概。'),
  })
  .strict()
  .superRefine((story, context) => {
    const seasons = story.seasons;
    if (seasons === undefined) return;
    let expectedStart = 1;
    seasons.forEach((season, index) => {
      if (season.seasonNumber !== index + 1) {
        context.addIssue({
          code: 'custom',
          message: '季号必须从 1 开始连续排列。',
          path: ['seasons', index, 'seasonNumber'],
        });
      }
      if (season.startEpisodeNumber !== expectedStart) {
        context.addIssue({
          code: 'custom',
          message: '分季集数范围必须连续，不得重叠或留空档。',
          path: ['seasons', index, 'startEpisodeNumber'],
        });
      }
      if (season.endEpisodeNumber < season.startEpisodeNumber) {
        context.addIssue({
          code: 'custom',
          message: '分季结束集号不能早于开始集号。',
          path: ['seasons', index, 'endEpisodeNumber'],
        });
      }
      const lastSeason = index === seasons.length - 1;
      if (lastSeason ? season.nextSeasonHook !== null : season.nextSeasonHook === null) {
        context.addIssue({
          code: 'custom',
          message: lastSeason
            ? '最后一季必须收束跨季钩子。'
            : '非最后一季必须给出推动下一季的具体钩子。',
          path: ['seasons', index, 'nextSeasonHook'],
        });
      }
      expectedStart = season.endEpisodeNumber + 1;
    });
    if (expectedStart - 1 !== story.episodes.length) {
      context.addIssue({
        code: 'custom',
        message: '分季蓝图必须覆盖完整故事的所有分集。',
        path: ['seasons'],
      });
    }
  })
  .describe('正式完整故事设计；首次提交前必须补齐所有字段并移除用户明确排除的元素。');

export const storyDesignVersionSchema = z
  .object({
    completeStory: completeStoryDocumentSchema.nullable().default(null),
    createdAt: z.iso.datetime(),
    createdBy: z.literal('user'),
    logline: narrativeLoglineSchema,
    storyCore: storyCoreDocumentSchema.nullable().default(null),
    themeDirection: z.string().trim().min(1).max(500).nullable(),
    storyDesignVersionId: z.uuid(),
    title: narrativeTitleSchema,
    version: z.number().int().min(1),
  })
  .strict();

export const storyBaselineSchema = z
  .object({
    canonScopeId: z.uuid(),
    createdAt: z.iso.datetime(),
    mainBranchId: z.uuid(),
    mainRealityFrameId: z.uuid(),
    ontologyVersionKey: z.literal('core:narrative:v1'),
    storyBaselineId: z.uuid(),
    storyDesignVersionId: z.uuid(),
    version: z.number().int().min(1),
  })
  .strict();

export const sourceDocumentVersionSchema = z
  .object({
    artifact: narrativeArtifactRefSchema,
    canonScopeId: z.uuid(),
    createdAt: z.iso.datetime(),
    createdBy: z.literal('user'),
    parentVersionId: z.uuid().nullable(),
    sourceDocumentType: sourceDocumentTypeSchema,
    sourceDocumentVersionId: z.uuid(),
    sourceWorkId: z.uuid(),
    title: narrativeTitleSchema,
    version: z.number().int().min(1),
  })
  .strict();

export const narrativeRealizationVersionSchema = z
  .object({
    artifact: narrativeArtifactRefSchema,
    canonScopeId: z.uuid(),
    createdAt: z.iso.datetime(),
    createdBy: z.literal('user'),
    narrativeRealizationId: z.uuid(),
    narrativeRealizationVersionId: z.uuid(),
    parentVersionId: z.uuid().nullable(),
    realizationType: narrativeRealizationTypeSchema,
    storyBaselineId: z.uuid(),
    title: narrativeTitleSchema,
    version: z.number().int().min(1),
  })
  .strict();

export const narrativeOverviewSchema = z
  .object({
    currentStoryBaseline: storyBaselineSchema,
    currentStoryDesign: storyDesignVersionSchema,
    initializedAt: z.iso.datetime(),
    mode: narrativeModeSchema,
    narrativeProjectId: z.uuid(),
    projectId: projectIdSchema,
    realizations: z.array(narrativeRealizationVersionSchema).max(100),
    sources: z.array(sourceDocumentVersionSchema).max(100),
    sourceCanons: z.array(canonScopeSchema).max(100),
    targetCanon: canonScopeSchema,
  })
  .strict();

function commandRequest<T extends z.ZodRawShape>(operation: string, payload: T) {
  return z
    .object({
      operation: z.literal(operation),
      payload: z.object(payload).strict(),
      protocolVersion: protocolVersionSchema,
      requestId: requestIdSchema,
    })
    .strict();
}

export const narrativeInitializeRequestSchema = commandRequest(NARRATIVE_INITIALIZE_OPERATION, {
  idempotencyKey: idempotencyKeySchema,
  logline: narrativeLoglineSchema,
  mode: narrativeModeSchema,
  projectId: projectIdSchema,
  title: narrativeTitleSchema,
});
export const narrativeGetOverviewRequestSchema = commandRequest(NARRATIVE_GET_OVERVIEW_OPERATION, {
  projectId: projectIdSchema,
});
export const narrativeRegisterSourceDocumentRequestSchema = commandRequest(
  NARRATIVE_REGISTER_SOURCE_DOCUMENT_OPERATION,
  {
    artifactId: artifactIdSchema,
    idempotencyKey: idempotencyKeySchema,
    projectId: projectIdSchema,
    sourceDocumentType: sourceDocumentTypeSchema,
    title: narrativeTitleSchema,
  },
);
export const narrativeRegisterTargetRealizationRequestSchema = commandRequest(
  NARRATIVE_REGISTER_TARGET_REALIZATION_OPERATION,
  {
    artifactId: artifactIdSchema,
    idempotencyKey: idempotencyKeySchema,
    projectId: projectIdSchema,
    realizationType: narrativeRealizationTypeSchema,
    title: narrativeTitleSchema,
  },
);

type NarrativeProtocolOperation =
  | typeof NARRATIVE_GET_OVERVIEW_OPERATION
  | typeof NARRATIVE_INITIALIZE_OPERATION
  | typeof NARRATIVE_REGISTER_SOURCE_DOCUMENT_OPERATION
  | typeof NARRATIVE_REGISTER_TARGET_REALIZATION_OPERATION;

function responseSchema<T extends NarrativeProtocolOperation, R extends z.ZodType>(
  operation: T,
  resultSchema: R,
) {
  return z.discriminatedUnion('ok', [
    z
      .object({
        ok: z.literal(true),
        operation: z.literal(operation),
        protocolVersion: protocolVersionSchema,
        requestId: requestIdSchema,
        result: resultSchema,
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

export const narrativeInitializeResponseSchema = responseSchema(
  NARRATIVE_INITIALIZE_OPERATION,
  narrativeOverviewSchema,
);
export const narrativeGetOverviewResponseSchema = responseSchema(
  NARRATIVE_GET_OVERVIEW_OPERATION,
  narrativeOverviewSchema.nullable(),
);
export const narrativeRegisterSourceDocumentResponseSchema = responseSchema(
  NARRATIVE_REGISTER_SOURCE_DOCUMENT_OPERATION,
  narrativeOverviewSchema,
);
export const narrativeRegisterTargetRealizationResponseSchema = responseSchema(
  NARRATIVE_REGISTER_TARGET_REALIZATION_OPERATION,
  narrativeOverviewSchema,
);

export type NarrativeOverview = z.infer<typeof narrativeOverviewSchema>;
export type NarrativeMode = z.infer<typeof narrativeModeSchema>;
export type StoryCoreDocument = z.infer<typeof storyCoreDocumentSchema>;
export type CompleteStoryDocument = z.infer<typeof completeStoryDocumentSchema>;
export type CompleteStoryEpisode = z.infer<typeof completeStoryEpisodeSchema>;
export type NarrativeInitializeRequest = z.infer<typeof narrativeInitializeRequestSchema>;
export type NarrativeGetOverviewRequest = z.infer<typeof narrativeGetOverviewRequestSchema>;
export type NarrativeRegisterSourceDocumentRequest = z.infer<
  typeof narrativeRegisterSourceDocumentRequestSchema
>;
export type NarrativeRegisterTargetRealizationRequest = z.infer<
  typeof narrativeRegisterTargetRealizationRequestSchema
>;
export type NarrativeResponse =
  | z.infer<typeof narrativeInitializeResponseSchema>
  | z.infer<typeof narrativeGetOverviewResponseSchema>
  | z.infer<typeof narrativeRegisterSourceDocumentResponseSchema>
  | z.infer<typeof narrativeRegisterTargetRealizationResponseSchema>;

export function createNarrativeInitializeRequest(
  requestId: string,
  payload: NarrativeInitializeRequest['payload'],
): NarrativeInitializeRequest {
  return narrativeInitializeRequestSchema.parse({
    operation: NARRATIVE_INITIALIZE_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createNarrativeGetOverviewRequest(
  requestId: string,
  projectId: string,
): NarrativeGetOverviewRequest {
  return narrativeGetOverviewRequestSchema.parse({
    operation: NARRATIVE_GET_OVERVIEW_OPERATION,
    payload: { projectId },
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createNarrativeRegisterSourceDocumentRequest(
  requestId: string,
  payload: NarrativeRegisterSourceDocumentRequest['payload'],
): NarrativeRegisterSourceDocumentRequest {
  return narrativeRegisterSourceDocumentRequestSchema.parse({
    operation: NARRATIVE_REGISTER_SOURCE_DOCUMENT_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createNarrativeRegisterTargetRealizationRequest(
  requestId: string,
  payload: NarrativeRegisterTargetRealizationRequest['payload'],
): NarrativeRegisterTargetRealizationRequest {
  return narrativeRegisterTargetRealizationRequestSchema.parse({
    operation: NARRATIVE_REGISTER_TARGET_REALIZATION_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createNarrativeErrorResponse(
  operation:
    | typeof NARRATIVE_GET_OVERVIEW_OPERATION
    | typeof NARRATIVE_INITIALIZE_OPERATION
    | typeof NARRATIVE_REGISTER_SOURCE_DOCUMENT_OPERATION
    | typeof NARRATIVE_REGISTER_TARGET_REALIZATION_OPERATION,
  requestId: string,
  error: ProtocolError,
): NarrativeResponse {
  const schema =
    operation === NARRATIVE_INITIALIZE_OPERATION
      ? narrativeInitializeResponseSchema
      : operation === NARRATIVE_GET_OVERVIEW_OPERATION
        ? narrativeGetOverviewResponseSchema
        : operation === NARRATIVE_REGISTER_SOURCE_DOCUMENT_OPERATION
          ? narrativeRegisterSourceDocumentResponseSchema
          : narrativeRegisterTargetRealizationResponseSchema;
  return schema.parse({
    error,
    ok: false,
    operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}
