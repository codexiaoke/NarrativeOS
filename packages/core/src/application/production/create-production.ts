import { VideoJobReconcileInputSchema, type VideoJobReconcileInput } from '@narrativeos/contracts/production/video-api';
import { advanceApiVideoJob } from './advance-api-video-job.js';
import { validateApiVideoPlan, videoApiCatalog, AUTODL_VIDEO_URL } from '../../domain/production/video-api.js';
import type { VideoApiAccess } from '../../ports/video-api.js';
import { createRecycle } from '../recycle/create-recycle.js';
import { BusinessError, Value } from '@narrativeos/contracts/common';
import type { ContentSnapshot } from '@narrativeos/contracts/changes';
import type { SceneData } from '@narrativeos/contracts/script';
import { WorkflowGraphSchema, ProductionReadInputSchema, ShotSaveInputSchema, VideoPromptSaveInputSchema, WorkflowRegisterInputSchema,
  VideoPlanSaveInputSchema, VideoJobSubmitInputSchema, VideoJobCancelInputSchema, VideoJobCloseInputSchema, VideoJobRetryInputSchema,
  VideoFeedbackSaveInputSchema, VideoAdoptInputSchema,
  SequenceSaveInputSchema, type ProductionReadOutput, type ProductionState,
  ReferenceMediaImportInputSchema, SpatialLayoutSaveInputSchema, type ReferenceMediaImportInput, type SpatialLayoutSaveInput,
  type ProductionWriteOutput, type ShotSaveInput, type VideoPromptSaveInput, type WorkflowRegisterInput,
  type VideoPlanSaveInput, type VideoJobSubmitInput, type VideoJobCancelInput, type VideoJobCloseInput, type VideoJobRetryInput,
  type VideoFeedbackSaveInput, type VideoAdoptInput,
  type SequenceSaveInput, type SequenceRecord,
  type VideoJobRecord, type WorkflowGraph, type WorkflowRecord,
  WorkflowCheckInputSchema, type WorkflowCheckInput, type WorkflowCheckOutput,
  LatentInspectInputSchema, H3LatentMetadataSchema, type LatentInspectInput, type LatentInspectOutput, type ContinuationRecord, type ContinuationSelection,
  ContinuationSourceReviewSaveInputSchema, type ContinuationSourceReviewSaveInput,
  ContinuationRuntimeReportSchema,
  type QueuedContinuationWindow, type ContinuationDependencyInput,
} from '@narrativeos/contracts/production';
import type { MediaState } from '@narrativeos/contracts/media';
import type { StudioState } from '@narrativeos/contracts/studio';
import type { ComfyClient, VideoFiles, ReferenceMediaFiles } from '../../ports/production.js';
import type { MediaFiles } from '../../ports/media.js';
import type { Persistence, UnitOfWork } from '../../ports/persistence.js';
import type { System } from '../../ports/system.js';
import type { ExecutionContext } from '../execution-context.js';
import { authorize } from '../access/authorize.js';
import { candidateReviewReasons } from '../../domain/media/candidate-review.js';
import { studioCandidateReviewReasons } from '../../domain/studio/candidate-review.js';
import { voiceNeedsReview } from '../../domain/media/voice-review.js';
import { collectOutputPack } from './output-pack.js';
import { createVoices } from './create-voices.js';
import { createBatches } from './create-batches.js';
import { compileSequencePost, compileSequenceRehearsal } from './sequence-post.js';
import { createFilms, filmSummaries } from './create-films.js';
import type { FilmRenderer } from '../../ports/film-renderer.js';
import { selectGenerationServer } from '../../domain/production/server-catalog.js';
import { canCloseVideoJob, videoJobControlVersion } from '../../domain/production/job-control.js';
import { requestVideoCancellation } from '../../domain/production/job-cancellation.js';
import type { GenerationServerCatalog } from '@narrativeos/contracts/configuration';
import { dispatchPredecessorPending, schedulableVideoJobs } from '../../domain/production/job-scheduling.js';
import { describeVideoPacing, validateVideoPacing } from '../../domain/production/pacing.js';
import type { MediaInspector } from '../../ports/media-inspector.js';
import { createVideoReviews } from './create-video-reviews.js';
import { continuationWindowErrors, continuationMetadataErrors, continuationSourceDependencies, h3NativeWindowError } from '../../domain/production/continuation.js';
import { createGlobalWorkflows, emptyGlobalWorkflows } from './create-global-workflows.js';
import { registerWorkflowRecord, workflowPort as port, workflowNumericPort as numericPort } from '../../domain/production/workflow-registration.js';
import { continuationReportError } from '../../domain/production/continuation-report.js';
import { generationModeErrors } from '../../domain/production/generation-mode.js';
import { queuedContinuationErrors } from '../../domain/production/continuation.js';
import { createContinuationQueue } from './create-continuation-queue.js';
import { VideoPlanReadInputSchema, VideoInputsCompareInputSchema, type VideoPlanReadInput, type VideoInputsCompareInput } from '@narrativeos/contracts/production/director';
import { describeVideoPlan, compareVideoInputs } from '../../domain/production/director.js';
import type { RecommendedWorkflowCatalog } from '../../ports/recommended-workflows.js';

const invalid = (message: string): never => { throw new BusinessError({ code: 'INVALID_INPUT', message, retryable: false }); };
const missing = (): never => { throw new BusinessError({ code: 'NOT_FOUND', message: '没有找到这项制作记录，请重新读取作品。', retryable: false }); };
const empty = (scopeRef: string): ProductionState => ({ scopeRef, revision: 'production:empty', shots: [], prompts: [], workflows: [], plans: [], jobs: [], sequences: [] });
const latest = <T extends { version: number }>(rows: T[]) => rows.reduce<T | undefined>((a, b) => !a || b.version > a.version ? b : a, undefined);
type Port = { nodeId: string; inputName: string; jsonPath?: (string | number)[] };

