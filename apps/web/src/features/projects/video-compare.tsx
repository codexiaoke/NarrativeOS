import { useRef, useState } from 'react';
import type { ProductionReadOutput } from '@narrativeos/contracts/production';
import { Button } from '@/components/ui/button';

type Job = ProductionReadOutput['jobs'][number];
type Plan = ProductionReadOutput['plans'][number];

function planFor(data: ProductionReadOutput, job: Job): Plan | undefined {
  return data.plans.find(item => item.planRef === job.planRef && item.version === job.planVersion);
}

function promptSignature(data: ProductionReadOutput, plan: Plan) {
  return (plan.shotPrompts ?? [{ promptRef: plan.promptRef, promptVersion: plan.promptVersion }])
    .map(binding => data.prompts.find(item => item.promptRef === binding.promptRef && item.version === binding.promptVersion))
    .map(item => item ? [item.positive, item.global ?? '', item.negative ?? '', JSON.stringify(item.modelContext ?? {})] : ['缺少历史提示词'])
    .map(parts => JSON.stringify(parts));
}

function changedInputs(data: ProductionReadOutput, left: Job, right: Job) {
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

function VideoSide({ data, job, scopeRef, videoRef }: {
  data: ProductionReadOutput; job: Job; scopeRef: string; videoRef: React.RefObject<HTMLVideoElement | null>;
}) {
  const plan = planFor(data, job);
  const workflow = plan && data.workflows.find(item => item.workflowRef === plan.workflowRef && item.version === plan.workflowVersion);
  const feedback = data.videoFeedbacks?.filter(item => item.jobRef === job.jobRef) ?? [];
  const adopted = data.videoAdoptions?.filter(item => item.planRef === job.planRef && item.planVersion === job.planVersion).at(-1)?.jobRef === job.jobRef;
  return <div className="min-w-0 space-y-2 rounded-lg border bg-background p-3">
    <p className="font-medium">{new Date(job.createdAt).toLocaleString('zh-CN')} · 方案第 {job.planVersion} 版{adopted ? ' · 已采用' : ''}</p>
    <video ref={videoRef} controls preload="metadata" className="max-h-[65dvh] w-full rounded-md bg-black"
      src={`/api/production/video/${encodeURIComponent(job.jobRef)}?scopeRef=${encodeURIComponent(scopeRef)}`} />
    <p className="text-xs text-muted-foreground">{workflow?.name ?? '工作流'} · {plan?.shotPrompts?.length ?? 1} 镜头 · {plan?.references.length ?? 0} 张参考图 · {plan?.mediaReferences?.length ?? 0} 份参考音视频</p>
    {feedback.length ? <ul className="list-inside list-disc space-y-1 text-xs">{feedback.map(item =>
      <li key={item.feedbackRef}>{item.atSeconds !== undefined ? `${item.atSeconds} 秒 · ` : ''}{item.description}</li>)}</ul>
      : <p className="text-xs text-muted-foreground">尚无画面或声音反馈</p>}
  </div>;
}

export function VideoCompare({ data, scopeRef }: { data: ProductionReadOutput; scopeRef: string }) {
  const completed = data.jobs.filter(item => item.status === 'succeeded' && item.output);
  const [selectedLeft, setSelectedLeft] = useState('');
  const [selectedRight, setSelectedRight] = useState('');
  const left = completed.find(item => item.jobRef === selectedLeft) ?? completed.at(-2);
  const right = completed.find(item => item.jobRef === selectedRight) ?? completed.at(-1);
  const leftVideo = useRef<HTMLVideoElement>(null), rightVideo = useRef<HTMLVideoElement>(null);
  if (completed.length < 2 || !left || !right) return null;
  const changed = changedInputs(data, left, right);
  const same = left.jobRef === right.jobRef;
  function replayBoth() {
    if (!leftVideo.current || !rightVideo.current) return;
    leftVideo.current.pause(); rightVideo.current.pause();
    leftVideo.current.currentTime = 0; rightVideo.current.currentTime = 0;
    void Promise.allSettled([leftVideo.current.play(), rightVideo.current.play()]);
  }
  return <section aria-label="视频候选对比" className="space-y-3 rounded-lg border p-3 sm:p-4">
    <div><h4 className="font-medium">并排比较视频候选</h4><p className="text-xs text-muted-foreground">先看动作、人物和声音，再决定返修或采用。</p></div>
    <div className="flex flex-wrap gap-2"><select aria-label="左侧候选" value={left.jobRef} onChange={event => setSelectedLeft(event.target.value)} className="min-w-0 rounded-md border bg-background px-2 py-1 text-sm">
      {completed.map((job, index) => <option key={job.jobRef} value={job.jobRef}>候选 {index + 1} · {new Date(job.createdAt).toLocaleString('zh-CN')}</option>)}
    </select><select aria-label="右侧候选" value={right.jobRef} onChange={event => setSelectedRight(event.target.value)} className="min-w-0 rounded-md border bg-background px-2 py-1 text-sm">
      {completed.map((job, index) => <option key={job.jobRef} value={job.jobRef}>候选 {index + 1} · {new Date(job.createdAt).toLocaleString('zh-CN')}</option>)}
    </select><Button size="sm" variant="outline" disabled={same} onClick={replayBoth}>从头一起播放</Button></div>
    {same ? <p role="status" className="text-sm text-amber-800">请选择两条不同的视频。</p> : <>
      <p className="text-xs">输入差异：{changed.length ? changed.join('、') : '已记录的提示词、工作流和参考素材相同'}。随机种子及云端运行环境仍需核对，不能仅凭此视为严格 A/B。</p>
      <div className="grid gap-3 xl:grid-cols-2"><VideoSide data={data} job={left} scopeRef={scopeRef} videoRef={leftVideo} /><VideoSide data={data} job={right} scopeRef={scopeRef} videoRef={rightVideo} /></div>
    </>}
  </section>;
}
