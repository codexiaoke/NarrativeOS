import type { WorkflowManifest } from './workflow-catalog';

const parameterBySlot = {
  duration_frames: 'durationFrames',
  frame_rate: 'frameRate',
  height: 'height',
  seed: 'seed',
  width: 'width',
} as const;

export interface ComfyUiWorkflowValues {
  readonly effectivePositivePrompt: string;
  readonly effectiveNegativePrompt: string;
  readonly parametersSnapshot: Readonly<Record<string, unknown>>;
}

export function comfyUiWorkflowInputValue(slotId: string, input: ComfyUiWorkflowValues): unknown {
  if (slotId === 'positive_prompt') return input.effectivePositivePrompt;
  if (slotId === 'negative_prompt') return input.effectiveNegativePrompt;
  const parameter = parameterBySlot[slotId as keyof typeof parameterBySlot];
  return parameter === undefined ? undefined : input.parametersSnapshot[parameter];
}

const inputLabels: Readonly<Record<string, string>> = {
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
      slot.slotId !== 'positive_prompt' &&
      slot.slotId !== 'negative_prompt' &&
      !(slot.slotId in parameterBySlot),
  );
  if (unsupported.length > 0) {
    const labels = [...new Set(unsupported.map((slot) => inputLabels[slot.slotId] ?? slot.slotId))];
    const qualifier = unsupported.every((slot) => slot.required) ? '必需的' : '声明的';
    return `当前执行器尚不支持此工作流${qualifier}输入：${labels.join('、')}。请选择兼容的工作流，不能沿用模板中的旧素材。`;
  }
  if (input !== undefined) {
    const missing = manifest.inputSlots.filter(
      (slot) => slot.required && comfyUiWorkflowInputValue(slot.slotId, input) === undefined,
    );
    if (missing.length > 0)
      return `请补齐工作流必需的参数：${missing.map((slot) => inputLabels[slot.slotId] ?? slot.slotId).join('、')}。`;
  }
  return null;
}
