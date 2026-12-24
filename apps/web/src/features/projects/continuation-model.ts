import type { ContinuationSelection, LatentInspectOutput, ProductionReadOutput, VideoPlanSaveInput } from '@narrativeos/contracts/production';
type Plan = ProductionReadOutput['plans'][number];
export const connectionNames = { continuous: '同动作延续', same_scene_cut: '同场切镜', new_scene: '换空间', audio_bridge: '声音先入或延续' };
export const continuationStrategyNames = { guide: '尾部引导', masked: '潜空间遮罩续接', guide_redraw: '引导与重绘' };
export const generationModeNames = { independent: '独立生成', latent_continuation: '潜空间续接' };
export function continuationCandidates(data: ProductionReadOutput, plan: Plan, fork: boolean) {
  return data.jobs.filter(job => job.status === 'succeeded' && job.output && (fork || job.planRef !== plan.planRef));
}
function selectedContinuation(value: NonNullable<Plan['continuation']>): ContinuationSelection {
  return { slotId: value.slotId, sourceJobRef: value.sourceJobRef, artifactFilename: value.artifactFilename, sha256: value.sha256,
    sourceEndSeconds: value.sourceEndSeconds, contextSeconds: value.contextSeconds, newContentStartSeconds: value.newContentStartSeconds,
    newContentDurationSeconds: value.newContentDurationSeconds, ...(value.redrawStrength !== undefined ? { redrawStrength: value.redrawStrength } : {}), note: value.note };
}
export function planSaveInput(scopeRef: string, revision: string, plan: Plan, idempotencyKey: string, fork: boolean,
  updates: { generationMode?: VideoPlanSaveInput['generationMode']; continuation?: ContinuationSelection; connectionIntent?: VideoPlanSaveInput['connectionIntent']; generationDuration?: number }): VideoPlanSaveInput {
  return { scopeRef, expectedProductionRevision: revision, idempotencyKey, ...(!fork ? { planRef: plan.planRef } : {}),
    shotRef: plan.shotRef, promptRef: plan.promptRef, ...(plan.api ? { api: plan.api } : { workflowRef: plan.workflowRef!, expectedWorkflowVersion: plan.workflowVersion! }),
    references: plan.references.map(({ slotId, source, candidateRef }) => ({ slotId, source, candidateRef })),
    ...(plan.mediaReferences ? { mediaReferences: plan.mediaReferences.map(({ slotId, assetRef, voiceRef }) => ({ slotId, assetRef, ...(voiceRef ? { voiceRef } : {}) })) } : {}),
    ...(plan.nativeTimeline ? { nativeTimeline: plan.nativeTimeline.map(({ shotRef, startSeconds, durationSeconds }) => ({ shotRef, startSeconds, durationSeconds })) } : {}),
    ...(plan.shotPrompts ? { shotPrompts: plan.shotPrompts.map(({ slotId, shotRef, promptRef }) => ({ slotId, shotRef, promptRef })) } : {}),
    ...(plan.pacing ? { pacing: plan.pacing } : {}),
    ...(updates.generationMode ? { generationMode: updates.generationMode } : {}),
    ...(updates.generationDuration !== undefined ? { generationDuration: updates.generationDuration } : {}),
    ...(updates.continuation ? { continuation: updates.continuation } : {}), ...(updates.connectionIntent ? { connectionIntent: updates.connectionIntent } : {}) };
}
export function existingContinuationInput(plan: Plan): ContinuationSelection | undefined { return plan.continuation ? selectedContinuation(plan.continuation) : undefined; }
export function inspectedSourceMatches(inspection: LatentInspectOutput | undefined, sourceJobRef: string): inspection is LatentInspectOutput & { metadata: NonNullable<LatentInspectOutput['metadata']> } {
  return inspection?.jobRef === sourceJobRef && inspection.status === 'available' && !!inspection.metadata;
}
export function parseTime(text: string, label: string, positive = true): number {
  if (!text.trim() || !Number.isFinite(Number(text)) || (positive ? Number(text) <= 0 : Number(text) < 0)) throw new Error(`${label}需填写${positive ? '大于0的' : '非负'}秒数。`);
  return Number(text);
}
