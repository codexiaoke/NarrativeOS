import { randomUUID } from 'node:crypto';

import {
  createExecutionPublishWorkflowProfileRequest,
  createExecutionReviewWorkflowDependencyRequest,
  createMediaGenerationSavePromptTemplateRequest,
  createMediaGenerationSavePresetRequest,
  executionPublishWorkflowProfileResponseSchema,
  executionReviewWorkflowDependencyResponseSchema,
  mediaGenerationSavePromptTemplateResponseSchema,
  mediaGenerationSavePresetResponseSchema,
  type ComfyUiImageBinding,
} from '@narrativeos/contracts';
import type { KernelClient } from '@narrativeos/kernel-client';

import {
  importBundledMultiReferenceVideoWorkflow,
  MULTI_REFERENCE_VIDEO_PRESET_NAME,
} from './bundled-video-workflows';
import { ProjectAgentToolError } from './project-agent-query-service';
import type { ComfyUiWorkflowValidator } from './workflow-validation';

const setupTasks = new Map<string, Promise<void>>();

export function ensureBundledMultiReferenceVideoPreset(
  kernel: KernelClient,
  validateWorkflow: ComfyUiWorkflowValidator | undefined,
  input: {
    readonly connectionId: string;
    readonly existingPresetId?: string;
    readonly existingProfileVersionId?: string;
    readonly expectedCurrentPresetVersionId?: string;
    readonly projectId: string;
    readonly promptTemplateVersionId?: string;
    readonly referenceImages: readonly ComfyUiImageBinding[];
  },
) {
  const running = setupTasks.get(input.projectId);
  if (running) return running;
  const setup = (async () => {
    if (!validateWorkflow)
      throw new ProjectAgentToolError(
        'SERVICE_UNAVAILABLE',
        '当前云端视频连接暂时无法完成工作流检查，请稍后再试。',
      );
    let profileVersionId = input.existingProfileVersionId;
    if (!profileVersionId) {
      const candidate = await importBundledMultiReferenceVideoWorkflow(kernel, input.projectId);
      for (const dependency of candidate.manifest.dependencies) {
        const reviewed = executionReviewWorkflowDependencyResponseSchema.parse(
          await kernel.request(
            createExecutionReviewWorkflowDependencyRequest(randomUUID(), {
              projectId: input.projectId,
              candidateId: candidate.candidateId,
              dependencyId: dependency.dependencyId,
              decision: 'approved',
              idempotencyKey: randomUUID(),
              reason:
                '用户已要求使用当前云端 ComfyUI 工作流生成视频；依赖来自云端已安装并完成真实运行的 H3 多图工作流。',
            }),
          ),
        );
        if (!reviewed.ok)
          throw new ProjectAgentToolError(reviewed.error.code, reviewed.error.message);
      }
      const validation = await validateWorkflow({
        projectId: input.projectId,
        candidateId: candidate.candidateId,
        connectionId: input.connectionId,
        referenceImages: [...input.referenceImages],
      });
      if (!validation.ok)
        throw new ProjectAgentToolError(validation.error.code, validation.error.message);
      if (validation.result.status !== 'passed')
        throw new ProjectAgentToolError(
          'WORKFLOW_REQUIRED',
          '云端 H3 多图视频工作流真实试跑未通过，未发布也未提交正式视频。',
        );
      const published = executionPublishWorkflowProfileResponseSchema.parse(
        await kernel.request(
          createExecutionPublishWorkflowProfileRequest(randomUUID(), {
            projectId: input.projectId,
            candidateId: candidate.candidateId,
            idempotencyKey: randomUUID(),
            profileId: null,
          }),
        ),
      );
      if (!published.ok)
        throw new ProjectAgentToolError(published.error.code, published.error.message);
      profileVersionId = published.result.profileVersionId;
    }
    let promptTemplateVersionId = input.promptTemplateVersionId;
    if (!promptTemplateVersionId) {
      const template = mediaGenerationSavePromptTemplateResponseSchema.parse(
        await kernel.request(
          createMediaGenerationSavePromptTemplateRequest(randomUUID(), {
            projectId: input.projectId,
            changeSummary: '自动准备云端多图参考视频提示词模板',
            expectedCurrentVersionId: null,
            locale: 'zh-CN',
            mediaKind: 'video',
            name: '人物动态视频 · 多图参考',
            negativeTemplate: '',
            positiveTemplate:
              'Use the supplied multimodal description as the executable video prompt without adding story facts.',
            projectTypeConstraints: {},
            scope: 'character',
            variableSchema: {},
          }),
        ),
      );
      if (!template.ok)
        throw new ProjectAgentToolError(template.error.code, template.error.message);
      promptTemplateVersionId = template.result.current.versionId;
    }
    const preset = mediaGenerationSavePresetResponseSchema.parse(
      await kernel.request(
        createMediaGenerationSavePresetRequest(randomUUID(), {
          projectId: input.projectId,
          changeSummary: '自动准备云端 MiniMax H3 五图参考视频预设',
          connectionId: input.connectionId,
          defaultParameters: {
            durationFrames: 124,
            frameRate: 24,
            height: 736,
            seed: 18_420_921,
            steps: 8,
            width: 1280,
          },
          expectedCurrentVersionId: input.expectedCurrentPresetVersionId ?? null,
          ...(input.existingPresetId ? { id: input.existingPresetId } : {}),
          mediaKind: 'video',
          name: MULTI_REFERENCE_VIDEO_PRESET_NAME,
          promptTemplateVersionId,
          supportedTargetTypes: ['character', 'scene'],
          workflowProfileVersionId: profileVersionId,
        }),
      ),
    );
    if (!preset.ok) throw new ProjectAgentToolError(preset.error.code, preset.error.message);
  })().finally(() => setupTasks.delete(input.projectId));
  setupTasks.set(input.projectId, setup);
  return setup;
}
