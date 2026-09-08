import { comfyUiImageBindingsSchema } from '@narrativeos/contracts';
import { createHash, randomUUID } from 'node:crypto';

import {
  createExecutionGetWorkflowCatalogRequest,
  createMediaGenerationAdoptCandidateRequest,
  createMediaGenerationCancelJobRequest,
  createMediaGenerationCreateJobRequest,
  createMediaGenerationGetWorkspaceRequest,
  createMediaGenerationRetryJobRequest,
  executionGetWorkflowCatalogResponseSchema,
  mediaGenerationAdoptCandidateResponseSchema,
  mediaGenerationCancelJobResponseSchema,
  mediaGenerationCreateJobResponseSchema,
  mediaGenerationGetWorkspaceResponseSchema,
  mediaGenerationRetryJobResponseSchema,
  mediaGenerationTargetTypeSchema,
  type WorkflowCatalog,
} from '@narrativeos/contracts';
import type { KernelClient } from '@narrativeos/kernel-client';
import { z } from 'zod';

import type { MediaGenerationJobExecutor } from './media-generation-executor';
import { ProjectAgentToolError } from './project-agent-query-service';

const jsonObjectSchema = z.record(z.string(), z.json());
const stableIdSchema = z.uuid();

export const mediaGenerationGetWorkspaceArgumentsSchema = z
  .object({
    jobId: stableIdSchema.optional(),
    waitSeconds: z.number().int().min(0).max(45).default(0),
  })
  .strict();

export const mediaGenerationCreateJobArgumentsSchema = z
  .object({
    context: jsonObjectSchema.default({}),
    referenceImages: comfyUiImageBindingsSchema.optional(),
    negativePrompt: z.string().trim().max(100_000).default(''),
    parameters: jsonObjectSchema.default({}),
    positivePrompt: z.string().trim().min(1).max(100_000),
    presetVersionId: stableIdSchema,
    requestKey: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .regex(/^[a-z][a-z0-9._-]*$/u),
    role: z.string().trim().min(1).max(120),
    targetId: z.string().trim().min(1).max(240),
    targetType: mediaGenerationTargetTypeSchema,
  })
  .strict();

export const mediaGenerationJobActionArgumentsSchema = z.object({ jobId: stableIdSchema }).strict();

export const mediaGenerationAdoptCandidateArgumentsSchema = z
  .object({
    assetId: stableIdSchema.nullable().default(null),
    assetName: z.string().trim().min(1).max(255),
    candidateId: stableIdSchema,
    isPrimary: z.boolean().default(true),
  })
  .strict();

export class ProjectMediaGenerationToolService {
  public constructor(
    private readonly kernel: KernelClient,
    private readonly projectId: string | null,
    private readonly executor: MediaGenerationJobExecutor | undefined,
  ) {}

  public async getWorkspace(input: z.infer<typeof mediaGenerationGetWorkspaceArgumentsSchema>) {
    const [workspace, catalog] = await Promise.all([
      this.loadWorkspaceForQuery(input.jobId, input.waitSeconds),
      this.loadWorkflowCatalog(),
    ]);
    const jobs =
      input.jobId === undefined
        ? workspace.jobs.slice(0, 20)
        : workspace.jobs.filter((job) => job.id === input.jobId);
    if (input.jobId !== undefined && jobs.length === 0) {
      throw new ProjectAgentToolError('NOT_FOUND', '生成任务不存在。');
    }
    return {
      assets: workspace.assets.slice(0, 50),
      bindings: workspace.bindings.slice(0, 100),
      connections: workspace.connections,
      contractVersion: 1,
      jobs,
      jobsMayBeTruncated: input.jobId === undefined && workspace.jobs.length > jobs.length,
      presets: workspace.presets.map((preset) => ({
        ...preset,
        promptCapabilities: promptCapabilitiesForPreset(
          catalog,
          preset.current.workflowProfileVersionId,
        ),
      })),
      promptTemplates: workspace.promptTemplates,
    };
  }

