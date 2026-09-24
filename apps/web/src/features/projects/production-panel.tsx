import { useEffect, useState } from 'react';
import { ProductionReadOutputSchema, ProductionWriteOutputSchema, type ProductionReadOutput } from '@narrativeos/contracts/production';
import { api } from '../../lib/api-client';
import { Button } from '@/components/ui/button';
import { ContentFilter } from '@/components/ui/content-filter';
import { SequencePreview } from './sequence-preview';

const latest = <T extends { version: number }>(rows: readonly T[]) => rows.reduce<T | undefined>((a, b) => !a || b.version > a.version ? b : a, undefined);
const message = (error: unknown) => error instanceof Error ? error.message : '操作暂时无法完成。';
const statusName = { queued: '等待后台处理', submitting: '正在提交', running: '云端生成中', reconciling: '正在核对云端任务', collecting: '正在保存视频', succeeded: '视频已生成', failed: '生成失败' };
export function ProductionPanel({ scopeRef }: { scopeRef: string }) {
  const [data, setData] = useState<ProductionReadOutput>();
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [viewMode, setViewMode] = useState('all');
  useEffect(() => {
    const controller = new AbortController();
    void api('/api/production/read', { scopeRef }, ProductionReadOutputSchema, controller.signal)
      .then(value => { if (!controller.signal.aborted) { setData(value); setError(''); } })
      .catch(e => { if (!controller.signal.aborted) setError(message(e)); });
    return () => controller.abort();
  }, [scopeRef, refresh]);
  useEffect(() => {
    if (!data?.jobs.some(job => !['succeeded', 'failed'].includes(job.status))) return;
    const timer = setInterval(() => setRefresh(value => value + 1), 5000);
    return () => clearInterval(timer);
  }, [data?.jobs]);
  async function submit(planRef: string) {
    if (!data) return;
    setBusy(true); setError('');
    try { await api('/api/production/job/submit', { scopeRef, expectedProductionRevision: data.revision,
      idempotencyKey: crypto.randomUUID(), planRef }, ProductionWriteOutputSchema); setRefresh(value => value + 1); }
    catch (e) { setError(message(e)); } finally { setBusy(false); }
  }
  const shots = data ? [...new Set(data.shots.map(item => item.shotRef))].map(ref => latest(data.shots.filter(item => item.shotRef === ref))!) : [];
  const sequences = data ? [...new Set(data.sequences.map(item => item.sequenceRef))].map(ref => latest(data.sequences.filter(item => item.sequenceRef === ref))!) : [];
  const currentView = (viewMode === 'sequences' && !sequences.length) || (viewMode === 'shots' && !shots.length) ? 'all' : viewMode;
  return <section aria-label="镜头与视频生成" className="production-section space-y-4">
    <div className="production-section-heading"><h3>镜头与视频</h3></div>
    {error && <p role="alert" className="rounded-lg border border-rose-400/30 p-3 text-sm text-rose-300">{error}</p>}
    {!data && !error && <p role="status">正在读取镜头和任务…</p>}
    {data && !shots.length && !sequences.length && <div className="production-empty"><div className="production-empty-stage" aria-hidden="true"><svg viewBox="0 0 24 24" width="42" height="42" fill="none" stroke="currentColor" strokeWidth="1.4"><path d="m9 6 10 6-10 6V6Z" /></svg></div><p>还没有镜头</p><span>从一场戏开始，和 AI 讨论要呈现的画面。</span></div>}
    {data && !shots.length && !!sequences.length && <p className="text-sm text-muted-foreground">还没有镜头。可以从一场戏开始和 AI 讨论。</p>}
    {!!sequences.length && !!shots.length && <ContentFilter label="查看制作内容" value={currentView} onChange={setViewMode} sticky options={[
      { value: 'all', label: '全部' }, { value: 'sequences', label: '时间轴预演', count: sequences.length }, { value: 'shots', label: '镜头', count: shots.length },
    ]} />}
    {(currentView === 'all' || currentView === 'sequences') && sequences.map(sequence => <SequencePreview key={sequence.sequenceRef} sequence={sequence} scopeRef={scopeRef} shots={shots}
      reviewReasons={data?.sequenceReviews.find(row => row.ref === sequence.sequenceRef)?.reasons ?? []} />)}
    {(currentView === 'all' || currentView === 'shots') && shots.map(shot => <article key={shot.shotRef} className="shot-entry space-y-3"><div><p className="text-xs text-muted-foreground">第 {shot.version} 版 · 约 {shot.durationSeconds} 秒</p><h4 className="font-medium">{shot.title}</h4><p className="mt-1 text-sm">{shot.action}</p><p className="mt-1 text-xs text-muted-foreground">镜头：{shot.camera}</p></div>
      {(data?.plans.filter(item => item.shotRef === shot.shotRef) ?? []).map(plan => { const workflow = data?.workflows.find(item => item.workflowRef === plan.workflowRef && item.version === plan.workflowVersion);
        const review = data?.planReviews.find(item => item.ref === plan.planRef);
        const jobs = data?.jobs.filter(item => item.planRef === plan.planRef && item.planVersion === plan.version) ?? [];
        return <div key={`${plan.planRef}:${plan.version}`} className="shot-plan space-y-3 text-sm"><div className="flex flex-wrap items-center justify-between gap-2"><div><p className="font-medium">执行方案第 {plan.version} 版 · {workflow?.name ?? '工作流'}</p><p className="text-xs text-muted-foreground">{plan.references.length} 张参考图 · 工作流第 {plan.workflowVersion} 版 · {plan.generationDuration !== undefined && workflow?.durationControl
          ? `生成素材 ${plan.generationDuration} ${workflow.durationControl.unit === 'seconds' ? '秒' : '帧'}` : '生成长度采用工作流默认值'} · 成片预计用 {shot.durationSeconds} 秒</p></div><Button size="sm" disabled={busy || !!review?.reasons.length} onClick={() => void submit(plan.planRef)}>{busy ? '提交中…' : '生成视频'}</Button></div>
          {!!review?.reasons.length && <p role="status" className="text-amber-300">剧本、镜头、提示词、工作流或参考图已变更，请先复核执行方案。</p>}
          {jobs.map(job => <div key={job.jobRef} className="production-job space-y-2"><p role="status" className="font-medium">{statusName[job.status]}</p><p className="text-xs text-muted-foreground">{job.stage}</p>{job.status === 'succeeded' && job.output && <video className="max-h-[75dvh] w-full rounded-md bg-black" controls preload="metadata" src={`/api/production/video/${encodeURIComponent(job.jobRef)}?scopeRef=${encodeURIComponent(scopeRef)}`} />}{job.status === 'failed' && <p className="text-sm text-amber-300">这次未能完成，请检查工作流和云端服务后重新提交。</p>}</div>)}
        </div>;
      })}
    </article>)}
  </section>;
}
