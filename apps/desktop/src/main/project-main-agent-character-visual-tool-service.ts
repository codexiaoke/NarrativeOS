import { createHash, randomUUID } from 'node:crypto';

import {
  createCreativeDocumentReviewCharacterVisualSourcesRequest,
  creativeDocumentReviewCharacterVisualSourcesResponseSchema,
  characterImageAssetKindSchema,
  characterImageGenerationTargets,
  characterImageViewSchema,
  characterPromptEditScopeSchema,
  characterVisualDirectionSchema,
  createCreativeDocumentRestoreCharacterVisualVersionRequest,
  createCreativeDocumentReviseCharacterVisualPromptRequest,
  createCreativeDocumentWriteCharacterVisualsRequest,
  creativeDocumentReviseCharacterVisualPromptResponseSchema,
  creativeDocumentRestoreCharacterVisualVersionResponseSchema,
  creativeDocumentWriteCharacterVisualsResponseSchema,
  projectVisualProfileSchema,
  type SeriesCreativeDocumentContext,
} from '@narrativeos/contracts';
import type { KernelClient } from '@narrativeos/kernel-client';
import type { RuntimeModelSelection } from '@narrativeos/runtime-contracts';
import { z } from 'zod';

import { ProjectAgentToolError } from './project-agent-query-service';

const changeKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-z][a-z0-9._-]*$/u);

export const characterVisualSaveArgumentsSchema = z
  .object({
    assetKinds: z
      .array(characterImageAssetKindSchema)
      .min(1)
      .max(5)
      .default([
        'turnaround',
        'face_closeup',
        'expression_sheet',
        'pose_sheet',
        'costume_reference',
      ])
      .describe(
        '完整保留的图片用途列表，省略则默认五类；turnaround 生成一张 turnaround_sheet 三视图合图。turnaround_sheet 是 view，不是 assetKind。只调整三视图时保留其余既有用途。',
      ),
    changeKey: changeKeySchema,
    characterDirections: z.array(characterVisualDirectionSchema).max(200).default([]),
    instruction: z.string().trim().min(1).max(4_000),
    projectProfile: projectVisualProfileSchema,
  })
  .strict();

export const characterVisualRevisePromptArgumentsSchema = z
  .object({
    assetKind: characterImageAssetKindSchema,
    changeKey: changeKeySchema,
    characterKey: characterVisualDirectionSchema.shape.characterKey,
    editNote: z.string().trim().min(1).max(1_000),
    editScope: characterPromptEditScopeSchema.default('one_image'),
    instruction: z.string().trim().min(1).max(4_000),
    negativePrompt: z.string().trim().min(1).max(20_000).optional(),
    positivePrompt: z.string().trim().min(1).max(20_000).optional(),
    promptSide: z.enum(['positive', 'negative', 'both']),
    view: characterImageViewSchema,
  })
  .strict()
  .superRefine((input, context) => {
    if (
      (input.promptSide === 'positive' || input.promptSide === 'both') &&
      input.positivePrompt === undefined
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: '选择修改正向提示词时必须提交完整的 positivePrompt。',
        path: ['positivePrompt'],
      });
    }
    if (
      (input.promptSide === 'negative' || input.promptSide === 'both') &&
      input.negativePrompt === undefined
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: '选择修改反向提示词时必须提交完整的 negativePrompt。',
        path: ['negativePrompt'],
      });
    }
    if (input.promptSide === 'positive' && input.negativePrompt !== undefined) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: '只修改正向提示词时不得提交 negativePrompt。',
        path: ['negativePrompt'],
      });
    }
    if (input.promptSide === 'negative' && input.positivePrompt !== undefined) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: '只修改反向提示词时不得提交 positivePrompt。',
        path: ['positivePrompt'],
      });
    }
  });

export const characterVisualRestoreVersionArgumentsSchema = z
  .object({
    changeKey: changeKeySchema,
    instruction: z.string().trim().min(1).max(4_000),
    sourceVersionNumber: z.number().int().min(1),
  })
  .strict();

export const characterVisualReviewSourcesArgumentsSchema = z
  .object({
    changeKey: changeKeySchema,
    reviewSummary: z.string().trim().min(1).max(1_000),
  })
  .strict();