export function createProduction(ports: { outputArtifactFiles?: import('../../ports/production.js').OutputArtifactFiles; h3LatentFiles?: import('../../ports/production.js').H3LatentFiles; persistence: Persistence; system: System; imageFiles: MediaFiles; videoFiles: VideoFiles; filmRenderer?: FilmRenderer; mediaInspector?: MediaInspector;
  videoApi?: VideoApiAccess; recommendedWorkflows?: RecommendedWorkflowCatalog;
  withSubmissionGate?(apiUrl: string, submit: () => Promise<void>): Promise<void | { paused: string }>;
  referenceMediaFiles?: ReferenceMediaFiles; comfy: ComfyClient; getComfyUrl(): Promise<string>; getComfyServers(): Promise<GenerationServerCatalog> }) {
  const { persistence, system, imageFiles, videoFiles, referenceMediaFiles, comfy } = ports;
  const globalWorkflows = createGlobalWorkflows(ports);
  function readState(scopeRef: string, tx = persistence.read): ProductionState {
    const local = tx.production.read(scopeRef) ?? empty(scopeRef);
    const global = tx.globalWorkflows.read() ?? emptyGlobalWorkflows();
    const rows = new Map(local.workflows.map(row => [`${row.workflowRef}:${row.version}`, row]));
    for (const row of global.workflows) rows.set(`${row.workflowRef}:${row.version}`, row);
    return { ...local, workflows: [...rows.values()] };
  }
  function saveState(state: ProductionState, expectedRevision: string, tx: UnitOfWork) {
    const globalRefs = new Set(tx.globalWorkflows.read()?.workflows.map(row => row.workflowRef) ?? []);
    // A project's used versions remain self-contained for jobs and project exports.
    // Unused shared entries stay in the global library rather than being copied into each project.
    const used = new Set(state.plans.map(row => `${row.workflowRef}:${row.workflowVersion}`));
    tx.production.save({ ...state, workflows: state.workflows.filter(row => !globalRefs.has(row.workflowRef) || used.has(`${row.workflowRef}:${row.version}`)) }, expectedRevision);
  }
  function scope(scopeRef: string, ctx: ExecutionContext, permission: 'read' | 'write', tx = persistence.read) {
    const project = tx.projects.openScope(scopeRef) ?? missing();
    authorize(ctx, permission, project.project.projectRef);
    const narrative = tx.content.read(scopeRef, project.scope.revision);
    if (!narrative) invalid('请先保存剧本，再设计镜头。');
    return { project, narrative: narrative! };
  }
  function sceneBlocks(narrative: ContentSnapshot, sceneRef: string, blockRefs: string[]) {
    const scene = narrative.entities.find(item => item.entityRef === sceneRef) ?? missing();
    if (scene.payload.entityType !== 'Scene') invalid('镜头须关联已保存场次。');
    const data = scene.payload.data as SceneData;
    const blocks = blockRefs.map(ref => data.blocks?.find(item => item.blockRef === ref) ?? missing());
    return { data, fingerprint: system.fingerprint({ sceneRef, locationRef: data.locationRef, blocks }) };
  }
  function shot(state: ProductionState, ref: string) { return latest(state.shots.filter(item => item.shotRef === ref)) ?? missing(); }
  function prompt(state: ProductionState, ref: string, includeDeleted = false) {
    const row = latest(state.prompts.filter(item => item.promptRef === ref)) ?? missing();
    if (row.deletedAt && !includeDeleted) missing();
    return row;
  }
  function workflow(state: ProductionState, ref: string | undefined) { return latest(state.workflows.filter(item => item.workflowRef === ref)) ?? missing(); }
  function plan(state: ProductionState, ref: string) { return latest(state.plans.filter(item => item.planRef === ref)) ?? missing(); }
  function sequence(state: ProductionState, ref: string) { return latest(state.sequences.filter(item => item.sequenceRef === ref)) ?? missing(); }
  function shotSpaceChanged(state: ProductionState, selectedShot: ProductionState['shots'][number], narrative: ContentSnapshot) {
    if (!selectedShot.spatialLayoutRef) return false;
    const layout = latest((state.spatialLayouts ?? []).filter(item => item.layoutRef === selectedShot.spatialLayoutRef));
    if (!layout || layout.version !== selectedShot.spatialLayoutVersion) return true;
    const location = narrative.entities.find(item => item.entityRef === layout.locationRef && item.payload.entityType === 'Location');
    if (!location || location.recordRevision !== layout.locationRevision) return true;
    const scene = narrative.entities.find(item => item.entityRef === selectedShot.sceneRef && item.payload.entityType === 'Scene');
    // An explicitly selected layout also supports flashbacks/inserts in another
    // place. Scene/block changes are still checked by the narrative fingerprint.
    return !scene;
  }
  function characterReferenceChanged(media: MediaState | undefined, candidate: MediaState['candidates'][number], narrative: ContentSnapshot) {
    const person = narrative.entities.find(item => item.entityRef === candidate.characterRef && item.payload.entityType === 'Character');
    const look = latest(media?.looks.filter(item => item.lookRef === candidate.lookRef) ?? []);
    const requirement = latest(media?.requirements.filter(item => item.requirementRef === candidate.requirementRef) ?? []);
    const usedPrompt = candidate.promptRef ? latest(media?.prompts.filter(item => item.promptRef === candidate.promptRef) ?? []) : undefined;
    if (!person || !look || !requirement || (candidate.promptRef && !usedPrompt)) return true;
    return candidateReviewReasons(candidate, { characterRevision: person.recordRevision, lookVersion: look.version,
      requirementVersion: requirement.version, ...(usedPrompt ? { promptVersion: usedPrompt.version } : {}) }, media?.reviews ?? []).length > 0;
  }
  function studioReferenceChanged(studio: StudioState | undefined, candidate: StudioState['candidates'][number], narrative: ContentSnapshot) {
    const subject = latest(studio?.subjects.filter(item => item.subjectRef === candidate.subjectRef) ?? []);
    const usedPrompt = candidate.promptRef ? latest(studio?.prompts.filter(item => item.promptRef === candidate.promptRef) ?? []) : undefined;
    if (!subject || (candidate.promptRef && !usedPrompt)) return true;
    const anchor = narrative.entities.find(item => item.entityRef === subject.anchorRef);
    let fingerprint: string | undefined;
    if (subject.kind === 'scene') {
      if (anchor?.payload.entityType === 'Location' && !subject.blockRef) fingerprint = anchor.recordRevision;
    } else if (anchor?.payload.entityType === 'Scene') {
      if (subject.blockRef) {
        const block = (anchor.payload.data as SceneData).blocks?.find(item => item.blockRef === subject.blockRef);
        if (block) fingerprint = system.fingerprint({ sceneRef: subject.anchorRef, block });
      } else fingerprint = anchor.recordRevision;
    }
    return studioCandidateReviewReasons(candidate, subject, fingerprint, usedPrompt?.version, studio?.reviews ?? []).length > 0;
  }
  function validateApiImage(asset: { width: number; height: number }) {
    if (asset.width < 300 || asset.height < 300 || asset.width > 6000 || asset.height > 6000 || asset.width / asset.height < 0.4 || asset.width / asset.height > 2.5) invalid('Seedance 参考图边长需为300至6000像素，宽高比0.4至2.5；请提供合适原图，不自动裁剪或补图。');
  }
  function generationSeconds(selectedWorkflow: WorkflowRecord, requested?: number): number {
    if (!selectedWorkflow.importedFileName || !selectedWorkflow.sourceDefinition ||
      selectedWorkflow.graphHash !== system.fingerprint(selectedWorkflow.graph) ||
      selectedWorkflow.graphHash !== system.fingerprint(selectedWorkflow.sourceDefinition))
      return invalid('请先由用户提供原始 API 文件并导入；旧工作流保留供回看，不能直接用于新生成。');
    const control = selectedWorkflow.durationControl;
    const h3Native = selectedWorkflow.latentSlots?.some(slot => slot.format === 'narrativeos-h3-av-v1');
    if (h3Native && selectedWorkflow.frameRatePort && numericPort(selectedWorkflow.graph, selectedWorkflow.frameRatePort) !== 24)
      return invalid('H3联合潜空间使用24帧每秒的原生采样时钟；输出重定时帧率不能代替采样时钟。');
    let seconds: number;
    if (control) {
      if (requested === undefined || !Number.isFinite(requested) || requested < control.minimum || requested > control.maximum ||
        (control.integer && !Number.isInteger(requested))) return invalid('请按工作流已登记范围选择生成时长。');
      if (control.unit === 'seconds') seconds = requested;
      else {
        if (!selectedWorkflow.frameRatePort) return invalid('工作流缺少帧率映射，无法核对十五秒上限。');
        seconds = requested / (h3Native ? 24 : numericPort(selectedWorkflow.graph, selectedWorkflow.frameRatePort));
      }
    } else {
      if (requested !== undefined) return invalid('这份工作流没有可调时长输入，不能改变原图时长。');
      if (!selectedWorkflow.totalFramesPort || !selectedWorkflow.frameRatePort)
        return invalid('工作流未提供可核对的时长输入或帧数与帧率，请与用户确认 API 图；不能猜测或修改工作流。');
      seconds = numericPort(selectedWorkflow.graph, selectedWorkflow.totalFramesPort) /
        (h3Native ? 24 : numericPort(selectedWorkflow.graph, selectedWorkflow.frameRatePort));
    }
    if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 15)
      return invalid('单次生成最长十五秒；请按剧情选择合适片长，不补满十五秒，也不自动截断或拆成大量短片。');
    const nativeError = h3Native ? h3NativeWindowError(seconds) : undefined;
    if (nativeError) return invalid(nativeError);
    return seconds;
  }
  function planReasons(state: ProductionState, row: ProductionState['plans'][number], narrative: ContentSnapshot, checkExecution = true, visiting = new Set<string>(), allowSourceReview = true): string[] {
    const identity = `${row.planRef}:${row.version}`;
    if (visiting.has(identity)) return ['continuation_source_cycle'];
    visiting = new Set(visiting).add(identity);
    const reasons: string[] = [], currentShot = shot(state, row.shotRef), currentPrompt = prompt(state, row.promptRef, true), currentWorkflow = row.api ? undefined : workflow(state, row.workflowRef);
    if (currentPrompt.deletedAt) reasons.push('video_prompt_deleted');
    try { if (checkExecution) { if (row.api) validateApiVideoPlan(row, currentPrompt); else generationSeconds(currentWorkflow!, row.generationDuration); } }
    catch (error) { if (error instanceof BusinessError) reasons.push('workflow_execution_policy'); else throw error; }
    if (currentShot.version !== row.shotVersion) reasons.push('shot_changed');
    if (shotSpaceChanged(state, currentShot, narrative)) reasons.push('space_changed');
    try { if (sceneBlocks(narrative, currentShot.sceneRef, currentShot.blockRefs).fingerprint !== row.narrativeFingerprint) reasons.push('script_changed'); }
    catch (error) { if (error instanceof BusinessError) reasons.push('script_changed'); else throw error; }
    if (currentPrompt.version !== row.promptVersion) reasons.push('video_prompt_changed');
    if (currentWorkflow && currentWorkflow.version !== row.workflowVersion) reasons.push('workflow_changed');
    for (const segment of row.shotPrompts ?? []) {
      const currentSegmentShot = shot(state, segment.shotRef), currentSegmentPrompt = prompt(state, segment.promptRef, true);
      if (currentSegmentPrompt.deletedAt) reasons.push('video_prompt_deleted');
      if (currentSegmentShot.version !== segment.shotVersion) reasons.push('shot_changed');
      if (shotSpaceChanged(state, currentSegmentShot, narrative)) reasons.push('space_changed');
      try { if (sceneBlocks(narrative, currentSegmentShot.sceneRef, currentSegmentShot.blockRefs).fingerprint !== segment.narrativeFingerprint) reasons.push('script_changed'); }
      catch (error) { if (error instanceof BusinessError) reasons.push('script_changed'); else throw error; }
      if (currentSegmentPrompt.version !== segment.promptVersion) reasons.push('video_prompt_changed');
    }
    for (const segment of row.nativeTimeline ?? []) {
      const currentSegmentShot = shot(state, segment.shotRef);
      if (currentSegmentShot.version !== segment.shotVersion) reasons.push('shot_changed');
      if (shotSpaceChanged(state, currentSegmentShot, narrative)) reasons.push('space_changed');
      try { if (sceneBlocks(narrative, currentSegmentShot.sceneRef, currentSegmentShot.blockRefs).fingerprint !== segment.narrativeFingerprint) reasons.push('script_changed'); }
      catch (error) { if (error instanceof BusinessError) reasons.push('script_changed'); else throw error; }
    }
    const media = persistence.read.media.read(state.scopeRef), studio = persistence.read.studio.read(state.scopeRef);
    for (const ref of row.references) {
      if (ref.source === 'studio') {
        const candidate = studio?.candidates.find(item => item.candidateRef === ref.candidateRef);
        if (!candidate || candidate.assetRef !== ref.assetRef) reasons.push('reference_missing');
        if (candidate && studioReferenceChanged(studio, candidate, narrative)) reasons.push('reference_changed');
      } else {
        const candidate = media?.candidates.find(item => item.candidateRef === ref.candidateRef);
        if (!candidate || candidate.assetRef !== ref.assetRef) reasons.push('reference_missing');
        if (candidate) {
          if (characterReferenceChanged(media, candidate, narrative)) reasons.push('reference_changed');
        }
      }
    }
    for (const ref of row.mediaReferences ?? []) {
      const asset = state.referenceMedia?.find(item => item.assetRef === ref.assetRef);
      if (!asset || asset.sha256 !== ref.sha256 || asset.kind !== ref.kind || asset.mimeType !== ref.mimeType) reasons.push('reference_missing');
      if (ref.voiceRef) {
        const voice = (state.voiceIdentities ?? []).filter(row => row.voiceRef === ref.voiceRef).at(-1);
        if (!voice || voice.version !== ref.voiceVersion || voiceNeedsReview(voice, state, narrative) || !voice.referenceAudioRefs.includes(ref.assetRef)) reasons.push('voice_changed');
      }
    }
    if (row.continuation) {
      const source = row.continuation, sourceJob = state.jobs.find(job => job.jobRef === source.sourceJobRef);
      const sourcePlan = state.plans.find(plan => plan.planRef === source.sourcePlanRef && plan.version === source.sourcePlanVersion);
      const sourceWorkflow = state.workflows.find(workflow => workflow.workflowRef === source.sourceWorkflowRef && workflow.version === source.sourceWorkflowVersion);
      const artifact = sourceJob?.outputArtifacts?.find(file => file.filename === source.artifactFilename);
      if (!sourceJob || sourceJob.status !== 'succeeded' || sourceJob.planRef !== source.sourcePlanRef || sourceJob.planVersion !== source.sourcePlanVersion ||
        sourceJob.output?.sha256 !== source.sourceVideoSha256 || artifact?.sha256 !== source.sha256 || artifact.sizeBytes !== source.sourceArtifactSizeBytes ||
        !sourceWorkflow || sourceWorkflow.graphHash !== source.sourceWorkflowGraphHash || !sourcePlan)
        reasons.push('continuation_source_missing');
      else {
        const adopted = state.videoAdoptions?.filter(adoption => adoption.planRef === source.sourcePlanRef && adoption.planVersion === source.sourcePlanVersion).at(-1)?.jobRef;
        const changed = plan(state, source.sourcePlanRef).version !== source.sourcePlanVersion || adopted !== source.sourceAdoptionJobRef ||
          planReasons(state, sourcePlan, narrative, false, visiting, false).length > 0;
        const review = allowSourceReview ? state.continuationSourceReviews?.filter(review => review.targetPlanRef === row.planRef && review.targetPlanVersion === row.version &&
          review.sourceJobRef === source.sourceJobRef && review.artifactSha256 === source.sha256).at(-1) : undefined;
        if (review?.decision === 'reject') reasons.push('continuation_source_review_rejected');
        else {
          const accepted = review?.decision === 'reuse' && review.sourceDependencyFingerprint === sourceDependencyFingerprint(state, row, narrative);
          if (changed && !accepted) reasons.push('continuation_source_changed');
          if (review?.decision === 'reuse' && !accepted) reasons.push('continuation_source_review_required');
        }
      }
    }
    return [...new Set(reasons)];
  }
  function sequenceReasons(state: ProductionState, row: SequenceRecord, narrative: ContentSnapshot): string[] {
    const reasons: string[] = [];
    for (const entry of row.entries) {
      if (entry.kind !== 'shot') continue;
      const currentShot = latest(state.shots.filter(item => item.shotRef === entry.shotRef));
      if (!currentShot) { reasons.push('shot_missing'); continue; }
      if (currentShot.version !== entry.shotVersion) reasons.push('shot_changed');
      try { if (sceneBlocks(narrative, currentShot.sceneRef, currentShot.blockRefs).fingerprint !== currentShot.narrativeFingerprint) reasons.push('script_changed'); }
      catch (error) { if (error instanceof BusinessError) reasons.push('script_changed'); else throw error; }
      if (entry.previewImage) {
        try { if (sequenceImage(state, narrative, entry.previewImage.source, entry.previewImage.assetRef).sha256 !== entry.previewImage.sha256) reasons.push('preview_image_changed'); }
        catch (error) { if (error instanceof BusinessError) reasons.push('preview_image_changed'); else throw error; }
      }
      if (entry.jobRef) {
        const job = state.jobs.find(item => item.jobRef === entry.jobRef);
        if (!job || job.status !== 'succeeded' || !job.output) reasons.push('video_missing');
      }
    }
    for (const clip of row.rehearsal?.audioClips ?? [])
      if (!state.referenceMedia?.some(asset => asset.assetRef === clip.assetRef && asset.kind === 'audio' && asset.sha256 === clip.sha256)) reasons.push('rehearsal_audio_changed');
    for (const overlay of row.postProduction?.audioOverlays ?? [])
      if (!state.referenceMedia?.some(asset => asset.assetRef === overlay.assetRef && asset.kind === 'audio')) reasons.push('audio_missing');
    for (const graphic of row.postProduction?.graphics ?? []) if (graphic.kind === 'image') {
      try { const current = sequenceImage(state, narrative, graphic.source, graphic.assetRef); if (current.sha256 !== graphic.sha256) reasons.push('graphic_changed'); }
      catch (error) { if (error instanceof BusinessError) reasons.push('graphic_changed'); else throw error; }
    }
    return [...new Set(reasons)];
  }
  function sequenceImage(state: ProductionState, narrative: ContentSnapshot, source: 'character' | 'studio', assetRef: string) {
    if (source === 'character') {
      const media = persistence.read.media.read(state.scopeRef), asset = media?.assets.find(row => row.assetRef === assetRef), candidate = media?.candidates.find(row => row.assetRef === assetRef);
      if (!asset || !candidate || characterReferenceChanged(media, candidate, narrative)) return invalid('图文图片缺失或已待复核，请确认后再用于后期。');
      return { sha256: asset.sha256, mimeType: asset.mimeType };
    }
    const studio = persistence.read.studio.read(state.scopeRef), asset = studio?.assets.find(row => row.assetRef === assetRef), candidate = studio?.candidates.find(row => row.assetRef === assetRef);
    if (!asset || !candidate || studioReferenceChanged(studio, candidate, narrative)) return invalid('图文图片缺失或已待复核，请确认后再用于后期。');
    return { sha256: asset.sha256, mimeType: asset.mimeType };
  }
  function write<I extends { scopeRef: string; expectedProductionRevision: string; idempotencyKey: string }>(action: string, input: I, ctx: ExecutionContext,
    change: (state: ProductionState, narrative: ContentSnapshot, tx: UnitOfWork) => { ref: string; version?: number }): ProductionWriteOutput {
    scope(input.scopeRef, ctx, 'write');
    const operation = { clientId: ctx.clientId, action, scopeRef: input.scopeRef, key: input.idempotencyKey };
    const fingerprint = system.fingerprint(input);
    return persistence.transaction(tx => {
      const prior = tx.operations.find(operation);
      if (prior) {
        if (prior.fingerprint !== fingerprint) throw new BusinessError({ code: 'IDEMPOTENCY_CONFLICT', message: '这次操作标识已用于另一项制作。', retryable: false });
        if (!('ref' in prior.result)) throw new Error('Unexpected production operation result.');
        return { ...prior.result, replayed: true };
      }
      const { narrative } = scope(input.scopeRef, ctx, 'write', tx);
      const state = structuredClone(readState(input.scopeRef, tx));
      if (state.revision !== input.expectedProductionRevision) throw new BusinessError({ code: 'REVISION_CONFLICT', message: '制作记录已更新，请重新读取再操作。', retryable: false, currentRevision: state.revision });
      const changed = change(state, narrative, tx);
      state.revision = system.newRef('production_rev'); saveState(state, input.expectedProductionRevision, tx);
      const result: ProductionWriteOutput = { revision: state.revision, ref: changed.ref, ...(changed.version ? { version: changed.version } : {}), replayed: false };
      tx.operations.save({ ...operation, fingerprint, result }); return result;
    });
  }
  function replayWrite(action: string, input: { scopeRef: string; idempotencyKey: string }, ctx: ExecutionContext): ProductionWriteOutput | undefined {
    scope(input.scopeRef, ctx, 'write');
    const prior = persistence.transaction(tx => tx.operations.find({ clientId: ctx.clientId, action, scopeRef: input.scopeRef, key: input.idempotencyKey }));
    if (!prior) return undefined;
    if (prior.fingerprint !== system.fingerprint(input)) throw new BusinessError({ code: 'IDEMPOTENCY_CONFLICT', message: '这次操作标识已用于另一项制作。', retryable: false });
    if (!('ref' in prior.result)) throw new Error('Unexpected production operation result.');
    return { ...prior.result, replayed: true };
  }
  function controlJob(action: string, input: { scopeRef: string; jobRef: string; idempotencyKey: string }, ctx: ExecutionContext,
    change: (job: VideoJobRecord, state: ProductionState) => boolean): ProductionWriteOutput {
    scope(input.scopeRef, ctx, 'write');
    return persistence.transaction(tx => {
      const prior = tx.operations.find({ clientId: ctx.clientId, action, scopeRef: input.scopeRef, key: input.idempotencyKey });
      if (prior) {
        if (prior.fingerprint !== system.fingerprint(input)) throw new BusinessError({ code: 'IDEMPOTENCY_CONFLICT', message: '这次操作标识已用于另一项制作。', retryable: false });
        if (!('ref' in prior.result)) throw new Error('Unexpected production operation result.');
        return { ...prior.result, replayed: true };
      }
      scope(input.scopeRef, ctx, 'write', tx);
      const state = structuredClone(readState(input.scopeRef, tx)), revision = state.revision;
      const job = state.jobs.find(row => row.jobRef === input.jobRef) ?? missing();
      if (change(job, state)) { state.revision = system.newRef('production_rev'); saveState(state, revision, tx); }
      const result: ProductionWriteOutput = { revision: state.revision, ref: job.jobRef, replayed: false };
      tx.operations.save({ clientId: ctx.clientId, action, scopeRef: input.scopeRef, key: input.idempotencyKey, fingerprint: system.fingerprint(input), result });
      return result;
    });
  }
  async function selectedServer(serverRef?: string, selectedPlan?: ProductionState['plans'][number]) {
    if (selectedPlan?.api) {
      if (serverRef) invalid('外部 API 方案无需选择 ComfyUI 服务器。');
      const settings = await ports.videoApi?.settings();
      if (!settings?.configured || !settings.enabled) invalid('请先在设置中配置并启用 AutoDL 视频 API。');
      return { serverRef: 'api:autodl', name: 'AutoDL 视频 API', apiUrl: AUTODL_VIDEO_URL, maxConcurrent: settings!.maxConcurrent, enabled: true };
    }
    return selectGenerationServer(await ports.getComfyServers(), serverRef);
  }
  function pacingSummary(state: ProductionState, selected: ProductionState['plans'][number]) {
    let seconds: number | undefined;
    try { seconds = selected.api ? selected.generationDuration : generationSeconds(workflow(state, selected.workflowRef), selected.generationDuration); }
    catch (error) { if (!(error instanceof BusinessError)) throw error; }
    return selected.pacing ? describeVideoPacing({ planRef: selected.planRef, planVersion: selected.version, generationSeconds: seconds, pacing: selected.pacing }) : undefined;
  }
  function pacingBlocks(state: ProductionState, narrative: ContentSnapshot, selected: ProductionState['plans'][number]) {
    const refs = new Set([selected.shotRef, ...(selected.nativeTimeline ?? selected.shotPrompts ?? []).map(row => row.shotRef)]);
    const blocks = [...refs].flatMap(ref => {
      const row = shot(state, ref), scene = narrative.entities.find(item => item.entityRef === row.sceneRef && item.payload.entityType === 'Scene');
      return ((scene?.payload.data as SceneData | undefined)?.blocks ?? []).filter(block => row.blockRefs.includes(block.blockRef));
    });
    return blocks;
  }
  function executablePlan(state: ProductionState, narrative: ContentSnapshot, planRef: string, expectedVersion: number, requireMode = true, dependency?: QueuedContinuationWindow) {
    const selected = plan(state, planRef);
    if (selected.version !== expectedVersion) invalid('执行方案已有新版，请重新读取并确认后再提交。');
    if (selected.api) {
      if (dependency) invalid('此 API 不支持潜空间续接队列。');
      validateApiVideoPlan(selected, prompt(state, selected.promptRef), requireMode);
      if (planReasons(state, selected, narrative).length) invalid('镜头或提示词已变化，请先复核 API 方案。');
      return selected;
    }
    const selectedWorkflow = workflow(state, selected.workflowRef);
    const modeErrors = dependency ? queuedContinuationErrors(selected, dependency, generationSeconds(selectedWorkflow, selected.generationDuration), selectedWorkflow)
      : requireMode ? generationModeErrors(selected, selectedWorkflow, true) : [];
    if (modeErrors.length) invalid(modeErrors.join(' '));
    generationSeconds(workflow(state, selected.workflowRef), selected.generationDuration);
    if (planReasons(state, selected, narrative).length) invalid('镜头、工作流或参考图已变化，请先复核执行方案。');
    return selected;
  }
  function continuationSource(state: ProductionState, selection: ContinuationSelection, narrative: ContentSnapshot, targetPlanRef?: string): ContinuationRecord {
    const sourceJob = state.jobs.find(job => job.jobRef === selection.sourceJobRef) ?? missing();
    if (sourceJob.status !== 'succeeded' || !sourceJob.output) invalid('请选用已完整保存的源视频候选，不能引用运行中或失败的任务。');
    if (sourceJob.planRef === targetPlanRef) invalid('续接方案不能引用自身计划，请新建独立的下一段方案。');
    const sourcePlan = state.plans.find(plan => plan.planRef === sourceJob.planRef && plan.version === sourceJob.planVersion) ?? missing();
    if (sourcePlan.api) invalid('此 API 候选没有潜空间归档，不能用作潜空间续接来源。');
    const sourceWorkflow = state.workflows.find(workflow => workflow.workflowRef === sourcePlan.workflowRef && workflow.version === sourcePlan.workflowVersion) ?? missing();
    const artifact = sourceJob.outputArtifacts?.find(file => file.filename === selection.artifactFilename) ?? invalid('所选任务没有保存潜变量归档，不能把MP4参考当作latent续接。');
    if (artifact.sha256 !== selection.sha256) invalid('潜变量哈希与准确源任务不一致，请重新读取归档。');
    const adopted = state.videoAdoptions?.filter(adoption => adoption.planRef === sourcePlan.planRef && adoption.planVersion === sourcePlan.version).at(-1)?.jobRef;
    return { ...selection, strategy: 'guide', sourcePlanRef: sourcePlan.planRef, sourcePlanVersion: sourcePlan.version,
      sourceWorkflowRef: sourceWorkflow.workflowRef, sourceWorkflowVersion: sourceWorkflow.version, sourceWorkflowGraphHash: sourceWorkflow.graphHash,
      sourceVideoSha256: sourceJob.output!.sha256, sourceArtifactSizeBytes: artifact.sizeBytes,
      ...(adopted ? { sourceAdoptionJobRef: adopted } : {}) };
  }
  function sourceDependencyFingerprint(state: ProductionState, selected: ProductionState['plans'][number], narrative: ContentSnapshot) {
    return system.fingerprint(continuationSourceDependencies(state, selected, narrative,
      persistence.read.media.read(state.scopeRef), persistence.read.studio.read(state.scopeRef)));
  }
  async function inspectLatent(state: ProductionState, narrative: ContentSnapshot, sourceJobRef: string): Promise<LatentInspectOutput> {
    const sourceJob = state.jobs.find(job => job.jobRef === sourceJobRef) ?? missing();
    if (sourceJob.status !== 'succeeded' || !sourceJob.output) return invalid('请先等待源视频与归档完整保存。');
    const sourcePlan = state.plans.find(plan => plan.planRef === sourceJob.planRef && plan.version === sourceJob.planVersion) ?? missing();
    if (sourcePlan.api) invalid('此 API 候选没有潜空间归档，不能用作潜空间续接来源。');
    const sourceWorkflow = state.workflows.find(workflow => workflow.workflowRef === sourcePlan.workflowRef && workflow.version === sourcePlan.workflowVersion) ?? missing();
    const sourceNeedsReview = plan(state, sourcePlan.planRef).version !== sourcePlan.version || planReasons(state, sourcePlan, narrative, false).length > 0;
    const lineage: LatentInspectOutput['lineage'] = [], visited = new Set<string>();
    let ancestor = sourcePlan.continuation;
    while (ancestor && lineage.length < 200 && !visited.has(ancestor.sourceJobRef)) {
      visited.add(ancestor.sourceJobRef);
      lineage.push({ jobRef: ancestor.sourceJobRef, planRef: ancestor.sourcePlanRef, planVersion: ancestor.sourcePlanVersion,
        sha256: ancestor.sha256, sourceEndSeconds: ancestor.sourceEndSeconds, contextSeconds: ancestor.contextSeconds });
      ancestor = state.plans.find(plan => plan.planRef === ancestor!.sourcePlanRef && plan.version === ancestor!.sourcePlanVersion)?.continuation;
    }
    const executedApiSha256 = sourceJob.outputArtifacts?.find(file => file.filename === 'executed-api.json')?.sha256;
    const base = { scopeRef: state.scopeRef, jobRef: sourceJob.jobRef, planRef: sourcePlan.planRef, planVersion: sourcePlan.version,
      workflowRef: sourceWorkflow.workflowRef, workflowVersion: sourceWorkflow.version, workflowGraphHash: sourceWorkflow.graphHash,
      sourceVideoSha256: sourceJob.output.sha256, artifactFilename: 'latent.safetensors' as const, sourceNeedsReview, lineage, lineageTruncated: !!ancestor,
      ...(executedApiSha256 ? { executedApiSha256 } : {}) };
    const artifact = sourceJob.outputArtifacts?.find(file => file.filename === 'latent.safetensors');
    if (!artifact) return { ...base, status: 'missing', message: '这条候选没有latent归档，可继续使用其MP4参考；latent续接需要真实潜变量输出。' };
    if (!ports.h3LatentFiles) return { ...base, status: 'unsupported', message: '当前服务未配置H3潜变量回读，未验证归档可用。' };
    try {
      const metadata = await ports.h3LatentFiles.inspect({ sha256: artifact.sha256, sizeBytes: artifact.sizeBytes });
      if (!Value.Check(H3LatentMetadataSchema, metadata)) return { ...base, status: 'unsupported', message: '归档不是已声明的H3联合AV格式，不能按扩展名猜测内容。' };
      if (metadata.sha256 !== artifact.sha256 || metadata.sizeBytes !== artifact.sizeBytes)
        return { ...base, status: 'corrupt', message: '潜变量实际哈希或大小与准确归档记录不符，不能用于续接。' };
      if (Math.abs(metadata.audio.durationSeconds - metadata.video.durationSeconds) > 1 / 40 + 0.000001)
        return { ...base, metadata, status: 'unsupported', message: '归档视频与音频潜变量的时钟不匹配，不能用于联合AV续接。' };
      if (ports.mediaInspector) {
        const inspectedVideo = await ports.mediaInspector.inspect(sourceJob.output.sha256, { frameTimes: [] });
        const actualVideo = { durationSeconds: inspectedVideo.durationSeconds, frameRate: inspectedVideo.fps,
          width: inspectedVideo.width, height: inspectedVideo.height };
        if (Math.abs(actualVideo.durationSeconds - metadata.video.durationSeconds) > 1 / 24 + 0.000001 ||
          Math.abs(actualVideo.frameRate - 24) > 0.0001 || actualVideo.width !== metadata.video.width || actualVideo.height !== metadata.video.height)
          return { ...base, metadata, actualVideo, status: 'unsupported', message: '实际视频的长度、帧率或画布与原始潜变量不一致，无法把视频时间直接当作latent结束点；请核对原始采样输出。' };
        return { ...base, metadata, actualVideo, status: 'available', message: '归档哈希、联合AV格式与实际视频时间已核对；GPU采样兼容性与接缝质量仍需实测。' };
      }
      return { ...base, metadata, status: 'available', message: '归档哈希与联合AV头部已核对；实际视频时间、GPU采样兼容性与接缝质量仍需实测。' };
    } catch {
      return { ...base, status: 'corrupt', message: '归档缺失、损坏或不符合安全H3 AV序列化格式，不能提交续接。' };
    }
  }
  const continuationQueue = createContinuationQueue({ persistence, system, readState, saveState,
    readNarrative(scopeRef, tx = persistence.read) {
      const project = tx.projects.openScope(scopeRef) ?? missing();
      return tx.content.read(scopeRef, project.scope.revision) ?? missing();
    }, inspect: inspectLatent, workflow, seconds: generationSeconds, reasons: planReasons, source: continuationSource,
    validateDraft(state, narrative, ref, version, dependency) { return executablePlan(state, narrative, ref, version, true, dependency); },
  });
  async function validatePlanFiles(scopeRef: string, planRef: string, expectedVersion: number, requireMode = true, dependency?: ContinuationDependencyInput) {
    const state = readState(scopeRef);
    const project = persistence.read.projects.openScope(scopeRef) ?? missing();
    const narrative = persistence.read.content.read(scopeRef, project.scope.revision) ?? missing();
    const selected = executablePlan(state, narrative, planRef, expectedVersion, requireMode, dependency);
    if (dependency?.source.kind === 'job') {
      const sourceRef = dependency.source.jobRef;
      const sourceJob = state.jobs.find(row => row.jobRef === sourceRef);
      if (!sourceJob || sourceJob.planRef === selected.planRef || ['failed', 'cancelled'].includes(sourceJob.status))
        invalid('请指定本作品可接续的源任务，不能引用自身计划、失败或取消的来源。');
      if (sourceJob!.status === 'succeeded') {
        const { source, ...window } = dependency;
        await continuationQueue.inspectSource(state, narrative, selected, { ...window, sourceJobRef: source.jobRef, draftPlanVersion: selected.version });
      }
    }
    if (!selected.continuation) return;
    const result = await inspectLatent(state, narrative, selected.continuation.sourceJobRef);
    if (result.status !== 'available' || !result.metadata) return invalid(result.message);
    const errors = continuationMetadataErrors(selected, result.metadata);
    if (errors.length) invalid(errors.join(' '));
  }
  function pendingVideoJobs(tx = persistence.read) {
    const scopes = new Map<string, Map<string, VideoJobRecord>>();
    return tx.production.pending().flatMap(row => {
      let jobs = scopes.get(row.scopeRef);
      if (!jobs) { jobs = new Map(tx.production.read(row.scopeRef)?.jobs.map(job => [job.jobRef, job])); scopes.set(row.scopeRef, jobs); }
      const job = jobs.get(row.jobRef);
      return job ? [{ ...row, ...job, dispatchBlocked: dispatchPredecessorPending(job, jobs) }] : [];
    });
  }
  function claimJob(scopeRef: string, jobRef: string) {
    return persistence.transaction(tx => {
      const queue = pendingVideoJobs(tx), target = queue.find(row => row.scopeRef === scopeRef && row.jobRef === jobRef);
      if (!target || target.status !== 'queued') return false;
      const selected = schedulableVideoJobs([target, ...queue.filter(row => row !== target)], new Set(), 1);
      if (selected[0] !== target) return false;
      return updateJob(scopeRef, jobRef, row => { row.status = 'submitting'; row.stage = '检查服务器、上传参考并提交工作流'; }, 'queued');
    });
  }
  function updateJob(scopeRef: string, jobRef: string, change: (job: VideoJobRecord) => void, expectedStatus?: VideoJobRecord['status']) {
    return persistence.transaction(tx => {
      const state = structuredClone(readState(scopeRef, tx));
      const priorRevision = state.revision, job = state.jobs.find(item => item.jobRef === jobRef);
      if (!job || ['succeeded', 'failed', 'cancelled'].includes(job.status)) return false;
      if (expectedStatus && job.status !== expectedStatus) return false;
      const previousStatus = job.status, previous = system.fingerprint(job);
      change(job);
      if (previous === system.fingerprint(job)) return false;
      job.updatedAt = system.now();
      if (job.status !== previousStatus) (job.statusHistory ??= []).push({ status: job.status, enteredAt: job.updatedAt });
      state.revision = system.newRef('production_rev'); saveState(state, priorRevision, tx);
      return true;
    });
  }
  function stateForJob(scopeRef: string, jobRef: string) {
    const state = readState(scopeRef);
    const job = state.jobs.find(item => item.jobRef === jobRef) ?? missing();
    const selectedPlan = state.plans.find(item => item.planRef === job.planRef && item.version === job.planVersion) ?? missing();
    const selectedWorkflow = state.workflows.find(item => item.workflowRef === selectedPlan.workflowRef && item.version === selectedPlan.workflowVersion) ?? missing();
    const selectedPrompt = state.prompts.find(item => item.promptRef === selectedPlan.promptRef && item.version === selectedPlan.promptVersion) ?? missing();
    const selectedShotPrompts = selectedPlan.shotPrompts?.map(segment => {
      const saved = state.prompts.find(item => item.promptRef === segment.promptRef && item.version === segment.promptVersion) ?? missing();
      return { slotId: segment.slotId, prompt: saved.positive, ...(saved.negative ? { negativePrompt: saved.negative } : {}) };
    });
    return { job, selectedPlan, selectedWorkflow, selectedPrompt, selectedShotPrompts };
  }
  return {
    videoPlanRead(input: VideoPlanReadInput, ctx: ExecutionContext) {
      if (!Value.Check(VideoPlanReadInputSchema, input)) invalid('请指定方案和准确版本。');
      const { narrative } = scope(input.scopeRef, ctx, 'read'), state = readState(input.scopeRef);
      const selected = state.plans.find(row => row.planRef === input.planRef && row.version === input.planVersion) ?? missing();
      return describeVideoPlan(state, selected, planReasons(state, selected, narrative));
    },
    videoInputsCompare(input: VideoInputsCompareInput, ctx: ExecutionContext) {
      if (!Value.Check(VideoInputsCompareInputSchema, input)) invalid('请指定两个准确方案版本。');
      scope(input.scopeRef, ctx, 'read');
      return compareVideoInputs(readState(input.scopeRef), input.left, input.right);
    },
    films: ports.filmRenderer ? createFilms({ persistence, system, renderer: ports.filmRenderer, write,
      authorize(scopeRef, ctx, permission) { scope(scopeRef, ctx, permission); },
      executableSequence(state, narrative, ref, version) { const row = sequence(state, ref); if (row.version !== version) invalid('剪辑方案已有新版，请重新读取并确认。');
        if (sequenceReasons(state, row, narrative).length) invalid('剪辑方案的剧本、镜头或素材已变化，请复核并保存后再导出。'); return row; },
    }) : undefined,
    async videoApiRead(ctx: ExecutionContext) { authorize(ctx, 'read'); return videoApiCatalog(await ports.videoApi?.settings() ?? { configured: false, enabled: false, maxConcurrent: 1 }); },
    async generationServerRead(ctx: ExecutionContext) { authorize(ctx, 'read'); return ports.getComfyServers(); },
    ...createVoices({ persistence, system, write, videoFiles, ...(referenceMediaFiles ? { files: referenceMediaFiles } : {}),
      generatedNeedsReview(state, ref, version, narrative) { const row = latest(state.plans.filter(item => item.planRef === ref)); return !row || row.version !== version || planReasons(state, row, narrative, false).length > 0; },
      readNarrative(scopeRef, ctx) { return scope(scopeRef, ctx, 'read').narrative; } }),
    ...createBatches({ system, write, getServer: async (scopeRef, planRef, serverRef) => selectedServer(serverRef, plan(readState(scopeRef), planRef)), replay: replayWrite,
      executablePlan(state, narrative, ref, version, dependency) { return executablePlan(state, narrative, ref, version, true, dependency); },
      validatePlanFiles(scope, ref, version, dependency) { return validatePlanFiles(scope, ref, version, true, dependency); },
      authorizeWrite(scopeRef, ctx) { scope(scopeRef, ctx, 'write'); } }),
    ...createVideoReviews({ system, write, replay: replayWrite, ...(ports.mediaInspector ? { inspector: ports.mediaInspector } : {}) }),
    async latentInspect(input: LatentInspectInput, ctx: ExecutionContext): Promise<LatentInspectOutput> {
      if (!Value.Check(LatentInspectInputSchema, input)) invalid('潜变量归档读取参数无效。');
      const { narrative } = scope(input.scopeRef, ctx, 'read');
      return inspectLatent(readState(input.scopeRef), narrative, input.jobRef);
    },
    continuationSourceReviewSave(input: ContinuationSourceReviewSaveInput, ctx: ExecutionContext): ProductionWriteOutput {
      if (!Value.Check(ContinuationSourceReviewSaveInputSchema, input) || !input.note.trim()) invalid('请明确复用或拒绝准确续接来源，并保存实际复核说明。');
      return write('continuation_source_review_save', input, ctx, (state, narrative) => {
        const selected = plan(state, input.targetPlanRef);
        if (selected.version !== input.expectedPlanVersion) throw new BusinessError({ code: 'REVISION_CONFLICT', message: '续接方案已有新版，请读取准确版本后复核。', retryable: false });
        const binding = selected.continuation ?? invalid('目标版本没有潜变量来源绑定。');
        if (binding.sourceJobRef !== input.sourceJobRef || binding.sha256 !== input.artifactSha256)
          invalid('复核决定须匹配目标版本已固定的源任务和潜变量哈希，不能替换候选。');
        continuationSource(state, binding, narrative, selected.planRef);
        const reviewRef = system.newRef('continuation_source_review');
        (state.continuationSourceReviews ??= []).push({ reviewRef, targetPlanRef: selected.planRef, targetPlanVersion: selected.version,
          sourceJobRef: binding.sourceJobRef, artifactSha256: binding.sha256, sourceDependencyFingerprint: sourceDependencyFingerprint(state, selected, narrative),
          decision: input.decision, note: input.note, source: input.source, clientId: ctx.clientId, createdAt: system.now() });
        return { ref: reviewRef };
      });
    },
    globalWorkflows,
    productionRead(input: { scopeRef: string }, ctx: ExecutionContext): ProductionReadOutput {
      if (!Value.Check(ProductionReadInputSchema, input)) invalid('制作记录读取参数无效。');
      const { narrative, project } = scope(input.scopeRef, ctx, 'read');
      const state = readState(input.scopeRef);
      const globalLibrary = persistence.read.globalWorkflows.read() ?? emptyGlobalWorkflows();
      const globalRefs = new Set(globalLibrary.workflows.map(row => row.workflowRef));
      const sequences = state.sequences;
      const currentShots = [...new Set(state.shots.map(item => item.shotRef))].map(ref => shot(state, ref));
      const currentPlans = [...new Set(state.plans.map(item => item.planRef))].map(ref => plan(state, ref));
      const currentSequences = [...new Set(sequences.map(item => item.sequenceRef))].map(ref => sequence(state, ref));
      return { ...state, jobs: state.jobs.map(({ remoteVideoUrl: _remoteVideoUrl, ...job }) => job), prompts: state.prompts.filter(row => !row.deletedAt), filmExports: filmSummaries(state, system.fingerprint), sequences, batches: state.batches ?? [], referenceMedia: state.referenceMedia ?? [], spatialLayouts: state.spatialLayouts ?? [],
        continuationSourceReviews: state.continuationSourceReviews ?? [],
        videoFeedbacks: state.videoFeedbacks ?? [], videoAdoptions: state.videoAdoptions ?? [], videoRevisions: state.videoRevisions ?? [], videoRevisionReviews: state.videoRevisionReviews ?? [],
        workflows: state.workflows.map(({ graph: _graph, sourceDefinition: _sourceDefinition, ...summary }) => ({ ...summary,
          libraryScope: globalRefs.has(summary.workflowRef) ? 'global' as const : 'project' as const })),
        globalWorkflowRevision: globalLibrary.revision,
        ...(globalLibrary.defaultWorkflowRef ? { defaultWorkflowRef: globalLibrary.defaultWorkflowRef } : {}),
        narrativeRevision: project.scope.revision,
        shotReviews: currentShots.map(row => ({ ref: row.shotRef, reasons: shotSpaceChanged(state, row, narrative) ? ['space_changed'] : [] })).filter(row => row.reasons.length),
        planReviews: currentPlans.map(row => ({ ref: row.planRef, reasons: planReasons(state, row, narrative) })).filter(row => row.reasons.length),
        pacingSummaries: currentPlans.flatMap(row => { const summary = pacingSummary(state, row); return summary ? [summary] : []; }),
        sequenceReviews: currentSequences.map(row => ({ ref: row.sequenceRef, reasons: sequenceReasons(state, row, narrative) })).filter(row => row.reasons.length) };
    },
    shotSave(input: ShotSaveInput, ctx: ExecutionContext): ProductionWriteOutput {
      if (!Value.Check(ShotSaveInputSchema, input)) invalid('镜头参数无效。');
      return write('shot_save', input, ctx, (state, narrative, tx) => {
        const { data, fingerprint } = sceneBlocks(narrative, input.sceneRef, input.blockRefs);
        for (const ref of input.characterRefs) {
          const person = narrative.entities.find(item => item.entityRef === ref);
          if (!person || person.payload.entityType !== 'Character') invalid('镜头中的人物须先保存到本作品。');
          if (data.characterRefs?.length && !data.characterRefs.includes(ref)) invalid('镜头人物不属于所选场次。');
        }
        const layout = input.spatialLayoutRef ? latest((state.spatialLayouts ?? []).filter(item => item.layoutRef === input.spatialLayoutRef)) ?? missing() : undefined;
        if (layout) {
          const location = narrative.entities.find(item => item.entityRef === layout.locationRef && item.payload.entityType === 'Location') ?? missing();
          if (layout.locationRevision !== location.recordRevision)
            invalid('镜头空间布局与当前地点不一致，请先复核布局。');
        }
        const studio = tx.studio.read(input.scopeRef);
        for (const ref of input.visualSubjectRefs) {
          const subject = latest(studio?.subjects.filter(item => item.subjectRef === ref) ?? []) ?? missing();
          if (subject.kind === 'scene' ? subject.anchorRef !== (layout?.locationRef ?? data.locationRef) : subject.anchorRef !== input.sceneRef) invalid('镜头引用了其他场次的视觉设计。');
          if (subject.blockRef && !input.blockRefs.includes(subject.blockRef)) invalid('视觉设计关联的段落不在此镜头中。');
        }
        const previous = input.shotRef ? shot(state, input.shotRef) : undefined;
        if (previous && previous.sceneRef !== input.sceneRef) invalid('镜头不能转移到另一场次，请新增镜头。');
        const shotRef = previous?.shotRef ?? system.newRef('shot'), version = (previous?.version ?? 0) + 1;
        state.shots.push({ shotRef, version, sceneRef: input.sceneRef, blockRefs: input.blockRefs,
          narrativeFingerprint: fingerprint, title: input.title, action: input.action, camera: input.camera,
          durationSeconds: input.durationSeconds, characterRefs: input.characterRefs,
          ...(layout ? { spatialLayoutRef: layout.layoutRef, spatialLayoutVersion: layout.version } : {}),
          visualSubjectRefs: input.visualSubjectRefs, source: input.source, createdAt: system.now() });
        return { ref: shotRef, version };
      });
    },
    videoPromptSave(input: VideoPromptSaveInput, ctx: ExecutionContext): ProductionWriteOutput {
      if (!Value.Check(VideoPromptSaveInputSchema, input)) invalid('视频提示词参数无效。');
      return write('video_prompt_save', input, ctx, (state, narrative) => {
        const current = shot(state, input.shotRef);
        if (shotSpaceChanged(state, current, narrative)) invalid('房间布局已变化，请先复核镜头。');
        if (sceneBlocks(narrative, current.sceneRef, current.blockRefs).fingerprint !== current.narrativeFingerprint) invalid('剧本已变化，请先复核镜头。');
        const previous = input.promptRef ? prompt(state, input.promptRef) : undefined;
        if (previous && previous.shotRef !== current.shotRef) invalid('提示词不能转移到其他镜头。');
        const promptRef = previous?.promptRef ?? system.newRef('video_prompt'), version = (previous?.version ?? 0) + 1;
        state.prompts.push({ promptRef, version, shotRef: current.shotRef, shotVersion: current.version,
          positive: input.positive, ...(input.global ? { global: input.global } : {}),
          ...(input.negative ? { negative: input.negative } : {}),
          ...(input.modelContext ? { modelContext: input.modelContext } : {}), source: input.source, createdAt: system.now() });
        return { ref: promptRef, version };
      });
    },
    videoPromptDelete: createRecycle({ persistence, system }).legacyPromptDelete,
    spatialLayoutSave(input: SpatialLayoutSaveInput, ctx: ExecutionContext): ProductionWriteOutput {
      if (!Value.Check(SpatialLayoutSaveInputSchema, input)) invalid('空间布局参数无效。');
      return write('spatial_layout_save', input, ctx, (state, narrative) => {
        const location = narrative.entities.find(item => item.entityRef === input.locationRef && item.payload.entityType === 'Location') ?? missing();
        const facts = input.fixedFacts.map(item => item.trim());
        if (facts.some(item => !item) || new Set(facts).size !== facts.length) invalid('空间布局的固定事实不能留空或重复。');
        const previous = input.layoutRef ? latest((state.spatialLayouts ?? []).filter(item => item.layoutRef === input.layoutRef)) ?? missing() : undefined;
        if (previous && previous.locationRef !== input.locationRef) invalid('空间布局不能转移到其他地点。');
        const layoutRef = previous?.layoutRef ?? system.newRef('spatial_layout'), version = (previous?.version ?? 0) + 1;
        state.spatialLayouts ??= [];
        state.spatialLayouts.push({ layoutRef, version, locationRef: input.locationRef, locationRevision: location.recordRevision,
          name: input.name, fixedFacts: facts, source: input.source, createdAt: system.now() });
        return { ref: layoutRef, version };
      });
    },
    sequenceSave(input: SequenceSaveInput, ctx: ExecutionContext): ProductionWriteOutput {
      if (!Value.Check(SequenceSaveInputSchema, input)) invalid('剪辑方案参数无效。');
      return write('sequence_save', input, ctx, (state, narrative) => {
        const previous = input.sequenceRef ? sequence(state, input.sequenceRef) : undefined;
        const total = input.entries.reduce((sum, entry) => sum + entry.durationSeconds, 0);
        if (total > 1200) invalid('剪辑方案最长为二十分钟。');
        const refs = new Set<string>();
        const entries: SequenceRecord['entries'] = input.entries.map(entry => {
          const entryRef = entry.entryRef ?? system.newRef('sequence_entry');
          if (refs.has(entryRef)) invalid('剪辑片段引用重复。'); refs.add(entryRef);
          if (entry.kind === 'black') return { entryRef, kind: 'black', durationSeconds: entry.durationSeconds };
          const selectedShot = shot(state, entry.shotRef);
          if (!entry.jobRef && entry.sourceInSeconds !== 0) invalid('尚无视频素材的镜头不能设置素材入点。');
          if (entry.jobRef) {
            const job = state.jobs.find(item => item.jobRef === entry.jobRef) ?? missing();
            if (job.status !== 'succeeded' || !job.output) invalid('只有已保存完成的视频可以放入剪辑方案。');
            const selectedPlan = state.plans.find(item => item.planRef === job.planRef && item.version === job.planVersion) ?? missing();
            if (selectedPlan.shotRef !== entry.shotRef &&
              !selectedPlan.nativeTimeline?.some(segment => segment.shotRef === entry.shotRef)) invalid('视频素材不属于所选镜头。');
          }
          return { entryRef, kind: 'shot', shotRef: entry.shotRef, shotVersion: selectedShot.version,
            ...(entry.previewImage ? { previewImage: { ...entry.previewImage, ...sequenceImage(state, narrative, entry.previewImage.source, entry.previewImage.assetRef) } } : {}),
            ...(entry.jobRef ? { jobRef: entry.jobRef } : {}), sourceInSeconds: entry.sourceInSeconds,
            durationSeconds: entry.durationSeconds };
        });
        const cueRefs = new Set<string>();
        const cueRef = (provided?: string) => {
          const ref = provided ?? system.newRef('sequence_cue');
          if (cueRefs.has(ref)) invalid('图文或声音线索引用重复。'); cueRefs.add(ref); return ref;
        };
        const soundCues = input.soundCues.map(cue => {
          if (cue.atSeconds >= total) invalid('声音线索出现时间超出剪辑方案。');
          if (cue.speakerRef) {
            const person = narrative.entities.find(item => item.entityRef === cue.speakerRef);
            if (!person || person.payload.entityType !== 'Character') invalid('声音线索的说话人须属于本作品。');
          }
          return { ...cue, cueRef: cueRef(cue.cueRef) };
        });
        const sequenceRef = previous?.sequenceRef ?? system.newRef('sequence'), version = (previous?.version ?? 0) + 1;
        const postInput = input.postProduction ?? previous?.postProduction;
        const postProduction = postInput ? compileSequencePost(postInput, total, state, (source, assetRef) => sequenceImage(state, narrative, source, assetRef)) : undefined;
        const rehearsalInput = input.rehearsal === undefined ? previous?.rehearsal : input.rehearsal;
        const rehearsal = rehearsalInput ? compileSequenceRehearsal(rehearsalInput, total, state) : undefined;
        state.sequences.push({ sequenceRef, version, title: input.title, entries, soundCues, ...(rehearsal ? { rehearsal } : {}), ...(postProduction ? { postProduction } : {}), source: input.source, createdAt: system.now() });
        return { ref: sequenceRef, version };
      });
    },
    async workflowCheck(input: WorkflowCheckInput, ctx: ExecutionContext): Promise<WorkflowCheckOutput> {
      if (!Value.Check(WorkflowCheckInputSchema, input)) invalid('工作流检查参数无效。');
      scope(input.scopeRef, ctx, 'read');
      const state = readState(input.scopeRef);
      const selected = workflow(state, input.workflowRef);
      if (selected.version !== input.expectedWorkflowVersion) invalid('工作流映射已更新，请重新读取后检查。');
      const catalog = await ports.getComfyServers();
      const server = catalog.servers.find(row => row.enabled && row.serverRef === (input.serverRef ?? catalog.defaultServerRef));
      if (input.serverRef && !server) invalid('所选服务器不存在或已停用，请重新选择。');
      const baseUrl = server?.apiUrl.trim() ?? '';
      const unavailable = { status: 'unavailable' as const, message: baseUrl ? '暂时无法读取服务器节点清单，请检查连接后重试。' : '请先在设置中填写 ComfyUI API 地址。', issues: [], truncated: false };
      const result = baseUrl && comfy.checkWorkflow ? await comfy.checkWorkflow({ baseUrl, graph: selected.graph }).catch(() => unavailable) : unavailable;
      return { ...result, workflowRef: selected.workflowRef, checkedWorkflowVersion: selected.version, checkedAt: system.now(), ...(server ? { serverRef: server.serverRef, providerUrl: baseUrl } : {}) };
    },
    workflowRegister(input: WorkflowRegisterInput, ctx: ExecutionContext): ProductionWriteOutput {
      if (!Value.Check(WorkflowRegisterInputSchema, input)) invalid('工作流或映射参数无效。');
      return write('workflow_register', input, ctx, state => {
        if (input.workflowRef && persistence.read.globalWorkflows.read()?.workflows.some(row => row.workflowRef === input.workflowRef))
          invalid('全局工作流请在全局库重新映射，不能通过作品接口修改。');
        const previous = input.workflowRef ? workflow(state, input.workflowRef) : undefined;
        const record = registerWorkflowRecord(input, system, previous);
        state.workflows.push(record);
        return { ref: record.workflowRef, version: record.version };
      });
    },
    async referenceMediaImport(input: ReferenceMediaImportInput, ctx: ExecutionContext): Promise<ProductionWriteOutput> {
      if (!Value.Check(ReferenceMediaImportInputSchema, input)) invalid('参考音视频参数无效。');
      const files = referenceMediaFiles ?? invalid('参考音视频存储尚未配置。');
      scope(input.scopeRef, ctx, 'write');
      if ((input.kind === 'video') !== (input.declaredMimeType === 'video/mp4')) invalid('参考素材类型与实际格式不符。');
      if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(input.dataBase64)) invalid('参考素材不是有效的 Base64。');
      const bytes = Buffer.from(input.dataBase64, 'base64');
      if (bytes.length > 16 * 1024 * 1024) invalid('参考素材大小须在 16 MB 以内。');
      const stored = await files.put(bytes, input.declaredMimeType);
      return write('reference_media_import', input, ctx, state => {
        const assetRef = system.newRef('reference_media');
        state.referenceMedia ??= [];
        state.referenceMedia.push({ assetRef, kind: input.kind, label: input.label, ...stored, source: input.source, createdAt: system.now() });
        return { ref: assetRef };
      });
    },
    videoPlanSave(input: VideoPlanSaveInput, ctx: ExecutionContext): ProductionWriteOutput {
      if (!Value.Check(VideoPlanSaveInputSchema, input)) invalid('视频执行方案参数无效。');
      return write('video_plan_save', input, ctx, (state, narrative, tx) => {
        const previousPlan = input.planRef ? plan(state, input.planRef) : undefined;
        const api = input.api ?? (!input.workflowRef ? previousPlan?.api : undefined);
        if (api) {
          if (input.workflowRef || input.expectedWorkflowVersion !== undefined) invalid('API 模型与 ComfyUI 工作流不能混用。');
          const selectedShot = shot(state, input.shotRef), selectedPrompt = prompt(state, input.promptRef);
          if (selectedPrompt.shotRef !== selectedShot.shotRef || selectedPrompt.shotVersion !== selectedShot.version) invalid('提示词与当前镜头版本不一致。');
          const previous = previousPlan;
          if (previous && previous.shotRef !== selectedShot.shotRef) invalid('执行方案不能转移到其他镜头。');
          const planRef = previous?.planRef ?? system.newRef('video_plan'), version = (previous?.version ?? 0) + 1;
          let nativeEnd = 0;
          const nativeTimeline = input.nativeTimeline?.map(segment => {
            if (Math.abs(segment.startSeconds - nativeEnd) > 0.000001) invalid('原生多镜头时间线须从零开始连续覆盖请求时长。');
            nativeEnd = segment.startSeconds + segment.durationSeconds;
            const current = shot(state, segment.shotRef);
            if (shotSpaceChanged(state, current, narrative) || sceneBlocks(narrative, current.sceneRef, current.blockRefs).fingerprint !== current.narrativeFingerprint) invalid('时间线镜头已变化，请先复核。');
            return { ...segment, shotVersion: current.version, narrativeFingerprint: current.narrativeFingerprint }; });
          if (nativeTimeline && (nativeTimeline[0]?.shotRef !== selectedShot.shotRef || Math.abs(nativeEnd - (input.generationDuration ?? previous?.generationDuration ?? 0)) > 0.000001)) invalid('时间线首镜头或总时长与 API 方案不一致。');
          const generationMode = input.generationMode ?? previous?.generationMode;
          const generationDuration = input.generationDuration ?? previous?.generationDuration;
          const savedPlan: ProductionState['plans'][number] = { planRef, version,
            shotRef: selectedShot.shotRef, shotVersion: selectedShot.version, narrativeFingerprint: selectedShot.narrativeFingerprint,
            promptRef: selectedPrompt.promptRef, promptVersion: selectedPrompt.version, references: [], api, createdAt: system.now(),
            ...(generationDuration === undefined ? {} : { generationDuration }),
            ...(generationMode ? { generationMode } : {}),
            ...(input.connectionIntent ? { connectionIntent: input.connectionIntent } : {}),
            ...(input.pacing ? { pacing: input.pacing } : {}), ...(nativeTimeline ? { nativeTimeline } : {}) };
          if (input.mediaReferences?.length || input.shotPrompts?.length || input.continuation) invalid('当前 Seedance API 适配只支持文本和参考图，不能添加音视频或续接输入。');
          const media = tx.media.read(input.scopeRef), studio = tx.studio.read(input.scopeRef);
          const coveredShots = nativeTimeline?.map(row => shot(state, row.shotRef)) ?? [selectedShot];
          savedPlan.references = input.references.map(selection => {
            if (selection.source === 'character') {
              const candidate = media?.candidates.find(row => row.candidateRef === selection.candidateRef) ?? missing();
              if (!coveredShots.some(row => row.characterRefs.includes(candidate.characterRef)) || characterReferenceChanged(media, candidate, narrative)) invalid('人物参考不属于当前镜头或已有变化，请复核。');
              const asset = media?.assets.find(row => row.assetRef === candidate.assetRef) ?? missing();
              validateApiImage(asset); return { ...selection, assetRef: asset.assetRef, sha256: asset.sha256, mimeType: asset.mimeType };
            }
            const candidate = studio?.candidates.find(row => row.candidateRef === selection.candidateRef) ?? missing();
            const subject = latest(studio?.subjects.filter(row => row.subjectRef === candidate.subjectRef) ?? []) ?? missing();
            if (!['scene', 'prop'].includes(subject.kind) || !coveredShots.some(row => row.visualSubjectRefs.includes(subject.subjectRef)) || studioReferenceChanged(studio, candidate, narrative)) invalid('参考只允许当前镜头的独立道具或无人场景基准图，请复核用途与版本。');
            const asset = studio?.assets.find(row => row.assetRef === candidate.assetRef) ?? missing();
            validateApiImage(asset); return { ...selection, assetRef: asset.assetRef, sha256: asset.sha256, mimeType: asset.mimeType };
          });
          validateApiVideoPlan(savedPlan, selectedPrompt);
          if (sceneBlocks(narrative, selectedShot.sceneRef, selectedShot.blockRefs).fingerprint !== selectedShot.narrativeFingerprint || shotSpaceChanged(state, selectedShot, narrative)) invalid('镜头已变化，请先复核。');
          if (savedPlan.pacing) { const errors = validateVideoPacing(savedPlan.pacing, savedPlan.generationDuration, pacingBlocks(state, narrative, savedPlan)); if (errors.length) invalid(errors.join(' ')); }
          state.plans.push(savedPlan); return { ref: planRef, version };
        }
        const selectedShot = shot(state, input.shotRef), selectedPrompt = prompt(state, input.promptRef), selectedWorkflow = workflow(state, input.workflowRef ?? (input.planRef ? plan(state, input.planRef).workflowRef : tx.globalWorkflows.read()?.defaultWorkflowRef) ?? invalid('请先选择作品工作流，或在设置页指定全局默认工作流。'));
        if (input.expectedWorkflowVersion !== undefined && selectedWorkflow.version !== input.expectedWorkflowVersion) invalid('工作流版本已变化，请重新读取后保存方案。');
        if (selectedPrompt.shotRef !== selectedShot.shotRef || selectedPrompt.shotVersion !== selectedShot.version) invalid('视频提示词与当前镜头版本不一致。');
        if (selectedWorkflow.globalPromptPort && !selectedPrompt.global) invalid('这份工作流还需要全局参考提示词。');
        const samplingSeconds = generationSeconds(selectedWorkflow, input.generationDuration);
        const durationControl = selectedWorkflow.durationControl;
        if (sceneBlocks(narrative, selectedShot.sceneRef, selectedShot.blockRefs).fingerprint !== selectedShot.narrativeFingerprint) invalid('剧本已变化，请先复核镜头。');
        if (shotSpaceChanged(state, selectedShot, narrative)) invalid('房间布局已变化，请先复核镜头。');
        if (input.nativeTimeline && (selectedWorkflow.shotPromptSlots?.length || input.shotPrompts?.length))
          invalid('原生多镜头提示与导演台分段槽位不能混用。');
        let nativeEnd = 0;
        const nativeTimeline = input.nativeTimeline?.map(segment => {
          if (durationControl?.unit !== 'seconds' || input.generationDuration === undefined)
            return invalid('原生多镜头需要已映射的秒数时长控制。');
          if (Math.abs(segment.startSeconds - nativeEnd) > 0.000001)
            return invalid('原生多镜头须从零开始，按顺序连续覆盖生成时长。');
          const current = shot(state, segment.shotRef);
          const fingerprint = sceneBlocks(narrative, current.sceneRef, current.blockRefs).fingerprint;
          if (fingerprint !== current.narrativeFingerprint) invalid('原生多镜头中的剧本已变化，请先复核镜头。');
          if (shotSpaceChanged(state, current, narrative)) invalid('原生多镜头中的房间布局已变化，请先复核镜头。');
          nativeEnd = segment.startSeconds + segment.durationSeconds;
          return { ...segment, shotVersion: current.version, narrativeFingerprint: fingerprint };
        });
        if (nativeTimeline && (nativeTimeline[0]?.shotRef !== selectedShot.shotRef ||
          Math.abs(nativeEnd - input.generationDuration!) > 0.000001))
          invalid('原生多镜头的首镜头或总时长与执行方案不一致。');
        if (!!selectedWorkflow.shotPromptSlots?.length !== !!input.shotPrompts?.length) invalid('请按工作流的多镜头槽位逐一绑定已保存镜头和提示词。');
        if (selectedWorkflow.shotPromptSlots && input.shotPrompts?.length !== selectedWorkflow.shotPromptSlots.length)
          invalid('多镜头时间线的镜头数量与工作流槽位不一致。');
        const shotPrompts = selectedWorkflow.shotPromptSlots?.map((slot, index) => {
          const binding = input.shotPrompts?.[index] ?? invalid('多镜头提示词缺少绑定。');
          if (binding.slotId !== slot.slotId) invalid('多镜头提示词须按工作流时间线顺序逐一绑定。');
          const currentShot = shot(state, binding.shotRef), currentPrompt = prompt(state, binding.promptRef);
          if (currentPrompt.shotRef !== currentShot.shotRef || currentPrompt.shotVersion !== currentShot.version)
            invalid('多镜头提示词与所选镜头版本不一致。');
          const fingerprint = sceneBlocks(narrative, currentShot.sceneRef, currentShot.blockRefs).fingerprint;
          if (fingerprint !== currentShot.narrativeFingerprint) invalid('多镜头中的剧本已变化，请先复核镜头。');
          if (shotSpaceChanged(state, currentShot, narrative)) invalid('多镜头中的房间布局已变化，请先复核镜头。');
          const frameRate = numericPort(selectedWorkflow.graph, selectedWorkflow.frameRatePort!);
          const durationSeconds = numericPort(selectedWorkflow.graph, slot.lengthFramesPort) / frameRate;
          if (Math.abs(currentShot.durationSeconds - durationSeconds) > 0.5) invalid('镜头目标时长与工作流时间线片段相差超过半秒，请先调整方案。');
          return { slotId: slot.slotId, shotRef: currentShot.shotRef, shotVersion: currentShot.version,
            narrativeFingerprint: fingerprint, promptRef: currentPrompt.promptRef, promptVersion: currentPrompt.version, durationSeconds };
        });
        if (shotPrompts?.length && shotPrompts[0]?.shotRef !== selectedShot.shotRef)
          invalid('执行方案的首镜头与时间线首段不一致。');
        if (new Set(input.references.map(item => item.slotId)).size !== input.references.length ||
          selectedWorkflow.imageSlots.some(slot => !slot.optional && !input.references.some(item => item.slotId === slot.slotId)))
          invalid('请提供工作流所需的必填参考图；可选槽位允许不填。');
        const media = tx.media.read(input.scopeRef), studio = tx.studio.read(input.scopeRef);
        const nativeReferenceShots = nativeTimeline?.map(segment => shot(state, segment.shotRef));
        const references = input.references.map(selection => {
          const slot = selectedWorkflow.imageSlots.find(item => item.slotId === selection.slotId) ?? invalid('工作流没有这个参考图槽位。');
          const referenceShot = slot.shotSlotId ? shot(state, shotPrompts?.find(item => item.slotId === slot.shotSlotId)?.shotRef ?? invalid('参考图没有对应的时间线镜头。')) : selectedShot;
          const referenceShots = nativeReferenceShots ?? [referenceShot];
          if (slot.role === 'character' ? selection.source !== 'character' : slot.role !== 'other' && selection.source !== 'studio') invalid('参考图用途与工作流槽位不符。');
          if (selection.source === 'character') {
            const candidate = media?.candidates.find(item => item.candidateRef === selection.candidateRef) ?? missing();
            if (!referenceShots.some(item => item.characterRefs.includes(candidate.characterRef))) invalid('人物参考不属于这个镜头。');
            if (characterReferenceChanged(media, candidate, narrative)) invalid('人物参考已变化，请先复核。');
            const asset = media?.assets.find(item => item.assetRef === candidate.assetRef) ?? missing();
            return { ...selection, assetRef: asset.assetRef, sha256: asset.sha256, mimeType: asset.mimeType };
          }
          const candidate = studio?.candidates.find(item => item.candidateRef === selection.candidateRef) ?? missing();
          const subject = latest(studio?.subjects.filter(item => item.subjectRef === candidate.subjectRef) ?? []) ?? missing();
          if (!referenceShots.some(item => item.visualSubjectRefs.includes(subject.subjectRef))) invalid('这张视觉参考不属于这个镜头。');
          if (slot.role !== 'other' && slot.role !== subject.kind) invalid('参考图与工作流槽位用途不符。');
          if (studioReferenceChanged(studio, candidate, narrative)) invalid('视觉参考已变化，请先复核。');
          const asset = studio?.assets.find(item => item.assetRef === candidate.assetRef) ?? missing();
          return { ...selection, assetRef: asset.assetRef, sha256: asset.sha256, mimeType: asset.mimeType };
        });
        if (new Set(input.mediaReferences?.map(item => item.slotId) ?? []).size !== (input.mediaReferences?.length ?? 0) ||
          selectedWorkflow.referenceMediaSlots?.some(slot => !slot.optional && !input.mediaReferences?.some(item => item.slotId === slot.slotId)))
          invalid('请提供工作流所需的必填音视频参考；可选槽位允许不填。');
        const mediaReferences = input.mediaReferences?.map(selection => {
          const slot = selectedWorkflow.referenceMediaSlots?.find(item => item.slotId === selection.slotId) ?? invalid('工作流没有这个参考音视频槽位。');
          const asset = state.referenceMedia?.find(item => item.assetRef === selection.assetRef) ?? missing();
          if (asset.kind !== slot.kind) invalid('参考素材类型与工作流槽位不符。');
          if (slot.shotSlotId && !shotPrompts?.some(item => item.slotId === slot.shotSlotId)) invalid('参考素材没有对应的时间线镜头。');
          const voice = selection.voiceRef ? (state.voiceIdentities ?? []).filter(row => row.voiceRef === selection.voiceRef).at(-1) ?? missing() : undefined;
          if (voice) {
            const referenceShots = nativeReferenceShots ?? (slot.shotSlotId ? [shot(state, shotPrompts!.find(item => item.slotId === slot.shotSlotId)!.shotRef)] : shotPrompts?.map(row => shot(state, row.shotRef)) ?? [selectedShot]);
            if (asset.kind !== 'audio' || !voice.referenceAudioRefs.includes(asset.assetRef) || !referenceShots.some(row => row.characterRefs.includes(voice.characterRef))) invalid('声音身份、参考音频和镜头人物不一致。');
            if (voiceNeedsReview(voice, state, narrative)) invalid('人物或声音参考已变化，请先复核声音身份。');
          }
          return { ...selection, kind: asset.kind, sha256: asset.sha256, mimeType: asset.mimeType, ...(voice ? { voiceVersion: voice.version } : {}) };
        });
        const previous = input.planRef ? plan(state, input.planRef) : undefined;
        if (previous && previous.shotRef !== selectedShot.shotRef) invalid('执行方案不能转移到其他镜头。');
        if (!input.continuation && input.generationMode !== 'latent_continuation' && selectedWorkflow.latentSlots?.some(slot => !slot.optional)) invalid('这份续接工作流需要准确的潜变量来源绑定。');
        let continuation: ContinuationRecord | undefined;
        if (input.continuation) {
          const errors = continuationWindowErrors(input.continuation, samplingSeconds, selectedWorkflow);
          if (errors.length) invalid(errors.join(' '));
          continuation = { ...continuationSource(state, input.continuation, narrative, input.planRef), strategy: selectedWorkflow.continuationControls!.strategy };
        }
        const planRef = previous?.planRef ?? system.newRef('video_plan'), version = (previous?.version ?? 0) + 1;
        const generationMode = input.generationMode ?? previous?.generationMode;
        const savedPlan: ProductionState['plans'][number] = { planRef, version, shotRef: selectedShot.shotRef, shotVersion: selectedShot.version,
          narrativeFingerprint: selectedShot.narrativeFingerprint, promptRef: selectedPrompt.promptRef, promptVersion: selectedPrompt.version,
          workflowRef: selectedWorkflow.workflowRef, workflowVersion: selectedWorkflow.version, references,
          ...(mediaReferences ? { mediaReferences } : {}),
          ...(shotPrompts ? { shotPrompts } : {}),
          ...(nativeTimeline ? { nativeTimeline } : {}),
          ...(input.generationDuration !== undefined ? { generationDuration: input.generationDuration } : {}),
          ...(generationMode ? { generationMode } : {}),
          ...(continuation ? { continuation } : {}), ...(input.connectionIntent ? { connectionIntent: input.connectionIntent } : {}),
          ...(input.pacing ? { pacing: input.pacing } : {}), createdAt: system.now() };
        const modeErrors = generationModeErrors(savedPlan, selectedWorkflow);
        if (modeErrors.length) invalid(modeErrors.join(' '));
        if (savedPlan.pacing) {
          const errors = validateVideoPacing(savedPlan.pacing, pacingSummary(state, savedPlan)?.generationSeconds, pacingBlocks(state, narrative, savedPlan));
          if (errors.length) invalid(errors.join(' '));
        }
        state.plans.push(savedPlan);
        return { ref: planRef, version };
      });
    },
    async videoJobSubmit(input: VideoJobSubmitInput, ctx: ExecutionContext): Promise<ProductionWriteOutput> {
      if (!Value.Check(VideoJobSubmitInputSchema, input)) invalid('视频任务参数无效。');
      scope(input.scopeRef, ctx, 'write');
      const replay = replayWrite('video_job_submit', input, ctx); if (replay) return replay;
      await validatePlanFiles(input.scopeRef, input.planRef, input.expectedPlanVersion);
      const server = await selectedServer(input.serverRef, plan(readState(input.scopeRef), input.planRef)); const providerUrl = server.apiUrl.trim();
      return write('video_job_submit', input, ctx, (state, narrative) => {
        const selectedPlan = executablePlan(state, narrative, input.planRef, input.expectedPlanVersion);
        const jobRef = system.newRef('video_job'), now = system.now();
        state.jobs.push({ jobRef, planRef: selectedPlan.planRef, planVersion: selectedPlan.version,
          status: 'queued', ...(selectedPlan.api ? { provider: 'autodl' as const } : {}), providerUrl, serverRef: server.serverRef, serverName: server.name, serverMaxConcurrent: server.maxConcurrent, stage: '已提交，等待后台处理', createdAt: now, updatedAt: now,
          statusHistory: [{ status: 'queued', enteredAt: now }] });
        return { ref: jobRef };
      });
    },
    async videoJobReconcile(input: VideoJobReconcileInput, ctx: ExecutionContext): Promise<ProductionWriteOutput> {
      if (!Value.Check(VideoJobReconcileInputSchema, input) || !input.note.trim()) invalid('请提供核对过的云端任务编号与说明。');
      scope(input.scopeRef, ctx, 'write');
      const replay = replayWrite('video_job_reconcile', input, ctx); if (replay) return replay;
      const job = readState(input.scopeRef).jobs.find(row => row.jobRef === input.jobRef) ?? missing();
      const check = (row: VideoJobRecord) => {
        if (videoJobControlVersion(row, system.fingerprint) !== input.expectedJobVersion) throw new BusinessError({ code: 'REVISION_CONFLICT', message: '任务状态已变化，请刷新后再核对。', retryable: false });
        if (row.provider !== 'autodl' || row.status !== 'reconciling' || row.providerPromptId || row.localClosure) invalid('只能为提交未确认且缺少云端编号的 API 任务恢复跟踪。');
      };
      check(job);
      if (!ports.videoApi) invalid('视频 API 连接尚未配置。');
      await ports.videoApi!.client.inspect(input.providerTaskId).catch(() => invalid('无法用当前 Token 核对这个云端任务，请检查编号与连接。'));
      return controlJob('video_job_reconcile', input, ctx, row => { check(row);
        row.providerPromptId = input.providerTaskId; row.status = 'running'; delete row.errorCode;
        row.apiReconciliation = { linkedBy: ctx.clientId, linkedAt: system.now(), note: input.note.trim() };
        row.stage = '已核对并关联云端任务，继续收回结果';
        (row.statusHistory ??= []).push({ status: 'running', enteredAt: system.now() }); return true;
      });
    },
    videoJobCancel(input: VideoJobCancelInput, ctx: ExecutionContext): ProductionWriteOutput {
      if (!Value.Check(VideoJobCancelInputSchema, input)) invalid('取消任务参数无效。');
      return controlJob('video_job_cancel', input, ctx, (job, state) => {
        // Repeated requests are safe no-ops, including an old project revision.
        if (job.cancelRequestedAt || ['succeeded', 'failed', 'cancelled'].includes(job.status)) return false;
        if (state.revision !== input.expectedProductionRevision) throw new BusinessError({ code: 'REVISION_CONFLICT', message: '制作记录已更新，请刷新后取消。', retryable: false, currentRevision: state.revision });
        return requestVideoCancellation(job, system.now());
      });
    },
    videoJobClose(input: VideoJobCloseInput, ctx: ExecutionContext): ProductionWriteOutput {
      if (!Value.Check(VideoJobCloseInputSchema, input) || !input.reason.trim()) invalid('请指定任务、当前任务版本和结束跟踪的原因。');
      return controlJob('video_job_close', input, ctx, job => {
        if (videoJobControlVersion(job, system.fingerprint) !== input.expectedJobVersion) throw new BusinessError({ code: 'REVISION_CONFLICT', message: '这项任务已有新状态，请刷新后再决定是否结束跟踪。', retryable: false });
        if (!canCloseVideoJob(job)) invalid('只能结束已请求取消、仍在运行或核对且尚无待保存结果的任务跟踪；提交和保存过程中请先等待。');
        const now = system.now();
        job.localClosure = { closedAt: now, closedBy: ctx.clientId, reason: input.reason.trim(), remoteStatus: 'unconfirmed', priorStatus: job.status as 'running' | 'reconciling' };
        job.status = 'cancelled'; job.stage = '已结束本地跟踪；云端取消未确认，不再自动核对、收回结果或重试'; job.updatedAt = now;
        (job.statusHistory ??= []).push({ status: 'cancelled', enteredAt: now });
        return true;
      });
    },
    async videoJobRetry(input: VideoJobRetryInput, ctx: ExecutionContext): Promise<ProductionWriteOutput> {
      if (!Value.Check(VideoJobRetryInputSchema, input)) invalid('重试任务参数无效。');
      scope(input.scopeRef, ctx, 'write');
      const replay = replayWrite('video_job_retry', input, ctx); if (replay) return replay;
      const retryJob = persistence.read.production.read(input.scopeRef)?.jobs.find(job => job.jobRef === input.jobRef) ?? missing();
      if (retryJob.localClosure) invalid('这项任务仅结束了本地跟踪，云端结果未确认，不能直接重试；新生成须另行明确授权。');
      await validatePlanFiles(input.scopeRef, retryJob.planRef, retryJob.planVersion);
      const server = await selectedServer(input.serverRef, plan(readState(input.scopeRef), retryJob.planRef)); const providerUrl = server.apiUrl.trim();
      return write('video_job_retry', input, ctx, (state, narrative) => {
        const prior = state.jobs.find(item => item.jobRef === input.jobRef) ?? missing();
        if (!['failed', 'cancelled'].includes(prior.status)) invalid('只有已失败或已取消的任务可以重试。');
        if (plan(state, prior.planRef).version !== prior.planVersion) invalid('原任务属于旧版方案，请先确认当前方案后重新提交。');
        executablePlan(state, narrative, prior.planRef, prior.planVersion);
        const jobRef = system.newRef('video_job'), now = system.now();
        state.jobs.push({ jobRef, retryOfJobRef: prior.jobRef, planRef: prior.planRef, planVersion: prior.planVersion,
          status: 'queued', ...(plan(state, prior.planRef).api ? { provider: 'autodl' as const } : {}), providerUrl, serverRef: server.serverRef, serverName: server.name, serverMaxConcurrent: server.maxConcurrent, stage: '已重新提交，等待后台处理', createdAt: now, updatedAt: now,
          statusHistory: [{ status: 'queued', enteredAt: now }] });
        return { ref: jobRef };
      });
    },
    videoFeedbackSave(input: VideoFeedbackSaveInput, ctx: ExecutionContext): ProductionWriteOutput {
      if (!Value.Check(VideoFeedbackSaveInputSchema, input)) invalid('视频反馈参数无效。');
      return write('video_feedback_save', input, ctx, state => {
        const job = state.jobs.find(item => item.jobRef === input.jobRef) ?? missing();
        if (job.status !== 'succeeded' || !job.output) invalid('请先等待视频保存成功，再记录画面或声音反馈。');
        const feedbackRef = system.newRef('video_feedback');
        state.videoFeedbacks ??= [];
        state.videoFeedbacks.push({ feedbackRef, jobRef: job.jobRef, dimension: input.dimension,
          ...(input.atSeconds !== undefined ? { atSeconds: input.atSeconds } : {}),
          description: input.description, source: input.source, createdAt: system.now() });
        return { ref: feedbackRef };
      });
    },
    videoAdopt(input: VideoAdoptInput, ctx: ExecutionContext): ProductionWriteOutput {
      if (!Value.Check(VideoAdoptInputSchema, input)) invalid('视频采用参数无效。');
      return write('video_adopt', input, ctx, (state, narrative) => {
        const job = state.jobs.find(item => item.jobRef === input.jobRef) ?? missing();
        if (job.status !== 'succeeded' || !job.output) invalid('只有已经保存成功的视频可以采用。');
        const selectedPlan = state.plans.find(item => item.planRef === job.planRef && item.version === job.planVersion) ?? missing();
        if (plan(state, job.planRef).version !== job.planVersion || planReasons(state, selectedPlan, narrative, false).length)
          invalid('这段视频基于旧版镜头或参考，请先复核当前方案。');
        if (state.videoAdoptions?.filter(item => item.planRef === job.planRef && item.planVersion === job.planVersion).at(-1)?.jobRef === job.jobRef)
          invalid('这段视频已经采用。');
        const adoptionRef = system.newRef('video_adoption');
        state.videoAdoptions ??= [];
        state.videoAdoptions.push({ adoptionRef, planRef: job.planRef, planVersion: job.planVersion, jobRef: job.jobRef,
          note: input.note, clientId: ctx.clientId, createdAt: system.now() });
        return { ref: adoptionRef };
      });
    },
    async videoFileRead(scopeRef: string, jobRef: string, ctx: ExecutionContext) {
      scope(scopeRef, ctx, 'read');
      const job = persistence.read.production.read(scopeRef)?.jobs.find(item => item.jobRef === jobRef) ?? missing();
      if (!job.output) missing();
      return { file: job.output!, bytes: await videoFiles.read(job.output!.sha256) };
    },
    async outputArtifactRead(scopeRef: string, jobRef: string, filename: string, ctx: ExecutionContext) {
      scope(scopeRef, ctx, 'read');
      const job = persistence.read.production.read(scopeRef)?.jobs.find(item => item.jobRef === jobRef) ?? missing();
      const file = job.outputArtifacts?.find(item => item.filename === filename) ?? missing();
      return { file, bytes: await (ports.outputArtifactFiles ?? missing()).read(file.sha256) };
    },
    async referenceMediaFileRead(scopeRef: string, assetRef: string, ctx: ExecutionContext) {
      scope(scopeRef, ctx, 'read');
      const asset = persistence.read.production.read(scopeRef)?.referenceMedia?.find(item => item.assetRef === assetRef) ?? missing();
      const files = referenceMediaFiles ?? invalid('参考音视频存储尚未配置。');
      return { asset, bytes: await files.read(asset.sha256) };
    },
    async advanceJob(scopeRef: string, jobRef: string) {
      const state = readState(scopeRef), currentJob = state.jobs.find(row => row.jobRef === jobRef) ?? missing();
      const currentPlan = state.plans.find(row => row.planRef === currentJob.planRef && row.version === currentJob.planVersion) ?? missing();
      if (currentPlan.api) {
        const currentPrompt = state.prompts.find(row => row.promptRef === currentPlan.promptRef && row.version === currentPlan.promptVersion) ?? missing();
        await advanceApiVideoJob({ job: currentJob, plan: currentPlan, prompt: currentPrompt, ...(ports.videoApi ? { access: ports.videoApi } : {}), files: videoFiles, system, readImage: hash => imageFiles.read(hash),
          claim: () => claimJob(scopeRef, jobRef), update: change => { updateJob(scopeRef, jobRef, change); } }); return;
      }
      const queued = currentJob;
      if (queued.status === 'queued' && queued.continuationDependency && !await continuationQueue.resolveJob(scopeRef, jobRef)) return;
      const { job, selectedPlan, selectedWorkflow, selectedPrompt, selectedShotPrompts } = stateForJob(scopeRef, jobRef);
      if (job.status === 'queued') {
        const submit = async () => {
        // No submission has happened yet. A stopped/starting server leaves the
        // persisted queue intact; only explicit node/model issues fail the job.
        let readyCheck;
        try {
          const errors = generationModeErrors(selectedPlan, selectedWorkflow, true);
          if (errors.length) invalid(errors.join(' '));
          generationSeconds(selectedWorkflow, selectedPlan.generationDuration);
          if (comfy.checkWorkflow) {
            readyCheck = await comfy.checkWorkflow({ baseUrl: job.providerUrl, graph: selectedWorkflow.graph })
              .catch(() => ({ status: 'unavailable' as const, message: '服务器暂未就绪', issues: [] }));
            if (readyCheck.status === 'unavailable') {
              if (job.stage !== '服务器暂未就绪，任务保留在队列等待开机或恢复')
                updateJob(scopeRef, jobRef, row => { row.stage = '服务器暂未就绪，任务保留在队列等待开机或恢复'; }, 'queued');
              return;
            }
          }
        } catch (error) {
          updateJob(scopeRef, jobRef, row => { row.status = 'failed'; row.errorCode = 'execution_policy_failed';
            row.stage = error instanceof BusinessError ? error.detail.message : '执行输入未通过核对，任务未提交。'; }, 'queued');
          return;
        }
        if (!claimJob(scopeRef, jobRef)) return;
        try {
          const modeErrors = generationModeErrors(selectedPlan, selectedWorkflow, true);
          if (modeErrors.length) invalid(modeErrors.join(' '));
          generationSeconds(selectedWorkflow, selectedPlan.generationDuration);
          if (selectedPlan.continuation) await validatePlanFiles(scopeRef, selectedPlan.planRef, selectedPlan.version, false);
          if (readyCheck) {
            const check = readyCheck;
            if (check.status !== 'ready') throw Object.assign(new Error([check.message, ...check.issues.slice(0, 3).map(issue => issue.description)].join(' ')), { workflowCheckFailed: true });
          }
          const result = await comfy.submit({ baseUrl: job.providerUrl, jobRef, workflow: selectedWorkflow,
            graph: selectedWorkflow.graph, prompt: selectedPrompt.positive,
            ...(selectedShotPrompts ? { shotPrompts: selectedShotPrompts } : {}),
            ...(selectedPrompt.global ? { globalPrompt: selectedPrompt.global } : {}),
            ...(selectedPrompt.negative ? { negativePrompt: selectedPrompt.negative } : {}),
            ...(selectedPlan.generationDuration !== undefined ? { generationDuration: selectedPlan.generationDuration } : {}),
            references: selectedPlan.references,
            ...(selectedPlan.mediaReferences ? { mediaReferences: selectedPlan.mediaReferences,
              readReferenceMedia: (hash: string) => referenceMediaFiles?.read(hash) ?? invalid('参考音视频存储不可用。') } : {}),
            ...(selectedPlan.continuation ? { continuation: selectedPlan.continuation,
              latentReferences: [{ slotId: selectedPlan.continuation.slotId, sha256: selectedPlan.continuation.sha256, sizeBytes: selectedPlan.continuation.sourceArtifactSizeBytes }],
              readLatentArtifact: (hash: string) => ports.h3LatentFiles?.read(hash) ?? invalid('潜变量归档回读不可用。') } : {}),
            readImage: hash => imageFiles.read(hash) });
          updateJob(scopeRef, jobRef, row => { row.providerPromptId = result.promptId; row.status = 'running'; row.stage = '云端已接收，正在生成'; });
        } catch (error) {
          const uncertain = !!(error && typeof error === 'object' && 'uncertain' in error && error.uncertain);
          const workflowCheckFailed = error instanceof Error && 'workflowCheckFailed' in error;
          updateJob(scopeRef, jobRef, row => { row.status = uncertain ? 'reconciling' : 'failed';
            row.stage = workflowCheckFailed ? error.message : error instanceof BusinessError ? error.detail.message : uncertain ? '正在核对云端任务' : '云端提交失败';
            if (!uncertain) row.errorCode = workflowCheckFailed ? 'workflow_check_failed' : error instanceof BusinessError ? 'execution_policy_failed' : 'submission_failed'; });
        }
        };
        if (ports.withSubmissionGate) {
          const gate = await ports.withSubmissionGate(job.providerUrl, submit);
          if (gate?.paused && job.stage !== gate.paused) updateJob(scopeRef, jobRef, row => { if (row.status === 'queued') row.stage = gate.paused; });
        } else await submit();
        return;
      }
      if (job.cancelRequestedAt && job.providerPromptId && !job.cancelAttemptedAt && job.status !== 'collecting') {
        const cancelled = await comfy.cancel?.({ baseUrl: job.providerUrl, promptId: job.providerPromptId }).catch(() => false) ?? false;
        updateJob(scopeRef, jobRef, row => { row.cancelAttemptedAt = system.now();
          if (cancelled) { row.status = 'cancelled'; row.stage = '云端任务已取消或确认已不存在'; }
          else row.stage = '云端未确认取消，继续核对结果'; });
        return;
      }
      if (job.status === 'submitting') {
        updateJob(scopeRef, jobRef, row => { row.status = 'reconciling'; row.stage = '正在核对云端任务'; }); return;
      }
      if (job.status === 'reconciling') {
        const match = await comfy.reconcile({ baseUrl: job.providerUrl, jobRef, outputNodeId: selectedWorkflow.outputNodeId }).catch(() => undefined);
        if (match) updateJob(scopeRef, jobRef, row => { row.providerPromptId = match.promptId; row.status = 'running'; row.stage = '已找到云端任务，正在生成'; });
        return;
      }
      if (job.status === 'running') {
        if (!job.providerPromptId) { updateJob(scopeRef, jobRef, row => { row.status = 'reconciling'; row.stage = '正在核对云端任务'; }); return; }
        const result = await comfy.inspect({ baseUrl: job.providerUrl, promptId: job.providerPromptId, outputNodeId: selectedWorkflow.outputNodeId,
          ...(selectedWorkflow.outputPackNodeId ? { outputPackNodeId: selectedWorkflow.outputPackNodeId } : {}),
          ...(selectedWorkflow.continuationControls?.reportNodeId ? { continuationReportNodeId: selectedWorkflow.continuationControls.reportNodeId } : {}),
        }).catch(() => ({ status: 'running' as const }));
        if (result.status === 'failed') updateJob(scopeRef, jobRef, row => {
          const reportError = result.code === 'continuation_report_missing' || result.code === 'continuation_report_invalid';
          row.errorCode = result.code;
          if (reportError && result.output) {
            const { pack, ...output } = result.output;
            row.status = 'collecting'; row.remoteOutput = output;
            if (pack) row.remotePack = pack;
            row.remoteContinuationReportError = result.code as 'continuation_report_missing' | 'continuation_report_invalid';
            row.stage = '续接运行报告异常，正在保存已生成素材供核查';
          } else { row.status = 'failed'; row.stage = '云端生成失败'; }
        });
        if (result.status === 'complete') updateJob(scopeRef, jobRef, row => { row.status = 'collecting'; row.remoteOutput = { filename: result.filename, subfolder: result.subfolder, type: result.type };
          if (result.pack) row.remotePack = result.pack;
          const reportError = selectedWorkflow.continuationControls?.reportNodeId
            ? continuationReportError(result.continuationReport, selectedPlan.continuation, generationSeconds(selectedWorkflow, selectedPlan.generationDuration)) : undefined;
          if (reportError) row.remoteContinuationReportError = reportError;
          if (result.continuationReport && Value.Check(ContinuationRuntimeReportSchema, result.continuationReport)) row.remoteContinuationReport = result.continuationReport;
          row.stage = reportError ? '续接运行报告异常，正在保存已生成素材供核查' : result.pack ? '正在保存视频与输出资料' : '正在保存视频'; });
        return;
      }
      if (job.status === 'collecting' && job.remoteOutput) {
        try {
          const bytes = await comfy.collect({ baseUrl: job.providerUrl, ...job.remoteOutput });
          const stored = await videoFiles.put(bytes);
          const outputArtifacts = job.remotePack ? await collectOutputPack(comfy, ports.outputArtifactFiles ?? invalid('输出资料存储未配置。'), job.providerUrl, job.remotePack) : [];
          if (selectedWorkflow.outputPackNodeId && !outputArtifacts.length && !job.remoteContinuationReportError) invalid('缺少输出资料清单。');
          if (job.remoteContinuationReport) {
            const report = Buffer.from(JSON.stringify(job.remoteContinuationReport, null, 2) + '\n');
            const archive = await (ports.outputArtifactFiles ?? invalid('输出资料存储未配置。')).put(report, 'continuation-report.json');
            outputArtifacts.push({ filename: 'continuation-report.json', ...archive });
          }
          updateJob(scopeRef, jobRef, row => { row.status = job.remoteContinuationReportError ? 'failed' : 'succeeded'; row.output = { assetRef: system.newRef('video_asset'), ...stored, createdAt: system.now() };
            if (outputArtifacts.length) row.outputArtifacts = outputArtifacts;
            if (job.remoteContinuationReportError) { row.errorCode = job.remoteContinuationReportError; row.stage = '续接运行报告异常；已生成素材已保存，等待核查'; }
            else { delete row.errorCode; row.stage = row.cancelRequestedAt ? '取消未生效，视频已保存为候选' : '视频已生成，等待查看和选择'; }
          });
        } catch { updateJob(scopeRef, jobRef, row => { row.errorCode = 'collection_pending'; row.stage = '输出资料尚未完整保存，正在重试回收'; }); }
      }
    },
    pendingJobs() { return persistence.read.production.pending(); },
    schedulableJobs(inFlight: ReadonlySet<string>, offset = 0, limit = 8) {
      const queue = pendingVideoJobs();
      const start = queue.length ? offset % queue.length : 0;
      return schedulableVideoJobs([...queue.slice(start), ...queue.slice(0, start)], inFlight, limit);
    },
  };
}
