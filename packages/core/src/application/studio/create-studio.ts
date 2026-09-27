import type { ImagePreparation } from '@narrativeos/contracts/media';
import { referenceStandard, prepareVisualPrompt } from '../../domain/media/reference-standard.js';
import { BusinessError, Value } from '@narrativeos/contracts/common';
import type { ContentSnapshot } from '@narrativeos/contracts/changes';
import type { SceneData } from '@narrativeos/contracts/script';
import { StudioReadInputSchema, VisualAdoptInputSchema, VisualImportInputSchema, VisualPromptSaveInputSchema,
  VisualReviewInputSchema, VisualSubjectSaveInputSchema, type StudioReadOutput, type StudioState,
  type StudioWriteOutput, type VisualAdoptInput, type VisualImportInput, type VisualPromptSaveInput,
  type VisualReviewInput, type VisualSubjectSaveInput } from '@narrativeos/contracts/studio';
import type { MediaFiles } from '../../ports/media.js';
import type { Persistence, UnitOfWork } from '../../ports/persistence.js';
import type { System } from '../../ports/system.js';
import type { ExecutionContext } from '../execution-context.js';
import { authorize } from '../access/authorize.js';
import { studioCandidateReviewReasons, type StudioReviewReason } from '../../domain/studio/candidate-review.js';

const invalid = (message: string): never => { throw new BusinessError({ code: 'INVALID_INPUT', message, retryable: false }); };
const missing = (): never => { throw new BusinessError({ code: 'NOT_FOUND', message: '没有找到这项视觉资产，请重新读取作品。', retryable: false }); };
const empty = (scopeRef: string): StudioState => ({ scopeRef, revision: 'studio:empty', subjects: [], prompts: [], assets: [], candidates: [], adoptions: [], reviews: [] });
const latest = <T extends { version: number }>(records: T[]): T | undefined => records.reduce<T | undefined>((last, row) => !last || row.version > last.version ? row : last, undefined);

