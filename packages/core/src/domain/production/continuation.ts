import type { ContinuationSelection, H3LatentMetadata, VideoPlanRecord, WorkflowRecord } from '@narrativeos/contracts/production';

export function continuationWindowErrors(selection: ContinuationSelection, samplingSeconds: number, workflow: WorkflowRecord): string[] {
  const errors: string[] = [];
  if (!workflow.latentSlots?.some(slot => slot.slotId === selection.slotId) || !workflow.continuationControls)
    errors.push('这份工作流没有声明所选潜变量续接输入；请先导入用户提供的续接 API 图。');
  if (selection.contextSeconds > selection.sourceEndSeconds) errors.push('续接上下文不能超过选定源结束点。');
  if (selection.newContentStartSeconds < selection.contextSeconds - 0.000001)
    errors.push('净新增区间不能包含隐藏的续接上下文。');
  if (selection.newContentStartSeconds + selection.newContentDurationSeconds > samplingSeconds + 0.000001)
    errors.push('上下文与净新增区间必须位于当前采样窗口内，单次窗口最长十五秒。');
  const strategy = workflow.continuationControls?.strategy;
  if (strategy === 'guide_redraw') {
    if (!workflow.continuationControls?.redrawPort || selection.redrawStrength === undefined || selection.redrawStrength <= 0)
      errors.push('引导加重绘须有明确映射和大于零的重绘强度。');
  } else if (selection.redrawStrength !== undefined) errors.push('当前策略没有软重绘参数，不能向未声明输入传值。');
  for (const seconds of [selection.sourceEndSeconds, selection.contextSeconds, selection.newContentStartSeconds, selection.newContentDurationSeconds])
    if (Math.abs(seconds * 24 - Math.round(seconds * 24)) > 0.00001) {
      errors.push('H3续接边界须落在24帧每秒的完整视频帧上，不能静默取整。'); break;
    }
  const controls = workflow.continuationControls;
  if (controls && [controls.sourceEndPort, controls.contextPort].some(port => workflow.graph[port.nodeId]?.class_type === 'NarrativeOSH3Continuation')) {
    for (const seconds of [selection.sourceEndSeconds, selection.contextSeconds]) {
      const frames = seconds * 24;
      if (Math.abs(frames - Math.round(frames)) > 0.00001 || Math.round(frames) < 5 || (Math.round(frames) - 5) % 17 !== 0) {
        errors.push('这份原生H3续接节点的结束点与上下文须精确位于17k+5帧边界；不会自动挪动用户所选切点。'); break;
      }
    }
  }
  return errors;
}

export function continuationMetadataErrors(plan: VideoPlanRecord, metadata: H3LatentMetadata): string[] {
  const selection = plan.continuation;
  if (!selection) return [];
  const errors: string[] = [];
  if (metadata.sha256 !== selection.sha256 || metadata.sizeBytes !== selection.sourceArtifactSizeBytes)
    errors.push('潜变量归档的实际哈希或大小与绑定来源不一致。');
  if (selection.sourceEndSeconds > metadata.video.durationSeconds + 0.000001 ||
    Math.round(selection.sourceEndSeconds * 40) > metadata.audio.latentFrames)
    errors.push('源结束点超出归档中实际可用的音画潜变量。');
  if (Math.abs(metadata.audio.durationSeconds - metadata.video.durationSeconds) > 1 / 40 + 0.000001)
    errors.push('归档音画时钟不匹配，不能用于联合AV续接。');
  return errors;
}
