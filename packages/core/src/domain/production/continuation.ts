import type { ContinuationSelection, H3LatentMetadata, VideoPlanRecord, WorkflowRecord, ProductionState, QueuedContinuationWindow } from '@narrativeos/contracts/production';
import type { ContentSnapshot } from '@narrativeos/contracts/changes';
import type { MediaState } from '@narrativeos/contracts/media';
import type { StudioState } from '@narrativeos/contracts/studio';
import type { SceneData } from '@narrativeos/contracts/script';

export function h3NativeWindowError(seconds: number): string | undefined {
  const frames = seconds * 24;
  if (Math.abs(frames - Math.round(frames)) > 0.00001 || Math.round(frames) < 5 || Math.round(frames) > 345 || (Math.round(frames) - 5) % 17 !== 0)
    return 'H3原生采样窗口须精确位于24帧每秒的17k+5帧边界；不会自动吸附。十五秒内最大合法窗口为345帧（14.375秒）。';
  return undefined;
}

export function continuationTargetWindowErrors(selection: Pick<ContinuationSelection, 'slotId' | 'contextSeconds' | 'newContentStartSeconds' | 'newContentDurationSeconds' | 'redrawStrength'>,
  samplingSeconds: number, workflow: WorkflowRecord): string[] {
  const errors: string[] = [];
  if (!workflow.latentSlots?.some(slot => slot.slotId === selection.slotId) || !workflow.continuationControls)
    errors.push('这份工作流没有声明所选潜变量续接输入；请先导入用户提供的续接 API 图。');
  if (selection.newContentStartSeconds < selection.contextSeconds - 0.000001)
    errors.push('净新增区间不能包含隐藏的续接上下文。');
  if (selection.newContentStartSeconds + selection.newContentDurationSeconds > samplingSeconds + 0.000001)
    errors.push('上下文与净新增区间必须位于当前采样窗口内，单次窗口最长十五秒。');
  const strategy = workflow.continuationControls?.strategy;
  if (strategy === 'guide_redraw') {
    if (!workflow.continuationControls?.redrawPort || selection.redrawStrength === undefined || selection.redrawStrength <= 0)
      errors.push('引导加重绘须有明确映射和大于零的重绘强度。');
  } else if (selection.redrawStrength !== undefined) errors.push('当前策略没有软重绘参数，不能向未声明输入传值。');
  for (const seconds of [selection.contextSeconds, selection.newContentStartSeconds, selection.newContentDurationSeconds])
    if (Math.abs(seconds * 24 - Math.round(seconds * 24)) > 0.00001) {
      errors.push('H3续接边界须落在24帧每秒的完整视频帧上，不能静默取整。'); break;
    }
  const controls = workflow.continuationControls;
  if (controls && [controls.sourceEndPort, controls.contextPort].some(port => workflow.graph[port.nodeId]?.class_type === 'NarrativeOSH3Continuation')) {
    for (const seconds of [selection.contextSeconds]) {
      const frames = seconds * 24;
      if (Math.abs(frames - Math.round(frames)) > 0.00001 || Math.round(frames) < 5 || (Math.round(frames) - 5) % 17 !== 0) {
        errors.push('这份原生H3续接节点的结束点与上下文须精确位于17k+5帧边界；不会自动挪动用户所选切点。'); break;
      }
    }
  }
  return errors;
}

export function continuationWindowErrors(selection: ContinuationSelection, samplingSeconds: number, workflow: WorkflowRecord): string[] {
  const errors = continuationTargetWindowErrors(selection, samplingSeconds, workflow);
  if (selection.contextSeconds > selection.sourceEndSeconds) errors.push('续接上下文不能超过选定源结束点。');
  const frames = selection.sourceEndSeconds * 24;
  if (Math.abs(frames - Math.round(frames)) > 0.00001) errors.push('H3续接边界须落在24帧每秒的完整视频帧上，不能静默取整。');
  const controls = workflow.continuationControls;
  if (controls && [controls.sourceEndPort, controls.contextPort].some(port => workflow.graph[port.nodeId]?.class_type === 'NarrativeOSH3Continuation') &&
    (Math.abs(frames - Math.round(frames)) > 0.00001 || Math.round(frames) < 5 || (Math.round(frames) - 5) % 17 !== 0))
    errors.push('这份原生H3续接节点的结束点与上下文须精确位于17k+5帧边界；不会自动挪动用户所选切点。');
  return [...new Set(errors)];
}

