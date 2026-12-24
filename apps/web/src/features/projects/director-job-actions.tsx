import { ReconcileVideoJob } from '@/components/media/reconcile-video-job';
import type { ReactNode } from 'react';
import type { ProductionReadOutput } from '@narrativeos/contracts/production';
import { Button } from '@/components/ui/button';
import { AssetAdoptionBadge } from '@/components/media/asset-adoption-badge';
import { CloseVideoJob } from '@/components/media/close-video-job';
import { OutputArtifacts } from '@/components/media/output-artifacts';
import { VideoInspection } from './video-inspection';
import { durationText, jobTiming } from './job-timing';
import { videoStatusNames } from './production-browser';
import type { DirectorSegment } from './director-model';

export function DirectorJobActions({ scopeRef, data, segment, locked, hasServer, onJobAction, onAdopt, onChanged, children }: {
  scopeRef: string; data: ProductionReadOutput; segment: DirectorSegment; locked: boolean; hasServer: boolean;
  onChanged(): void; onJobAction(jobRef: string, action: 'cancel' | 'retry'): void; onAdopt(jobRef: string): void; children?: ReactNode;
}) {
  const job = segment.video, latestJob = segment.latestJob;
  const historical = job?.planVersion !== segment.latestPlan?.version;
  const review = data.planReviews.find(row => row.ref === segment.latestPlan?.planRef);
  const adopted = job && data.videoAdoptions?.filter(row => row.planRef === job.planRef && row.planVersion === job.planVersion).at(-1)?.jobRef === job.jobRef;
  const pending = latestJob && !['succeeded', 'failed', 'cancelled'].includes(latestJob.status);
  const retryable = latestJob && !latestJob.localClosure && ['failed', 'cancelled'].includes(latestJob.status);
  if (!job && !latestJob) return null;
  return <div className="director-job-actions">
    <div className="flex flex-wrap items-center gap-2">{job && <>{adopted && <AssetAdoptionBadge />}<Button size="sm" variant="outline" disabled={locked || historical || !!review?.reasons.some(reason => reason !== 'workflow_execution_policy') || adopted} onClick={() => onAdopt(job.jobRef)}>{adopted ? '已采用这段' : historical ? '方案已更新，待新片' : '采用这段'}</Button></>}
      {pending && !latestJob.cancelRequestedAt && <Button size="sm" variant="outline" disabled={locked} onClick={() => onJobAction(latestJob.jobRef, 'cancel')}>取消新任务</Button>}
      {pending && latestJob.cancelRequestedAt && ['running', 'reconciling'].includes(latestJob.status) && !latestJob.remoteOutput && !latestJob.remotePack && !latestJob.output && <CloseVideoJob scopeRef={scopeRef} jobRef={latestJob.jobRef} disabled={locked} onChanged={onChanged} />}
      {retryable && <Button size="sm" variant="outline" disabled={locked || !hasServer || latestJob.planVersion !== segment.latestPlan?.version || !!review?.reasons.length} onClick={() => onJobAction(latestJob.jobRef, 'retry')}>重新提交失败任务</Button>}
    </div>{children}
    <details className="director-full-prompt"><summary>视频与任务详情</summary>{[...new Map([job, latestJob].filter(row => !!row).map(row => [row.jobRef, row])).values()].map(row => { const timing = jobTiming(row); return <div key={row.jobRef} className="space-y-2"><p>{row.jobRef === job?.jobRef ? '当前视频' : '新任务'} · {row.localClosure ? '已结束本地跟踪' : videoStatusNames[row.status]} · {row.serverName ?? '原算力服务器'}</p><p className="director-muted">累计 {durationText(timing.totalMs)}{timing.stages.map(stage => ` · ${stage.label} ${durationText(stage.milliseconds)}`).join('')}{timing.partial ? ' · 历史阶段记录不完整' : ''}</p>{row.status === 'failed' && <p>这次未能完成，请检查工作流和云端服务后重新提交。</p>}{row.output && <details className="workspace-disclosure"><summary>画面信息与检查</summary><VideoInspection scopeRef={scopeRef} jobRef={row.jobRef} /></details>}<p className="director-muted">{row.stage}</p>{row.localClosure && <p className="director-muted">结束原因：{row.localClosure.reason}；云端取消未确认。</p>}{row.provider === 'autodl' && row.status === 'reconciling' && !row.providerPromptId && <ReconcileVideoJob scopeRef={scopeRef} jobRef={row.jobRef} disabled={locked} onChanged={onChanged} />}<OutputArtifacts job={row} scopeRef={scopeRef} /></div>; })}</details>
  </div>;
}
