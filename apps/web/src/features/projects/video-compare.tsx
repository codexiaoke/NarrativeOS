import { useRef, useState } from 'react';
import type { ProductionReadOutput } from '@narrativeos/contracts/production';
import { Button } from '@/components/ui/button';
import { VideoInputComparison } from './video-input-comparison';
import { VideoReviewPlayer } from './video-review-player';

type Job = ProductionReadOutput['jobs'][number];
type Plan = ProductionReadOutput['plans'][number];

function planFor(data: ProductionReadOutput, job: Job): Plan | undefined {
  return data.plans.find(item => item.planRef === job.planRef && item.version === job.planVersion);
}

function VideoSide({ data, job, scopeRef, videoRef, muted, label }: {
  data: ProductionReadOutput; job: Job; scopeRef: string; videoRef: React.RefObject<HTMLVideoElement | null>; muted: boolean; label: string;
}) {
  const plan = planFor(data, job);
  const workflow = plan && data.workflows.find(item => item.workflowRef === plan.workflowRef && item.version === plan.workflowVersion);
  const feedback = data.videoFeedbacks?.filter(item => item.jobRef === job.jobRef) ?? [];
  const adopted = data.videoAdoptions?.filter(item => item.planRef === job.planRef && item.planVersion === job.planVersion).at(-1)?.jobRef === job.jobRef;
  return <div className="min-w-0 space-y-2 rounded-lg border bg-background p-3">
    <p className="font-medium">{new Date(job.createdAt).toLocaleString('zh-CN')} · 方案第 {job.planVersion} 版{adopted ? ' · 已采用' : ''}</p>
    <VideoReviewPlayer key={job.jobRef} scopeRef={scopeRef} jobRef={job.jobRef} feedbacks={feedback} videoRef={videoRef} muted={muted} label={label} />
    <p className="text-xs text-muted-foreground">{workflow?.name ?? '工作流'} · {plan?.nativeTimeline?.length ?? plan?.shotPrompts?.length ?? 1} 镜头 · {plan?.references.length ?? 0} 张参考图 · {plan?.mediaReferences?.length ?? 0} 份参考音视频</p>
    {!feedback.length && <p className="text-xs text-muted-foreground">尚无画面或声音反馈</p>}
  </div>;
}

export function VideoCompare({ data, scopeRef }: { data: ProductionReadOutput; scopeRef: string }) {
  const completed = data.jobs.filter(item => item.status === 'succeeded' && item.output);
  const [selectedLeft, setSelectedLeft] = useState('');
  const [selectedRight, setSelectedRight] = useState('');
  const [audioSide, setAudioSide] = useState('left');
  const left = completed.find(item => item.jobRef === selectedLeft) ?? completed.at(-2);
  const right = completed.find(item => item.jobRef === selectedRight) ?? completed.at(-1);
  const leftVideo = useRef<HTMLVideoElement>(null), rightVideo = useRef<HTMLVideoElement>(null);
  if (completed.length < 2 || !left || !right) return null;
  const same = left.jobRef === right.jobRef;
  function replayBoth() {
    if (!leftVideo.current || !rightVideo.current) return;
    leftVideo.current.pause(); rightVideo.current.pause();
    leftVideo.current.muted = audioSide !== 'left'; rightVideo.current.muted = audioSide !== 'right';
    leftVideo.current.currentTime = 0; rightVideo.current.currentTime = 0;
    void Promise.allSettled([leftVideo.current.play(), rightVideo.current.play()]);
  }
  return <section aria-label="视频候选对比" className="space-y-3 rounded-lg border p-3 sm:p-4">
    <div><h4 className="font-medium">并排比较视频候选</h4><p className="text-xs text-muted-foreground">先看动作、人物和声音，再决定返修或采用。</p></div>
    <div className="flex flex-wrap gap-2"><select aria-label="左侧候选" value={left.jobRef} onChange={event => setSelectedLeft(event.target.value)} className="min-w-0 rounded-md border bg-background px-2 py-1 text-sm">
      {completed.map((job, index) => <option key={job.jobRef} value={job.jobRef}>候选 {index + 1} · {new Date(job.createdAt).toLocaleString('zh-CN')}</option>)}
    </select><select aria-label="右侧候选" value={right.jobRef} onChange={event => setSelectedRight(event.target.value)} className="min-w-0 rounded-md border bg-background px-2 py-1 text-sm">
      {completed.map((job, index) => <option key={job.jobRef} value={job.jobRef}>候选 {index + 1} · {new Date(job.createdAt).toLocaleString('zh-CN')}</option>)}
    </select><label className="text-sm">试听原声<select aria-label="比较时试听的原声" value={audioSide} onChange={event => setAudioSide(event.target.value)} className="ml-2 rounded-md border bg-background px-2 py-1"><option value="left">左侧视频</option><option value="right">右侧视频</option><option value="none">静音看画面</option></select></label><Button size="sm" variant="outline" disabled={same} onClick={replayBoth}>从头一起播放</Button></div>
    {same ? <p role="status" className="text-sm text-amber-800">请选择两条不同的视频。</p> : <>
      <VideoInputComparison scopeRef={scopeRef} revision={data.revision} left={{ planRef: left.planRef, planVersion: left.planVersion }} right={{ planRef: right.planRef, planVersion: right.planVersion }} />
      <div className="grid gap-3 xl:grid-cols-2"><VideoSide data={data} job={left} scopeRef={scopeRef} videoRef={leftVideo} muted={audioSide !== 'left'} label="左侧候选视频" /><VideoSide data={data} job={right} scopeRef={scopeRef} videoRef={rightVideo} muted={audioSide !== 'right'} label="右侧候选视频" /></div>
    </>}
  </section>;
}