export function queuedContinuationErrors(plan: VideoPlanRecord, selection: QueuedContinuationWindow, samplingSeconds: number, workflow: WorkflowRecord): string[] {
  const errors = continuationTargetWindowErrors(selection, samplingSeconds, workflow);
  if (plan.generationMode !== 'latent_continuation' || plan.continuation) errors.push('等待来源的队列项须明确选择潜空间续接且尚未绑定来源；不会覆盖已绑定来源或独立生成方式。');
  if (selection.sourceEnd !== 'artifact_end') errors.push('等待来源的结束点必须明确使用指定任务的完整AV归档。');
  return errors;
}

export function continuationMetadataErrors(plan: VideoPlanRecord, metadata: H3LatentMetadata): string[] {
  const selection = plan.continuation;
  if (!selection) return [];
  const errors: string[] = [];
  if (metadata.sha256 !== selection.sha256 || metadata.sizeBytes !== selection.sourceArtifactSizeBytes)
    errors.push('潜变量归档的实际哈希或大小与绑定来源不一致。');
  if (selection.sourceEndSeconds > metadata.video.durationSeconds + 0.000001 ||
    Math.round(selection.sourceEndSeconds * 40) > metadata.audio.latentFrames)
    errors.push('源结束点超出归档中实际可用的音画潜变量。');
  if (Math.abs(metadata.audio.durationSeconds - metadata.video.durationSeconds) > 1 / 40 + 0.000001)
    errors.push('归档音画时钟不匹配，不能用于联合AV续接。');
  return errors;
}

const latestRows = <T extends { version: number }>(rows: T[], identity: (row: T) => string) => {
  const selected = new Map<string, T>();
  for (const row of rows) if (!selected.has(identity(row)) || row.version > selected.get(identity(row))!.version) selected.set(identity(row), row);
  return [...selected.values()].sort((left, right) => identity(left).localeCompare(identity(right)));
};

