import { BusinessError, Value } from '@narrativeos/contracts/common';
import { VoiceIdentityReadInputSchema, VoiceIdentitySaveInputSchema, ReferenceMediaReuseInputSchema,
  type VoiceIdentityReadInput, type VoiceIdentityReadOutput, type VoiceIdentitySaveInput, type ReferenceMediaReuseInput,
  type ProductionState, type ProductionWriteOutput, type ReferenceMediaRecordSchema } from '@narrativeos/contracts/production';
import type { Static } from '@narrativeos/contracts/common';
import type { ContentSnapshot } from '@narrativeos/contracts/changes';
import type { ExecutionContext } from '../execution-context.js';
import type { Persistence } from '../../ports/persistence.js';
import type { ProductionWriter } from './production-writer.js';
import type { System } from '../../ports/system.js';
import type { ReferenceMediaFiles, VideoFiles } from '../../ports/production.js';
import { authorize } from '../access/authorize.js';
import { voiceNeedsReview } from '../../domain/media/voice-review.js';
const invalid = (message: string): never => { throw new BusinessError({ code: 'INVALID_INPUT', message, retryable: false }); };
const missing = (): never => { throw new BusinessError({ code: 'NOT_FOUND', message: '未找到声音身份或参考音视频。', retryable: false }); };
export function createVoices(ports: { persistence: Persistence; system: System; files?: ReferenceMediaFiles; write: ProductionWriter;
  videoFiles: VideoFiles; generatedNeedsReview(state: ProductionState, planRef: string, version: number, narrative: ContentSnapshot): boolean;
  readNarrative(scopeRef: string, ctx: ExecutionContext): ContentSnapshot }) {
  const { persistence, system, write } = ports;
  function project(scopeRef: string, ctx: ExecutionContext, permission: 'read' | 'write', tx = persistence.read) {
    authorize(ctx, permission); const value = tx.projects.openScope(scopeRef) ?? missing(); authorize(ctx, permission, value.project.projectRef); return value;
  }
  function source(input: ReferenceMediaReuseInput, ctx: ExecutionContext, tx = persistence.read) {
    const origin = project(input.sourceScopeRef, ctx, 'read', tx);
    const state = tx.production.read(input.sourceScopeRef) ?? missing();
    if (state.revision !== input.expectedSourceRevision) throw new BusinessError({ code: 'REVISION_CONFLICT', currentRevision: state.revision, message: '来源音视频目录已变化，请重新读取后复用。', retryable: false });
    if (input.sourceCollection === 'generated') {
      if (!input.sourceJobRef) invalid('请选择生成视频对应的任务。');
      const job = state.jobs.find(row => row.jobRef === input.sourceJobRef && row.output?.assetRef === input.sourceAssetRef) ?? missing();
      if (job.status !== 'succeeded' || !job.output) invalid('生成视频尚未保存完成。');
      // A historical candidate can supply a deliberately selected reference.
      // Reuse does not adopt it or authorize resubmitting its obsolete plan.
      if (job.output!.mimeType !== 'video/mp4' || job.output!.sizeBytes > 16 * 1024 * 1024) invalid('视频参考支持16MB以内的 MP4；请先在外部剪辑并导入，软件不会自动转码来源。');
      return { ...job.output!, mimeType: 'video/mp4', kind: 'video', label: '生成视频参考', source: { kind: 'user_import', note: input.note }, createdAt: job.createdAt } satisfies Static<typeof ReferenceMediaRecordSchema>;
    }
    if (input.sourceJobRef) invalid('原始参考无需生成任务引用。');
    return state.referenceMedia?.find(row => row.assetRef === input.sourceAssetRef) ?? missing();
  }
  return {
    voiceIdentityRead(input: VoiceIdentityReadInput, ctx: ExecutionContext): VoiceIdentityReadOutput {
      if (!Value.Check(VoiceIdentityReadInputSchema, input)) invalid('声音读取参数不符合契约。');
      const narrative = ports.readNarrative(input.scopeRef, ctx);
      const state = persistence.read.production.read(input.scopeRef);
      if (input.characterRef && !narrative.entities.some(row => row.entityRef === input.characterRef && row.payload.entityType === 'Character')) missing();
      const identities = (state?.voiceIdentities ?? []).filter(row => !input.characterRef || row.characterRef === input.characterRef);
      const current = [...new Set(identities.map(row => row.voiceRef))].map(ref => identities.filter(row => row.voiceRef === ref).at(-1)!);
      return { scopeRef: input.scopeRef, revision: state?.revision ?? 'production:empty', narrativeRevision: narrative.revision, identities,
        reviewRefs: state ? current.filter(row => voiceNeedsReview(row, state, narrative)).map(row => row.voiceRef) : [] };
    },
    voiceIdentitySave(input: VoiceIdentitySaveInput, ctx: ExecutionContext): ProductionWriteOutput {
      if (!Value.Check(VoiceIdentitySaveInputSchema, input)) invalid('声音身份参数不符合契约。');
      return write('voice_identity_save', input, ctx, (state, narrative) => {
        if (narrative.revision !== input.expectedNarrativeRevision) throw new BusinessError({ code: 'REVISION_CONFLICT', currentRevision: narrative.revision, message: '人物设定已更新，请读取后再保存声音身份。', retryable: false });
        const person = narrative.entities.find(row => row.entityRef === input.characterRef && row.payload.entityType === 'Character') ?? missing();
        const previous = input.voiceRef ? state.voiceIdentities?.filter(row => row.voiceRef === input.voiceRef).at(-1) ?? missing() : undefined;
        if (previous && previous.characterRef !== input.characterRef) invalid('已有声音身份不能转移到另一人物，请新建身份。');
        for (const ref of input.referenceAudioRefs) if (!state.referenceMedia?.some(row => row.assetRef === ref && row.kind === 'audio')) invalid('声音参考须是当前作品已导入的音频，不能用视频或外部引用代替。');
        const voiceRef = previous?.voiceRef ?? system.newRef('voice'), version = (previous?.version ?? 0) + 1;
        state.voiceIdentities ??= [];
        state.voiceIdentities.push({ voiceRef, version, characterRef: input.characterRef, characterRevision: person.recordRevision,
          label: input.label, ...(input.description ? { description: input.description } : {}), referenceAudioRefs: input.referenceAudioRefs, source: input.source, createdAt: system.now() });
        return { ref: voiceRef, version };
      });
    },
    async referenceMediaReuse(input: ReferenceMediaReuseInput, ctx: ExecutionContext): Promise<ProductionWriteOutput> {
      if (!Value.Check(ReferenceMediaReuseInputSchema, input)) invalid('参考音视频复用参数不符合契约。');
      project(input.scopeRef, ctx, 'write'); const sourceProject = project(input.sourceScopeRef, ctx, 'read');
      const operation = { clientId: ctx.clientId, action: 'reference_media_reuse', scopeRef: input.scopeRef, key: input.idempotencyKey };
      const prior = persistence.transaction(tx => tx.operations.find(operation));
      if (prior) {
        if (prior.fingerprint !== system.fingerprint(input)) throw new BusinessError({ code: 'IDEMPOTENCY_CONFLICT', message: '这个操作标识已用于另一份参考。', retryable: false });
        if (!('ref' in prior.result)) throw new Error('Unexpected reference reuse result.'); return { ...prior.result, replayed: true };
      }
      const asset = source(input, ctx), files = ports.files ?? invalid('参考音视频存储尚未配置。');
      const stored = await files.put(await (input.sourceCollection === 'generated' ? ports.videoFiles : files).read(asset.sha256), asset.mimeType);
      if (stored.sha256 !== asset.sha256) invalid('来源文件与校验值不符。');
      return write('reference_media_reuse', input, ctx, (state, _, tx) => {
        const verified = source(input, ctx, tx), assetRef = system.newRef('reference_media'); state.referenceMedia ??= [];
        state.referenceMedia.push({ ...verified, assetRef, label: input.label, createdAt: system.now(), reusedFrom: { projectRef: sourceProject.project.projectRef, scopeRef: input.sourceScopeRef,
          assetRef: input.sourceAssetRef, stateRevision: input.expectedSourceRevision, note: input.note, collection: input.sourceCollection ?? 'reference', ...(input.sourceJobRef ? { jobRef: input.sourceJobRef, sourceNeedsReview: (() => {
            const sourceState = tx.production.read(input.sourceScopeRef) ?? missing();
            const sourceJob = sourceState.jobs.find(job => job.jobRef === input.sourceJobRef) ?? missing();
            const sourceNarrative = tx.content.read(input.sourceScopeRef, sourceProject.scope.revision) ?? missing();
            return ports.generatedNeedsReview(sourceState, sourceJob.planRef, sourceJob.planVersion, sourceNarrative);
          })() } : {}) } });
        return { ref: assetRef };
      });
    },
  };
}
