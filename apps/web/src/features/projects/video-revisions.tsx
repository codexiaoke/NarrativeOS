import { useState } from 'react';
import { ProductionWriteOutputSchema, type ProductionReadOutput } from '@narrativeos/contracts/production';
import type { VideoRevisionSaveInput, VideoRevisionReviewSaveInput } from '@narrativeos/contracts/production/reviews';
import { api, ApiError } from '@/lib/api-client';
import { Button } from '@/components/ui/button';
import { useWriteRecovery } from '@/lib/use-write-recovery';
import { isWriteRejection, UNCONFIRMED_WRITE_MESSAGE } from '@/lib/write-recovery';
type Operation = { path: string; input: VideoRevisionSaveInput | VideoRevisionReviewSaveInput };
const statusNames = { resolved: '已解决', persists: '仍存在', uncertain: '无法确认', not_checked: '尚未检查' };
export function VideoRevisions({ scopeRef, data, onChanged }: { scopeRef: string; data: ProductionReadOutput; onChanged(): void }) {
  const [feedbackRefs, setFeedbackRefs] = useState<string[]>([]), [planRef, setPlanRef] = useState(''), [changes, setChanges] = useState('');
  const [reviewing, setReviewing] = useState(''), [candidate, setCandidate] = useState(''), [feedback, setFeedback] = useState('');
  const [status, setStatus] = useState<keyof typeof statusNames>('uncertain'), [observation, setObservation] = useState('');
  const [error, setError] = useState('');
  const recovery = useWriteRecovery<Operation>(`production-revision:${scopeRef}`);
  const { busy, pending } = recovery;
  const plans = [...new Set(data.plans.map(row => row.planRef))].map(ref => data.plans.filter(row => row.planRef === ref).at(-1)!);
  const revision = data.videoRevisions?.find(row => row.revisionRef === reviewing), locked = busy || !!pending;
  async function write(request: Operation) {
    setError('');
    try { await recovery.run(request, operation => api(operation.path, operation.input, ProductionWriteOutputSchema)); setFeedbackRefs([]); setChanges(''); setObservation(''); setReviewing(''); onChanged(); }
    catch (error) { if (error instanceof ApiError && error.code === 'REVISION_CONFLICT') onChanged(); setError(isWriteRejection(error) ? error instanceof Error ? error.message : '无法保存返修记录。' : UNCONFIRMED_WRITE_MESSAGE); }
  }
  const base = () => ({ scopeRef, expectedProductionRevision: data.revision, idempotencyKey: crypto.randomUUID(), source: { kind: 'user' as const, note: '网页记录返修或复查' } });
  return <details className="rounded-md border p-3"><summary className="cursor-pointer font-medium">视频返修与复查</summary><div className="mt-3 space-y-4">
    <p className="text-xs text-muted-foreground">关联具体问题与返修方案，再对新候选逐条复查。复查结论只适用于所选视频，采用另行确认。</p>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}{pending && !busy && <Button size="sm" onClick={() => void write(pending)}>核对并重试保存</Button>}
    {!!data.videoFeedbacks?.length && <form className="space-y-2" onSubmit={event => { event.preventDefault(); const plan = plans.find(row => row.planRef === planRef); if (plan) void write({ path: '/api/production/video/revision/save', input: { ...base(), feedbackRefs, targetPlanRef: plan.planRef, expectedPlanVersion: plan.version, changes: changes.trim() } }); }}>
      <p className="text-sm font-medium">关联返修方案</p><fieldset disabled={locked} className="space-y-1">{data.videoFeedbacks.map(row => <label key={row.feedbackRef} className="flex gap-2 text-xs"><input type="checkbox" checked={feedbackRefs.includes(row.feedbackRef)} onChange={event => setFeedbackRefs(refs => event.target.checked ? [...refs, row.feedbackRef] : refs.filter(ref => ref !== row.feedbackRef))} /><span>{row.description}{row.atSeconds !== undefined ? `（原片${row.atSeconds}秒）` : ''}</span></label>)}</fieldset>
      <select aria-label="返修目标方案" value={planRef} disabled={locked} onChange={event => setPlanRef(event.target.value)} className="w-full rounded border bg-background p-2 text-sm"><option value="">选择已保存的目标方案</option>{plans.map(row => <option key={row.planRef} value={row.planRef}>{data.shots.find(shot => shot.shotRef === row.shotRef && shot.version === row.shotVersion)?.title ?? '镜头'} · 方案第{row.version}版</option>)}</select>
      <textarea aria-label="返修修改说明" value={changes} disabled={locked} onChange={event => setChanges(event.target.value)} maxLength={2000} placeholder="针对这些问题修改了什么？" className="w-full rounded border bg-background p-2 text-sm" /><Button size="sm" disabled={locked || !feedbackRefs.length || !planRef || !changes.trim()}>保存关联</Button>
    </form>}
    {(data.videoRevisions ?? []).map(row => {
      const reviews = data.videoRevisionReviews?.filter(review => review.revisionRef === row.revisionRef) ?? [];
      const current = plans.find(plan => plan.planRef === row.targetPlanRef)?.version === row.targetPlanVersion;
      return <article key={row.revisionRef} className="space-y-2 rounded border p-2"><p className="text-sm">{row.changes} · 方案第{row.targetPlanVersion}版{current ? '' : '（已有新版）'}</p>
        {row.feedbackRefs.map(ref => <p key={ref} className="text-xs">{data.videoFeedbacks?.find(item => item.feedbackRef === ref)?.description ?? '原问题'}</p>)}
        {reviews.length ? reviews.map(review => <div key={review.reviewRef} className="rounded bg-muted/50 p-2 text-xs"><p>{new Date(review.createdAt).toLocaleString('zh-CN')} · <a className="underline" href={`/api/production/video/${encodeURIComponent(review.candidateJobRef)}?scopeRef=${encodeURIComponent(scopeRef)}`} target="_blank" rel="noopener noreferrer">查看复查候选</a></p>{review.findings.map(finding => <p key={finding.feedbackRef}>{data.videoFeedbacks?.find(item => item.feedbackRef === finding.feedbackRef)?.description}：{statusNames[finding.status]} · {finding.observation}</p>)}</div>) : <p className="text-xs">尚无复查记录</p>}
        <Button size="sm" variant="outline" disabled={locked} onClick={() => { setReviewing(row.revisionRef); setFeedback(row.feedbackRefs[0] ?? ''); setCandidate(''); setObservation(''); }}>记录候选复查</Button>
      </article>;
    })}
    {revision && <form className="space-y-2 rounded border p-3" onSubmit={event => { event.preventDefault(); void write({ path: '/api/production/video/revision/review', input: { ...base(), revisionRef: revision.revisionRef, candidateJobRef: candidate, findings: [{ feedbackRef: feedback, status, observation: observation.trim() }] } }); }}>
      <p className="text-sm">复查：{revision.changes}</p><select aria-label="复查视频候选" disabled={locked} value={candidate} onChange={event => setCandidate(event.target.value)} className="w-full rounded border bg-background p-2 text-sm"><option value="">选择这份方案产生的视频</option>{data.jobs.filter(job => job.planRef === revision.targetPlanRef && job.planVersion === revision.targetPlanVersion && job.status === 'succeeded' && job.output).map((job, index) => <option key={job.jobRef} value={job.jobRef}>候选{index + 1} · {new Date(job.createdAt).toLocaleString('zh-CN')}</option>)}</select>
      <select aria-label="复查问题" disabled={locked} value={feedback} onChange={event => setFeedback(event.target.value)} className="w-full rounded border bg-background p-2 text-sm">{revision.feedbackRefs.map(ref => <option key={ref} value={ref}>{data.videoFeedbacks?.find(row => row.feedbackRef === ref)?.description ?? '问题'}</option>)}</select>
      <select aria-label="复查结论" disabled={locked} value={status} onChange={event => setStatus(event.target.value as keyof typeof statusNames)} className="rounded border bg-background p-2 text-sm">{Object.entries(statusNames).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select>
      <textarea aria-label="复查观察依据" disabled={locked} value={observation} onChange={event => setObservation(event.target.value)} maxLength={2000} placeholder="实际看到了或听到了什么？其余问题可以之后继续复查。" className="w-full rounded border bg-background p-2 text-sm" />
      <div className="flex gap-2"><Button size="sm" disabled={locked || !candidate || !feedback || !observation.trim()}>保存复查</Button><Button type="button" variant="outline" size="sm" disabled={locked} onClick={() => setReviewing('')}>收起</Button></div>
    </form>}
  </div></details>;
}
