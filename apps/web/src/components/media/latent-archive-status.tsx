import { useState } from 'react';
import { LatentInspectOutputSchema, type LatentInspectOutput } from '@narrativeos/contracts/production';
import { api } from '@/lib/api-client';
import { Button } from '@/components/ui/button';
export function LatentArchiveStatus({ scopeRef, jobRef, expectedSha256 }: { scopeRef: string; jobRef: string; expectedSha256: string }) {
  const [inspection, setInspection] = useState<LatentInspectOutput>(), [busy, setBusy] = useState(false), [error, setError] = useState('');
  async function inspect() {
    setBusy(true); setError('');
    try { setInspection(await api('/api/production/latent/inspect', { scopeRef, jobRef }, LatentInspectOutputSchema)); }
    catch (error) { setError(error instanceof Error ? error.message : '无法核对潜空间归档。'); } finally { setBusy(false); }
  }
  return <div className="mt-3 space-y-2 text-xs"><Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void inspect()}>{busy ? '核对中…' : '核对潜空间归档'}</Button>
    {inspection && <div role="status" className="space-y-1"><p>{inspection.message}{inspection.sourceNeedsReview ? ' · 来源方案需复核。' : ''}</p>{inspection.metadata && <><p>视频{inspection.metadata.video.frameCount}帧 / {inspection.metadata.video.durationSeconds.toFixed(3)}秒 · {inspection.metadata.video.width}×{inspection.metadata.video.height} · 音频{inspection.metadata.audio.durationSeconds.toFixed(3)}秒</p><p>{inspection.metadata.sha256 === expectedSha256 ? '文件指纹与本次任务归档一致。' : '文件指纹与此处归档记录不一致，请重新读取任务。'}</p></>}{inspection.lineageTruncated && <p>来源仅列前200段，来源依赖仍全量核对。</p>}<p>核对文件结构与来源，不代表续接工作流已采样或实片质量通过。</p></div>}
    {error && <p role="alert" className="text-destructive">{error}</p>}
  </div>;
}
