import type { ProductionReadOutput } from '@narrativeos/contracts/production';

type Job = ProductionReadOutput['jobs'][number];
type Plan = ProductionReadOutput['plans'][number];

function planFor(data: ProductionReadOutput, job: Job): Plan | undefined {
  return data.plans.find(item => item.planRef === job.planRef && item.version === job.planVersion);
}

function promptSignature(data: ProductionReadOutput, plan: Plan) {
  const bindings = [{ promptRef: plan.promptRef, promptVersion: plan.promptVersion }, ...(plan.shotPrompts ?? [])];
  return bindings.map(binding => {
    const item = data.prompts.find(prompt => prompt.promptRef === binding.promptRef && prompt.version === binding.promptVersion);
    return item
      ? [item.positive, item.global ?? '', item.negative ?? '', JSON.stringify(item.modelContext ?? {})]
      : ['缺少历史提示词', binding.promptRef, binding.promptVersion];
  });
}

export function changedInputs(data: ProductionReadOutput, left: Job, right: Job) {
  const a = planFor(data, left), b = planFor(data, right);
  if (!a || !b) return ['历史方案不完整'];
  const changed: string[] = [];
  const differs = (x: unknown, y: unknown) => JSON.stringify(x) !== JSON.stringify(y);
  if (differs(promptSignature(data, a), promptSignature(data, b))) changed.push('提示词');
  const workflow = (plan: Plan) => data.workflows.find(item => item.workflowRef === plan.workflowRef && item.version === plan.workflowVersion)?.graphHash;
  if (workflow(a) !== workflow(b)) changed.push('工作流图');
  if (differs(a.references.map(item => [item.slotId, item.sha256]), b.references.map(item => [item.slotId, item.sha256]))) changed.push('参考图');
  if (differs((a.mediaReferences ?? []).map(item => [item.slotId, item.sha256]),
    (b.mediaReferences ?? []).map(item => [item.slotId, item.sha256]))) changed.push('参考音视频');
  if (differs(a.shotPrompts?.map(item => [item.shotRef, item.shotVersion, item.durationSeconds]),
    b.shotPrompts?.map(item => [item.shotRef, item.shotVersion, item.durationSeconds])) || a.shotVersion !== b.shotVersion) changed.push('镜头与时间线');
  if (a.generationDuration !== b.generationDuration) changed.push('生成长度');
  return changed;
}
