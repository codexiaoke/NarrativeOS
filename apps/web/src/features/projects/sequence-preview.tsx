import { useEffect, useRef, useState } from 'react';
import type { SequenceRecord, ShotSaveInput } from '@narrativeos/contracts/production';
import { Button } from '@/components/ui/button';
import { locateSequenceEntry, sequenceDuration } from './sequence-timeline';

type Shot = Pick<ShotSaveInput, 'title' | 'action'> & { shotRef: string };
const clock = (seconds: number) => `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${Math.floor(seconds % 60).toString().padStart(2, '0')}.${Math.floor((seconds % 1) * 10)}`;

export function SequencePreview({ sequence, scopeRef, shots, reviewReasons }: {
  sequence: SequenceRecord; scopeRef: string; shots: Shot[]; reviewReasons: string[];
}) {
  const total = sequenceDuration(sequence.entries);
  const [position, setPosition] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [mediaError, setMediaError] = useState('');
  const video = useRef<HTMLVideoElement>(null);
  const located = locateSequenceEntry(sequence.entries, position);
  const entry = located?.entry;
  const shot = entry?.kind === 'shot' ? shots.find(item => item.shotRef === entry.shotRef) : undefined;

  useEffect(() => { setPosition(0); setPlaying(false); setMediaError(''); }, [sequence.sequenceRef, sequence.version]);
  useEffect(() => {
    if (!playing) return;
    let previous = performance.now(), frame = 0;
    const advance = (now: number) => {
      const elapsed = Math.min((now - previous) / 1000, 0.25);
      previous = now;
      if (entry?.kind === 'shot' && entry.jobRef) {
        const source = video.current;
        if (source && source.readyState >= 2 && located) setPosition(Math.min(total, located.startSeconds + entry.durationSeconds,
          located.startSeconds + Math.max(0, source.currentTime - entry.sourceInSeconds)));
      } else setPosition(current => Math.min(total, current + elapsed));
      frame = requestAnimationFrame(advance);
    };
    frame = requestAnimationFrame(advance);
    return () => cancelAnimationFrame(frame);
  }, [playing, total, entry?.entryRef, located?.startSeconds]);
  useEffect(() => { if (position >= total && playing) setPlaying(false); }, [position, total, playing]);
  useEffect(() => {
    const node = video.current;
    if (!node || !located || entry?.kind !== 'shot' || !entry.jobRef) return;
    const target = entry.sourceInSeconds + located.localSeconds;
    if (Math.abs(node.currentTime - target) > 0.25) node.currentTime = target;
    if (playing) void node.play().catch(() => setPlaying(false));
    else node.pause();
  }, [entry?.entryRef, entry?.kind === 'shot' ? entry.jobRef : undefined, playing]);

  const seek = (seconds: number) => {
    setPosition(seconds); setMediaError('');
    const target = locateSequenceEntry(sequence.entries, seconds);
    if (target && target.entry.entryRef === entry?.entryRef && target.entry.kind === 'shot' && video.current)
      video.current.currentTime = target.entry.sourceInSeconds + target.localSeconds;
  };
  const activeSounds = sequence.soundCues.filter(cue => Math.abs(cue.atSeconds - position) < 0.7);
  return <article className="sequence-preview space-y-3">
    <div className="flex flex-wrap items-start justify-between gap-2"><div><h4 className="font-medium">{sequence.title}</h4><p className="text-xs text-muted-foreground">第 {sequence.version} 版 · 目标 {clock(total)} · {sequence.entries.length} 段</p></div>
      {reviewReasons.length > 0 && <span className="text-xs text-amber-300">剧本或镜头已变化，请复核这份方案</span>}</div>
    <div className="relative flex aspect-video items-center justify-center overflow-hidden rounded-md bg-black text-center text-white">
      {entry?.kind === 'shot' && entry.jobRef ? <video ref={video} className="h-full w-full object-contain" playsInline preload="metadata"
        src={`/api/production/video/${encodeURIComponent(entry.jobRef)}?scopeRef=${encodeURIComponent(scopeRef)}`}
        onLoadedMetadata={event => {
          const source = event.currentTarget;
          if (entry.sourceInSeconds + entry.durationSeconds > source.duration + 0.05) {
            setMediaError('这段视频长度不足，素材入点和使用时长需要调整。'); setPlaying(false);
          } else {
            source.currentTime = entry.sourceInSeconds + (located?.localSeconds ?? 0);
            if (playing) void source.play().catch(() => setPlaying(false));
          }
        }} onEnded={event => {
          if (entry.sourceInSeconds + entry.durationSeconds > event.currentTarget.duration + 0.05) {
            setMediaError('视频素材提前结束，请缩短使用时长或调整入点。'); setPlaying(false);
          }
        }}
        onError={() => { setMediaError('这段视频暂时无法读取。'); setPlaying(false); }} />
        : entry?.kind === 'shot' ? <div className="space-y-2 p-6"><p className="text-lg font-medium">{shot?.title ?? '待制作镜头'}</p><p className="max-w-lg text-sm text-white/70">{shot?.action ?? '尚无可预览的视频素材'}</p><p className="text-xs text-white/50">占位预演 · 没有提交生成</p></div>
          : <p className="text-sm text-white/60">黑场</p>}
    </div>
    {mediaError && <p role="alert" className="text-sm text-amber-300">{mediaError}</p>}
    <div className="flex flex-wrap items-center gap-3"><Button size="sm" variant="outline" disabled={!!mediaError} onClick={() => { if (position >= total) seek(0); setPlaying(value => !value); }}>{playing ? '暂停' : '播放预演'}</Button>
      <input aria-label="预演时间" className="sequence-scrubber min-w-40 flex-1" type="range" min="0" max={total} step="0.05" value={position} onChange={event => seek(Number(event.target.value))} />
      <span className="font-mono text-xs tabular-nums">{clock(position)} / {clock(total)}</span></div>
    <div className="sequence-steps" aria-label="镜头顺序">{sequence.entries.map((item, index) => <button key={item.entryRef} type="button"
      className="sequence-step" aria-current={index === located?.index ? 'step' : undefined}
      onClick={() => seek(sequence.entries.slice(0, index).reduce((sum, row) => sum + row.durationSeconds, 0))}>
      {index + 1}. {item.kind === 'black' ? '黑场' : shots.find(row => row.shotRef === item.shotRef)?.title ?? '待制作镜头'} · {item.durationSeconds} 秒
    </button>)}</div>
    {activeSounds.length > 0 && <p className="text-xs text-muted-foreground">声音要求：{activeSounds.map(cue => cue.description).join('；')}（请听素材原声核对）</p>}
    {sequence.postProduction?.subtitles.filter(row => row.atSeconds <= position && row.atSeconds + row.durationSeconds > position).map(row => <p key={row.subtitleRef} className="whitespace-pre-wrap rounded-md bg-muted/40 p-2 text-sm">字幕预览：{row.text}</p>)}
    {sequence.postProduction && <p className="text-xs text-muted-foreground">已保存 {sequence.postProduction.subtitles.length} 条字幕、{sequence.postProduction.graphics.length} 项图文、{sequence.postProduction.audioOverlays.length} 份新增音轨。</p>}
    <p className="text-xs text-muted-foreground">预演按素材入点播放原声，字幕在下面显示；实际字幕布局、图文与新增音轨请查看导出的成片。</p>
  </article>;
}