// This deterministic snapshot records the evidence available to the external
// reviewer. It carries no meaning/quality verdict and no binary media data.
export function continuationSourceDependencies(state: ProductionState, target: VideoPlanRecord, narrative: Pick<ContentSnapshot, 'entities'>,
  media?: MediaState, studio?: StudioState) {
  const source = target.continuation;
  if (!source) return null;
  const exactPlans = new Map(state.plans.map(row => [`${row.planRef}:${row.version}`, row]));
  const currentPlans = new Map<string, VideoPlanRecord>();
  for (const row of state.plans) if (!currentPlans.has(row.planRef) || row.version > currentPlans.get(row.planRef)!.version) currentPlans.set(row.planRef, row);
  const plans = new Map<string, VideoPlanRecord>(), pending: VideoPlanRecord[] = [];
  const enqueue = (row: VideoPlanRecord | undefined) => {
    if (!row) return;
    const identity = `${row.planRef}:${row.version}`;
    if (plans.has(identity)) return;
    plans.set(identity, row); pending.push(row);
  };
  enqueue(exactPlans.get(`${source.sourcePlanRef}:${source.sourcePlanVersion}`));
  enqueue(currentPlans.get(source.sourcePlanRef));
  while (pending.length) {
    const ancestor = pending.pop()!.continuation;
    if (!ancestor) continue;
    enqueue(exactPlans.get(`${ancestor.sourcePlanRef}:${ancestor.sourcePlanVersion}`));
    enqueue(currentPlans.get(ancestor.sourcePlanRef));
  }
  const planRows = [...plans.values()].sort((left, right) => `${left.planRef}:${left.version}`.localeCompare(`${right.planRef}:${right.version}`));
  const planRefs = new Set(planRows.map(row => row.planRef));
  const shotRefs = new Set(planRows.flatMap(row => [row.shotRef, ...(row.nativeTimeline ?? row.shotPrompts ?? []).map(segment => segment.shotRef)]));
  const shots = latestRows(state.shots.filter(row => shotRefs.has(row.shotRef)), row => row.shotRef);
  const promptRefs = new Set(planRows.flatMap(row => [row.promptRef, ...(row.shotPrompts ?? []).map(segment => segment.promptRef)]));
  const workflowRefs = new Set(planRows.map(row => row.workflowRef));
  const entityRefs = new Set(shots.flatMap(row => [row.sceneRef, ...row.characterRefs]));
  const layoutRefs = new Set(shots.flatMap(row => row.spatialLayoutRef ? [row.spatialLayoutRef] : []));
  const layouts = latestRows((state.spatialLayouts ?? []).filter(row => layoutRefs.has(row.layoutRef)), row => row.layoutRef);
  for (const layout of layouts) entityRefs.add(layout.locationRef);
  for (const scene of narrative.entities.filter(row => entityRefs.has(row.entityRef) && row.payload.entityType === 'Scene')) {
    const locationRef = (scene.payload.data as SceneData).locationRef;
    if (locationRef) entityRefs.add(locationRef);
  }
  const characterCandidateRefs = new Set(planRows.flatMap(row => row.references.filter(reference => reference.source === 'character').map(reference => reference.candidateRef)));
  const visualCandidateRefs = new Set(planRows.flatMap(row => row.references.filter(reference => reference.source === 'studio').map(reference => reference.candidateRef)));
  const characterCandidates = media?.candidates.filter(row => characterCandidateRefs.has(row.candidateRef)) ?? [];
  const visualCandidates = studio?.candidates.filter(row => visualCandidateRefs.has(row.candidateRef)) ?? [];
  const lookRefs = new Set(characterCandidates.map(row => row.lookRef)), requirementRefs = new Set(characterCandidates.map(row => row.requirementRef));
  const mediaPromptRefs = new Set(characterCandidates.flatMap(row => row.promptRef ? [row.promptRef] : []));
  const subjectRefs = new Set([...visualCandidates.map(row => row.subjectRef), ...shots.flatMap(row => row.visualSubjectRefs)]);
  const visualPromptRefs = new Set(visualCandidates.flatMap(row => row.promptRef ? [row.promptRef] : []));
  const subjects = latestRows(studio?.subjects.filter(row => subjectRefs.has(row.subjectRef)) ?? [], row => row.subjectRef);
  for (const candidate of characterCandidates) entityRefs.add(candidate.characterRef);
  for (const subject of subjects) entityRefs.add(subject.anchorRef);
  const referenceMediaRefs = new Set(planRows.flatMap(row => row.mediaReferences?.map(reference => reference.assetRef) ?? []));
  const voiceRefs = new Set(planRows.flatMap(row => row.mediaReferences?.flatMap(reference => reference.voiceRef ? [reference.voiceRef] : []) ?? []));
  const voices = latestRows(state.voiceIdentities?.filter(row => voiceRefs.has(row.voiceRef)) ?? [], row => row.voiceRef);
  for (const voice of voices) entityRefs.add(voice.characterRef);
  const sourceJobRefs = new Set([source.sourceJobRef, ...planRows.flatMap(row => row.continuation ? [row.continuation.sourceJobRef] : [])]);
  return { binding: source, plans: planRows, shots, layouts,
    prompts: latestRows(state.prompts.filter(row => promptRefs.has(row.promptRef)), row => row.promptRef),
    workflows: latestRows(state.workflows.filter(row => workflowRefs.has(row.workflowRef)), row => row.workflowRef)
      .map(({ workflowRef, version, graphHash, sourceHash }) => ({ workflowRef, version, graphHash, sourceHash })),
    narrative: narrative.entities.filter(row => entityRefs.has(row.entityRef)),
    characterCandidates, visualCandidates, subjects,
    looks: latestRows(media?.looks.filter(row => lookRefs.has(row.lookRef)) ?? [], row => row.lookRef),
    requirements: latestRows(media?.requirements.filter(row => requirementRefs.has(row.requirementRef)) ?? [], row => row.requirementRef),
    imagePrompts: latestRows(media?.prompts.filter(row => mediaPromptRefs.has(row.promptRef)) ?? [], row => row.promptRef),
    visualPrompts: latestRows(studio?.prompts.filter(row => visualPromptRefs.has(row.promptRef)) ?? [], row => row.promptRef),
    characterReviews: media?.reviews?.filter(row => characterCandidateRefs.has(row.candidateRef)) ?? [],
    visualReviews: studio?.reviews.filter(row => visualCandidateRefs.has(row.candidateRef)) ?? [],
    mediaReferences: state.referenceMedia?.filter(row => referenceMediaRefs.has(row.assetRef)) ?? [],
    voices,
    jobs: state.jobs.filter(row => sourceJobRefs.has(row.jobRef)).map(({ jobRef, planRef, planVersion, status, output, outputArtifacts }) => ({ jobRef, planRef, planVersion, status, output, outputArtifacts })),
    adoptions: state.videoAdoptions?.filter(row => planRefs.has(row.planRef)) ?? [],
    sourceReviews: state.continuationSourceReviews?.filter(row => planRefs.has(row.targetPlanRef) &&
      !(row.targetPlanRef === target.planRef && row.targetPlanVersion === target.version)) ?? [],
  };
}