  public async createJob(input: z.infer<typeof mediaGenerationCreateJobArgumentsSchema>) {
    const projectId = this.requireProject();
    if (this.executor === undefined) {
      throw new ProjectAgentToolError('SERVICE_UNAVAILABLE', '桌面生成执行器尚未就绪。');
    }
    const [workspace, catalog] = await Promise.all([
      this.loadWorkspace(),
      this.loadWorkflowCatalog(),
    ]);
    const preset = workspace.presets.find(
      (candidate) => candidate.current.versionId === input.presetVersionId,
    );
    if (preset === undefined) {
      throw new ProjectAgentToolError('NOT_FOUND', '生成预设不存在。');
    }
    const capabilities = promptCapabilitiesForPreset(
      catalog,
      preset.current.workflowProfileVersionId,
    );
    if (!capabilities.availableInputSlots.includes('positive_prompt')) {
      throw new ProjectAgentToolError(
        'CONFLICT',
        '当前工作流没有正向提示词输入，不能执行文本生成。',
      );
    }
    if (
      input.negativePrompt.length > 0 &&
      !capabilities.availableInputSlots.includes('negative_prompt')
    ) {
      throw new ProjectAgentToolError(
        'CONFLICT',
        '当前工作流不支持负面提示词，请清空负面提示词后再提交。',
      );
    }
    assertEnglishExecutionPrompt(input.positivePrompt, '正向提示词');
    assertEnglishExecutionPrompt(input.negativePrompt, '负面提示词');
    const response = mediaGenerationCreateJobResponseSchema.parse(
      await this.kernel.request(
        createMediaGenerationCreateJobRequest(randomUUID(), {
          contextSnapshot:
            input.referenceImages === undefined
              ? input.context
              : { ...input.context, workflowInputArtifacts: input.referenceImages },
          effectiveNegativePrompt: input.negativePrompt,
          effectivePositivePrompt: input.positivePrompt,
          idempotencyKey: stableUuid(`${projectId}:media-generation:${input.requestKey}`),
          parametersSnapshot: input.parameters,
          presetVersionId: input.presetVersionId,
          projectId,
          role: input.role,
          targetId: input.targetId,
          targetType: input.targetType,
        }),
      ),
    );
    if (!response.ok) throw new ProjectAgentToolError(response.error.code, response.error.message);
    this.executor.execute(response.result.id, projectId);
    return {
      contractVersion: 1,
      job: response.result,
      message: '生成任务已提交到 ComfyUI，可按任务编号查询真实进度和候选结果。',
    };
  }

  public async cancelJob(input: z.infer<typeof mediaGenerationJobActionArgumentsSchema>) {
    const projectId = this.requireProject();
    const response = mediaGenerationCancelJobResponseSchema.parse(
      await this.kernel.request(
        createMediaGenerationCancelJobRequest(randomUUID(), { jobId: input.jobId, projectId }),
      ),
    );
    if (!response.ok) throw new ProjectAgentToolError(response.error.code, response.error.message);
    await this.executor?.cancel(input.jobId);
    return {
      contractVersion: 1,
      job: response.result,
      message: '已经请求取消生成任务。',
    };
  }

  public async retryJob(input: z.infer<typeof mediaGenerationJobActionArgumentsSchema>) {
    const projectId = this.requireProject();
    if (this.executor === undefined) {
      throw new ProjectAgentToolError('SERVICE_UNAVAILABLE', '桌面生成执行器尚未就绪。');
    }
    const response = mediaGenerationRetryJobResponseSchema.parse(
      await this.kernel.request(
        createMediaGenerationRetryJobRequest(randomUUID(), { projectId, jobId: input.jobId }),
      ),
    );
    if (!response.ok) throw new ProjectAgentToolError(response.error.code, response.error.message);
    const job = response.result;
    this.executor.execute(job.id, projectId);
    return {
      contractVersion: 1,
      job,
      message: '已通过重试检查并请求执行，新尝试会保留在原任务下。',
    };
  }

  public async adoptCandidate(input: z.infer<typeof mediaGenerationAdoptCandidateArgumentsSchema>) {
    const projectId = this.requireProject();
    const workspace = await this.loadWorkspace();
    const job = workspace.jobs.find((candidate) =>
      candidate.candidates.some((item) => item.id === input.candidateId),
    );
    if (job === undefined) throw new ProjectAgentToolError('NOT_FOUND', '生成候选不存在。');
    const response = mediaGenerationAdoptCandidateResponseSchema.parse(
      await this.kernel.request(
        createMediaGenerationAdoptCandidateRequest(randomUUID(), {
          assetId: input.assetId,
          assetName: input.assetName,
          candidateId: input.candidateId,
          isPrimary: input.isPrimary,
          projectId,
          role: job.role,
          targetId: job.targetId,
          targetType: job.targetType,
        }),
      ),
    );
    if (!response.ok) throw new ProjectAgentToolError(response.error.code, response.error.message);
    return {
      ...response.result,
      contractVersion: 1,
      message: '候选结果已采纳为正式素材，并绑定到原创作对象。',
    };
  }

