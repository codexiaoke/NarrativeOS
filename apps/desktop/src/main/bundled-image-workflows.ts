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
  type WorkflowManifest,
} from '@narrativeos/contracts';
import { createInternalArtifactImportRequest } from '@narrativeos/contracts/internal';
import type { KernelClient } from '@narrativeos/kernel-client';
import { ProjectAgentToolError } from './project-agent-query-service';
import graph0 from '../../../../workflows/comfyui/narrativeos-z-image-text-preview.api.json';
import characterTextQualityBf16 from '../../../../workflows/comfyui/z-image-character-text-quality-bf16.api.json';
import graph1 from '../../../../workflows/comfyui/z-image-int8-reference-img2img.api.json';
import graph2 from '../../../../workflows/comfyui/z-image-int8-local-edit.api.json';
import graph3 from '../../../../workflows/comfyui/z-image-int8-outpaint.api.json';
import graph4 from '../../../../workflows/comfyui/z-image-int8-upscale-refine.api.json';
import graph5 from '../../../../workflows/comfyui/z-image-int8-multireference-experiment.api.json';
import graph6 from '../../../../workflows/comfyui/z-image-int8-strength-grid.api.json';
import graph7 from '../../../../workflows/comfyui/z-image-int8-pose-control.api.json';
import graph8 from '../../../../workflows/comfyui/z-image-int8-depth-control.api.json';
import graph9 from '../../../../workflows/comfyui/z-image-int8-reference-canny.api.json';
import qwenQuality from '../../../../workflows/comfyui/qwen-image-edit-2511-character-quality-bf16.api.json';
import qwenPreview from '../../../../workflows/comfyui/qwen-image-edit-2511-character-preview-int8.api.json';
import characterImg2img from '../../../../workflows/comfyui/z-image-int8-character-img2img.api.json';
import characterFaceCloseup from '../../../../workflows/comfyui/z-image-int8-character-face-closeup.api.json';
import characterExpressionSheet from '../../../../workflows/comfyui/z-image-int8-character-expression-sheet.api.json';
import characterPoseSheet from '../../../../workflows/comfyui/z-image-int8-character-pose-sheet.api.json';
import characterCostumeSheet from '../../../../workflows/comfyui/z-image-int8-character-costume-sheet.api.json';
import storyboardCharacterFrame from '../../../../workflows/comfyui/z-image-int8-storyboard-character-frame.api.json';
export const bundledImageWorkflows = {
  'character-text-quality-bf16': {
    name: '人物标准三视图 · Z-Image BF16',
    limitations:
      'BF16 基础模型配合 8 步蒸馏 LoRA；已在云端 ComfyUI 实际生成通过。人物身份、三视图一致性、手脚和服装结构仍需由用户查看候选后确认。',
    graph: characterTextQualityBf16,
  },
  text: {
    name: '文生图',
    limitations: 'Turbo INT8 预览配置，不能据此认定最终质量。',
    graph: graph0,
  },
  reference: { name: '参考图重绘', limitations: '潜变量重绘，人物身份可能改变。', graph: graph1 },
  'character-img2img': {
    name: '人物图生图 · 现有 Z-Image',
    limitations:
      '当前人物派生图优先方案，复用已有模型；默认重绘强度 0.30，保留原图构图。三视图裁近景需另有明确裁切步骤，不能只靠提示词。发型、服装、表情仍需逐张检查。',
    graph: characterImg2img,
  },
  'character-face-closeup': {
    name: '人物脸部近景 · Z-Image',
    limitations:
      '从已采用的人物三视图确定性裁取正面头肩参考，再生成单张脸部近景。五官、年龄、发型和领口装造仍需逐张检查，不能自动代替用户采用。',
    graph: characterFaceCloseup,
  },
  'character-expression-sheet': {
    name: '人物表情表 · Z-Image 六分支',
    limitations:
      '从已采用的人物三视图确定性裁取正面头肩参考，同一参考进入六个独立表情分支并拼成 3×2。表情强度、五官和装造一致性仍需逐张检查，不能自动代替用户采用。',
    graph: characterExpressionSheet,
  },
  'character-pose-sheet': {
    name: '人物动作姿态表 · Z-Image 四分支',
    limitations:
      '从已采用的人物三视图确定性裁取正面全身参考，四个独立分支生成站立、行走、警觉和情绪动作并拼成 2×2。动作幅度、肢体完整性和装造一致性仍需逐格检查。',
    graph: characterPoseSheet,
  },
  'character-costume-sheet': {
    name: '人物服装拆解 · Z-Image 四分支',
    limitations:
      '以已采用的整张人物三视图为服装结构依据，分别生成正面、背面、上身结构和下身配件细节并拼成 2×2。隐藏结构由模型推断，必须逐格检查后才能采用。',
    graph: characterCostumeSheet,
  },
  'storyboard-character-frame': {
    name: '分镜首尾帧 · 人物参考',
    limitations:
      '先扩展人物正面全身参考形成完整 9:16 场景，再按本帧状态统一重绘。现有 Z-Image 图生图仍可能改变五官和装造，首尾帧必须逐张确认。',
    graph: storyboardCharacterFrame,
  },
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
  'character-reference-quality': {
    name: '人物参考编辑 · Qwen 2511 BF16',
    limitations:
      'BF16 主模型和完整 Qwen VL 编码器，40步、无加速 LoRA。需安装大模型；运行兼容性与人物一致性尚未实测。',
    characterReferenceNodeId: '4',
    graph: qwenQuality,
  },
  'character-reference-preview': {
    name: '人物参考编辑 · Qwen 2511 INT8 预览',
    limitations:
      'INT8 主模型、FP8 编码器，40步、无加速 LoRA。仅为低内存预览候选配置；Intel XPU 兼容性及人物一致性尚未实测，不能作为最终质量结论。',
    characterReferenceNodeId: '4',
    graph: qwenPreview,
  },
} as const;

export function bundledImageWorkflowManifest(
  workflow: keyof typeof bundledImageWorkflows,
  analyzed: WorkflowManifest,
): WorkflowManifest {
  const item = bundledImageWorkflows[workflow];
  const analyzedWithLimitations = {
    ...analyzed,
    knownLimitations: [...analyzed.knownLimitations, item.limitations],
  };
  const manifest =
    workflow === 'character-costume-sheet' || workflow === 'storyboard-character-frame'
      ? {
          ...analyzedWithLimitations,
          inputSlots: analyzedWithLimitations.inputSlots.filter(
            (slot) =>
              slot.slotId !== 'width' &&
              slot.slotId !== 'height' &&
              (workflow !== 'storyboard-character-frame' ||
                slot.slotId !== 'denoise' ||
                slot.nodeId === '15'),
          ),
        }
      : analyzedWithLimitations;
  if (!('characterReferenceNodeId' in item)) return manifest;
  const slot = manifest.inputSlots.find(
    (entry) =>
      entry.nodeId === item.characterReferenceNodeId &&
      entry.inputName === 'image' &&
      entry.valueType === 'artifact',
  );
  if (slot === undefined)
    throw new ProjectAgentToolError('VALIDATION_ERROR', '人物参考工作流缺少真实图片输入端口。');
  return {
    ...manifest,
    inputSlots: manifest.inputSlots.map((entry) =>
      entry === slot ? { ...entry, slotId: 'character_reference', required: true } : entry,
    ),
    capability: {
      ...manifest.capability,
      maximumReferenceCount: 1,
      controlCapabilities: ['character_reference'],
    },
  };
}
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
    const manifest = bundledImageWorkflowManifest(workflow, analysis.result.suggestedManifest);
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
