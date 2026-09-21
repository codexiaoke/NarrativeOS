import { z } from 'zod';
import {
  comfyUiImageBindingsSchema,
  imageCropReceiptSchema,
  type ComfyUiWorkflowValues,
} from './comfyui-workflow-inputs';
import type { WorkflowManifest } from './workflow-catalog';

export const characterReferenceSnapshotSchema = z
  .object({
    candidateId: z.uuid(),
    crop: imageCropReceiptSchema.optional(),
    sourceJobId: z.uuid(),
    artifactId: z.uuid(),
    sha256: z.string().regex(/^[a-f0-9]{64}$/u),
    targetId: z.string().min(1),
    visualVersionId: z.uuid(),
    lookId: z.string().min(1),
  })
  .strict();

type CharacterReferenceManifest = Pick<WorkflowManifest, 'inputSlots'> &
  Partial<Pick<WorkflowManifest, 'capability'>>;

/** An original image is valid for img2img without claiming an identity-conditioning capability. */
export function characterReferenceInputSlot(manifest: CharacterReferenceManifest) {
  const references = manifest.inputSlots.filter(
    (slot) => slot.slotId === 'character_reference' && slot.valueType === 'artifact',
  );
  if (references.length > 0) {
    return references.length === 1 &&
      manifest.capability?.controlCapabilities.includes('character_reference')
      ? references[0]
      : undefined;
  }
  const sources = manifest.inputSlots.filter(
    (slot) => slot.slotId === 'source_image' && slot.valueType === 'artifact',
  );
  const hasDenoise = manifest.inputSlots.some(
    (slot) => slot.slotId === 'denoise' && slot.valueType === 'number',
  );
  return sources.length === 1 && hasDenoise ? sources[0] : undefined;
}

export function characterReferenceInputIssue(
  manifest: CharacterReferenceManifest,
  input: ComfyUiWorkflowValues & { readonly targetType?: string; readonly targetId?: string },
): string | null {
  if (input.targetType !== 'character') return null;
  if (input.contextSnapshot?.characterGenerationMode === 'initial_design') return null;
  if (input.contextSnapshot?.characterGenerationMode === 'reference_video') return null;
  const slot = characterReferenceInputSlot(manifest);
  if (slot === undefined)
    return '人物派生图片需要真实人物参考输入：可使用现有模型图生图的原图端口，或人物参考编辑端口；纯文生图、姿势与深度输入不能替代原图。';
  if (slot.slotId === 'source_image') {
    const denoise = input.parametersSnapshot.denoise;
    if (typeof denoise !== 'number' || !Number.isFinite(denoise) || denoise < 0 || denoise >= 1)
      return '人物图生图必须明确记录 0 至小于 1 的重绘强度；建议从 0.30 开始，不能完全丢弃原图约束。';
  }
  const source = characterReferenceSnapshotSchema.safeParse(
    input.contextSnapshot?.characterReference,
  );
  const bindings = comfyUiImageBindingsSchema.safeParse(
    input.contextSnapshot?.workflowInputArtifacts,
  );
  if (!source.success || !bindings.success || source.data.targetId !== input.targetId)
    return '请先选择当前人物的参考图片，不能仅凭文字生成派生资产。';
  if (source.data.lookId !== input.contextSnapshot?.lookId)
    return '人物参考图来源的装造已过期，请按当前人物装造重新选择参考图。';
  if (
    !bindings.data.some(
      (binding) =>
        binding.nodeId === slot.nodeId &&
        binding.inputName === slot.inputName &&
        binding.artifactId === source.data.artifactId &&
        binding.expectedSha256 === source.data.sha256 &&
        JSON.stringify(binding.crop) === JSON.stringify(source.data.crop),
    )
  )
    return '选定的人物参考图没有绑定到人物参考输入端口，禁止提交。';
  return null;
}

/** Plain img2img preserves framing; derived close-up and pose assets need a matching crop. */
export function characterReferenceFramingIssue(
  manifest: CharacterReferenceManifest,
  sourceRole: string,
  targetRole: string,
  hasCrop: boolean,
): string | null {
  if (
    characterReferenceInputSlot(manifest)?.slotId === 'source_image' &&
    sourceRole === '人物三视图合图' &&
    (targetRole === '正面脸部近景' ||
      targetRole === '六宫格表情表' ||
      targetRole === '动作姿态表') &&
    !hasCrop
  )
    return '三视图不能整张作为脸部近景、表情表或动作表的图生图输入。请将 crop_reference_image 返回的完整 crop 记录传入 characterReferenceCrop，并保留原始 characterReferenceCandidateId；若已裁切，重试时也不能漏带该记录。';
  return null;
}
