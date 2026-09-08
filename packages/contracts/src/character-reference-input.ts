import { z } from 'zod';
import { comfyUiImageBindingsSchema, type ComfyUiWorkflowValues } from './comfyui-workflow-inputs';
import type { WorkflowManifest } from './workflow-catalog';

export const characterReferenceSnapshotSchema = z
  .object({
    candidateId: z.uuid(),
    sourceJobId: z.uuid(),
    artifactId: z.uuid(),
    sha256: z.string().regex(/^[a-f0-9]{64}$/u),
    targetId: z.string().min(1),
    visualVersionId: z.uuid(),
    lookId: z.string().min(1),
  })
  .strict();

export function characterReferenceInputIssue(
  manifest: Pick<WorkflowManifest, 'inputSlots'> & Partial<Pick<WorkflowManifest, 'capability'>>,
  input: ComfyUiWorkflowValues & { readonly targetType?: string; readonly targetId?: string },
): string | null {
  if (input.targetType !== 'character') return null;
  if (input.contextSnapshot?.characterGenerationMode === 'initial_design') return null;
  const slots = manifest.inputSlots.filter(
    (slot) => slot.slotId === 'character_reference' && slot.valueType === 'artifact',
  );
  if (
    !manifest.capability?.controlCapabilities.includes('character_reference') ||
    slots.length !== 1
  )
    return '人物派生图片必须使用带有真实人物参考图输入的工作流；纯文生图、姿势控制或普通原图重绘不能替代人物参考条件。';
  const source = characterReferenceSnapshotSchema.safeParse(
    input.contextSnapshot?.characterReference,
  );
  const bindings = comfyUiImageBindingsSchema.safeParse(
    input.contextSnapshot?.workflowInputArtifacts,
  );
  if (!source.success || !bindings.success || source.data.targetId !== input.targetId)
    return '请先选择当前人物的参考图片，不能仅凭文字生成派生资产。';
  if (
    source.data.lookId !== input.contextSnapshot?.lookId ||
    source.data.visualVersionId !== input.contextSnapshot?.visualVersionId
  )
    return '人物参考图来源已过期，请按当前视觉版本重新选择参考图。';
  const slot = slots[0]!;
  if (
    !bindings.data.some(
      (binding) =>
        binding.nodeId === slot.nodeId &&
        binding.inputName === slot.inputName &&
        binding.artifactId === source.data.artifactId &&
        binding.expectedSha256 === source.data.sha256,
    )
  )
    return '选定的人物参考图没有绑定到人物参考输入端口，禁止提交。';
  return null;
}
