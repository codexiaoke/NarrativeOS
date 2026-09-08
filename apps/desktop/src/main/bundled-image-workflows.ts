import { randomUUID } from 'node:crypto';
import { mkdtemp, lstat, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  artifactImportResponseSchema,
  createExecutionAnalyzeComfyUiWorkflowRequest,
  executionAnalyzeComfyUiWorkflowResponseSchema,
  createExecutionImportWorkflowCandidateRequest,
  executionImportWorkflowCandidateResponseSchema,
} from '@narrativeos/contracts';
import { createInternalArtifactImportRequest } from '@narrativeos/contracts/internal';
import type { KernelClient } from '@narrativeos/kernel-client';
import { ProjectAgentToolError } from './project-agent-query-service';
import graph0 from '../../../../workflows/comfyui/narrativeos-z-image-text-preview.api.json';
import graph1 from '../../../../workflows/comfyui/z-image-int8-reference-img2img.api.json';
import graph2 from '../../../../workflows/comfyui/z-image-int8-local-edit.api.json';
import graph3 from '../../../../workflows/comfyui/z-image-int8-outpaint.api.json';
import graph4 from '../../../../workflows/comfyui/z-image-int8-upscale-refine.api.json';
import graph5 from '../../../../workflows/comfyui/z-image-int8-multireference-experiment.api.json';
import graph6 from '../../../../workflows/comfyui/z-image-int8-strength-grid.api.json';
import graph7 from '../../../../workflows/comfyui/z-image-int8-pose-control.api.json';
import graph8 from '../../../../workflows/comfyui/z-image-int8-depth-control.api.json';
import graph9 from '../../../../workflows/comfyui/z-image-int8-reference-canny.api.json';
export const bundledImageWorkflows = {
  text: {
    name: '文生图',
    limitations: 'Turbo INT8 预览配置，不能据此认定最终质量。',
    graph: graph0,
  },
  reference: { name: '参考图重绘', limitations: '潜变量重绘，人物身份可能改变。', graph: graph1 },
  'local-edit': {
    name: '局部编辑',
    limitations: '需要同尺寸白改黑留遮罩；边缘质量需检查。',
    graph: graph2,
  },
  outpaint: { name: '扩图', limitations: '实验版，检查接缝和空间连续性。', graph: graph3 },
  upscale: {
    name: '放大与细化',
    limitations: '放大后轻度重绘，纹理和五官可能改变。',
    graph: graph4,
  },
  'multi-reference': {
    name: '多参考实验',
    limitations: 'VAE 路径 A/B 实验，不保证人物身份一致。',
    graph: graph5,
  },
  'strength-grid': {
    name: '重绘强度对照',
    limitations: '固定三种重绘强度的对照图。',
    graph: graph6,
  },
  pose: { name: '姿态控制', limitations: '需要 SDPose 与 Union 模型权重。', graph: graph7 },
  depth: { name: '深度控制', limitations: '需要 MoGe 与 Union 模型权重。', graph: graph8 },
  canny: { name: '边缘控制', limitations: '需要 Union 模型权重。', graph: graph9 },
} as const;
export async function importBundledImageWorkflow(
  kernel: KernelClient,
  projectId: string,
  workflow: keyof typeof bundledImageWorkflows,
) {
  const item = bundledImageWorkflows[workflow];
  const directory = await mkdtemp(path.join(tmpdir(), 'narrativeos-workflow-'));
  try {
    const sourcePath = path.join(directory, `${workflow}.api.json`);
    await writeFile(sourcePath, JSON.stringify(item.graph), { mode: 0o600 });
    const metadata = await lstat(sourcePath);
    const grantId = randomUUID();
    const imported = artifactImportResponseSchema.parse(
      await kernel.request(
        createInternalArtifactImportRequest(randomUUID(), {
          projectId,
          idempotencyKey: randomUUID(),
          fileGrantId: grantId,
          grant: {
            grantId,
            sourcePath,
            displayName: path.basename(sourcePath),
            byteSize: metadata.size,
            modifiedAtMilliseconds: Math.trunc(metadata.mtimeMs),
            expiresAt: new Date(Date.now() + 60_000).toISOString(),
          },
        }),
      ),
    );
    if (!imported.ok) throw new ProjectAgentToolError(imported.error.code, imported.error.message);
    const analysis = executionAnalyzeComfyUiWorkflowResponseSchema.parse(
      await kernel.request(
        createExecutionAnalyzeComfyUiWorkflowRequest(randomUUID(), {
          projectId,
          displayName: item.name,
          mediaKind: 'image',
          workflowArtifact: {
            artifactId: imported.result.artifactId,
            expectedSha256: imported.result.sha256,
          },
        }),
      ),
    );
    if (!analysis.ok) throw new ProjectAgentToolError(analysis.error.code, analysis.error.message);
    if (!analysis.result.suggestedManifest)
      throw new ProjectAgentToolError('VALIDATION_ERROR', '内置工作流无法识别。');
    const manifest = {
      ...analysis.result.suggestedManifest,
      knownLimitations: [...analysis.result.suggestedManifest.knownLimitations, item.limitations],
    };
    const candidate = executionImportWorkflowCandidateResponseSchema.parse(
      await kernel.request(
        createExecutionImportWorkflowCandidateRequest(randomUUID(), {
          projectId,
          manifest,
          idempotencyKey: randomUUID(),
          reason: '从随应用发布的图片工作流库导入；仍需依赖检查、真实试跑和发布。',
        }),
      ),
    );
    if (!candidate.ok)
      throw new ProjectAgentToolError(candidate.error.code, candidate.error.message);
    return { candidate: candidate.result, limitations: item.limitations };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