export function createStudio(ports: { persistence: Persistence; system: System; files: MediaFiles }) {
  const { persistence, system, files } = ports;
  function scope(scopeRef: string, ctx: ExecutionContext, permission: 'read' | 'write', tx = persistence.read) {
    const project = tx.projects.openScope(scopeRef) ?? missing();
    authorize(ctx, permission, project.project.projectRef);
    const narrative = tx.content.read(scopeRef, project.scope.revision);
    if (!narrative) invalid('请先保存作品正文，再创建视觉资产。');
    return { project, narrative: narrative! };
  }
  function anchor(narrative: ContentSnapshot, kind: 'prop' | 'scene' | 'storyboard', ref: string, blockRef?: string) {
    const record = narrative.entities.find(row => row.entityRef === ref) ?? missing();
    if (kind === 'scene' && record.payload.entityType !== 'Location') invalid('场景图须关联已保存的地点。');
    if (kind !== 'scene' && record.payload.entityType !== 'Scene') invalid('道具和分镜图须关联已保存的场次。');
    if (kind === 'scene' && blockRef) invalid('场景图不能关联剧本段落。');
    if (kind === 'storyboard' && !blockRef) invalid('分镜图须关联具体的剧本段落。');
    if (blockRef) {
      const payload = record.payload;
      if (payload.entityType !== 'Scene') invalid('剧本段落须属于场次。');
      const block = (payload.data as SceneData).blocks?.find(item => item.blockRef === blockRef) ?? missing();
      return system.fingerprint({ sceneRef: ref, block });
    }
    return record.recordRevision;
  }
  function subject(state: StudioState, ref: string) { return latest(state.subjects.filter(row => row.subjectRef === ref)) ?? missing(); }
  function prompt(state: StudioState, ref: string) { return latest(state.prompts.filter(row => row.promptRef === ref)) ?? missing(); }
  function candidate(state: StudioState, ref: string) { return state.candidates.find(row => row.candidateRef === ref) ?? missing(); }
  function reasons(state: StudioState, ref: string, narrative: ContentSnapshot): StudioReviewReason[] {
    const row = candidate(state, ref), current = subject(state, row.subjectRef);
    return studioCandidateReviewReasons(row, current, liveFingerprint(narrative, current),
      row.promptRef ? prompt(state, row.promptRef).version : undefined, state.reviews);
  }
  function liveFingerprint(narrative: ContentSnapshot, row: StudioState['subjects'][number]): string | undefined {
    try { return anchor(narrative, row.kind, row.anchorRef, row.blockRef); }
    catch (error) {
      if (error instanceof BusinessError && (error.detail.code === 'NOT_FOUND' || error.detail.code === 'INVALID_INPUT')) return undefined;
      throw error;
    }
  }
  function write<I extends { scopeRef: string; expectedStudioRevision: string; idempotencyKey: string }>(action: string, input: I, ctx: ExecutionContext,
    change: (state: StudioState, narrative: ContentSnapshot) => { ref: string; version?: number; preparation?: ImagePreparation }): StudioWriteOutput {
    scope(input.scopeRef, ctx, 'write');
    const operation = { clientId: ctx.clientId, action, scopeRef: input.scopeRef, key: input.idempotencyKey };
    const fingerprint = system.fingerprint(input);
    return persistence.transaction((tx: UnitOfWork) => {
      const prior = tx.operations.find(operation);
      if (prior) {
        if (prior.fingerprint !== fingerprint) throw new BusinessError({ code: 'IDEMPOTENCY_CONFLICT', message: '这次操作标识已用于其他内容。', retryable: false });
        if (!('ref' in prior.result)) throw new Error('Unexpected studio operation result.');
        return { ...prior.result, replayed: true };
      }
      const { narrative } = scope(input.scopeRef, ctx, 'write', tx);
      const state = structuredClone(tx.studio.read(input.scopeRef) ?? empty(input.scopeRef));
      if (state.revision !== input.expectedStudioRevision) throw new BusinessError({ code: 'REVISION_CONFLICT', message: '视觉资产已更新，请重新读取再操作。', retryable: false, currentRevision: state.revision });
      const changed = change(state, narrative);
      state.revision = system.newRef('studio_rev');
      tx.studio.save(state, input.expectedStudioRevision);
      const result: StudioWriteOutput = { revision: state.revision, ref: changed.ref, ...(changed.preparation ? { preparation: changed.preparation } : {}), ...(changed.version ? { version: changed.version } : {}), replayed: false };
      tx.operations.save({ ...operation, fingerprint, result });
      return result;
    });
  }
  return {
    studioRead(input: { scopeRef: string }, ctx: ExecutionContext): StudioReadOutput {
      if (!Value.Check(StudioReadInputSchema, input)) invalid('视觉资产读取参数无效。');
      const { narrative, project } = scope(input.scopeRef, ctx, 'read');
      const state = persistence.read.studio.read(input.scopeRef) ?? empty(input.scopeRef);
      const subjectReviews = [...new Set(state.subjects.map(row => row.subjectRef))].map(ref => {
        const row = subject(state, ref);
        return { ref, reasons: row.anchorFingerprint !== liveFingerprint(narrative, row) ? ['source_changed' as const] : [] };
      }).filter(row => row.reasons.length);
      return { ...state, narrativeRevision: project.scope.revision, subjectReviews, referenceStandard: referenceStandard(),
        promptPreparations: state.prompts.map(row => ({ promptRef: row.promptRef, version: row.version,
          preparation: row.preparation ?? prepareVisualPrompt(subject(state, row.subjectRef).kind, row.text, row.sceneViews) })),
        candidateReviews: state.candidates.map(row => ({ ref: row.candidateRef, reasons: reasons(state, row.candidateRef, narrative) })).filter(row => row.reasons.length) };
    },
    visualSubjectSave(input: VisualSubjectSaveInput, ctx: ExecutionContext): StudioWriteOutput {
      if (!Value.Check(VisualSubjectSaveInputSchema, input)) invalid('视觉设计参数无效。');
      return write('visual_subject_save', input, ctx, (state, narrative) => {
        const previous = input.subjectRef ? subject(state, input.subjectRef) : undefined;
        if (previous && (previous.kind !== input.kind || previous.anchorRef !== input.anchorRef || previous.blockRef !== input.blockRef)) invalid('已有视觉设计不能转移所属场次、地点或段落，请新增一项。');
        const subjectRef = previous?.subjectRef ?? system.newRef('subject'), version = (previous?.version ?? 0) + 1;
        state.subjects.push({ subjectRef, version, kind: input.kind, anchorRef: input.anchorRef,
          anchorFingerprint: anchor(narrative, input.kind, input.anchorRef, input.blockRef), ...(input.blockRef ? { blockRef: input.blockRef } : {}),
          name: input.name, description: input.description, source: input.source, createdAt: system.now() });
        return { ref: subjectRef, version };
      });
    },
    visualPromptSave(input: VisualPromptSaveInput, ctx: ExecutionContext): StudioWriteOutput {
      if (!Value.Check(VisualPromptSaveInputSchema, input)) invalid('视觉提示词参数无效。');
      return write('visual_prompt_save', input, ctx, (state, narrative) => {
        const current = subject(state, input.subjectRef);
        if (current.anchorFingerprint !== anchor(narrative, current.kind, current.anchorRef, current.blockRef)) invalid('剧本或地点已变化，请先复核视觉设计。');
        if (input.sceneViews && current.kind !== 'scene') invalid('四宫格空间设计只属于场景资产，不能用于道具或剧情分镜。');
        const preparation = prepareVisualPrompt(current.kind, input.text, input.sceneViews);
        const previous = input.promptRef ? prompt(state, input.promptRef) : undefined;
        if (previous && previous.subjectRef !== current.subjectRef) invalid('不能把提示词改到另一项视觉设计。');
        const promptRef = previous?.promptRef ?? system.newRef('visual_prompt'), version = (previous?.version ?? 0) + 1;
        state.prompts.push({ promptRef, version, subjectRef: current.subjectRef, subjectVersion: current.version,
          purpose: input.purpose, text: input.text, ...(input.sceneViews ? { sceneViews: input.sceneViews } : {}), preparation, source: input.source, createdAt: system.now() });
        return { ref: promptRef, version, preparation };
      });
    },
    async visualImport(input: VisualImportInput, ctx: ExecutionContext): Promise<StudioWriteOutput> {
      if (!Value.Check(VisualImportInputSchema, input)) invalid('图片导入参数无效。');
      scope(input.scopeRef, ctx, 'write');
      if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(input.dataBase64)) invalid('图片数据不是有效的 Base64。');
      const bytes = Buffer.from(input.dataBase64, 'base64');
      if (bytes.length > 16 * 1024 * 1024) invalid('图片大小须在 16 MB 以内。');
      const image = await files.put(bytes, input.declaredMimeType);
      return write('visual_import', input, ctx, (state, narrative) => {
        const current = subject(state, input.subjectRef);
        if (current.anchorFingerprint !== anchor(narrative, current.kind, current.anchorRef, current.blockRef)) invalid('剧本或地点已变化，请先复核视觉设计。');
        if (input.source.kind === 'client_generated' && !input.promptRef) invalid('客户端生成图片须关联实际使用的提示词。');
        const usedPrompt = input.promptRef ? prompt(state, input.promptRef) : undefined;
        if (usedPrompt && (usedPrompt.subjectRef !== current.subjectRef || usedPrompt.subjectVersion !== current.version)) invalid('提示词已过期或不属于这项视觉设计。');
        if (input.source.kind === 'client_generated' && current.kind === 'scene' &&
          (!usedPrompt?.sceneViews || usedPrompt.preparation?.status !== 'prepared')) invalid('场景提示词尚未准备完整。请先保存无人物四宫格的四格内容和空间关系，并使用返回的 executionText 生成。不要把客户端生成结果改标为用户导入来绕过准备检查。');
        const assetRef = system.newRef('studio_asset'), candidateRef = system.newRef('studio_candidate');
        state.assets.push({ assetRef, ...image, source: input.source, createdAt: system.now() });
        state.candidates.push({ candidateRef, subjectRef: current.subjectRef, subjectVersion: current.version,
          anchorFingerprint: current.anchorFingerprint, assetRef,
          ...(usedPrompt ? { promptRef: usedPrompt.promptRef, promptVersion: usedPrompt.version } : {}), createdAt: system.now() });
        return { ref: candidateRef };
      });
    },
    visualAdopt(input: VisualAdoptInput, ctx: ExecutionContext): StudioWriteOutput {
      if (!Value.Check(VisualAdoptInputSchema, input)) invalid('图片采用参数无效。');
      return write('visual_adopt', input, ctx, (state, narrative) => {
        const row = candidate(state, input.candidateRef);
        if (row.subjectRef !== input.subjectRef) invalid('这张图不属于所选设计。');
        if (reasons(state, row.candidateRef, narrative).length) throw new BusinessError({ code: 'SEMANTIC_REVIEW_REQUIRED', message: '剧本、视觉设计或提示词已变化，请先复核这张图。', retryable: false });
        if (state.adoptions.filter(item => item.subjectRef === input.subjectRef).at(-1)?.candidateRef === row.candidateRef) invalid('这张图片已经采用。');
        const adoptionRef = system.newRef('studio_adoption');
        state.adoptions.push({ adoptionRef, subjectRef: input.subjectRef, candidateRef: row.candidateRef, clientId: ctx.clientId, createdAt: system.now() });
        return { ref: adoptionRef };
      });
    },
    visualReview(input: VisualReviewInput, ctx: ExecutionContext): StudioWriteOutput {
      if (!Value.Check(VisualReviewInputSchema, input)) invalid('图片复核参数无效。');
      return write('visual_review', input, ctx, (state, narrative) => {
        const row = candidate(state, input.candidateRef), current = subject(state, row.subjectRef);
        const reviewRef = system.newRef('studio_review');
        state.reviews.push({ reviewRef, candidateRef: row.candidateRef, subjectVersion: current.version,
          anchorFingerprint: anchor(narrative, current.kind, current.anchorRef, current.blockRef),
          ...(row.promptRef ? { promptVersion: prompt(state, row.promptRef).version } : {}),
          note: input.note, clientId: ctx.clientId, createdAt: system.now() });
        return { ref: reviewRef };
      });
    },
    async studioFileRead(scopeRef: string, assetRef: string, ctx: ExecutionContext) {
      scope(scopeRef, ctx, 'read');
      const state = persistence.read.studio.read(scopeRef) ?? empty(scopeRef);
      const asset = state.assets.find(row => row.assetRef === assetRef) ?? missing();
      return { asset, bytes: await files.read(asset.sha256) };
    },
  };
}
