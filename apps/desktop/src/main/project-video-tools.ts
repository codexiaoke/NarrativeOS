import { randomUUID } from 'node:crypto';

import {
  createExecutionGetWorkflowCatalogRequest,
  createExecutionPublishWorkflowProfileRequest,
  createExecutionReviewWorkflowDependencyRequest,
  createMediaGenerationSavePromptTemplateRequest,
  createMediaGenerationSavePresetRequest,
  executionGetWorkflowCatalogResponseSchema,
  executionPublishWorkflowProfileResponseSchema,
  executionReviewWorkflowDependencyResponseSchema,
  mediaGenerationSavePromptTemplateResponseSchema,
  mediaGenerationSavePresetResponseSchema,
  type ComfyUiImageBinding,
  type WorkflowCatalog,
  type WorkflowImportCandidate,
} from '@narrativeos/contracts';
import type { KernelClient } from '@narrativeos/kernel-client';

import {
  bundledMultiReferenceVideoWorkflowHash,
  importBundledMultiReferenceVideoWorkflow,
  MULTI_REFERENCE_VIDEO_PRESET_NAME,
} from './bundled-video-workflows';
import { ProjectAgentToolError } from './project-agent-query-service';
import type { ComfyUiWorkflowValidator } from './workflow-validation';

const setupTasks = new Map<string, Promise<void>>();
const CLOUD_VIDEO_UNAVAILABLE_MESSAGE =
  '云端视频服务暂时没有响应，已保留工作流配置；连接恢复后可直接继续生成。';

export function findReusableMultiReferenceVideoCandidate(
  catalog: WorkflowCatalog,
): WorkflowImportCandidate | undefined {
  return catalog.candidates
    .filter(
      (candidate) =>
        candidate.status !== 'blocked' &&
        candidate.manifest.apiWorkflowArtifact.expectedSha256 ===
          bundledMultiReferenceVideoWorkflowHash,
    )
    .toSorted((left, right) => right.createdAt.localeCompare(left.createdAt))[0];
}

function latestDependencyDecisions(catalog: WorkflowCatalog, candidateId: string) {
  const decisions = new Map<string, 'approved' | 'rejected'>();
  for (const review of catalog.dependencyReviews
    .filter((item) => item.candidateId === candidateId)
    .toSorted((left, right) => left.createdAt.localeCompare(right.createdAt))) {
    decisions.set(review.dependencyId, review.decision);
  }
  return decisions;
}

function passedValidationExists(catalog: WorkflowCatalog, candidateId: string): boolean {
  return catalog.validationReports.some(
    (report) => report.candidateId === candidateId && report.status === 'passed',
  );
}

function publishedProfileVersionId(
  catalog: WorkflowCatalog,
  candidateId: string,
): string | undefined {
  return catalog.profiles
    .filter((profile) => profile.candidateId === candidateId && profile.status === 'published')
    .toSorted((left, right) => right.publishedAt.localeCompare(left.publishedAt))[0]
    ?.profileVersionId;
}

async function getWorkflowCatalog(kernel: KernelClient, projectId: string) {
  const response = executionGetWorkflowCatalogResponseSchema.parse(
    await kernel.request(
      createExecutionGetWorkflowCatalogRequest(randomUUID(), { limit: 200, projectId }),
    ),
  );
  if (!response.ok) throw new ProjectAgentToolError(response.error.code, response.error.message);
  return response.result;
}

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
    const catalog = await getWorkflowCatalog(kernel, input.projectId);
    const reusableCandidate = findReusableMultiReferenceVideoCandidate(catalog);
    let profileVersionId =
      input.existingProfileVersionId ??
      (reusableCandidate
        ? publishedProfileVersionId(catalog, reusableCandidate.candidateId)
        : undefined);
    if (!profileVersionId) {
      const candidate =
        reusableCandidate ??
        (await importBundledMultiReferenceVideoWorkflow(kernel, input.projectId));
      const dependencyDecisions = reusableCandidate
        ? latestDependencyDecisions(catalog, candidate.candidateId)
        : new Map<string, 'approved' | 'rejected'>();
      for (const dependency of candidate.manifest.dependencies) {
        if (dependencyDecisions.get(dependency.dependencyId) === 'approved') continue;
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
      if (!passedValidationExists(catalog, candidate.candidateId)) {
        let validation: Awaited<ReturnType<ComfyUiWorkflowValidator>>;
        try {
          validation = await validateWorkflow({
            projectId: input.projectId,
            candidateId: candidate.candidateId,
            connectionId: input.connectionId,
            referenceImages: [...input.referenceImages],
          });
        } catch {
          throw new ProjectAgentToolError('SERVICE_UNAVAILABLE', CLOUD_VIDEO_UNAVAILABLE_MESSAGE);
        }
        if (!validation.ok)
          throw new ProjectAgentToolError(validation.error.code, validation.error.message);
        if (validation.result.status !== 'passed')
          throw new ProjectAgentToolError(
            'WORKFLOW_REQUIRED',
            '当前云端视频工作流还不能正常运行，已保留配置，暂未提交正式视频。',
          );
      }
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