  private async loadWorkspace() {
    const projectId = this.requireProject();
    const response = mediaGenerationGetWorkspaceResponseSchema.parse(
      await this.kernel.request(createMediaGenerationGetWorkspaceRequest(randomUUID(), projectId)),
    );
    if (!response.ok) throw new ProjectAgentToolError(response.error.code, response.error.message);
    return response.result;
  }

  private async loadWorkspaceForQuery(jobId: string | undefined, waitSeconds: number) {
    let workspace = await this.loadWorkspace();
    if (jobId === undefined || waitSeconds === 0) return workspace;
    const deadline = Date.now() + waitSeconds * 1_000;
    while (Date.now() < deadline) {
      const job = workspace.jobs.find((candidate) => candidate.id === jobId);
      if (job === undefined || isTerminalJobStatus(job.status)) return workspace;
      await wait(Math.min(1_000, Math.max(0, deadline - Date.now())));
      workspace = await this.loadWorkspace();
    }
    return workspace;
  }

  private async loadWorkflowCatalog() {
    const projectId = this.requireProject();
    const response = executionGetWorkflowCatalogResponseSchema.parse(
      await this.kernel.request(
        createExecutionGetWorkflowCatalogRequest(randomUUID(), { limit: 200, projectId }),
      ),
    );
    if (!response.ok) throw new ProjectAgentToolError(response.error.code, response.error.message);
    return response.result;
  }

  private requireProject(): string {
    if (this.projectId === null) {
      throw new ProjectAgentToolError('PROJECT_REQUIRED', '请先打开一个项目再使用生成能力。');
    }
    return this.projectId;
  }
}

function promptCapabilitiesForPreset(
  catalog: WorkflowCatalog,
  workflowProfileVersionId: string | null,
) {
  const profile = catalog.profiles.find(
    (candidate) =>
      candidate.profileVersionId === workflowProfileVersionId && candidate.status === 'published',
  );
  const availableInputSlots = profile?.manifest.inputSlots.map((slot) => slot.slotId) ?? [];
  return {
    availableInputSlots,
    inputSlots: profile?.manifest.inputSlots ?? [],
    knownLimitations: profile?.manifest.knownLimitations ?? [],
    modelDependencies:
      profile?.manifest.dependencies
        .filter((dependency) => dependency.kind === 'model')
        .map((dependency) => dependency.packageName) ?? [],
    workflowName: profile?.manifest.displayName ?? null,
  };
}

function assertEnglishExecutionPrompt(value: string, label: string): void {
  if (value.length === 0) return;
  const withoutQuotedText = value.replace(/(["'])(?:\\.|(?!\1).)*\1/gu, '');
  if (/\p{Script=Han}/u.test(withoutQuotedText)) {
    throw new ProjectAgentToolError(
      'VALIDATION_ERROR',
      `${label}必须使用英文；只有需要画面准确呈现的中文文字可以放在英文引号内。`,
    );
  }
}

function isTerminalJobStatus(status: string): boolean {
  return ['completed', 'failed', 'canceled', 'reconnect_required', 'unknown'].includes(status);
}

async function wait(milliseconds: number): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, milliseconds));
}

function stableUuid(seed: string): string {
  const hexadecimal = createHash('sha256').update(seed).digest('hex').slice(0, 32).split('');
  hexadecimal[12] = '4';
  hexadecimal[16] = ((Number.parseInt(hexadecimal[16] ?? '0', 16) & 0x3) | 0x8).toString(16);
  return `${hexadecimal.slice(0, 8).join('')}-${hexadecimal.slice(8, 12).join('')}-${hexadecimal.slice(12, 16).join('')}-${hexadecimal.slice(16, 20).join('')}-${hexadecimal.slice(20).join('')}`;
}
