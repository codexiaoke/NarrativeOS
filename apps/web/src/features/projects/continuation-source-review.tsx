import { useEffect, useState } from 'react';
import { ProductionWriteOutputSchema, type ContinuationSourceReviewSaveInput, type LatentInspectOutput, type ProductionReadOutput } from '@narrativeos/contracts/production';
import { api, ApiError } from '@/lib/api-client';
import { Button } from '@/components/ui/button';
import { useWriteRecovery } from '@/lib/use-write-recovery';
import { isWriteRejection, UNCONFIRMED_WRITE_MESSAGE } from '@/lib/write-recovery';
type Plan = ProductionReadOutput['plans'][number];
export function ContinuationSourceReview({ scopeRef, data, plan, inspection, blocked, historical, onChanged, onLockedChange }: { scopeRef: string; data: ProductionReadOutput; plan: Plan; inspection: LatentInspectOutput | undefined; blocked: boolean; historical: boolean; onChanged(): void; onLockedChange(key: string, value: boolean): void }) {
  const [note, setNote] = useState(''), [error, setError] = useState(''), [opened, setOpened] = useState(false);
  const recovery = useWriteRecovery<ContinuationSourceReviewSaveInput>(`production-source-review:${scopeRef}:${plan.planRef}:${plan.version}`), locked = blocked || recovery.busy || !!recovery.pending;
  const lockKey = `${plan.planRef}:${plan.version}:source-review`, continuation = plan.continuation;
  useEffect(() => { onLockedChange(lockKey, recovery.busy || !!recovery.pending); return () => onLockedChange(lockKey, false); }, [lockKey, recovery.busy, recovery.pending, onLockedChange]);
  if (!continuation) return null;
  const reviews = (data.continuationSourceReviews ?? []).filter(row => row.targetPlanRef === plan.planRef && row.targetPlanVersion === plan.version && row.sourceJobRef === continuation.sourceJobRef && row.artifactSha256 === continuation.sha256);
  const reasons = historical ? [] : data.planReviews.find(row => row.ref === plan.planRef)?.reasons.filter(reason => reason.startsWith('continuation_source_')) ?? [];
  async function write(input: ContinuationSourceReviewSaveInput) {
    setError('');
    try { await recovery.run(input, request => api('/api/production/continuation/source/review', request, ProductionWriteOutputSchema)); setNote(''); onChanged(); }
    catch (error) { if (error instanceof ApiError && error.code === 'REVISION_CONFLICT') onChanged(); setError(isWriteRejection(error) ? error instanceof Error ? error.message : '无法保存来源复核。' : UNCONFIRMED_WRITE_MESSAGE); }
  }
  function decide(decision: 'reuse' | 'reject') {
    if (!note.trim() || !continuation) return;
    void write({ scopeRef, expectedProductionRevision: data.revision, idempotencyKey: crypto.randomUUID(), targetPlanRef: plan.planRef, expectedPlanVersion: plan.version,
      sourceJobRef: continuation.sourceJobRef, artifactSha256: continuation.sha256, decision, note: note.trim(), source: { kind: 'user', note: '网页审看片段后明确复核当前目标与固定续接来源。' } });
  }
  const readable = inspection?.jobRef === continuation.sourceJobRef && inspection.status === 'available' && inspection.metadata?.sha256 === continuation.sha256;
  return <details open={opened || !!recovery.pending} className="space-y-2 rounded border p-2 text-xs" onToggle={event => setOpened(event.currentTarget.open)}><summary className="cursor-pointer font-medium">这版方案的源候选复核 · {reviews.length}条记录{reasons.length ? ' · 需明确决定' : ''}</summary>
    <div className="mt-2 space-y-2"><p>决定仅适用于当前目标方案第{plan.version}版、所绑定源候选和潜空间指纹。仍复用旧源不会采用它或改变其它方案；来源再次变化后需重新核对。</p>
      {reasons.length > 0 && <p role="status" className="text-amber-300">{reasons.includes('continuation_source_review_rejected') ? '这条绑定已有明确“不复用”决定；如改选仍复用，请提供新的观察依据。' : '源候选依赖已变化或此前复核范围已过期。请审看准确候选后决定是否仍可用于这一段。'}</p>}
      {reviews.map(row => <div key={row.reviewRef} className="rounded bg-muted/40 p-2"><p>{new Date(row.createdAt).toLocaleString('zh-CN')} · {row.reviewRef === reviews.at(-1)?.reviewRef ? '最新记录' : '历史记录'} · {row.decision === 'reuse' ? '明确仍复用此源' : '明确不复用此源'}</p><p>{row.note}</p><p className="text-muted-foreground">{reasons.length ? '当前绑定仍需按上方原因核对；此记录保留供追溯。' : '这是对固定来源的创作决定；提交前仍检查文件、边界与节点能力。'}</p></div>)}
      {error && <p role="alert" className="text-destructive">{error}</p>}{recovery.pending && !recovery.busy && <div role="status" className="space-y-2"><p>上次源候选复核的结果尚未确认，核对会重用同一次请求。</p><Button type="button" size="sm" disabled={blocked} onClick={() => void write(recovery.pending!)}>核对并重试来源复核</Button></div>}
      {!historical && <fieldset disabled={locked} className="space-y-2"><textarea aria-label="续接来源复核依据" className="w-full rounded border bg-background p-2 text-sm" rows={3} value={note} onChange={event => setNote(event.target.value)} maxLength={2000} placeholder="看了哪条候选？改变的源设定是否影响此处？为什么仍复用或不复用？" /><div className="flex flex-wrap gap-2"><Button type="button" size="sm" disabled={!note.trim() || !readable} onClick={() => decide('reuse')}>复核后仍复用此源</Button><Button type="button" size="sm" variant="outline" disabled={!note.trim()} onClick={() => decide('reject')}>不复用此源</Button></div>{!readable && <p className="text-muted-foreground">仍复用前先读取并核对可用潜空间归档。该决定不能跳过文件校验、GPU兼容验证或实片审看。</p>}</fieldset>}
    </div>
  </details>;
}
