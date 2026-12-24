import { useState } from 'react';
import { VideoInspectOutputSchema, type VideoInspectOutput } from '@narrativeos/contracts/production/inspection';
import { api } from '@/lib/api-client';
import { Button } from '@/components/ui/button';
export function VideoInspection({ scopeRef, jobRef }: { scopeRef: string; jobRef: string }) {
  const [times, setTimes] = useState(''), [start, setStart] = useState(''), [length, setLength] = useState('');
  const [data, setData] = useState<VideoInspectOutput>(), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  async function inspect() {
    setError(''); const frameTimes = times.trim() ? times.split(/[,，\s]+/).filter(Boolean).map(Number) : [];
    if (frameTimes.length > 8 || frameTimes.some(at => !Number.isFinite(at) || at < 0 || at > 600) || new Set(frameTimes).size !== frameTimes.length) { setError('请填写最多8个不同的秒数，范围0至600。'); return; }
    const audio = start.trim() || length.trim() ? { startSeconds: Number(start), durationSeconds: Number(length) } : undefined;
    if (audio && (!start.trim() || !length.trim() || !Number.isFinite(audio.startSeconds) || audio.startSeconds < 0 || !Number.isFinite(audio.durationSeconds) || audio.durationSeconds <= 0 || audio.durationSeconds > 30)) { setError('试听需同时填写起点与0至30秒的片长。'); return; }
    setBusy(true);
    try { setData(await api('/api/production/video/inspect', { scopeRef, jobRef, frameTimes, ...(audio ? { audio } : {}) }, VideoInspectOutputSchema)); }
    catch (error) { setError(error instanceof Error ? error.message : '无法提取声画。'); } finally { setBusy(false); }
  }
  const url = (hash: string) => `/api/production/inspection/${data!.inspectionRef}/${hash}?scopeRef=${encodeURIComponent(scopeRef)}&jobRef=${encodeURIComponent(jobRef)}`;
  return <details className="space-y-2 rounded-md border p-2"><summary className="cursor-pointer text-sm">抽帧与原声试听</summary>
    <form className="mt-3 space-y-2" onSubmit={event => { event.preventDefault(); void inspect(); }}>
      <label className="block text-xs">抽帧秒数（逗号分隔，可留空查看实际信息）<input aria-label="抽帧秒数" value={times} maxLength={150} onChange={event => setTimes(event.target.value)} className="mt-1 w-full rounded border bg-background p-2" /></label>
      <div className="flex flex-wrap gap-2"><label className="text-xs">试听起点<input aria-label="试听起点" type="number" min={0} step="0.1" value={start} onChange={event => setStart(event.target.value)} className="block w-28 rounded border bg-background p-2" /></label><label className="text-xs">试听秒数<input aria-label="试听秒数" type="number" min={0.1} max={30} step="0.1" value={length} onChange={event => setLength(event.target.value)} className="block w-28 rounded border bg-background p-2" /></label><Button size="sm" type="submit" disabled={busy}>{busy ? '提取中…' : '提取声画'}</Button></div>
    </form>{error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {data && <><p className="text-xs">实际 {data.durationSeconds.toFixed(2)} 秒 · {data.width}×{data.height} · {data.fps.toFixed(2)} fps · {data.hasAudio ? '有原生音轨' : '无音轨'}</p><div className="grid gap-2 sm:grid-cols-2">{data.artifacts.map((row, index) => <figure key={`${row.sha256}:${index}`} className="space-y-1">{row.mimeType === 'image/jpeg' ? <a href={url(row.sha256)} target="_blank" rel="noopener noreferrer"><img src={url(row.sha256)} alt={`${row.atSeconds}秒画面`} className="w-full rounded" /></a> : <audio controls src={url(row.sha256)} className="w-full" />}<figcaption className="text-xs">{row.atSeconds} 秒{row.durationSeconds !== undefined ? `起 · ${row.durationSeconds}秒原声` : '画面'}</figcaption></figure>)}</div></>}
  </details>;
}
