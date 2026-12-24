import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { directorClock, directorPositionAt, type DirectorClip } from './director-playlist';
import { shotRangeText } from './director-model';

export function DirectorTimeline({ clips, active, selected, position, onLocate, sequenceTitle }: {
  clips: DirectorClip[]; active: DirectorClip | undefined; selected: number; position: number;
  onLocate(clip: DirectorClip, time: number, autoplay?: boolean, shotIndex?: number): void; sequenceTitle: string | undefined;
}) {
  const scroll = useRef<HTMLDivElement>(null), [zoom, setZoom] = useState(1);
  const total = clips.reduce((sum, clip) => sum + clip.duration, 0), axis = Math.max(1, total);
  const globalPosition = (active?.start ?? 0) + position, count = clips.reduce((sum, clip) => sum + clip.shots.length, 0);
  const percent = (value: number) => `${value / axis * 100}%`;
  useEffect(() => {
    const node = scroll.current; if (!node) return;
    const point = 78 + (node.scrollWidth - 102) * globalPosition / axis;
    if (point < node.scrollLeft + 78 || point > node.scrollLeft + node.clientWidth - 24) node.scrollLeft = Math.max(0, point - node.clientWidth / 2);
  }, [globalPosition, axis, zoom]);
  return <section className="director-timeline" aria-label="全片分镜时间线">
    <header className="director-panel-heading"><strong title={sequenceTitle}>全片时间线 <small>{clips.length} 段 · {count} 镜</small></strong><div className="director-timeline-tools">
      <Button size="xs" variant="ghost" aria-label="缩小时间线" disabled={zoom === 1} onClick={() => setZoom(value => Math.max(1, value - 1))}>−</Button>
      <Button size="xs" variant="ghost" onClick={() => setZoom(1)}>全览</Button>
      <Button size="xs" variant="ghost" aria-label="放大时间线" disabled={zoom === 6} onClick={() => setZoom(value => Math.min(6, value + 1))}>＋</Button>
    </div></header>
    <div ref={scroll} className="director-timeline-scroll"><div className="director-timeline-body" style={{ width: `${zoom * 100}%` }}>
      <div className="director-track-row"><span>全片时间</span><div className="director-ruler">
        {[0, axis / 4, axis / 2, axis * .75, axis].map((time, i) => <span key={i} style={{ left: percent(time) }}>{directorClock(time)}</span>)}
        <input type="range" min={0} max={axis} step={.01} value={Math.min(axis, globalPosition)} disabled={!total} aria-label="在全片时间线上定位播放位置" aria-valuetext={directorClock(globalPosition)} onChange={event => {
          const target = directorPositionAt(clips, Number(event.target.value)); if (target) onLocate(target.clip, target.time, false, target.shotIndex);
        }} />
      </div></div>
      <div className="director-track-row"><span>最新视频</span><div className="director-sequence-lane">{clips.map((clip, index) => clip.duration > 0 && <button key={clip.segment.key} type="button" aria-label={`定位第 ${index + 1} 段：${clip.segment.title}`} aria-pressed={clip.mediaKey === active?.mediaKey}
        title={`${index + 1} · ${clip.segment.title} · ${clip.segment.video ? '最新可播放' : '尚未生成'}`} data-pending={!clip.segment.video || undefined}
        style={{ left: percent(clip.start), width: percent(clip.duration) }} onClick={() => onLocate(clip, 0)}><b>{String(index + 1).padStart(2, '0')}</b><span>{clip.segment.title}</span></button>)}</div></div>
      <div className="director-track-row"><span>分镜</span><div className="director-shot-lane">{clips.flatMap((clip, segmentIndex) => clip.shots.filter(shot => shot.durationSeconds > 0).map(shot => {
        const index = clip.shots.indexOf(shot), label = `${segmentIndex + 1}.${index + 1}`;
        return <button key={`${clip.mediaKey}:${index}`} type="button" title={`${label} · ${shot.shot?.title ?? '历史分镜'} · 本段 ${shotRangeText(shot)}`}
          aria-label={`定位第 ${segmentIndex + 1} 段分镜 ${index + 1}：${shot.shot?.title ?? '历史分镜'}`} aria-pressed={clip.mediaKey === active?.mediaKey && index === selected}
          style={{ left: percent(clip.start + shot.startSeconds), width: percent(shot.durationSeconds) }} onClick={() => onLocate(clip, shot.startSeconds, false, index)}><b>{label}</b><span>{shot.shot?.title}</span></button>;
      }))}<span className="director-playhead" style={{ left: percent(globalPosition) }} /></div></div>
    </div></div>
    {clips.some(clip => clip.duration === 0 || !clip.details) && <div className="director-unresolved-clips">{clips.map((clip, index) => (clip.duration === 0 || !clip.details) && <Button key={clip.segment.key} size="xs" variant="outline" onClick={() => onLocate(clip, 0)}>{String(index + 1).padStart(2, '0')} · {clip.segment.title} · {clip.segment.latestPlan ? '分镜待读取' : '待安排'}</Button>)}</div>}
    <footer>按片段顺序连看原片；点击分镜定位。{clips.some(clip => clip.segment.video && !clip.measured) ? '部分时长待读取。' : ''}分镜区间来自保存方案，实际切点需回看校准。</footer>
  </section>;
}
