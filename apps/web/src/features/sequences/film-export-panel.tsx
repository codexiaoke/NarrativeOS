import { useEffect, useState } from 'react';
import type { ProductionReadOutput, SequenceRecord } from '@narrativeos/contracts/production';
import { ProductionReadOutputSchema, ProductionWriteOutputSchema } from '@narrativeos/contracts/production';
import { FilmReadinessOutputSchema, FilmPreviewReadOutputSchema, type FilmPreviewReadOutput, type FilmReadiness, type FilmSettings, type FilmFormat, type FilmExportSubmitInput, type FilmExportCancelInput } from '@narrativeos/contracts/films';
import { api, ApiError } from '../../lib/api-client';
import { Button } from '@/components/ui/button';
const names: Record<string, string> = { queued: '等待制作', rendering: '正在导出', succeeded: '成片已导出', failed: '导出失败', cancelled: '已取消' };
const sizes = [{ label: '横版 720p', width: 1280, height: 720 }, { label: '竖版 720p', width: 720, height: 1280 }, { label: '横版 1080p', width: 1920, height: 1080 }, { label: '竖版 1080p', width: 1080, height: 1920 }];
export function FilmExportPanel({ scopeRef, sequence, data, blocked, onChanged, onLockedChange }: { scopeRef: string; sequence: SequenceRecord; data: ProductionReadOutput; blocked: boolean; onChanged(): void; onLockedChange(ref: string, value: boolean): void }) {
  const [outputsOpen, setOutputsOpen] = useState(false);
  const [readiness, setReadiness] = useState<FilmReadiness>(); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const [settings, setSettings] = useState<FilmSettings>({ width: 1280, height: 720, fps: 24, fit: 'contain' });
  const [pending, setPending] = useState<{ action: 'submit' | 'cancel' | 'retry' | 'preview/submit'; input: FilmExportSubmitInput | FilmExportCancelInput }>();
  const [previews, setPreviews] = useState<FilmPreviewReadOutput['previews']>([]);
  useEffect(() => { const controller = new AbortController(); void api('/api/films/preview/read', { scopeRef, sequenceRef: sequence.sequenceRef }, FilmPreviewReadOutputSchema, controller.signal).then(result => setPreviews(result.previews)).catch(error => { if (!controller.signal.aborted) setError(error.message); }); return () => controller.abort(); }, [scopeRef, sequence.sequenceRef, data.revision]);
  useEffect(() => { const controller = new AbortController(); void api('/api/films/readiness', {}, FilmReadinessOutputSchema, controller.signal).then(setReadiness).catch(error => { if (!controller.signal.aborted) setError(error.message); }); return () => controller.abort(); }, []);
  useEffect(() => { onLockedChange(sequence.sequenceRef, busy || !!pending); return () => onLockedChange(sequence.sequenceRef, false); }, [busy, pending, sequence.sequenceRef, onLockedChange]);
  const rows = data.filmExports.filter(row => row.sequenceRef === sequence.sequenceRef).toReversed();
  const reviewed = !data.sequenceReviews.some(row => row.ref === sequence.sequenceRef);
  const hasVideos = sequence.entries.every(row => row.kind === 'black' || !!row.jobRef);
  const disabled = blocked || busy || !!pending;
  async function write(request: NonNullable<typeof pending>) {
    const operation = pending ?? request; setPending(operation); setBusy(true); setError('');
    try { await api(`/api/films/${operation.action}`, operation.input, ProductionWriteOutputSchema); setPending(undefined); onChanged(); }
    catch (error) { if (error instanceof ApiError && error.status >= 400 && error.status < 500) { setPending(undefined); if (error.status === 409) onChanged(); } setError(error instanceof Error ? error.message : '导出操作暂时无法完成。'); }
    finally { setBusy(false); }
  }
  async function submit(format: FilmFormat, preview = false) {
    setBusy(true); setError('');
    try {
      const current = await api('/api/production/read', { scopeRef }, ProductionReadOutputSchema), latest = current.sequences.filter(row => row.sequenceRef === sequence.sequenceRef).sort((a, b) => b.version - a.version)[0];
      if (!latest || latest.version !== sequence.version) { onChanged(); throw new Error('剪辑已有新版，请读取后确认再导出。'); }
      await write({ action: preview ? 'preview/submit' : 'submit', input: { scopeRef, expectedProductionRevision: current.revision, idempotencyKey: crypto.randomUUID(), sequenceRef: sequence.sequenceRef, expectedSequenceVersion: sequence.version, settings, ...(!preview ? { format } : {}) } });
    } catch (error) { setError(error instanceof Error ? error.message : '暂时无法读取剪辑。'); } finally { setBusy(false); }
  }
  return <section aria-label={`${sequence.title}成片导出`} className="film-export-panel space-y-4">
    <h5 className="font-medium">导出成片</h5><p className="text-xs text-muted-foreground">选择画幅与输出格式，保留原声及已保存的字幕、图文和音轨。</p>
    {readiness && !readiness.ready && <p className="text-xs text-muted-foreground">{readiness.message}</p>}
    {error && <p role="alert" className="text-sm text-amber-300">{error}</p>}
    {pending && !busy && <Button size="sm" onClick={() => void write(pending)}>核对并重试导出操作</Button>}
    <fieldset disabled={disabled} className="film-export-controls">
      <label className="text-sm">画幅<select aria-label="成片画幅" className="ml-2 rounded-md border bg-background p-1" value={`${settings.width}x${settings.height}`} onChange={event => { const size = sizes.find(row => `${row.width}x${row.height}` === event.target.value)!; setSettings({ ...settings, width: size.width, height: size.height }); }}>{sizes.map(row => <option key={row.label} value={`${row.width}x${row.height}`}>{row.label}</option>)}</select></label>
      <label className="text-sm">帧率<select aria-label="成片帧率" className="ml-2 rounded-md border bg-background p-1" value={settings.fps} onChange={event => setSettings({ ...settings, fps: Number(event.target.value) as 24 | 25 | 30 })}>{[24, 25, 30].map(value => <option key={value} value={value}>{value} 帧</option>)}</select></label>
      <label className="text-sm">适配<select aria-label="成片画幅适配" className="ml-2 rounded-md border bg-background p-1" value={settings.fit} onChange={event => setSettings({ ...settings, fit: event.target.value as FilmSettings['fit'] })}><option value="contain">完整画面，空处黑边</option><option value="crop">居中裁切，填满画幅</option></select></label>
      <Button size="sm" disabled={!readiness?.ready || !reviewed || !hasVideos} onClick={() => void submit('mp4')}>导出 MP4</Button>
      <Button size="sm" variant="outline" disabled={!readiness?.ready || !reviewed || !hasVideos} onClick={() => void submit('otio_bundle')}>导出剪辑工程</Button>
      <Button size="sm" variant="outline" disabled={!readiness?.ready} onClick={() => void submit('mp4', true)}>一键组装原声预览</Button>
    </fieldset>
    <details className="workspace-disclosure film-export-help"><summary>导出与讨论预览说明</summary><p className="text-xs text-muted-foreground">剪辑工程包包含 OTIO 时间轴、独立音轨、素材和 SRT。字幕与图文以透明图片分轨保留样式，另附原文供编辑；解压后导入支持 OTIO 的剪辑软件。</p>
    <p className="text-xs text-muted-foreground">讨论预览按已保存顺序和选定视频组装，缺段保留文字黑场；只使用素材原声，无音轨素材静音，不加入试读或正式后期音轨。预览不会生成缺段或采用候选。</p></details>
    {(!reviewed || !hasVideos) && <p className="text-xs text-amber-300">{!reviewed ? '剪辑的依赖已变化，请编辑并复核后保存。' : '还有占位镜头，请先选择真实视频素材。'}</p>}
    {!!rows.length && <details className="workspace-disclosure" onToggle={event => setOutputsOpen(event.currentTarget.open)}><summary>导出记录 · {rows.length} 项{rows.some(row => !['succeeded', 'failed', 'cancelled'].includes(row.status)) ? ' · 处理中' : ''}</summary>{outputsOpen && rows.map(row => <article key={row.exportRef} className="space-y-2 rounded-md bg-muted/30 p-2">
      <p className="text-sm">{row.title}</p>
      <p role="status" className="text-sm font-medium">{row.status === 'succeeded' && row.format === 'otio_bundle' ? '工程已导出' : names[row.status]} · {row.format === 'otio_bundle' ? '剪辑工程' : 'MP4'} · 剪辑第 {row.sequenceVersion} 版{row.needsReview ? ' · 剪辑已有更新' : ''}</p>
      <p className="text-xs text-muted-foreground">{row.stage}</p>
      {previews.filter(preview => preview.exportRef === row.exportRef).map(preview => <div key={preview.exportRef} className="space-y-1 text-xs text-muted-foreground">
        <p>讨论预览 · 原声来源 {preview.originalSources.length} 段 · 缺段 {preview.missingEntries.length} 段</p>
        {preview.missingEntries.map(entry => <p key={entry.entryRef} className="text-amber-300">待制作：{entry.title} · {entry.atSeconds.toFixed(2)}–{(entry.atSeconds + entry.durationSeconds).toFixed(2)} 秒 · {entry.reason === 'unselected' ? '未选择视频' : entry.reason === 'unfinished' ? '任务尚未成功' : '原素材缺失'}</p>)}
        <details><summary className="cursor-pointer">查看准确原声素材来源</summary>{preview.originalSources.map(source => <p key={source.entryRef}><a className="underline" href={`/api/production/video/${encodeURIComponent(source.jobRef)}?scopeRef=${encodeURIComponent(scopeRef)}`} target="_blank" rel="noreferrer">{source.title}</a> · 入点 {source.sourceInSeconds.toFixed(2)} 秒 · 取用 {source.durationSeconds.toFixed(2)} 秒</p>)}</details>
      </div>)}
      {row.status === 'rendering' && <progress className="w-full" max={1} value={row.progress} aria-label="成片导出进度" />}
      {row.artifact && row.status === 'succeeded' && <>{row.artifact.mimeType === 'video/mp4' && <video controls preload="metadata" className="max-h-[75dvh] w-full rounded-md bg-black" src={`/api/films/files/${encodeURIComponent(row.exportRef)}?scopeRef=${encodeURIComponent(scopeRef)}`} />}<p className="text-xs text-muted-foreground">{row.artifact.durationSeconds.toFixed(2)} 秒 · {row.artifact.width}×{row.artifact.height} · {row.artifact.fps} 帧 · {(row.artifact.sizeBytes / 1024 / 1024).toFixed(1)} MB</p><a className="text-sm underline" href={`/api/films/files/${encodeURIComponent(row.exportRef)}?scopeRef=${encodeURIComponent(scopeRef)}&download=1`}>{row.artifact.mimeType === 'application/zip' ? '下载剪辑工程 ZIP' : '下载成片 MP4'}</a></>}
      {!['succeeded', 'failed', 'cancelled'].includes(row.status) && <Button size="sm" variant="outline" disabled={disabled || row.cancelRequested} onClick={() => void write({ action: 'cancel', input: { scopeRef, exportRef: row.exportRef, expectedProductionRevision: data.revision, idempotencyKey: crypto.randomUUID() } })}>{row.cancelRequested ? '正在取消' : '取消这次导出'}</Button>}
      {['failed', 'cancelled'].includes(row.status) && <Button size="sm" variant="outline" disabled={disabled || row.needsReview || !reviewed} onClick={() => void write({ action: 'retry', input: { scopeRef, exportRef: row.exportRef, expectedProductionRevision: data.revision, idempotencyKey: crypto.randomUUID() } })}>重新导出</Button>}
    </article>)}</details>}
  </section>;
}
