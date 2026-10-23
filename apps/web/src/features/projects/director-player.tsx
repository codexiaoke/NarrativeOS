import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { ProductionReadOutput } from '@narrativeos/contracts/production';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { secondsText, shotRangeText, videoUrl, type DirectorJob, type DirectorShot } from './director-model';

type Feedback = NonNullable<ProductionReadOutput['videoFeedbacks']>[number];
const clock = (value: number) => `${String(Math.floor(value / 60)).padStart(2, '0')}:${(value % 60).toFixed(2).padStart(5, '0')}`;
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

export function DirectorPlayer({ scopeRef, job, timeline, selected, onSelect, feedbacks, recordDisabled, onRecord, children, title }: {
  scopeRef: string; job: DirectorJob | undefined; timeline: DirectorShot[]; selected: number; onSelect(index: number): void;
  feedbacks: Feedback[]; recordDisabled: boolean; onRecord(shot: DirectorShot | undefined, at: number): void; children?: ReactNode; title: string;
}) {
  const ref = useRef<HTMLVideoElement>(null), limit = useRef<number | undefined>(undefined), desired = useRef(0);
  const [position, setPosition] = useState(0), [duration, setDuration] = useState<number>(), [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false), [range, setRange] = useState<'all' | 'shot'>('all'), [error, setError] = useState(''), [ready, setReady] = useState(false);
  const shot = timeline[selected], plannedEnd = Math.max(0, ...timeline.map(row => row.startSeconds + row.durationSeconds));
  const axis = Math.max(duration ?? 0, plannedEnd, 1), end = Math.min(duration ?? Infinity, shot ? shot.startSeconds + shot.durationSeconds : 0);
  const shotPlayable = !!shot && shot.startSeconds < end;
  function seek(value: number) {
    const time = Math.max(0, Math.min(value, duration ?? axis)); desired.current = time; limit.current = undefined;
    const player = ref.current; player?.pause(); if (player && player.readyState >= 1) player.currentTime = time;
    setPosition(time);
  }
  function select(index: number) { onSelect(index); seek(timeline[index]?.startSeconds ?? 0); }
  function togglePlay() {
    const player = ref.current; if (!player || !ready) return;
    if (!player.paused) { player.pause(); return; }
    if (range === 'shot' && shot && shotPlayable) {
      if (player.currentTime < shot.startSeconds || player.currentTime >= end - .02) player.currentTime = shot.startSeconds;
      limit.current = end;
    } else { limit.current = undefined; if (player.ended || player.currentTime >= player.duration - .02) player.currentTime = 0; }
    void player.play().catch(() => setError('播放未能开始，请重试。'));
  }
  useEffect(() => {
    if (!playing) return;
    let frame: number;
    function tick() {
      const player = ref.current; if (!player || player.paused) return;
      if (limit.current !== undefined && player.currentTime >= limit.current - .01) {
        player.pause(); player.currentTime = Math.max(0, limit.current - .01); limit.current = undefined;
      }
      setPosition(player.currentTime); frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick); return () => cancelAnimationFrame(frame);
  }, [playing]);
  function record() { ref.current?.pause(); const at = shot && (position < shot.startSeconds || position >= shot.startSeconds + shot.durationSeconds) ? shot.startSeconds : position; seek(at); onRecord(shot, at); }
  function seekFeedback(feedback: Feedback) {
    if (feedback.atSeconds === undefined) return;
    const index = timeline.findIndex(row => feedback.atSeconds! >= row.startSeconds && feedback.atSeconds! < row.startSeconds + row.durationSeconds);
    if (index >= 0) onSelect(index); seek(feedback.atSeconds);
  }
  return <>
    <section className="director-viewer" aria-label="视频预览">
      <header className="director-panel-heading"><strong>{title}</strong><span>{job ? '最新可播放' : '等待视频'}</span></header>
      <div className="director-screen">{job?.output ? <video ref={ref} src={videoUrl(scopeRef, job.jobRef)} playsInline preload="metadata" muted={muted} aria-label="当前最新已完成视频"
        onLoadedMetadata={event => { const player = event.currentTarget; if (Number.isFinite(player.duration)) { setDuration(player.duration); player.currentTime = Math.min(desired.current, player.duration); } setReady(true); setError(''); }}
        onTimeUpdate={event => { const player = event.currentTarget; setPosition(player.currentTime); if (range === 'all' && !player.paused) { const index = timeline.findIndex(row => player.currentTime >= row.startSeconds && player.currentTime < row.startSeconds + row.durationSeconds); if (index >= 0 && index !== selected) onSelect(index); } }} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)}
        onError={() => { setReady(false); setError('视频暂不可读取，请核对原片是否完整保存。'); }} />
        : <div className="director-no-video"><Icon name="production" /><strong>这里将显示生成的视频</strong><span>可先查看分镜、提示词与输入图。</span></div>}</div>
      <div className="director-transport" aria-label="独立播放控制"><span>{clock(position)} / {duration === undefined ? '待读取' : clock(duration)}</span><div>
        <Button size="sm" variant="ghost" aria-label={playing ? '暂停' : '播放'} disabled={!ready || range === 'shot' && !shotPlayable} onClick={togglePlay}>{playing ? 'Ⅱ 暂停' : '▷ 播放'}</Button>
        <div className="director-play-range" aria-label="播放范围">{(['all', 'shot'] as const).map(value => <Button key={value} size="xs" variant="ghost" aria-pressed={range === value} disabled={value === 'shot' && !shot} onClick={() => { setRange(value); if (value === 'shot' && shot) seek(shot.startSeconds); else { ref.current?.pause(); limit.current = undefined; } }}>{value === 'all' ? '整段' : '本镜'}</Button>)}</div>
        <Button size="xs" variant="ghost" disabled={!job} aria-pressed={muted} onClick={() => setMuted(value => !value)}>{muted ? '开启声音' : '静音'}</Button>
      </div></div>
      {error && <p role="alert" className="director-error">{error}<Button size="xs" variant="ghost" onClick={() => ref.current?.load()}>重试读取</Button></p>}
      <div className="director-filmstrip" aria-label="分镜预览">{timeline.map((row, index) => <button type="button" key={`${row.shotRef}:${index}`} aria-label={`定位分镜 ${index + 1}：${row.shot?.title ?? '历史镜头不可用'}`} aria-pressed={selected === index} onClick={() => select(index)}>
        {job && <VideoThumbnail scopeRef={scopeRef} job={job} at={Math.max(0, Math.min((duration ?? axis) - .01, row.startSeconds + .05))} />}<span>{String(index + 1).padStart(2, '0')} · {row.shot?.title ?? '历史镜头不可用'}</span><small>{shotRangeText(row)}</small>
      </button>)}</div>
      <div className="director-selected-shot"><div><strong>{shot ? `${String(selected + 1).padStart(2, '0')} · ${shot.shot?.title ?? '历史镜头不可用'}` : '当前视频'}</strong>{shot && <small>{shotRangeText(shot)} · 计划区间</small>}</div>
        <Button size="sm" variant="secondary" disabled={recordDisabled || !ready || !!shot && !shotPlayable} onClick={record}>修改这个分镜</Button></div>
      {children}
    </section>
    <section className="director-timeline" aria-label="导演时间线">
      <header className="director-panel-heading"><strong>导演时间线</strong><span>{timeline.length} 个分镜 · 1 个生成段</span></header>
      <div className="director-timeline-body"><div className="director-track-row"><span>秒</span><div className="director-ruler">
        {[0, axis / 4, axis / 2, axis * .75, axis].map((time, i) => <span key={i} style={{ left: `${time / axis * 100}%` }}>{secondsText(time)}</span>)}
        <input type="range" min={0} max={axis} step={.01} value={position} disabled={!job || !ready} aria-label="在导演时间线上定位播放位置" aria-valuetext={`${secondsText(position)} 秒`} onChange={event => { const time = Number(event.target.value); seek(time); const index = timeline.findIndex(row => time >= row.startSeconds && time < row.startSeconds + row.durationSeconds); if (index >= 0) onSelect(index); }} />
      </div></div>
      <div className="director-track-row"><span>当前视频</span><div className="director-video-lane"><strong>{job ? title : '尚无可播放结果'}</strong><small>{duration === undefined ? '待读取' : `${secondsText(duration)} 秒`}</small></div></div>
      <div className="director-track-row"><span>分镜计划</span><div className="director-shot-lane">{timeline.map((row, index) => <button key={`${row.shotRef}:${index}`} type="button" title={`${row.shot?.title ?? '分镜'} · ${shotRangeText(row)}`} aria-label={`时间线分镜 ${index + 1}`} aria-pressed={index === selected} style={{ left: `${row.startSeconds / axis * 100}%`, width: `${row.durationSeconds / axis * 100}%` }} onClick={() => select(index)}><b>{String(index + 1).padStart(2, '0')}</b><span>{row.shot?.title}</span></button>)}<span className="director-playhead" style={{ left: `${position / axis * 100}%` }} /></div></div>
      {!!timeline.some(row => (row.contextOverlapSeconds ?? 0) > 0) && <div className="director-track-row"><span>续接上下文</span><div className="director-context-lane">{timeline.filter(row => (row.contextOverlapSeconds ?? 0) > 0).map((row, i) => <span key={i} style={{ left: `${row.startSeconds / axis * 100}%`, width: `${(row.contextOverlapSeconds ?? 0) / axis * 100}%` }} />)}</div></div>}
      </div><footer>分镜区间来自生成方案；实际切点需回看校准。</footer>
      {!!feedbacks.length && <details className="director-feedback-list"><summary>已记录修改 · {feedbacks.length} 条</summary>{feedbacks.map(feedback => <div key={feedback.feedbackRef}><Button size="xs" variant="outline" disabled={feedback.atSeconds === undefined || !ready} onClick={() => seekFeedback(feedback)}>{feedback.atSeconds === undefined ? '整段反馈' : `${secondsText(feedback.atSeconds)} 秒`}</Button><p>{feedback.description}</p></div>)}</details>}
    </section>
  </>;
}
