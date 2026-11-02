import { VideoApiSelectionSchema, type VideoApiCatalogOutput, type VideoApiSelection } from '@narrativeos/contracts/production/video-api';
import { BusinessError, Value } from '@narrativeos/contracts/common';
import type { VideoPlanRecord, VideoPromptRecord } from '@narrativeos/contracts/production';

export const AUTODL_VIDEO_URL = 'https://www.autodl.art/api/v1/ark/v3/contents/generations/tasks';
export function videoApiCatalog(settings: { configured: boolean; enabled: boolean; maxConcurrent: number }): VideoApiCatalogOutput {
  return { providers: [{ provider: 'autodl', name: 'AutoDL 视频 API', ...settings,
    documentationUrl: 'https://www.autodl.art/docs/', supportsCancellation: false, supportsReconciliation: false,
    models: [
      { modelId: 'doubao-seedance-2-0-260128', name: 'Seedance 2.0' },
      { modelId: 'doubao-seedance-2-0-fast-260128', name: 'Seedance 2.0 Fast' },
      { modelId: 'doubao-seedance-2-0-mini-260615', name: 'Seedance 2.0 Mini' },
      { modelId: 'doubao‑seedance‑2‑5‑260628', name: 'Seedance 2.5' },
    ].map(row => ({ ...row, modelId: row.modelId as VideoApiSelection['modelId'],
      inputModes: ['text_to_video', 'reference_images'], resolutions: row.modelId.includes('fast') || row.modelId.includes('mini') ? ['480p', '720p'] : ['480p', '720p', '1080p'],
      ratios: ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9', 'adaptive'], maxImages: row.modelId.replaceAll('‑', '-').includes('2-5') ? 30 : 9,
      imageSlotPattern: 'image:1…image:N', duration: { minimum: 4, maximum: 15, integer: true } })),
  }] };
}
export function validateApiVideoPlan(plan: VideoPlanRecord, prompt: VideoPromptRecord, submitting = false) {
  const invalid = (message: string): never => { throw new BusinessError({ code: 'INVALID_INPUT', message, retryable: false }); };
  if (!Value.Check(VideoApiSelectionSchema, plan.api) || plan.workflowRef || plan.workflowVersion) invalid('外部 API 方案与 ComfyUI 工作流不能混用。');
  if (plan.generationMode === 'latent_continuation' || plan.continuation || plan.shotPrompts?.length || plan.mediaReferences?.length)
    invalid('当前 Seedance 适配支持文本及独立参考图；不支持音视频参考、导演台槽位或潜空间续接。');
  if (submitting && plan.generationMode !== 'independent') invalid('请先明确选择独立生成，再提交 API 任务。');
  if (prompt.global || prompt.negative) invalid('Seedance 使用一个文本输入，请将完整提示保存为正文；不能忽略全局或负向提示。');
  if (!Number.isInteger(plan.generationDuration) || plan.generationDuration! < 4 || plan.generationDuration! > 15)
    invalid('请为 Seedance 方案选择4至15秒的整数片长。');
  const api = plan.api!;
  if (api.resolution === '1080p' && (api.modelId.includes('fast') || api.modelId.includes('mini'))) invalid('Seedance Fast 和 Mini 仅支持480p或720p。');
  const maximum = api.modelId.replaceAll('‑', '-').includes('2-5') ? 30 : 9;
  if (plan.references.length > maximum || plan.references.some((row, index) => row.slotId !== `image:${index + 1}`)) invalid(`参考图按实际顺序使用image:1至image:N，最多${maximum}张；不能重复或用占位图凑数。`);
  if (new Set(plan.references.map(row => row.sha256)).size !== plan.references.length) invalid('同一参考图不能重复输入凑数。');
}
