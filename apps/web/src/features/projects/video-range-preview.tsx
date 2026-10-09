import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
export function VideoRangePreview({ scopeRef, jobRef, start, duration, label }: { scopeRef: string; jobRef: string; start: number; duration: number; label: string }) {
  const player = useRef<HTMLVideoElement>(null), [error, setError] = useState('');
  const end = start + duration;
  useEffect(() => { setError(''); if (player.current) { player.current.pause(); player.current.currentTime = start; } }, [jobRef, start, duration]);
  function play() {
    const video = player.current; if (!video) return;
    if (Number.isFinite(video.duration) && end > video.duration + 0.05) { setError('这段取用范围超过实际视频长度，请重新核对方案。'); return; }
    video.currentTime = start; void video.play().catch(() => setError('暂时无法播放，请打开原片核对。'));
  }
  return <div className="space-y-2 rounded border p-2"><p className="text-xs font-medium">{label} · 原片{start.toFixed(3)}–{end.toFixed(3)}秒</p>
    <video ref={player} controls preload="metadata" className="max-h-64 w-full rounded bg-black" src={`/api/production/video/${encodeURIComponent(jobRef)}?scopeRef=${encodeURIComponent(scopeRef)}`}
      onLoadedMetadata={() => { if (player.current) player.current.currentTime = start; }}
      onTimeUpdate={() => { const video = player.current; if (video && !video.paused && video.currentTime >= end) { video.pause(); video.currentTime = end; } }}
      onPlay={() => { const video = player.current; if (video && (video.currentTime < start || video.currentTime >= end)) video.currentTime = start; }} />
    <div className="flex flex-wrap items-center gap-2"><Button type="button" size="sm" variant="outline" onClick={play}>播放所选范围</Button><a className="text-xs underline" href={`/api/production/video/${encodeURIComponent(jobRef)}?scopeRef=${encodeURIComponent(scopeRef)}`} target="_blank" rel="noopener noreferrer">打开完整原片</a></div>{error && <p role="alert" className="text-xs text-destructive">{error}</p>}
  </div>;
}
