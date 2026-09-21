import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  artifactImportResponseSchema,
  createExecutionAnalyzeComfyUiWorkflowRequest,
  createExecutionImportWorkflowCandidateRequest,
  executionAnalyzeComfyUiWorkflowResponseSchema,
  executionImportWorkflowCandidateResponseSchema,
  type WorkflowManifest,
} from '@narrativeos/contracts';
import { createInternalArtifactImportRequest } from '@narrativeos/contracts/internal';
import type { KernelClient } from '@narrativeos/kernel-client';

import graph from '../../../../workflows/comfyui/minimax-h3-multireference-video-720p.api.json';
import { ProjectAgentToolError } from './project-agent-query-service';

export const MULTI_REFERENCE_VIDEO_PRESET_NAME = '人物动态测试 · H3 多图参考 720p';
export const MULTI_REFERENCE_VIDEO_WORKFLOW_NAME = '视频 · H3 多图参考 720p';
export const MULTI_REFERENCE_VIDEO_INPUTS = ['5000', '5001', '5002', '5003', '5004'].map(
  (nodeId) => ({ inputName: 'image', nodeId }),
);

export const bundledMultiReferenceVideoWorkflowHash = createHash('sha256')
  .update(JSON.stringify(graph))
  .digest('hex');

function manifestForMultiReferenceVideo(analyzed: WorkflowManifest): WorkflowManifest {
  const imageSlots = analyzed.inputSlots
    .filter((slot) =>
      MULTI_REFERENCE_VIDEO_INPUTS.some(
        (input) => input.nodeId === slot.nodeId && input.inputName === slot.inputName,
      ),
    )
    .toSorted((left, right) => Number(left.nodeId) - Number(right.nodeId));
  if (imageSlots.length !== MULTI_REFERENCE_VIDEO_INPUTS.length)
    throw new ProjectAgentToolError(
      'VALIDATION_ERROR',
      '内置多图视频工作流没有识别出五个真实参考图输入。',
    );
  return {
    ...analyzed,
    capability: {
      ...analyzed.capability,
      maximumReferenceCount: imageSlots.length,
    },
    inputSlots: analyzed.inputSlots.map((slot) => {
      const index = imageSlots.findIndex((candidate) => candidate === slot);
      return index < 0
        ? slot
        : {
            ...slot,
            required: true,
            slotId: `custom.reference_image_${String(index + 1)}` as const,
          };
    }),
    knownLimitations: [
      ...analyzed.knownLimitations,
      'MiniMax H3 五图参考工作流；参考图会参与身份与装造约束，但仍需逐段检查脸部、手部、服装、道具、空间和动作连续性。',
      '当前质量配置为 1280×736、124 帧、8 步 Turbo，并使用真实电影质感 LoRA；生成成功不等于候选可采用。',
    ],
  };
}

export async function importBundledMultiReferenceVideoWorkflow(
  kernel: KernelClient,
  projectId: string,
) {
  const directory = await mkdtemp(path.join(tmpdir(), 'narrativeos-video-workflow-'));
  try {
    const sourcePath = path.join(directory, 'minimax-h3-multireference-video-720p.api.json');
    await writeFile(sourcePath, JSON.stringify(graph), { mode: 0o600 });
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
          displayName: MULTI_REFERENCE_VIDEO_WORKFLOW_NAME,
          mediaKind: 'video',
          workflowArtifact: {
            artifactId: imported.result.artifactId,
            expectedSha256: imported.result.sha256,
          },
        }),
      ),
    );
    if (!analysis.ok) throw new ProjectAgentToolError(analysis.error.code, analysis.error.message);
    if (!analysis.result.suggestedManifest)
      throw new ProjectAgentToolError('VALIDATION_ERROR', '内置多图视频工作流无法识别。');
    const candidate = executionImportWorkflowCandidateResponseSchema.parse(
      await kernel.request(
        createExecutionImportWorkflowCandidateRequest(randomUUID(), {
          projectId,
          manifest: manifestForMultiReferenceVideo(analysis.result.suggestedManifest),
          idempotencyKey: randomUUID(),
          reason: '从随应用发布且已在当前云端 ComfyUI 实测的 H3 多图参考视频工作流导入。',
        }),
      ),
    );
    if (!candidate.ok)
      throw new ProjectAgentToolError(candidate.error.code, candidate.error.message);
    return candidate.result;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
