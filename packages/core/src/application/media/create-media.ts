import { BusinessError, Value } from '@narrativeos/contracts/common';
import { AssetAdoptInputSchema, AssetImportInputSchema, AssetReviewInputSchema, ImagePromptSaveInputSchema, LookSaveInputSchema,
  MediaReadInputSchema, RequirementSaveInputSchema, ImagePrepareInputSchema, type ImagePrepareInput, type ImagePrepareOutput, type AssetAdoptInput, type AssetImportInput, type AssetReviewInput,
  type ImagePromptSaveInput, type LookSaveInput, type MediaReadInput, type MediaReadOutput, type MediaState, type MediaWriteOutput,
  type RequirementSaveInput } from '@narrativeos/contracts/media';
import type { ContentSnapshot } from '@narrativeos/contracts/changes';
import type { AssetLibraryReuseInput, ReusableImage } from '@narrativeos/contracts/library';
import type { Persistence, UnitOfWork } from '../../ports/persistence.js';
import type { MediaFiles } from '../../ports/media.js';
import type { System } from '../../ports/system.js';
import type { ExecutionContext } from '../execution-context.js';
import { authorize } from '../access/authorize.js';
import { latestRecords } from '../../domain/media/read-selection.js';
import { candidateReviewReasons } from '../../domain/media/candidate-review.js';

const invalid = (message: string): never => { throw new BusinessError({ code: 'INVALID_INPUT', message, retryable: false }); };
const missing = (): never => { throw new BusinessError({ code: 'NOT_FOUND', message: '没有找到这位人物的造型或图片，请重新读取。', retryable: false }); };
const empty = (scopeRef: string): MediaState => ({ scopeRef, revision: 'media:empty', looks: [], requirements: [], prompts: [], assets: [], candidates: [], adoptions: [] });
const newest = <T extends { version: number }>(records: readonly T[]): T | undefined => records.reduce<T | undefined>((last, row) => !last || row.version > last.version ? row : last, undefined);
const look = (state: MediaState, ref: string) => newest(state.looks.filter(row => row.lookRef === ref)) ?? missing();
const requirement = (state: MediaState, ref: string) => newest(state.requirements.filter(row => row.requirementRef === ref)) ?? missing();
const prompt = (state: MediaState, ref: string) => newest(state.prompts.filter(row => row.promptRef === ref)) ?? missing();
type MediaChange = { ref: string; version?: number; prepared?: ImagePrepareOutput['prepared'] };
type ReviewReason = 'character_changed' | 'look_changed' | 'requirement_changed' | 'prompt_changed';
function distinct(reasons: ReviewReason[]): ReviewReason[] { return [...new Set(reasons)]; }

