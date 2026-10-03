import type { FilmTask } from '@narrativeos/contracts/tasks';
import { Button } from '@/components/ui/button';
import { durationText } from '../projects/job-timing';
const labels = { queued: '本机等待', rendering: '本机导出', succeeded: '已导出', failed: '失败', cancelled: '已取消' };
export function FilmTaskCard({ task, locked, onAction }: { task: FilmTask; locked: boolean; onAction(action: 'cancel' | 'retry'): void }) {
  const row = task.export, url = `/api/films/files/${encodeURIComponent(task.taskRef)}?scopeRef=${encodeURIComponent(task.scopeRef)}`;
  return <article className="space-y-2 rounded-md border p-4">
    <div className="flex flex-wrap justify-between gap-2"><h2 className="text-sm font-medium">{task.projectName} · {task.title}</h2><span className="text-sm">{labels[row.status]} · {row.format === 'otio_bundle' ? '剪辑工程' : 'MP4 成片'}</span></div>
    <p className="text-xs text-muted-foreground">{row.stage} · 剪辑第{row.sequenceVersion}版 · 本机制作</p><p className="text-xs text-muted-foreground">累计{durationText(task.timing.totalMs)} · 未记录各渲染步骤的独立耗时</p>
    {row.status === 'rendering' && <progress className="w-full" max={1} value={row.progress} aria-label="导出进度" />}
    {task.needsReview && <p className="text-xs text-amber-300">对应剪辑或依赖已有变化，请打开作品核对。</p>}
    {row.status === 'succeeded' && row.artifact?.mimeType === 'video/mp4' && <video controls preload="none" className="max-h-64 w-full bg-black" src={url} />}
    <div className="flex flex-wrap items-center gap-3"><a className="text-sm underline" href={`/?project=${encodeURIComponent(task.projectRef)}`}>打开作品</a>
      {row.status === 'succeeded' && row.artifact && <a className="text-sm underline" href={`${url}&download=1`}>{row.artifact.mimeType === 'application/zip' ? '下载剪辑工程 ZIP' : '下载成片 MP4'}</a>}
      {task.canCancel && <Button size="sm" variant="outline" disabled={locked || row.cancelRequested} onClick={() => onAction('cancel')}>{row.cancelRequested ? '正在取消' : '取消任务'}</Button>}
      {task.canRetry && <Button size="sm" variant="outline" disabled={locked} onClick={() => onAction('retry')}>重新导出</Button>}
    </div>
  </article>;
}