export interface CharacterVisualReviewState {
  context: SeriesCreativeDocumentContext | undefined;
}

export class ProjectMainAgentCharacterVisualToolService {
  public async readContext() {
    const context = await this.loadContext();
    this.reviewState.context = context;
    return {
      ...context,
      imageGenerationTargets: characterImageGenerationTargets(context.characterVisual ?? null),
    };
  }
  public async reviewSources(input: z.infer<typeof characterVisualReviewSourcesArgumentsSchema>) {
    const projectId = this.requireProject();
    const context = this.reviewState.context;
    if (!context?.story || !context.characters || !context.characterVisual)
      throw new ProjectAgentToolError(
        'CONTEXT_REQUIRED',
        '请先读取人物视觉上下文，核对当前世界、人物外观与现有视觉后再确认来源。',
      );
    const response = creativeDocumentReviewCharacterVisualSourcesResponseSchema.parse(
      await this.kernel.request(
        createCreativeDocumentReviewCharacterVisualSourcesRequest(randomUUID(), {
          projectId,
          changeSummary: input.reviewSummary,
          expectedCurrentVersionId: context.characterVisual.current.versionId,
          expectedStoryVersionId: context.story.current.versionId,
          expectedCharacterVersionId: context.characters.current.versionId,
          idempotencyKey: stableUuid(
            `${projectId}:character-visual-source-review:${input.changeKey}`,
          ),
          modelId: this.modelSelection.modelId,
          providerId: this.modelSelection.provider,
          skillName: 'character-visual-development',
          skillVersion: '1',
        }),
      ),
    );
    if (!response.ok) throw new ProjectAgentToolError(response.error.code, response.error.message);
    return {
      ...response.result,
      message: '人物视觉来源复核已保存，全部身份、装造和图片提示词原文保留。',
    };
  }

  public constructor(
    private readonly kernel: KernelClient,
    private readonly projectId: string | null,
    private readonly modelSelection: RuntimeModelSelection,
    private readonly loadContext: () => Promise<SeriesCreativeDocumentContext>,
    private readonly reviewState: CharacterVisualReviewState = { context: undefined },
  ) {}

  public async saveDesign(input: z.infer<typeof characterVisualSaveArgumentsSchema>) {
    const projectId = this.requireProject();
    const context = await this.loadContext();
    if (context.story === null || context.characters === null) {
      throw new ProjectAgentToolError(
        'CHARACTER_DESIGN_REQUIRED',
        '请先完成正式故事和人物，再设计人物图片提示词。',
      );
    }
    const response = creativeDocumentWriteCharacterVisualsResponseSchema.parse(
      await this.kernel.request(
        createCreativeDocumentWriteCharacterVisualsRequest(randomUUID(), {
          assetKinds: input.assetKinds,
          changeSummary: input.instruction,
          characterDirections: input.characterDirections,
          expectedCurrentVersionId: context.characterVisual?.current.versionId ?? null,
          idempotencyKey: stableUuid(`${projectId}:character-visual:${input.changeKey}`),
          modelId: this.modelSelection.modelId,
          projectId,
          projectProfile: input.projectProfile,
          providerId: this.modelSelection.provider,
          skillName: 'character-visual-development',
          skillVersion: '1',
        }),
      ),
    );
    if (!response.ok) {
      throw new ProjectAgentToolError(response.error.code, response.error.message);
    }
    return {
      contractVersion: 1,
      message: `已为 ${String(response.result.characterCount)} 位人物建立视觉身份、装造和 ${String(response.result.promptCount)} 份可编辑图片提示词。`,
      ...response.result,
    };
  }

