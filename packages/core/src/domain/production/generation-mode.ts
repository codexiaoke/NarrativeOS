import type { VideoPlanRecord, WorkflowRecord } from '@narrativeos/contracts/production';

/** Explicit client choices are checked against executable inputs; no story semantics are inferred. */
export function generationModeErrors(plan: Pick<VideoPlanRecord, 'generationMode' | 'continuation'>, workflow: WorkflowRecord, submitting = false): string[] {
  if (!plan.generationMode) return submitting ? ['请先明确本段是独立生成还是潜空间续接，保存方案后再生成；同场切镜说明不代表已选择生成方式。'] : [];
  if (plan.generationMode === 'independent') return plan.continuation ? ['独立生成不能同时绑定潜空间来源，请明确选择本次执行方式。'] : [];
  if (!submitting) return [];
  const errors: string[] = [];
  if (!workflow.latentSlots?.length || !workflow.continuationControls) errors.push('已选择潜空间续接，但工作流没有真实续接入口；请先绑定适用的用户 API 图，不会改为独立生成。');
  if (!plan.continuation) errors.push('已选择潜空间续接，请等待上段候选完整保存，核对归档后绑定准确来源；不会改为独立生成。');
  return errors;
}
