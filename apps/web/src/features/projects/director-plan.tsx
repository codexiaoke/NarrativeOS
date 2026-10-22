import { useEffect, useState } from 'react';
import { VideoPlanReadOutputSchema, type VideoPlanReadOutput } from '@narrativeos/contracts/production/director';
import type { ProductionReadOutput } from '@narrativeos/contracts/production';
import { api } from '@/lib/api-client';
import { CreativeReviewPanel } from '../review/creative-review-panel';

const seconds = (value: number | undefined) => value === undefined ? '待确认' : `${Number(value.toFixed(3))} 秒`;
export function DirectorPlan({ scopeRef, plan, revision }: { scopeRef: string; plan: ProductionReadOutput['plans'][number]; revision: string }) {
  const [data, setData] = useState<VideoPlanReadOutput>();
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController(); setData(undefined); setError('');
    void api('/api/production/plan/read', { scopeRef, planRef: plan.planRef, planVersion: plan.version }, VideoPlanReadOutputSchema, controller.signal)
      .then(value => { if (!controller.signal.aborted) setData(value); })
      .catch(error => { if (!controller.signal.aborted) setError(error instanceof Error ? error.message : '无法读取导演安排'); });
    return () => controller.abort();
  }, [scopeRef, plan.planRef, plan.version, revision]);
  if (error) return <p role="alert">{error}</p>;
  if (!data || data.plan.planRef !== plan.planRef || data.plan.version !== plan.version) return <p role="status">正在核对本段完整分镜与生成输入…</p>;
  return <section aria-label="导演安排与输入核对" className="space-y-3 rounded-lg border p-3">
    <div><h4 className="font-medium">本段完整拍法 · {data.timeline.length} 个镜头</h4><p className="text-xs text-muted-foreground">按本方案保存的版本展开；切镜点与生成任务边界分别安排。</p></div>
    <dl className="grid gap-2 text-sm sm:grid-cols-3">
      <div><dt className="text-muted-foreground">请求生成</dt><dd>{seconds(data.duration.requestSeconds)}</dd></div>
      <div><dt className="text-muted-foreground">重复上下文</dt><dd>{seconds(data.duration.contextSeconds)}</dd></div>
      <div><dt className="text-muted-foreground">计划新增内容</dt><dd>{seconds(data.duration.newContentSeconds)}</dd></div>
    </dl>
    {data.plan.continuation && <p className="text-xs">续接来源：{data.plan.continuation.sourceJobRef} · 源片 {seconds(data.duration.sourceStartSeconds)} — {seconds(data.duration.sourceEndSeconds)}；本片新增内容从 {seconds(data.duration.newContentStartSeconds)} 起。实际保留范围在剪辑中选择。</p>}
    <ol className="space-y-3">{data.timeline.map((row, index) => <li key={`${row.shotRef}:${index}`} className="rounded-md bg-muted/40 p-3">
      <p className="font-medium">{index + 1}. {row.shot?.title ?? '缺少历史镜头'} · 第 {row.shotVersion} 版</p>
      <p className="text-xs text-muted-foreground">{seconds(row.startSeconds)} — {seconds(row.startSeconds + row.durationSeconds)}{(row.contextOverlapSeconds ?? 0) > 0 ? ` · 含重复上下文 ${seconds(row.contextOverlapSeconds)}` : ''}</p>
      {row.shot && <><p className="mt-2 whitespace-pre-wrap">{row.shot.action}</p><p className="mt-1 whitespace-pre-wrap text-xs text-muted-foreground">拍法：{row.shot.camera}</p></>}
    </li>)}</ol>
    <details className="workspace-disclosure"><summary>核对实际传入工作流的提示词</summary>
      <p className="text-xs text-muted-foreground">以下为已声明输入端口的最终文本，与提交使用同一映射。节点内部继续拼接或改写的结果，须核对实际执行资料。</p>
      {data.promptBindings.map((row, i) => <div key={i} className="mt-2 rounded-md border p-2"><p className="text-xs text-muted-foreground">{row.role} · {row.port.nodeId}.{row.port.inputName}{row.port.jsonPath?.length ? ` / ${row.port.jsonPath.join('.')}` : ''}</p><p className="whitespace-pre-wrap break-words text-xs">{row.text || '（空文本）'}</p></div>)}
    </details>
    <details className="workspace-disclosure"><summary>已有剪辑中的实际用量</summary>
      {data.editUses.length ? data.editUses.map(row => <p key={`${row.sequenceRef}:${row.sequenceVersion}:${row.entryRef}`} className="text-xs">{row.title} · 第 {row.sequenceVersion} 版：素材从 {seconds(row.sourceInSeconds)} 起，使用 {seconds(row.durationSeconds)}。</p>) : <p className="text-xs text-muted-foreground">尚无绑定本方案视频的剪辑条目；成片用量待选片后确定。</p>}
    </details>
    {!!data.unknowns.length && <ul role="status" className="space-y-1 text-xs text-amber-500">{data.unknowns.map(note => <li key={note}>{note}</li>)}</ul>}
    <CreativeReviewPanel key={`${plan.planRef}:${plan.version}`} scopeRef={scopeRef} fixedTarget={{ kind: 'video_plan', ref: plan.planRef, version: plan.version }} refreshRevision={revision} />
  </section>;
}