  public async revisePrompt(input: z.infer<typeof characterVisualRevisePromptArgumentsSchema>) {
    const parsedInput = characterVisualRevisePromptArgumentsSchema.parse(input);
    if (parsedInput.positivePrompt !== undefined) {
      assertVisualPromptHasNoNarrativeMetadata(parsedInput.positivePrompt);
    }
    const projectId = this.requireProject();
    const context = await this.loadContext();
    if (context.characterVisual === null || context.characterVisual === undefined) {
      throw new ProjectAgentToolError(
        'CHARACTER_VISUAL_REQUIRED',
        '当前项目还没有人物图片提示词，请先完成整套人物视觉设计。',
      );
    }
    const response = creativeDocumentReviseCharacterVisualPromptResponseSchema.parse(
      await this.kernel.request(
        createCreativeDocumentReviseCharacterVisualPromptRequest(randomUUID(), {
          assetKind: parsedInput.assetKind,
          changeSummary: parsedInput.instruction,
          characterKey: parsedInput.characterKey,
          editNote: parsedInput.editNote,
          editScope: parsedInput.editScope,
          expectedCurrentVersionId: context.characterVisual.current.versionId,
          idempotencyKey: stableUuid(
            `${projectId}:character-visual-prompt:${parsedInput.changeKey}`,
          ),
          modelId: this.modelSelection.modelId,
          ...(parsedInput.promptSide === 'negative' || parsedInput.promptSide === 'both'
            ? { negativePrompt: parsedInput.negativePrompt }
            : {}),
          ...(parsedInput.promptSide === 'positive' || parsedInput.promptSide === 'both'
            ? { positivePrompt: parsedInput.positivePrompt }
            : {}),
          projectId,
          providerId: this.modelSelection.provider,
          skillName: 'character-visual-development',
          skillVersion: '1',
          view: parsedInput.view,
        }),
      ),
    );
    if (!response.ok) {
      throw new ProjectAgentToolError(response.error.code, response.error.message);
    }
    return {
      contractVersion: 1,
      message: '人物图片提示词已经按指定范围保存为新版本，原始编译稿仍然保留。',
      ...response.result,
    };
  }

  public async restoreVersion(input: z.infer<typeof characterVisualRestoreVersionArgumentsSchema>) {
    const projectId = this.requireProject();
    const context = await this.loadContext();
    if (context.characterVisual === null || context.characterVisual === undefined) {
      throw new ProjectAgentToolError(
        'CHARACTER_VISUAL_REQUIRED',
        '当前项目还没有可恢复的人物视觉版本。',
      );
    }
    const response = creativeDocumentRestoreCharacterVisualVersionResponseSchema.parse(
      await this.kernel.request(
        createCreativeDocumentRestoreCharacterVisualVersionRequest(randomUUID(), {
          changeSummary: input.instruction,
          expectedCurrentVersionId: context.characterVisual.current.versionId,
          idempotencyKey: stableUuid(`${projectId}:character-visual-restore:${input.changeKey}`),
          modelId: this.modelSelection.modelId,
          projectId,
          providerId: this.modelSelection.provider,
          skillName: 'character-visual-development',
          skillVersion: '1',
          sourceVersionNumber: input.sourceVersionNumber,
        }),
      ),
    );
    if (!response.ok) {
      throw new ProjectAgentToolError(response.error.code, response.error.message);
    }
    return {
      contractVersion: 1,
      message: `已将第 ${String(input.sourceVersionNumber)} 版人物视觉内容恢复为新的当前版本，之后的历史版本仍然保留。`,
      ...response.result,
    };
  }

  private requireProject(): string {
    if (this.projectId === null) {
      throw new ProjectAgentToolError('PROJECT_REQUIRED', '请先在左侧选择一个项目。');
    }
    return this.projectId;
  }
}

function stableUuid(seed: string): string {
  const bytes = Buffer.from(createHash('sha256').update(seed).digest('hex').slice(0, 32), 'hex');
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function assertVisualPromptHasNoNarrativeMetadata(prompt: string): void {
  const narrativeMetadataPattern =
    /\b(?:character|name)\s*:|\b(?:similar to (?:his|her|their)|repaired by|given by|left by|inherited from|suitable as|intended for|designed for)\b/iu;
  if (!narrativeMetadataPattern.test(prompt)) return;
  throw new ProjectAgentToolError(
    'VALIDATION_ERROR',
    '正向提示词仍包含人物姓名标签、人物关系、物件来历或用途说明。请删除这些不可见元数据，只保留能直接画出来的英文外观、装造、视角、构图、光线和背景。',
  );
}
