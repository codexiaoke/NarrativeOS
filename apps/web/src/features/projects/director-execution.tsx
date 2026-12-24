import type { ProductionReadOutput } from '@narrativeos/contracts/production';
import { Button } from '@/components/ui/button';
import { DirectorPlan } from './director-plan';
import { PlanPacing } from './plan-pacing';
import { PlanReferences } from './plan-references';
import { ContinuationWorkbench } from './continuation-workbench';
import type { DirectorPlanRecord } from './director-model';

export function DirectorExecution({ scopeRef, data, plan, locked, submitting, hasServer, continuationBlocked, onSubmit, onSetup, onChanged, onLockedChange }: {
  scopeRef: string; data: ProductionReadOutput; plan: DirectorPlanRecord | undefined; locked: boolean; submitting: boolean; hasServer: boolean; continuationBlocked: boolean;
  onSubmit(plan: DirectorPlanRecord): void; onSetup(): void; onChanged(): void; onLockedChange(key: string, value: boolean): void;
}) {
  if (!plan) return <div className="workspace-empty"><h2>还没有生成方案</h2><p>和 AI 客户端确定本段的画面、提示词与工作流后，在这里生成和预览。</p></div>;
  const workflow = data.workflows.find(row => row.workflowRef === plan.workflowRef && row.version === plan.workflowVersion);
  const review = data.planReviews.find(row => row.ref === plan.planRef);
  const pacing = data.pacingSummaries?.find(row => row.planRef === plan.planRef && row.planVersion === plan.version);
  const modeReady = !!plan.generationMode && (plan.generationMode !== 'latent_continuation' || (!!plan.continuation && !!workflow?.latentSlots?.length && !!workflow.continuationControls));
  return <div className="director-execution-body space-y-4 text-sm"><div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-medium">{plan.api ? 'AutoDL · Seedance' : workflow?.name ?? '生成方案'}</h3><p className="text-xs text-muted-foreground">{plan.references.length} 张输入图 · {plan.mediaReferences?.length ?? 0} 份音视频参考</p></div><Button size="sm" disabled={locked || !hasServer || !modeReady || !!review?.reasons.length} onClick={() => onSubmit(plan)}>{submitting ? '提交中…' : '生成视频'}</Button></div>
    {!hasServer && <p className="text-xs text-muted-foreground">{plan.api ? '请先在设置的视频 API 中配置并启用 AutoDL。' : '还没有选择可用的算力服务器。'}{plan.api ? <a className="ml-2 underline" href="/?page=settings#video-api-settings">设置视频 API</a> : <button type="button" className="ml-2 underline" disabled={locked} onClick={onSetup}>选择服务器与工作流</button>}</p>}
    {!modeReady && <p role="status" className="text-xs text-muted-foreground">{!plan.generationMode ? '请在段落连接中确定本段生成方式，再提交生成。' : '续接草稿仍缺真实来源或适用工作流，请先完成绑定。'}</p>}
    {!!review?.reasons.length && <p role="status" className="director-review-note">{review.reasons.some(reason => reason.startsWith('continuation_source_')) ? '续接来源已有变化或复核决定，请审看准确来源，再决定复用或调整下游。' : review.reasons.includes('workflow_execution_policy') ? '请核对导入工作流与片长；缺少时长依据或超过15秒的方案不能生成。' : '剧本、分镜、提示词、工作流或参考图已有变化，请先复核本方案。'}</p>}
    <DirectorPlan scopeRef={scopeRef} plan={plan} revision={data.revision} />
    <details className="workspace-disclosure"><summary>时长与节拍安排</summary><PlanPacing summary={pacing} /></details>
    <PlanReferences scopeRef={scopeRef} data={data} plan={plan} />
    <details className="workspace-disclosure" open={!modeReady}><summary>生成方式与前段连接</summary>{!plan.api && <ContinuationWorkbench key={`${plan.planRef}:${plan.version}`} scopeRef={scopeRef} data={data} plan={plan} historical={false} previewsVisible blocked={continuationBlocked} onChanged={onChanged} onLockedChange={onLockedChange} />}{plan.api && <p>外部 API · {plan.generationMode === 'independent' ? '独立生成' : '请在 AI 客户端明确生成方式后保存方案'}</p>}</details>
    <details className="workspace-disclosure"><summary>提示词模型依据</summary>{data.prompts.filter(row => row.promptRef === plan.promptRef && row.version === plan.promptVersion || plan.shotPrompts?.some(binding => binding.promptRef === row.promptRef && binding.promptVersion === row.version)).map(row => <p className="text-xs" key={`${row.promptRef}:${row.version}`}>{row.modelContext ? `${row.modelContext.modelId} · ${row.modelContext.inputMode}${row.modelContext.guidelineRevision ? ` · 规范 ${row.modelContext.guidelineRevision.slice(0, 12)}` : ''}` : '未保存模型依据'}</p>)}</details>
  </div>;
}
