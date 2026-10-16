import { TaskDetails } from './task-details';
import { Icon } from '@/components/ui/icon';
import type { FilmTask } from '@narrativeos/contracts/tasks';
import { Button } from '@/components/ui/button';
import { durationText } from '../projects/job-timing';
const labels = { queued: '本机等待', rendering: '本机导出', succeeded: '已导出', failed: '失败', cancelled: '已取消' };
export function FilmTaskCard({ task, locked, onAction }: { task: FilmTask; locked: boolean; onAction(action: 'cancel' | 'retry'): void }) {
  const row = task.export, url = `/api/films/files/${encodeURIComponent(task.taskRef)}?scopeRef=${encodeURIComponent(task.scopeRef)}`;
  return <article className="task-row"><header className="task-row-header"><span className="task-row-icon"><Icon name="sequences" /></span><div className="task-row-title"><h2>{task.title}</h2><p>{task.projectName} · {row.format === 'otio_bundle' ? '剪辑工程' : 'MP4 成片'} · 本机制作</p></div><span className="state-badge" data-state={row.status}>{labels[row.status]}</span><span className="task-row-duration">{durationText(task.timing.totalMs)}</span><a className="task-open" href={`/?page=sequences&project=${encodeURIComponent(task.projectRef)}&branch=${encodeURIComponent(task.branchRef)}`}>查看 <Icon name="arrow" /></a></header>
    <TaskDetails label={`导出详情与操作${task.needsReview ? ' · 对应剪辑需要复核' : ''}`}><div className="task-row-body"><div className="space-y-3"><p className="detail-muted">{row.stage} · 剪辑第 {row.sequenceVersion} 版</p><p className="detail-muted">累计 {durationText(task.timing.totalMs)} · 未记录各渲染步骤的独立耗时</p>
    {row.status === 'rendering' && <progress className="w-full" max={1} value={row.progress} aria-label="导出进度" />}
    {task.needsReview && <p className="text-xs text-amber-300">对应剪辑或依赖已有变化，请打开作品核对。</p>}
    <div className="flex flex-wrap items-center gap-3">{row.status === 'succeeded' && row.artifact && <a className="detail-text-action" href={`${url}&download=1`}>{row.artifact.mimeType === 'application/zip' ? '下载剪辑工程 ZIP' : '下载成片 MP4'}</a>}
      {task.canCancel && <Button size="sm" variant="outline" disabled={locked || row.cancelRequested} onClick={() => onAction('cancel')}>{row.cancelRequested ? '正在取消' : '取消任务'}</Button>}
      {task.canRetry && <Button size="sm" variant="outline" disabled={locked} onClick={() => onAction('retry')}>重新导出</Button>}
    </div></div>{row.status === 'succeeded' && row.artifact?.mimeType === 'video/mp4' && <video controls preload="none" aria-label={`${task.title}导出预览`} src={url} />}</div></TaskDetails>
  </article>;
}
