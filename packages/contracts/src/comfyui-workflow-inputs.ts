import { z } from 'zod';
import type { WorkflowManifest } from './workflow-catalog';

const parameterBySlot = {
  denoise: 'denoise',
  steps: 'steps',
  cfg: 'cfg',
  duration_frames: 'durationFrames',
  frame_rate: 'frameRate',
  height: 'height',
  seed: 'seed',
  width: 'width',
} as const;

/** Pixel coordinates on the decoded source image, never an inferred camera change. */
export const imageCropRegionSchema = z
  .object({
    x: z.number().int().min(0).max(32768),
    y: z.number().int().min(0).max(32768),
    width: z.number().int().min(1).max(32768),
    height: z.number().int().min(1).max(32768),
    sourceWidth: z.number().int().min(1).max(32768),
    sourceHeight: z.number().int().min(1).max(32768),
    purpose: z.enum(['face', 'upper_body', 'full_body', 'detail']),
  })
  .strict()
  .refine(
    (r) => r.x + r.width <= r.sourceWidth && r.y + r.height <= r.sourceHeight,
    'Crop must be fully inside the source image.',
  );
export const imageCropReceiptSchema = imageCropRegionSchema.safeExtend({
  artifactId: z.uuid(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/u),
});
export type ImageCropReceipt = z.infer<typeof imageCropReceiptSchema>;

export const comfyUiImageBindingSchema = z
  .object({
    nodeId: z.string().regex(/^[A-Za-z0-9_.:-]{1,120}$/u),
    inputName: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,119}$/u),
    artifactId: z.uuid(),
    expectedSha256: z.string().regex(/^[a-f0-9]{64}$/u),
    crop: imageCropReceiptSchema.optional(),
  })
  .strict();
export const comfyUiImageBindingsSchema = z
  .array(comfyUiImageBindingSchema)
  .max(32)
  .refine(
    (items) =>
      new Set(items.map((item) => `${item.nodeId}:${item.inputName}`)).size === items.length,
    'Each image input must be bound exactly once.',
  );
export type ComfyUiImageBinding = z.infer<typeof comfyUiImageBindingSchema>;
export function comfyUiImageBindings(input: ComfyUiWorkflowValues): ComfyUiImageBinding[] {
  return comfyUiImageBindingsSchema.parse(input.contextSnapshot?.workflowInputArtifacts ?? []);
}
export function isComfyUiImageSlot(slot: WorkflowManifest['inputSlots'][number]): boolean {
  return (
    slot.valueType === 'artifact' &&
    [
      'source_image',
      'mask',
      'character_reference',
      'location_reference',
      'object_reference',
      'pose',
      'depth',
      'layout',
      'start_frame',
      'end_frame',
    ].includes(slot.slotId)
  );
}

export interface ComfyUiWorkflowValues {
  readonly effectivePositivePrompt: string;
  readonly effectiveNegativePrompt: string;
  readonly contextSnapshot?: Readonly<Record<string, unknown>>;
  readonly parametersSnapshot: Readonly<Record<string, unknown>>;
}

export function comfyUiWorkflowInputValue(slotId: string, input: ComfyUiWorkflowValues): unknown {
  if (slotId === 'positive_prompt') return input.effectivePositivePrompt;
  if (slotId === 'negative_prompt') return input.effectiveNegativePrompt;
  const parameter = parameterBySlot[slotId as keyof typeof parameterBySlot];
  return parameter === undefined ? undefined : input.parametersSnapshot[parameter];
}

const inputLabels: Readonly<Record<string, string>> = {
  source_image: '原始图片',
  mask: '修改遮罩',
  denoise: '重绘强度',
  steps: '采样步数',
  cfg: '提示强度',
  audio: '音频',
  camera_path: '相机路径',
  character_reference: '人物参考图',
  depth: '深度图',
  end_frame: '结束帧',
  layout: '布局图',
  location_reference: '场景参考图',
  object_reference: '道具参考图',
  pose: '姿势图',
  start_frame: '起始帧',
  duration_frames: '时长帧数',
  frame_rate: '帧率',
  height: '高度',
  width: '宽度',
  seed: '随机种子',
  positive_prompt: '正向提示词',
  negative_prompt: '负向提示词',
};

/** A declaration alone does not establish a physical input binding in the API graph. */
export function workflowControlHasInput(
  manifest: Pick<WorkflowManifest, 'inputSlots'>,
  control: WorkflowManifest['capability']['controlCapabilities'][number],
): boolean {
  return manifest.inputSlots.some(
    (slot) =>
      slot.slotId === control &&
      (slot.valueType === 'artifact' ||
        slot.valueType === 'artifact_list' ||
        (control === 'camera_path' && slot.valueType === 'text')),
  );
}

/** Shares the current executor's input limits with submission validation and the UI. */
export function comfyUiWorkflowInputIssue(
  manifest: Pick<WorkflowManifest, 'inputSlots'>,
  input?: ComfyUiWorkflowValues,
): string | null {
  const unsupported = manifest.inputSlots.filter(
    (slot) =>
      !isComfyUiImageSlot(slot) &&
      slot.slotId !== 'positive_prompt' &&
      slot.slotId !== 'negative_prompt' &&
      !(slot.slotId in parameterBySlot),
  );
  if (unsupported.length > 0) {
    const labels = [...new Set(unsupported.map((slot) => inputLabels[slot.slotId] ?? slot.slotId))];
    const qualifier = unsupported.every((slot) => slot.required) ? '必需的' : '声明的';
    return `当前执行器尚不支持此工作流${qualifier}输入：${labels.join('、')}。请选择兼容的工作流，不能沿用模板中的旧素材。`;
  }
  const images = manifest.inputSlots.filter(isComfyUiImageSlot);
  const parsed = comfyUiImageBindingsSchema.safeParse(
    input?.contextSnapshot?.workflowInputArtifacts ?? [],
  );
  if (!parsed.success) return '参考图绑定格式不正确，必须指定素材版本和准确输入端口。';
  if (
    parsed.data.some(
      (binding) =>
        !images.some(
          (slot) => slot.nodeId === binding.nodeId && slot.inputName === binding.inputName,
        ),
    )
  )
    return '参考图绑定包含工作流未声明的输入端口。';
  if (
    images.some(
      (slot) =>
        !parsed.data.some(
          (binding) => slot.nodeId === binding.nodeId && slot.inputName === binding.inputName,
        ),
    )
  )
    return '请绑定全部图片与遮罩输入，不能沿用模板中的旧素材。';
  if (input !== undefined) {
    const missing = manifest.inputSlots.filter(
      (slot) =>
        !isComfyUiImageSlot(slot) &&
        slot.required &&
        comfyUiWorkflowInputValue(slot.slotId, input) === undefined,
    );
    if (missing.length > 0)
      return `请补齐工作流必需的参数：${missing.map((slot) => inputLabels[slot.slotId] ?? slot.slotId).join('、')}。`;
  }
  return null;
}
