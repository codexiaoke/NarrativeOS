import type { VideoJobRecord } from '@narrativeos/contracts/production';
export type PendingVideoJob = Pick<VideoJobRecord, 'jobRef' | 'status' | 'providerUrl' | 'serverMaxConcurrent'> & { scopeRef: string; dispatchBlocked?: boolean };
export const jobKey = (job: Pick<PendingVideoJob, 'scopeRef' | 'jobRef'>) => JSON.stringify([job.scopeRef, job.jobRef]);
const serverKey = (address: string) => { try { return new URL(address).href.replace(/\/$/, ''); } catch { return address; } };
/** Uncertain submissions occupy capacity until reconciled; aliases of one URL share capacity. */
export function schedulableVideoJobs(queue: PendingVideoJob[], inFlight: ReadonlySet<string>, limit = 8): PendingVideoJob[] {
  const occupied = new Map<string, number>(); const capacities = new Map<string, number>();
  for (const job of queue) {
    const key = serverKey(job.providerUrl);
    capacities.set(key, Math.min(capacities.get(key) ?? 8, job.serverMaxConcurrent ?? 1));
    if (job.status !== 'queued') occupied.set(key, (occupied.get(key) ?? 0) + 1);
  }
  const selected: PendingVideoJob[] = [];
  for (const job of queue) {
    if (selected.length >= limit) break;
    if (inFlight.has(jobKey(job))) continue;
    const key = serverKey(job.providerUrl);
    if (job.status === 'queued') {
      if (job.dispatchBlocked) continue;
      if ((occupied.get(key) ?? 0) >= capacities.get(key)!) continue;
      occupied.set(key, (occupied.get(key) ?? 0) + 1);
    }
    selected.push(job);
  }
  return selected;
}

/** Dispatch order is separate from a latent source: independent clips may proceed after a failed predecessor. */
export function dispatchPredecessorPending(job: Pick<VideoJobRecord, 'dispatchAfterJobRef' | 'continuationDependency'>, jobs: ReadonlyMap<string, Pick<VideoJobRecord, 'status'>>): boolean {
  return [job.dispatchAfterJobRef, job.continuationDependency?.sourceJobRef].filter(Boolean).some(ref => {
    const predecessor = jobs.get(ref!);
    return !predecessor || !['succeeded', 'failed', 'cancelled'].includes(predecessor.status);
  });
}
