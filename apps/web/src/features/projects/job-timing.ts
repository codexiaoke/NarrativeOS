import type { VideoJobRecord } from '@narrativeos/contracts/production';
const labels = { queued: '本地等待', submitting: '检查、上传与提交', running: '云端等待与生成', reconciling: '核对任务', collecting: '回收视频' };
export function jobTiming(job: VideoJobRecord, now = Date.now()) {
  const terminal = ['succeeded', 'failed', 'cancelled'].includes(job.status);
  const end = terminal ? Date.parse(job.updatedAt) : now;
  const history = job.statusHistory ?? [];
  const totals = new Map<string, number>();
  for (const [index, entry] of history.entries()) {
    if (!(entry.status in labels)) continue;
    const label = labels[entry.status as keyof typeof labels];
    const duration = Math.max(0, (history[index + 1] ? Date.parse(history[index + 1]!.enteredAt) : end) - Date.parse(entry.enteredAt));
    if (Number.isFinite(duration)) totals.set(label, (totals.get(label) ?? 0) + duration);
  }
  return { totalMs: Math.max(0, end - Date.parse(job.createdAt)), stages: [...totals].map(([label, milliseconds]) => ({ label, milliseconds })),
    partial: history[0]?.status !== 'queued' || history[0]?.enteredAt !== job.createdAt };
}
export function durationText(milliseconds: number) {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  return seconds < 60 ? `${seconds}秒` : `${Math.floor(seconds / 60)}分${seconds % 60}秒`;
}
