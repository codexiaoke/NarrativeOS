import type { VideoJobRecord } from '@narrativeos/contracts/production';
import type { TaskTiming } from '@narrativeos/contracts/tasks';
export const isTerminal = (status: VideoJobRecord['status']) => ['succeeded', 'failed', 'cancelled'].includes(status);
const labels = { queued: '本地等待', submitting: '检查、上传与提交', running: '云端等待与生成', reconciling: '核对任务', collecting: '回收视频' };
export function jobTiming(job: VideoJobRecord, observedAt: string): TaskTiming {
  const end = Date.parse(isTerminal(job.status) ? job.updatedAt : observedAt), start = Date.parse(job.createdAt);
  const history = job.statusHistory ?? []; const totals = new Map<VideoJobRecord['status'], number>();
  let partial = history[0]?.status !== 'queued' || history[0]?.enteredAt !== job.createdAt || !Number.isFinite(end - start);
  for (const [index, row] of history.entries()) {
    if (!(row.status in labels)) continue;
    const duration = Date.parse(history[index + 1]?.enteredAt ?? (isTerminal(job.status) ? job.updatedAt : observedAt)) - Date.parse(row.enteredAt);
    if (!Number.isFinite(duration) || duration < 0) { partial = true; continue; }
    totals.set(row.status, (totals.get(row.status) ?? 0) + duration);
  }
  return { totalMs: Number.isFinite(end - start) ? Math.max(0, end - start) : 0, partial,
    stages: [...totals].map(([status, milliseconds]) => ({ status, milliseconds, label: labels[status as keyof typeof labels] })) };
}
