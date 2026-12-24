import type { VideoJobRecord } from '@narrativeos/contracts/production';
import { LatentArchiveStatus } from './latent-archive-status';
export function OutputArtifacts({ job, scopeRef }: { job: Pick<VideoJobRecord, 'jobRef' | 'outputArtifacts'>; scopeRef: string }) {
  if (!job.outputArtifacts?.length) return null;
  const label = (filename: string) => filename.startsWith('frame-') ? `画面 ${Number(filename.slice(6, 12)) + 1}`
    : filename === 'native-audio.wav' ? '原声音轨' : filename === 'latent.safetensors' ? '联合音画潜空间'
    : filename === 'executed-api.json' ? '本次执行图' : filename === 'continuation-report.json' ? '已归档续接运行报告（history）' : '文件清单';
  return <details className="rounded border p-2 text-sm"><summary>已保存的输出资料（{job.outputArtifacts.length}）</summary>
    <ul className="mt-2 space-y-1">{job.outputArtifacts.map(file => <li key={file.filename}><a className="underline" download
      href={`/api/production/output/${encodeURIComponent(job.jobRef)}/${encodeURIComponent(file.filename)}?scopeRef=${encodeURIComponent(scopeRef)}`}>{label(file.filename)}</a>
      <span className="ml-2 text-xs text-muted-foreground">{(file.sizeBytes / 1024).toFixed(0)} KB</span></li>)}</ul>
    {job.outputArtifacts.find(file => file.filename === 'latent.safetensors') && <LatentArchiveStatus scopeRef={scopeRef} jobRef={job.jobRef} expectedSha256={job.outputArtifacts.find(file => file.filename === 'latent.safetensors')!.sha256} />}
    <p className="mt-2 text-xs text-muted-foreground">保存成功不代表画面已采用；潜空间仍需声明相应输入的工作流才能复用。</p>
  </details>;
}
