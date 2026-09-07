import { z } from 'zod';
import {
  projectCreativeBriefSchema,
  projectCreativeBriefVersionSchema,
} from './project-creative-brief';

import {
  CORE_CREATIVE_VOCABULARY_RELEASE_ID,
  deliveryContentFormTermIdSchema,
} from './classification-vocabulary';
import {
  PROTOCOL_VERSION,
  idempotencyKeySchema,
  protocolErrorSchema,
  protocolVersionSchema,
  requestIdSchema,
  type ProtocolError,
} from './protocol';

export const PROJECT_CREATE_OPERATION = 'project.create' as const;
export const PROJECT_LIST_OPERATION = 'project.list' as const;
export const PROJECT_OPEN_OPERATION = 'project.open' as const;

export const PROJECT_CREATE_CHANNEL = 'narrativeos:project:create' as const;
export const PROJECT_LIST_CHANNEL = 'narrativeos:project:list' as const;
export const PROJECT_OPEN_CHANNEL = 'narrativeos:project:open' as const;

export const projectIdSchema = z.uuid();
export const projectNameSchema = z.string().trim().min(1).max(80);
export const projectFormatVersionSchema = z.literal(1);
export const projectCreationSourceSchema = z.literal('blank');
export const projectPlatformSchema = z.enum([
  'bilibili',
  'douyin',
  'kuaishou',
  'other',
  'tiktok',
  'undecided',
  'wechat-channels',
  'xiaohongshu',
  'youtube',
]);
export const projectLanguageSchema = z.enum(['en', 'ja', 'ko', 'other', 'zh-CN', 'zh-TW']);
export const projectAspectRatioSchema = z.enum(['1:1', '4:3', '9:16', '16:9', 'other']);
export const projectQualitySchema = z.enum(['draft', 'premium', 'standard']);
export const projectPrivacySchema = z.enum(['cloud-allowed', 'hybrid', 'local-only']);
export const projectRightsSchema = z.enum(['authorized', 'original', 'pending', 'unknown']);
export const projectStructureSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('single'),
      targetDurationSeconds: z.number().int().min(15).max(14_400),
    })
    .strict(),
  z
    .object({
      kind: z.literal('series'),
      targetEpisodeCount: z.number().int().min(1).max(1_000),
      targetEpisodeDurationSeconds: z.number().int().min(15).max(3_600),
    })
    .strict(),
]);
export const deliveryClassificationSelectionSchema = z
  .object({
    aspectRatio: projectAspectRatioSchema,
    contentFormTermId: deliveryContentFormTermIdSchema,
    language: projectLanguageSchema,
    primaryPlatform: projectPlatformSchema,
    privacy: projectPrivacySchema,
    quality: projectQualitySchema,
    rights: projectRightsSchema,
    structure: projectStructureSchema,
  })
  .strict();

export const deliveryClassificationVersionSchema = deliveryClassificationSelectionSchema
  .extend({
    createdAt: z.iso.datetime(),
    createdBy: z.literal('user'),
    deliveryClassificationVersionId: z.uuid(),
    projectId: projectIdSchema,
    provenance: z.literal('user-confirmed'),
    reason: z.string().trim().min(1).max(500),
    reviewStatus: z.literal('accepted'),
    version: z.number().int().min(1),
    vocabularyReleaseId: z.literal(CORE_CREATIVE_VOCABULARY_RELEASE_ID),
  })
  .strict();

export const projectSummarySchema = z
  .object({
    createdAt: z.iso.datetime(),
    formatVersion: projectFormatVersionSchema,
    name: projectNameSchema,
    projectId: projectIdSchema,
    status: z.literal('active'),
    structure: projectStructureSchema.optional(),
  })
  .strict();

export const projectDetailsSchema = projectSummarySchema
  .extend({
    creativeBrief: projectCreativeBriefVersionSchema.optional(),
    creationSource: projectCreationSourceSchema,
    deliveryClassification: deliveryClassificationVersionSchema,
  })
  .strict();

const responseBaseShape = {
  protocolVersion: protocolVersionSchema,
  requestId: requestIdSchema,
};

