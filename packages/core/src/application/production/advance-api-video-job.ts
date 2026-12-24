import type { VideoJobRecord, VideoPlanRecord, VideoPromptRecord } from '@narrativeos/contracts/production';
import type { VideoApiAccess } from '../../ports/video-api.js';
import type { VideoFiles } from '../../ports/production.js';
import type { System } from '../../ports/system.js';
import { validateApiVideoPlan } from '../../domain/production/video-api.js';

export async function advanceApiVideoJob(input: { job: VideoJobRecord; plan: VideoPlanRecord; prompt: VideoPromptRecord;
  access?: VideoApiAccess; readImage(sha256: string): Promise<Buffer>; files: VideoFiles; system: System; claim(): boolean;
  update(change: (job: VideoJobRecord) => void): void;
}) {
  const { job, plan, prompt, access, files, system, update } = input;
  if (!access) { update(row => { row.stage = '视频 API 连接未配置，任务保留等待恢复'; }); return; }
  if (job.status === 'queued') {
    const settings = await access.settings();
    if (!settings.configured || !settings.enabled) { update(row => { row.stage = '视频 API 尚未启用，任务保留在队列'; }); return; }
    try { validateApiVideoPlan(plan, prompt, true); }
    catch { update(row => { row.status = 'failed'; row.errorCode = 'execution_policy_failed'; row.stage = 'API 执行输入无效，未提交云端'; }); return; }
    if (!input.claim()) return;
    let acceptedTaskId: string | undefined;
    try {
      const result = await access.client.submit({ selection: plan.api!, prompt: prompt.positive, durationSeconds: plan.generationDuration!, references: plan.references, readImage: input.readImage });
      acceptedTaskId = result.taskId;
      update(row => { row.providerPromptId = result.taskId; row.status = 'running'; row.stage = '云端 API 已接收，正在生成'; });
    } catch (error) {
      const uncertain = !!acceptedTaskId || (!!error && typeof error === 'object' && 'uncertain' in error && !!error.uncertain);
      update(row => { row.status = uncertain ? 'reconciling' : 'failed'; row.errorCode = uncertain ? 'submission_unconfirmed' : 'submission_failed';
        if (acceptedTaskId) row.providerPromptId = acceptedTaskId;
        row.stage = acceptedTaskId ? '云端已接收，本地跟踪记录正在恢复，不会重新提交' : uncertain ? '提交结果未确认；请从 AutoDL 调用记录核对任务编号，不会自动重复提交' : 'API 提交失败，请检查 Token 与模型配置'; });
    }
    return;
  }
  if (job.status === 'submitting') {
    update(row => { row.status = 'reconciling'; row.errorCode = 'submission_unconfirmed'; row.stage = '服务在提交期间重启；请核对 AutoDL 任务编号，不会自动重复提交'; }); return;
  }
  if (job.status === 'reconciling') {
    if (job.providerPromptId) update(row => { row.status = 'running'; row.stage = '已恢复云端任务编号，继续查询结果'; });
    return;
  }
  if (job.status === 'running') {
    if (!job.providerPromptId) { update(row => { row.status = 'reconciling'; row.stage = '缺少云端任务编号，等待核对'; }); return; }
    // AutoDL documents no cancellation endpoint. Keep collecting a paid result.
    if (job.cancelRequestedAt && !job.cancelAttemptedAt) update(row => { row.cancelAttemptedAt = system.now(); row.stage = '供应商未提供取消接口，继续收回已提交任务的结果'; });
    try {
      const result = await access.client.inspect(job.providerPromptId);
      if (result.status === 'failed') update(row => { row.status = 'failed'; row.errorCode = result.code; row.stage = '云端 API 生成失败'; });
      if (result.status === 'complete') {
        update(row => { row.status = 'collecting'; row.remoteVideoUrl = result.videoUrl; row.stage = '正在保存 API 视频'; });
        // Result URLs expire quickly. Download in this worker step after persisting the URL.
        await collect(result.videoUrl);
      }
    } catch { update(row => { if (row.status === 'running') row.stage = '云端状态暂时不可读，保留任务继续查询'; }); }
    return;
  }
  if (job.status === 'collecting') {
    // Re-query to refresh an expired signed URL without submitting another generation.
    let url = job.remoteVideoUrl;
    try { if (job.providerPromptId) { const result = await access.client.inspect(job.providerPromptId); if (result.status === 'complete') url = result.videoUrl; } } catch { /* use persisted output if polling is temporarily unavailable */ }
    if (url) await collect(url);
  }
  async function collect(url: string) {
    try {
      const stored = await files.put(await access!.client.collect(url));
      update(row => { row.status = 'succeeded'; row.output = { assetRef: system.newRef('video_asset'), ...stored, createdAt: system.now() };
        delete row.remoteVideoUrl; delete row.errorCode;
        row.stage = row.cancelRequestedAt ? '云端取消未生效，API 视频已保存为候选' : 'API 视频已保存，等待查看和选择'; });
    } catch { update(row => { row.errorCode = 'collection_pending'; row.stage = '视频尚未完整保存，正在重新查询并回收'; }); }
  }
}
