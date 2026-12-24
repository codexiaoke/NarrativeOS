import { useEffect, useState } from 'react';
import { ProductionWriteOutputSchema, type ProductionReadOutput, type VideoBatchSubmitInput, type VideoBatchCancelInput } from '@narrativeos/contracts/production';
import { api, ApiError } from '@/lib/api-client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useWriteRecovery } from '@/lib/use-write-recovery';
import { isWriteRejection, UNCONFIRMED_WRITE_MESSAGE } from '@/lib/write-recovery';
type Pending = { kind: 'submit'; input: VideoBatchSubmitInput } | { kind: 'cancel'; input: VideoBatchCancelInput };
const terminal = (status: string) => ['succeeded', 'failed', 'cancelled'].includes(status);
export function BatchPanel({ scopeRef, data, serverRef, blocked, onChanged, onLockedChange }: { scopeRef: string; data: ProductionReadOutput; serverRef?: string; blocked: boolean; onChanged(): void; onLockedChange(value: boolean): void }) {
  const [name, setName] = useState(''); const [selected, setSelected] = useState<{ planRef: string; expectedPlanVersion: number }[]>([]);
  const [executionOrder, setExecutionOrder] = useState<'ordered' | 'unordered'>('ordered');
  const recovery = useWriteRecovery<Pending>(`production-batch:${scopeRef}`);
  const { busy, pending } = recovery; const [error, setError] = useState('');
  const locked = blocked || busy || !!pending;
  useEffect(() => { onLockedChange(busy || !!pending); return () => onLockedChange(false); }, [busy, pending, onLockedChange]);
  const plans = [...new Set(data.plans.map(row => row.planRef))].map(ref => data.plans.filter(row => row.planRef === ref).at(-1)!);
  const modeReady = (plan: ProductionReadOutput['plans'][number]) => {
    const workflow = data.workflows.find(row => row.workflowRef === plan.workflowRef && row.version === plan.workflowVersion);
    return !!plan.generationMode && (plan.generationMode !== 'latent_continuation' || (!!plan.continuation && !!workflow?.latentSlots?.length && !!workflow.continuationControls));
  };
  const selectionNeedsReview = selected.some(choice => { const plan = plans.find(row => row.planRef === choice.planRef); return !plan || plan.version !== choice.expectedPlanVersion || !modeReady(plan) || !!data.planReviews.find(row => row.ref === choice.planRef)?.reasons.length; });
  async function write(operation: Pending) {
    if (busy || blocked) return; const kind = pending?.kind ?? operation.kind; setError('');
    try { await recovery.run(operation, request => api(`/api/production/batch/${request.kind}`, request.input, ProductionWriteOutputSchema)); if (kind === 'submit') { setName(''); setSelected([]); } onChanged(); }
    catch (error) { if (error instanceof ApiError && error.code === 'REVISION_CONFLICT') onChanged(); setError(isWriteRejection(error) ? error instanceof Error ? error.message : '批次暂时无法保存。' : UNCONFIRMED_WRITE_MESSAGE); }
  }
  const needsComfyServer = selected.some(choice => !plans.find(row => row.planRef === choice.planRef)?.api);
  function submit() {
    if (needsComfyServer && !serverRef || !name.trim() || !selected.length || selectionNeedsReview) return;
    void write({ kind: 'submit', input: { scopeRef, expectedProductionRevision: data.revision, idempotencyKey: crypto.randomUUID(), name: name.trim(), executionOrder, items: selected.map(choice => ({ ...choice, ...(!plans.find(row => row.planRef === choice.planRef)?.api && serverRef ? { serverRef } : {}) })), source: { kind: 'user', note: '网页明确选择生成方案、执行顺序并提交批次。' } } });
  }
  return <details className="reader-disclosure"><summary className="cursor-pointer font-medium">批量队列 · {data.batches?.length ?? 0}批</summary><div className="mt-4 space-y-4"><p className="text-sm text-muted-foreground">选择输入已完整的方案提交批次。需要连续续接时，可让创作客户端先保存各段的来源关系与上下文范围；软件会等待指定上段完整回收，核对潜空间后自动提交下一段，关闭聊天或网页也会继续。结果仍是待查看的候选。</p>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}{pending && !busy && <div className="space-y-2"><p className="text-sm">上次批次操作的结果尚未确认，重试会核对同一次请求。</p><Button size="sm" disabled={blocked} onClick={() => void write(pending)}>核对并重试批次操作</Button></div>}
    <form className="space-y-3" onSubmit={event => { event.preventDefault(); submit(); }}><Input aria-label="生成批次名称" value={name} maxLength={200} disabled={locked} placeholder="本次批次名称" onChange={event => setName(event.target.value)} />
      <label className="block space-y-1 text-sm"><span>执行顺序</span><select aria-label="批次执行顺序" className="w-full rounded border bg-background p-2" value={executionOrder} disabled={locked} onChange={event => setExecutionOrder(event.target.value as typeof executionOrder)}><option value="ordered">按选择顺序逐项生成</option><option value="unordered">各项独立排队，可按容量并发</option></select></label>
      <fieldset disabled={locked} className="space-y-2"><legend className="mb-2 text-sm">选择生成方案（最多50项）</legend>{plans.map((plan, index) => {
        const shot = data.shots.find(row => row.shotRef === plan.shotRef && row.version === plan.shotVersion), workflow = data.workflows.find(row => row.workflowRef === plan.workflowRef && row.version === plan.workflowVersion);
        const choice = selected.find(row => row.planRef === plan.planRef), stale = !modeReady(plan) || !!data.planReviews.find(row => row.ref === plan.planRef)?.reasons.length || (choice && choice.expectedPlanVersion !== plan.version);
        const title = `方案${index + 1} · ${shot?.title ?? '镜头'} · 第${plan.version}版 · ${plan.api ? 'AutoDL 视频 API' : workflow?.name ?? '工作流'}${plan.generationDuration !== undefined ? ` · ${plan.generationDuration}${workflow?.durationControl?.unit === 'frames' ? '帧' : '秒'}` : ''}`;
        return <label key={plan.planRef} className="flex items-start gap-2 text-sm"><input type="checkbox" aria-label={title} checked={!!choice} disabled={!choice && (stale || selected.length >= 50)} onChange={event => { const checked = event.target.checked; setSelected(rows => checked ? [...rows, { planRef: plan.planRef, expectedPlanVersion: plan.version }] : rows.filter(row => row.planRef !== plan.planRef)); }} /><span>{title}{stale && <span className="block text-xs text-amber-300">方案已变化或需要复核，请读取后重新选择。</span>}</span></label>;
      })}{!plans.length && <p className="text-sm text-muted-foreground">先与创作客户端保存并复核生成方案。</p>}</fieldset>
      <p className="text-xs text-muted-foreground">已选{selected.length}项 · API方案使用其供应商，ComfyUI方案使用上方服务器 · 顺序与勾选先后一致，逐项排队不代表潜空间续接</p>
      {!!selected.length && <ol className="list-inside list-decimal text-xs">{selected.map(choice => { const plan = plans.find(row => row.planRef === choice.planRef), shot = data.shots.find(row => row.shotRef === plan?.shotRef && row.version === plan?.shotVersion); return <li key={choice.planRef}>{shot?.title ?? '镜头'}</li>; })}</ol>}
      <Button size="sm" type="submit" disabled={locked || (needsComfyServer && !serverRef) || !name.trim() || !selected.length || selectionNeedsReview}>提交所选方案</Button>
    </form>
    {(data.batches ?? []).slice().reverse().map(batch => { const jobs = batch.items.map(item => data.jobs.find(row => row.jobRef === item.jobRef)); const active = jobs.filter(row => row && !terminal(row.status)).length;
      return <article key={batch.batchRef} className="space-y-2 rounded-md border p-3"><h3 className="text-sm font-medium">{batch.name}</h3><p className="text-xs text-muted-foreground">{batch.executionOrder === 'ordered' ? '按列表顺序逐项执行' : batch.executionOrder === 'unordered' ? '独立排队' : '历史批次，未声明顺序'} · {batch.items.length}项 · 未结束{active} · 已生成{jobs.filter(row => row?.status === 'succeeded').length} · 失败{jobs.filter(row => row?.status === 'failed').length} · 已取消{jobs.filter(row => row?.status === 'cancelled').length}</p>{active > 0 && <Button size="sm" variant="outline" disabled={locked} onClick={() => void write({ kind: 'cancel', input: { scopeRef, expectedProductionRevision: data.revision, idempotencyKey: crypto.randomUUID(), batchRef: batch.batchRef } })}>取消本批未结束任务</Button>}</article>;
    })}
  </div></details>;
}