export const projectCreateRequestSchema = z
  .object({
    operation: z.literal(PROJECT_CREATE_OPERATION),
    payload: z
      .object({
        creativeBrief: projectCreativeBriefSchema.optional(),
        creationSource: projectCreationSourceSchema,
        deliveryClassification: deliveryClassificationSelectionSchema,
        idempotencyKey: idempotencyKeySchema,
        name: projectNameSchema,
      })
      .strict(),
    protocolVersion: protocolVersionSchema,
    requestId: requestIdSchema,
  })
  .strict();

export const projectCreateResponseSchema = z.discriminatedUnion('ok', [
  z
    .object({
      ...responseBaseShape,
      ok: z.literal(true),
      operation: z.literal(PROJECT_CREATE_OPERATION),
      result: projectDetailsSchema,
    })
    .strict(),
  z
    .object({
      ...responseBaseShape,
      error: protocolErrorSchema,
      ok: z.literal(false),
      operation: z.literal(PROJECT_CREATE_OPERATION),
    })
    .strict(),
]);

export const projectListRequestSchema = z
  .object({
    operation: z.literal(PROJECT_LIST_OPERATION),
    payload: z
      .object({
        limit: z.number().int().min(1).max(100),
      })
      .strict(),
    protocolVersion: protocolVersionSchema,
    requestId: requestIdSchema,
  })
  .strict();

export const projectListResultSchema = z
  .object({
    items: z.array(projectSummarySchema).max(100),
  })
  .strict();

export const projectListResponseSchema = z.discriminatedUnion('ok', [
  z
    .object({
      ...responseBaseShape,
      ok: z.literal(true),
      operation: z.literal(PROJECT_LIST_OPERATION),
      result: projectListResultSchema,
    })
    .strict(),
  z
    .object({
      ...responseBaseShape,
      error: protocolErrorSchema,
      ok: z.literal(false),
      operation: z.literal(PROJECT_LIST_OPERATION),
    })
    .strict(),
]);

export const projectOpenRequestSchema = z
  .object({
    operation: z.literal(PROJECT_OPEN_OPERATION),
    payload: z
      .object({
        projectId: projectIdSchema,
      })
      .strict(),
    protocolVersion: protocolVersionSchema,
    requestId: requestIdSchema,
  })
  .strict();

export const projectOpenResponseSchema = z.discriminatedUnion('ok', [
  z
    .object({
      ...responseBaseShape,
      ok: z.literal(true),
      operation: z.literal(PROJECT_OPEN_OPERATION),
      result: projectDetailsSchema,
    })
    .strict(),
  z
    .object({
      ...responseBaseShape,
      error: protocolErrorSchema,
      ok: z.literal(false),
      operation: z.literal(PROJECT_OPEN_OPERATION),
    })
    .strict(),
]);

export type ProjectCreateRequest = z.infer<typeof projectCreateRequestSchema>;
export type ProjectCreateResponse = z.infer<typeof projectCreateResponseSchema>;
export type DeliveryClassificationSelection = z.infer<typeof deliveryClassificationSelectionSchema>;
export type DeliveryClassificationVersion = z.infer<typeof deliveryClassificationVersionSchema>;
export type ProjectAspectRatio = z.infer<typeof projectAspectRatioSchema>;
export type ProjectCreationSource = z.infer<typeof projectCreationSourceSchema>;
export type ProjectDetails = z.infer<typeof projectDetailsSchema>;
export type ProjectLanguage = z.infer<typeof projectLanguageSchema>;
export type ProjectListRequest = z.infer<typeof projectListRequestSchema>;
export type ProjectListResponse = z.infer<typeof projectListResponseSchema>;
export type ProjectListResult = z.infer<typeof projectListResultSchema>;
export type ProjectOpenRequest = z.infer<typeof projectOpenRequestSchema>;
export type ProjectOpenResponse = z.infer<typeof projectOpenResponseSchema>;
export type ProjectPlatform = z.infer<typeof projectPlatformSchema>;
export type ProjectPrivacy = z.infer<typeof projectPrivacySchema>;
export type ProjectQuality = z.infer<typeof projectQualitySchema>;
export type ProjectRights = z.infer<typeof projectRightsSchema>;
export type ProjectStructure = z.infer<typeof projectStructureSchema>;
export type ProjectSummary = z.infer<typeof projectSummarySchema>;

