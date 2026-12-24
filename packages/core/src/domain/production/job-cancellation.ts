import type { VideoJobRecord } from '@narrativeos/contracts/production';
import { isTerminal } from './job-timing.js';
export function requestVideoCancellation(job: VideoJobRecord, now: string) {
  if (isTerminal(job.status) || job.cancelRequestedAt) return false;
  if (job.status === 'queued') {
    job.status = 'cancelled'; job.stage = '已取消，尚未提交云端'; (job.statusHistory ??= []).push({ status: 'cancelled', enteredAt: now });
  } else { job.cancelRequestedAt = now; delete job.cancelAttemptedAt; job.stage = '已请求取消，正在核对云端任务'; }
  job.updatedAt = now; return true;
}
