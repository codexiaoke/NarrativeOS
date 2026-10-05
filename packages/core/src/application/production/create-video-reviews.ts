import { BusinessError, Value } from '@narrativeos/contracts/common';
import { VideoRevisionSaveInputSchema, VideoRevisionReviewSaveInputSchema, type VideoRevisionSaveInput, type VideoRevisionReviewSaveInput } from '@narrativeos/contracts/production/reviews';
import type { InspectionResult } from '@narrativeos/contracts/production/inspection';
import type { ProductionWriteOutput } from '@narrativeos/contracts/production';
import type { System } from '../../ports/system.js';
import type { MediaInspector } from '../../ports/media-inspector.js';
import type { ProductionWriter } from './production-writer.js';
import type { ExecutionContext } from '../execution-context.js';
const invalid = (message: string): never => { throw new BusinessError({ code: 'INVALID_INPUT', message, retryable: false }); };
export function createVideoReviews(ports: { system: System; write: ProductionWriter; inspector?: MediaInspector;
  replay(action: string, input: { scopeRef: string; idempotencyKey: string }, ctx: ExecutionContext): ProductionWriteOutput | undefined }) {
  return {
    videoRevisionSave(input: VideoRevisionSaveInput, ctx: ExecutionContext) {
      if (!Value.Check(VideoRevisionSaveInputSchema, input) || !input.changes.trim()) invalid('请填写返修涉及的问题、目标方案与修改说明。');
      return ports.write('video_revision_save', input, ctx, state => {
        if (input.feedbackRefs.some(ref => !state.videoFeedbacks?.some(row => row.feedbackRef === ref))) invalid('返修须引用本作品已保存的视频问题。');
        const target = state.plans.filter(row => row.planRef === input.targetPlanRef).at(-1);
        if (!target || target.version !== input.expectedPlanVersion) throw new BusinessError({ code: 'REVISION_CONFLICT', message: '目标方案版本已变化，请重新读取。', retryable: false });
        const revisionRef = ports.system.newRef('video_revision'); state.videoRevisions ??= [];
        state.videoRevisions.push({ revisionRef, feedbackRefs: input.feedbackRefs, targetPlanRef: input.targetPlanRef,
          targetPlanVersion: input.expectedPlanVersion, changes: input.changes, source: input.source, clientId: ctx.clientId, createdAt: ports.system.now() });
        return { ref: revisionRef };
      });
    },
    async videoRevisionReviewSave(input: VideoRevisionReviewSaveInput, ctx: ExecutionContext) {
      if (!Value.Check(VideoRevisionReviewSaveInputSchema, input) || input.findings.some(row => !row.observation.trim()) || new Set(input.findings.map(row => row.feedbackRef)).size !== input.findings.length) invalid('复查须对不同问题分别记录观察与结论。');
      const prior = ports.replay('video_revision_review_save', input, ctx); if (prior) return prior;
      let inspection: InspectionResult | undefined;
      if (input.inspectionRef) {
        if (!ports.inspector) return invalid('本机尚未配置声画提取工具。');
        inspection = await ports.inspector.lookup(input.inspectionRef);
        await Promise.all(inspection.artifacts.map(row => ports.inspector!.file(inspection!.inspectionRef, row.sha256)));
      }
      return ports.write('video_revision_review_save', input, ctx, state => {
        const revision = state.videoRevisions?.find(row => row.revisionRef === input.revisionRef);
        if (!revision) return invalid('请先读取并关联这次返修方案。');
        const candidate = state.jobs.find(row => row.jobRef === input.candidateJobRef);
        if (!candidate?.output || candidate.status !== 'succeeded' || candidate.planRef !== revision.targetPlanRef || candidate.planVersion !== revision.targetPlanVersion) return invalid('复查视频须已保存成功并属于返修关联的准确方案版本。');
        if (input.findings.some(row => !revision.feedbackRefs.includes(row.feedbackRef))) invalid('复查问题不属于这次返修。');
        if (inspection && (inspection.sourceSha256 !== candidate.output.sha256 || input.findings.some(row => row.atSeconds !== undefined && row.atSeconds >= inspection!.durationSeconds))) invalid('声画依据或观察时间点与复查视频不符。');
        const reviewRef = ports.system.newRef('video_revision_review'); state.videoRevisionReviews ??= [];
        state.videoRevisionReviews.push({ reviewRef, revisionRef: revision.revisionRef, candidateJobRef: candidate.jobRef,
          candidateSha256: candidate.output.sha256, findings: input.findings, ...(inspection ? { inspection } : {}), source: input.source, clientId: ctx.clientId, createdAt: ports.system.now() });
        return { ref: reviewRef };
      });
    },
  };
}
