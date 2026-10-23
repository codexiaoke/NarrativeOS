import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { ProductionReadOutput } from '@narrativeos/contracts/production';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { secondsText, shotRangeText, videoUrl, type DirectorJob, type DirectorSegment, type DirectorShot } from './director-model';

import { directorClock, type DirectorClip } from './director-playlist';
import { useDirectorPlayback } from './use-director-playback';
import { DirectorTimeline } from './director-timeline';

type Feedback = NonNullable<ProductionReadOutput['videoFeedbacks']>[number];

export function VideoThumbnail({ scopeRef, job, at = 0.1 }: { scopeRef: string; job: DirectorJob; at?: number }) {
  const ref = useRef<HTMLSpanElement>(null), [visible, setVisible] = useState(false), [failed, setFailed] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) { setVisible(true); observer.disconnect(); } });
    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return <span ref={ref} className="director-thumbnail" aria-hidden="true">{visible && !failed
    ? <video src={`${videoUrl(scopeRef, job.jobRef)}#t=${Math.max(0, at)}`} muted playsInline preload="metadata" onError={() => setFailed(true)} /> : <Icon name="production" />}</span>;
}

export function DirectorPlayer({ scopeRef, clips, active, selected, onSelect, onDuration, feedbacks, recordDisabled, onRecord, children, sequenceTitle }: {
  scopeRef: string; clips: DirectorClip[]; active: DirectorClip | undefined; selected: number;
  onSelect(clip: DirectorClip, shotIndex: number): void; onDuration(jobRef: string, duration: number): void;
  feedbacks: Feedback[]; recordDisabled: boolean; onRecord(segment: DirectorSegment, shot: DirectorShot | undefined, at: number): void;
  children?: ReactNode; sequenceTitle: string | undefined;
}) {
  const playback = useDirectorPlayback(clips, active, selected, onSelect, onDuration);
  const { ref } = playback, job = active?.segment.video, shot = active?.shots[selected];
  const total = clips.reduce((sum, clip) => sum + clip.duration, 0), segmentIndex = clips.findIndex(clip => clip.mediaKey === active?.mediaKey);
  function record() {
    if (!active) return;
    const position = ref.current?.currentTime ?? playback.position;
    const at = shot && (position < shot.startSeconds || position >= shot.startSeconds + shot.durationSeconds) ? shot.startSeconds : position;
    playback.navigate(active, at, false, selected); onRecord(active.segment, shot, at);
  }
  return <>
    <section className="director-viewer" aria-label="视频预览">
      <header className="director-panel-heading"><strong>{String(segmentIndex + 1).padStart(2, '0')} · {active?.segment.title ?? '当前片段'}</strong><span>{segmentIndex + 1} / {clips.length} 段 · {job ? '最新可播放' : '等待视频'}</span></header>
      <div className="director-screen">{job?.output ? <video key={active?.mediaKey} ref={ref} src={videoUrl(scopeRef, job.jobRef)} playsInline preload="auto" muted={playback.muted} aria-label="当前最新已完成视频"
        onLoadedMetadata={event => playback.loaded(event.currentTarget)} onTimeUpdate={event => playback.positionChanged(event.currentTarget)}
        onPlay={event => playback.played(event.currentTarget)} onPause={event => playback.paused(event.currentTarget)} onEnded={event => playback.ended(event.currentTarget)} onError={event => playback.failed(event.currentTarget)} />
        : <div className="director-no-video"><Icon name="production" /><strong>本段尚无可播放视频</strong><span>生成完成后自动显示最新结果。</span></div>}</div>
      <div className="director-transport" aria-label="独立播放控制"><span>全片 {directorClock((active?.start ?? 0) + playback.position)} / {directorClock(total)}</span><div>
        <Button size="xs" variant="ghost" disabled={!clips.length} onClick={playback.fromStart}>从头连看</Button>
        <Button size="sm" variant="ghost" aria-label={playback.playing ? '暂停' : '播放'} disabled={!job || playback.range === 'shot' && (!shot || !shot.durationSeconds)} onClick={playback.toggle}>{playback.playing ? 'Ⅱ 暂停' : '▷ 播放'}</Button>
        <div className="director-play-range" aria-label="播放范围">{(['all', 'segment', 'shot'] as const).map(value => <Button key={value} size="xs" variant="ghost" aria-pressed={playback.range === value} disabled={value === 'shot' && !shot?.durationSeconds} onClick={() => playback.changeRange(value)}>{value === 'all' ? '连看' : value === 'segment' ? '本段' : '本镜'}</Button>)}</div>
        <Button size="xs" variant="ghost" disabled={!job} aria-pressed={playback.muted} onClick={() => playback.setMuted(value => !value)}>{playback.muted ? '开启声音' : '静音'}</Button>
      </div></div>
      {playback.error && <p role="alert" className="director-error">{playback.error}{job && <Button size="xs" variant="ghost" onClick={() => ref.current?.load()}>重试读取</Button>}</p>}
      <div className="director-selected-shot"><div><strong>{shot ? `${segmentIndex + 1}.${selected + 1} · ${shot.shot?.title ?? '历史镜头不可用'}` : '当前片段'}</strong><small>本段 {directorClock(playback.position)} / {active?.measured ? directorClock(active.duration) : '待读取'}{shot ? ` · 分镜 ${shotRangeText(shot)}` : ''}</small></div>
        <Button size="sm" variant="secondary" disabled={recordDisabled || !playback.ready || !shot?.durationSeconds} onClick={record}>修改这个分镜</Button></div>
      {children}
    </section>
    <DirectorTimeline clips={clips} active={active} selected={selected} position={playback.position} onLocate={playback.navigate} sequenceTitle={sequenceTitle} />
    {!!feedbacks.length && <details className="director-feedback-list"><summary>本段已记录修改 · {feedbacks.length} 条</summary>{feedbacks.map(feedback => <div key={feedback.feedbackRef}><Button size="xs" variant="outline" disabled={feedback.atSeconds === undefined || !playback.ready} onClick={() => { if (active && feedback.atSeconds !== undefined) playback.navigate(active, feedback.atSeconds); }}>{feedback.atSeconds === undefined ? '整段反馈' : `本段 ${secondsText(feedback.atSeconds)} 秒`}</Button><p>{feedback.description}</p></div>)}</details>}
  </>;
}