export function createMedia(ports: { persistence: Persistence; system: System; files: MediaFiles }) {
  const { persistence, system, files } = ports;
  function scope(scopeRef: string, ctx: ExecutionContext, permission: 'read' | 'write', tx = persistence.read) {
    const project = tx.projects.openScope(scopeRef) ?? missing();
    authorize(ctx, permission, project.project.projectRef);
    const narrative = tx.content.read(scopeRef, project.scope.revision);
    if (!narrative) return invalid('作品正文尚未初始化，请先创建人物。');
    return { project, narrative };
  }
  function character(narrative: ContentSnapshot, characterRef: string) {
    const record = narrative.entities.find(row => row.entityRef === characterRef);
    if (!record || record.payload.entityType !== 'Character') return invalid('请选择当前作品中已保存的人物。');
    return record;
  }
  function requirementReasons(state: MediaState, ref: string, narrative: ContentSnapshot): ReviewReason[] {
    const row = requirement(state, ref), currentLook = look(state, row.lookRef), currentCharacter = character(narrative, row.characterRef);
    return distinct([...(row.characterRevision !== currentCharacter.recordRevision ? ['character_changed' as const] : []),
      ...(row.lookVersion !== currentLook.version ? ['look_changed' as const] : [])]);
  }
  function promptReasons(state: MediaState, ref: string, narrative: ContentSnapshot): ReviewReason[] {
    const row = prompt(state, ref), currentRequirement = requirement(state, row.requirementRef), currentLook = look(state, row.lookRef);
    return distinct([...(row.characterRevision !== character(narrative, row.characterRef).recordRevision ? ['character_changed' as const] : []),
      ...(row.lookVersion !== currentLook.version ? ['look_changed' as const] : []),
      ...(row.requirementVersion !== currentRequirement.version ? ['requirement_changed' as const] : [])]);
  }
  function candidateReasons(state: MediaState, ref: string, narrative: ContentSnapshot): ReviewReason[] {
    const row = state.candidates.find(item => item.candidateRef === ref) ?? missing();
    const currentRequirement = requirement(state, row.requirementRef), currentLook = look(state, row.lookRef);
    return candidateReviewReasons(row, { characterRevision: character(narrative, row.characterRef).recordRevision,
      lookVersion: currentLook.version, requirementVersion: currentRequirement.version,
      ...(row.promptRef ? { promptVersion: prompt(state, row.promptRef).version } : {}) }, state.reviews ?? []);
  }
  function write<I extends { scopeRef: string; expectedMediaRevision: string; idempotencyKey: string }>(action: string, input: I, ctx: ExecutionContext,
    change: (state: MediaState, narrative: ContentSnapshot) => MediaChange): MediaWriteOutput & Pick<MediaChange, 'prepared'> {
    scope(input.scopeRef, ctx, 'write');
    const operation = { clientId: ctx.clientId, action, scopeRef: input.scopeRef, key: input.idempotencyKey };
    const fingerprint = system.fingerprint(input);
    return persistence.transaction((tx: UnitOfWork) => {
      const prior = tx.operations.find(operation);
      if (prior) {
        if (prior.fingerprint !== fingerprint) throw new BusinessError({ code: 'IDEMPOTENCY_CONFLICT', message: '这次操作标识已用于另一张图片或修改。', retryable: false });
        if (!('ref' in prior.result)) throw new Error('Unexpected media operation result.');
        return { ...prior.result, replayed: true };
      }
      const { narrative } = scope(input.scopeRef, ctx, 'write', tx);
      const state = structuredClone(tx.media.read(input.scopeRef) ?? empty(input.scopeRef));
      if (state.revision !== input.expectedMediaRevision) throw new BusinessError({ code: 'REVISION_CONFLICT', message: '人物资产已更新，请重新读取再操作。', retryable: false, currentRevision: state.revision });
      const changed = change(state, narrative);
      state.revision = system.newRef('media_rev');
      tx.media.save(state, input.expectedMediaRevision);
      const result = { revision: state.revision, ...changed, replayed: false };
      tx.operations.save({ ...operation, fingerprint, result });
      return result;
    });
  }
  function saveLook(state: MediaState, narrative: ContentSnapshot, input: LookSaveInput) {
    const person = character(narrative, input.characterRef);
    const previous = input.lookRef ? look(state, input.lookRef) : undefined;
    if (previous && previous.characterRef !== input.characterRef) invalid('不能把另一位人物的造型改到这里。');
    const ref = previous?.lookRef ?? system.newRef('look'), version = (previous?.version ?? 0) + 1;
    state.looks.push({ lookRef: ref, version, characterRef: input.characterRef, characterRevision: person.recordRevision,
      name: input.name, description: input.description, source: input.source, createdAt: system.now() });
    return { ref, version };
  }
  function saveRequirement(state: MediaState, narrative: ContentSnapshot, input: RequirementSaveInput) {
    const currentLook = look(state, input.lookRef), person = character(narrative, currentLook.characterRef);
    const previous = input.requirementRef ? requirement(state, input.requirementRef) : undefined;
    if (previous && (previous.lookRef !== input.lookRef || previous.purpose !== input.purpose)) invalid('已有图片需求不能变更所属造型或用途，请新增一项。');
    const ref = previous?.requirementRef ?? system.newRef('requirement'), version = (previous?.version ?? 0) + 1;
    state.requirements.push({ requirementRef: ref, version, characterRef: currentLook.characterRef, characterRevision: person.recordRevision,
      lookRef: currentLook.lookRef, lookVersion: currentLook.version, purpose: input.purpose, brief: input.brief, source: input.source, createdAt: system.now() });
    return { ref, version };
  }
  function savePrompt(state: MediaState, narrative: ContentSnapshot, input: ImagePromptSaveInput) {
    const need = requirement(state, input.requirementRef), currentLook = look(state, need.lookRef), person = character(narrative, need.characterRef);
    if (requirementReasons(state, need.requirementRef, narrative).length) invalid('人物或造型已变化，请先复核图片需求。');
    const framings = {
      face_closeup: ['head_and_shoulders'], full_body: ['head_to_toe'], side_profile: ['head_and_shoulders'],
      expression: ['head_and_shoulders', 'detail_crop'], outfit: ['head_and_shoulders', 'head_to_toe', 'detail_crop'],
      action_pose: ['head_to_toe'],
    } as const;
    if (!framings[need.purpose].some(framing => framing === input.framing)) invalid('画面范围须与图片用途一致。');
    const previous = input.promptRef ? prompt(state, input.promptRef) : undefined;
    if (previous && previous.requirementRef !== need.requirementRef) invalid('不能把提示词改到另一项图片需求。');
    for (const other of state.prompts) if (other.lookRef === need.lookRef && other.purpose !== need.purpose && other.text.trim() === input.text.trim()) invalid('不同图片用途不能使用完全相同的提示词。');
    const ref = previous?.promptRef ?? system.newRef('image_prompt'), version = (previous?.version ?? 0) + 1;
    state.prompts.push({ promptRef: ref, version, requirementRef: need.requirementRef, requirementVersion: need.version,
      lookRef: currentLook.lookRef, lookVersion: currentLook.version, characterRef: need.characterRef, characterRevision: person.recordRevision,
      purpose: need.purpose, framing: input.framing, focus: input.focus, text: input.text, source: input.source, createdAt: system.now() });
    return { ref, version };
  }
  function importPreparedAsset(input: Omit<AssetImportInput, 'dataBase64' | 'declaredMimeType'>, image: import('../../ports/media.js').StoredImage, ctx: ExecutionContext): MediaWriteOutput {
      return write('asset_import', input, ctx, (state, narrative) => {
        const need = requirement(state, input.requirementRef), currentLook = look(state, need.lookRef), person = character(narrative, need.characterRef);
        if (requirementReasons(state, need.requirementRef, narrative).length) invalid('人物或造型已变化，请先复核图片需求。');
        if (input.source.kind === 'client_generated' && !input.promptRef) invalid('客户端生成的图片须关联实际使用的提示词。');
        const usedPrompt = input.promptRef ? prompt(state, input.promptRef) : undefined;
        if (usedPrompt && (usedPrompt.requirementRef !== need.requirementRef || promptReasons(state, usedPrompt.promptRef, narrative).length)) invalid('提示词已变化或不属于这项图片需求，请先核对。');
        const assetRef = system.newRef('asset'), candidateRef = system.newRef('candidate');
        state.assets.push({ assetRef, ...image, source: input.source, createdAt: system.now() });
        state.candidates.push({ candidateRef, requirementRef: need.requirementRef, requirementVersion: need.version,
          assetRef, ...(usedPrompt ? { promptRef: usedPrompt.promptRef, promptVersion: usedPrompt.version } : {}),
          characterRef: need.characterRef, characterRevision: person.recordRevision, lookRef: currentLook.lookRef,
          lookVersion: currentLook.version, createdAt: system.now() });
        return { ref: candidateRef };
      });
    }
  return {
    importPreparedAsset,
    importStoredAsset(input: Extract<AssetLibraryReuseInput, { targetKind: 'character' }>, asset: ReusableImage, ctx: ExecutionContext): MediaWriteOutput {
      return write('asset_library_reuse', input, ctx, (state, narrative) => {
        const need = requirement(state, input.requirementRef), currentLook = look(state, need.lookRef), person = character(narrative, need.characterRef);
        if (requirementReasons(state, need.requirementRef, narrative).length) invalid('人物或造型已变化，请先复核目标图片需求。');
        const assetRef = system.newRef('asset'), candidateRef = system.newRef('candidate');
        state.assets.push({ ...asset, assetRef, createdAt: system.now() });
        state.candidates.push({ candidateRef, requirementRef: need.requirementRef, requirementVersion: need.version, assetRef,
          characterRef: person.entityRef, characterRevision: person.recordRevision, lookRef: currentLook.lookRef, lookVersion: currentLook.version, createdAt: system.now() });
        return { ref: candidateRef };
      });
    },
    mediaRead(input: MediaReadInput, ctx: ExecutionContext): MediaReadOutput {
      if (!Value.Check(MediaReadInputSchema, input)) invalid('人物资产读取参数无效。');
      const { narrative, project } = scope(input.scopeRef, ctx, 'read');
      character(narrative, input.characterRef);
      const state = persistence.read.media.read(input.scopeRef) ?? empty(input.scopeRef);
      const full = input.detail === 'full', includePrompts = input.includePrompts ?? full;
      const selectedCandidate = input.candidateRef ? state.candidates.find(row => row.candidateRef === input.candidateRef) ?? missing() : undefined;
      const selectedNeed = input.requirementRef ? requirement(state, input.requirementRef) : selectedCandidate ? requirement(state, selectedCandidate.requirementRef) : undefined;
      const selectedLook = input.lookRef ? look(state, input.lookRef) : selectedNeed ? look(state, selectedNeed.lookRef) : undefined;
      if ((selectedCandidate && selectedCandidate.characterRef !== input.characterRef)
        || (selectedNeed && selectedNeed.characterRef !== input.characterRef) || (selectedLook && selectedLook.characterRef !== input.characterRef)
        || (selectedCandidate && selectedNeed && selectedCandidate.requirementRef !== selectedNeed.requirementRef)
        || (selectedNeed && selectedLook && selectedNeed.lookRef !== selectedLook.lookRef)) return missing();
      const allLooks = state.looks.filter(row => row.characterRef === input.characterRef && (!selectedLook || row.lookRef === selectedLook.lookRef));
      const allNeeds = state.requirements.filter(row => row.characterRef === input.characterRef
        && (!selectedLook || row.lookRef === selectedLook.lookRef) && (!selectedNeed || row.requirementRef === selectedNeed.requirementRef));
      const requirementRefs = new Set(allNeeds.map(row => row.requirementRef));
      const allPrompts = state.prompts.filter(row => requirementRefs.has(row.requirementRef));
      const candidates = state.candidates.filter(row => requirementRefs.has(row.requirementRef) && (!selectedCandidate || row.candidateRef === selectedCandidate.candidateRef));
      const candidateRefs = new Set(candidates.map(row => row.candidateRef));
      const assetRefs = new Set(candidates.map(row => row.assetRef));
      const adoptions = state.adoptions.filter(row => requirementRefs.has(row.requirementRef));
      const reviews = (state.reviews ?? []).filter(row => candidateRefs.has(row.candidateRef));
      return { scopeRef: input.scopeRef, revision: state.revision, narrativeRevision: project.scope.revision,
        historyIncluded: full, promptsIncluded: includePrompts, promptCount: new Set(allPrompts.map(row => row.promptRef)).size,
        looks: full ? allLooks : latestRecords(allLooks, row => row.lookRef),
        requirements: full ? allNeeds : latestRecords(allNeeds, row => row.requirementRef),
        prompts: includePrompts ? (full ? allPrompts : latestRecords(allPrompts, row => row.promptRef)) : [],
        candidates, reviews: full ? reviews : latestRecords(reviews, row => row.candidateRef),
        assets: state.assets.filter(row => assetRefs.has(row.assetRef)),
        adoptions: full ? adoptions : latestRecords(adoptions, row => row.requirementRef),
        requirementReviews: [...requirementRefs].map(ref => ({ ref, reasons: requirementReasons(state, ref, narrative) })).filter(row => row.reasons.length),
        promptReviews: [...new Set(allPrompts.map(row => row.promptRef))].map(ref => ({ ref, reasons: promptReasons(state, ref, narrative) })).filter(row => row.reasons.length),
        candidateReviews: candidates.map(row => ({ ref: row.candidateRef, reasons: candidateReasons(state, row.candidateRef, narrative) })).filter(row => row.reasons.length),
      };
    },
    imagePrepare(input: ImagePrepareInput, ctx: ExecutionContext): ImagePrepareOutput {
      if (!Value.Check(ImagePrepareInputSchema, input)) invalid('图片准备参数无效。');
      const result = write('image_prepare', input, ctx, (state, narrative) => {
        const person = character(narrative, input.characterRef);
        let selected: { ref: string; version: number };
        if (input.look.mode === 'reuse') {
          const current = look(state, input.look.lookRef);
          if (current.characterRef !== person.entityRef) invalid('不能复用另一位人物的造型。');
          selected = { ref: current.lookRef, version: current.version };
        } else selected = saveLook(state, narrative, { ...input, ...input.look });
        const need = saveRequirement(state, narrative, { ...input, ...input.requirement, lookRef: selected.ref });
        const savedPrompt = savePrompt(state, narrative, { ...input, ...input.prompt, requirementRef: need.ref });
        return { ref: savedPrompt.ref, prepared: { lookRef: selected.ref, lookVersion: selected.version,
          requirementRef: need.ref, requirementVersion: need.version, promptRef: savedPrompt.ref, promptVersion: savedPrompt.version } };
      });
      if (!result.prepared) throw new Error('Missing image preparation receipt.');
      return { revision: result.revision, ref: result.ref, replayed: result.replayed, prepared: result.prepared };
    },
    lookSave(input: LookSaveInput, ctx: ExecutionContext): MediaWriteOutput {
      if (!Value.Check(LookSaveInputSchema, input)) invalid('人物造型参数无效。');
      return write('look_save', input, ctx, (state, narrative) => saveLook(state, narrative, input));
    },
    requirementSave(input: RequirementSaveInput, ctx: ExecutionContext): MediaWriteOutput {
      if (!Value.Check(RequirementSaveInputSchema, input)) invalid('图片需求参数无效。');
      return write('asset_requirement_save', input, ctx, (state, narrative) => saveRequirement(state, narrative, input));
    },
    imagePromptSave(input: ImagePromptSaveInput, ctx: ExecutionContext): MediaWriteOutput {
      if (!Value.Check(ImagePromptSaveInputSchema, input)) invalid('图片提示词参数无效。');
      return write('image_prompt_save', input, ctx, (state, narrative) => savePrompt(state, narrative, input));
    },
    async assetImport(input: AssetImportInput, ctx: ExecutionContext): Promise<MediaWriteOutput> {
      if (!Value.Check(AssetImportInputSchema, input)) invalid('图片导入参数无效。');
      scope(input.scopeRef, ctx, 'write');
      if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(input.dataBase64)) invalid('图片数据不是有效的 Base64。');
      const bytes = Buffer.from(input.dataBase64, 'base64');
      if (bytes.length > 16 * 1024 * 1024) invalid('图片大小须在 16 MB 以内。');
      const image = await files.put(bytes, input.declaredMimeType);
      return importPreparedAsset(input, image, ctx);
    },
    assetAdopt(input: AssetAdoptInput, ctx: ExecutionContext): MediaWriteOutput {
      if (!Value.Check(AssetAdoptInputSchema, input)) invalid('图片采用参数无效。');
      return write('asset_adopt', input, ctx, (state, narrative) => {
        const candidate = state.candidates.find(row => row.candidateRef === input.candidateRef) ?? missing();
        if (candidate.requirementRef !== input.requirementRef) invalid('这张图片不属于所选用途。');
        if (candidateReasons(state, candidate.candidateRef, narrative).length) throw new BusinessError({ code: 'SEMANTIC_REVIEW_REQUIRED', message: '人物设定、造型、需求或提示词已变化，请先复核这张候选图。', retryable: false });
        const latestAdoption = state.adoptions.filter(row => row.requirementRef === input.requirementRef).at(-1);
        if (latestAdoption?.candidateRef === candidate.candidateRef) invalid('这张图片已经采用。');
        const ref = system.newRef('adoption');
        state.adoptions.push({ adoptionRef: ref, requirementRef: input.requirementRef, candidateRef: candidate.candidateRef, clientId: ctx.clientId, createdAt: system.now() });
        return { ref };
      });
    },
    assetReview(input: AssetReviewInput, ctx: ExecutionContext): MediaWriteOutput {
      if (!Value.Check(AssetReviewInputSchema, input)) invalid('人物图片复核参数无效。');
      return write('asset_review', input, ctx, (state, narrative) => {
        const candidate = state.candidates.find(row => row.candidateRef === input.candidateRef) ?? missing();
        if (!candidateReasons(state, candidate.candidateRef, narrative).length) invalid('这张人物图片当前无需复核。');
        const currentRequirement = requirement(state, candidate.requirementRef), currentLook = look(state, candidate.lookRef);
        const reviewRef = system.newRef('asset_review');
        state.reviews ??= [];
        state.reviews.push({ reviewRef, candidateRef: candidate.candidateRef,
          characterRevision: character(narrative, candidate.characterRef).recordRevision,
          lookVersion: currentLook.version, requirementVersion: currentRequirement.version,
          ...(candidate.promptRef ? { promptVersion: prompt(state, candidate.promptRef).version } : {}),
          note: input.note, clientId: ctx.clientId, createdAt: system.now() });
        return { ref: reviewRef };
      });
    },
    async mediaFileRead(scopeRef: string, assetRef: string, ctx: ExecutionContext) {
      scope(scopeRef, ctx, 'read');
      const state = persistence.read.media.read(scopeRef) ?? empty(scopeRef);
      const asset = state.assets.find(row => row.assetRef === assetRef) ?? missing();
      return { asset, bytes: await files.read(asset.sha256) };
    },
  };
}