export function createProjectCreateRequest(
  requestId: string,
  payload: ProjectCreateRequest['payload'],
): ProjectCreateRequest {
  return projectCreateRequestSchema.parse({
    operation: PROJECT_CREATE_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createProjectListRequest(requestId: string, limit = 50): ProjectListRequest {
  return projectListRequestSchema.parse({
    operation: PROJECT_LIST_OPERATION,
    payload: { limit },
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createProjectOpenRequest(requestId: string, projectId: string): ProjectOpenRequest {
  return projectOpenRequestSchema.parse({
    operation: PROJECT_OPEN_OPERATION,
    payload: { projectId },
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createProjectCreateErrorResponse(
  requestId: string,
  error: ProtocolError,
): ProjectCreateResponse {
  return projectCreateResponseSchema.parse({
    error,
    ok: false,
    operation: PROJECT_CREATE_OPERATION,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createProjectListErrorResponse(
  requestId: string,
  error: ProtocolError,
): ProjectListResponse {
  return projectListResponseSchema.parse({
    error,
    ok: false,
    operation: PROJECT_LIST_OPERATION,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export function createProjectOpenErrorResponse(
  requestId: string,
  error: ProtocolError,
): ProjectOpenResponse {
  return projectOpenResponseSchema.parse({
    error,
    ok: false,
    operation: PROJECT_OPEN_OPERATION,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

export const PROJECT_SET_CREATIVE_BRIEF_OPERATION = 'project.setCreativeBrief' as const;
export const PROJECT_SET_CREATIVE_BRIEF_CHANNEL = 'narrativeos:project:set-creative-brief' as const;
export const projectSetCreativeBriefRequestSchema = z
  .object({
    operation: z.literal(PROJECT_SET_CREATIVE_BRIEF_OPERATION),
    payload: z
      .object({
        projectId: projectIdSchema,
        content: projectCreativeBriefSchema,
        expectedRevision: z.number().int().min(0),
        idempotencyKey: idempotencyKeySchema,
      })
      .strict(),
    ...responseBaseShape,
  })
  .strict();
export const projectSetCreativeBriefResponseSchema = z.discriminatedUnion('ok', [
  z
    .object({
      ...responseBaseShape,
      ok: z.literal(true),
      operation: z.literal(PROJECT_SET_CREATIVE_BRIEF_OPERATION),
      result: projectCreativeBriefVersionSchema,
    })
    .strict(),
  z
    .object({
      ...responseBaseShape,
      ok: z.literal(false),
      operation: z.literal(PROJECT_SET_CREATIVE_BRIEF_OPERATION),
      error: protocolErrorSchema,
    })
    .strict(),
]);
export type ProjectSetCreativeBriefRequest = z.infer<typeof projectSetCreativeBriefRequestSchema>;
export type ProjectSetCreativeBriefResponse = z.infer<typeof projectSetCreativeBriefResponseSchema>;
export function createProjectSetCreativeBriefRequest(
  requestId: string,
  payload: ProjectSetCreativeBriefRequest['payload'],
): ProjectSetCreativeBriefRequest {
  return projectSetCreativeBriefRequestSchema.parse({
    operation: PROJECT_SET_CREATIVE_BRIEF_OPERATION,
    payload,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
  });
}

/** Shared defaults for the wizard and conversational project creation. */
export const DEFAULT_PROJECT_DELIVERY_CLASSIFICATION: DeliveryClassificationSelection = {
  aspectRatio: '9:16',
  contentFormTermId: 'nos.delivery.form.dynamic_comic',
  language: 'zh-CN',
  primaryPlatform: 'douyin',
  privacy: 'cloud-allowed',
  quality: 'standard',
  rights: 'original',
  structure: { kind: 'series', targetEpisodeCount: 24, targetEpisodeDurationSeconds: 90 },
};
export const agentProjectCreateArgumentsSchema = z
  .object({
    name: projectNameSchema
      .default('未命名项目')
      .describe('用户指定的名称；未指定时可根据明确的创作主题命名，否则使用未命名项目。'),
    creativeBrief: projectCreativeBriefSchema
      .optional()
      .describe('仅填写用户给出的简介、目标、题材、基调、受众、来源与创作要求。'),
    deliveryClassification: deliveryClassificationSelectionSchema
      .partial()
      .default({})
      .describe(
        '仅传用户指定的规格，其余沿用新建项目界面的默认值；成功后向用户说明采用的默认规格。',
      ),
  })
  .strict();
