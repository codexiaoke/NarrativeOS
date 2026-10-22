import { BusinessError, Value, type TSchema } from '@narrativeos/contracts/common';
import { CreativeReviewSaveInputSchema, CreativeReviewDecisionSaveInputSchema, CreativeRevisionSaveInputSchema, CreativeRecheckSaveInputSchema, CreativeReviewReadInputSchema,
  type CreativeReviewState, type CreativeReviewTarget, type CreativeReviewBasis, type CreativeReviewReadInput, type CreativeReviewReadOutput,
  type CreativeReviewSaveInput, type CreativeReviewDecisionSaveInput, type CreativeRevisionSaveInput, type CreativeRecheckSaveInput, type CreativeReviewWriteOutput,
} from '@narrativeos/contracts/reviews';
import type { Persistence, UnitOfWork } from '../../ports/persistence.js';
import type { System } from '../../ports/system.js';
import type { ExecutionContext } from '../execution-context.js';
import { authorize } from '../access/authorize.js';
import { describeVideoPlan } from '../../domain/production/director.js';
const fail = (code: 'INVALID_INPUT' | 'NOT_FOUND' | 'REVISION_CONFLICT' | 'IDEMPOTENCY_CONFLICT', message: string): never => { throw new BusinessError({ code, message, retryable: false }); };
const nonempty = (...values: (string | undefined)[]) => { if (values.some(value => value !== undefined && !value.trim())) fail('INVALID_INPUT', '观察、依据和说明不能只含空白。'); };
const sameObject = (a: CreativeReviewTarget, b: CreativeReviewTarget) => a.kind === b.kind && a.ref === b.ref;
export function createCreativeReviews({ persistence, system }: { persistence: Persistence; system: System }) {
  const empty = (scopeRef: string): CreativeReviewState => ({ scopeRef, revision: 'review:empty', reviews: [], decisions: [], revisions: [], rechecks: [] });
  function scope(scopeRef: string, ctx: ExecutionContext, permission: 'read' | 'write') {
    authorize(ctx, permission); const project = persistence.read.projects.openScope(scopeRef);
    if (!project) return fail('NOT_FOUND', '没有找到审读所在作品。'); authorize(ctx, permission, project.project.projectRef); return project;
  }
  function resolve(scopeRef: string, target: CreativeReviewTarget, tx: Persistence['read']) {
    if (target.kind === 'entity') {
      const snapshot = tx.content.read(scopeRef, target.contentRevision), entity = snapshot?.entities.find(row => row.entityRef === target.ref);
      if (!entity || ['Source', 'UserDecision', 'OpenQuestion'].includes(entity.payload.entityType)) return fail('NOT_FOUND', '请引用本作品准确版本的故事、大纲、人物或剧本内容。');
      const data = entity.payload.data;
      const text = entity.payload.entityType === 'Scene' ? entity.payload.data.body ?? entity.payload.data.blocks?.map(row => row.text).join('\n') ?? '' : JSON.stringify(data);
      return { basis: { target, label: 'title' in data ? String(data.title) : 'name' in data ? String(data.name) : entity.payload.entityType,
        recordVersion: entity.recordRevision, fingerprint: system.fingerprint(entity.payload) }, text,
        blocks: entity.payload.entityType === 'Scene' ? entity.payload.data.blocks ?? [] : [] };
    }
    const state = tx.production.read(scopeRef);
    if (target.kind === 'video_plan') {
      const plan = state?.plans.find(item => item.planRef === target.ref && item.version === target.version);
      if (!state || !plan) return fail('NOT_FOUND', '请引用本作品已保存的准确视频方案版本。');
      const expanded = describeVideoPlan(state, plan, []);
      // Freeze the actual declared inputs, not mutable jobs, edits or the production revision.
      const { revision: _revision, editUses: _edits, reviewReasons: _reasons, ...inputs } = expanded;
      return { basis: { target, label: expanded.timeline[0]?.shot?.title ?? '视频生成方案',
        recordVersion: String(plan.version), fingerprint: system.fingerprint(inputs) },
        text: [JSON.stringify(inputs), ...expanded.promptBindings.map(binding => binding.text),
          ...expanded.timeline.flatMap(row => row.shot ? [row.shot.action, row.shot.camera] : [])].join('\n'), blocks: [] };
    }
    const row = target.kind === 'shot' ? state?.shots.find(item => item.shotRef === target.ref && item.version === target.version)
      : state?.sequences.find(item => item.sequenceRef === target.ref && item.version === target.version);
    if (!row) return fail('NOT_FOUND', '请引用本作品已保存的准确镜头或剪辑版本。');
    return { basis: { target, label: row.title, recordVersion: String(row.version), fingerprint: system.fingerprint(row) }, text: JSON.stringify(row), blocks: [] };
  }
  function current(scopeRef: string, basis: CreativeReviewBasis) {
    const target = basis.target;
    if (target.kind === 'entity') {
      const revision = persistence.read.projects.openScope(scopeRef)?.scope.revision;
      const row = revision && persistence.read.content.read(scopeRef, revision)?.entities.find(item => item.entityRef === target.ref);
      return !!row && row.recordRevision === basis.recordVersion && system.fingerprint(row.payload) === basis.fingerprint;
    }
    const state = persistence.read.production.read(scopeRef);
    if (target.kind === 'video_plan') {
      const latest = state?.plans.filter(item => item.planRef === target.ref).at(-1);
      return !!latest && latest.version === target.version && resolve(scopeRef, target, persistence.read).basis.fingerprint === basis.fingerprint;
    }
    const row = target.kind === 'shot' ? state?.shots.filter(item => item.shotRef === target.ref).at(-1) : state?.sequences.filter(item => item.sequenceRef === target.ref).at(-1);
    return !!row && String(row.version) === basis.recordVersion && system.fingerprint(row) === basis.fingerprint;
  }
  function issue(state: CreativeReviewState, ref: string) {
    const review = state.reviews.find(row => row.issues.some(item => item.issueRef === ref));
    if (!review) return fail('NOT_FOUND', '没有找到本作品的这条审读意见。'); return review;
  }
  type Write = CreativeReviewSaveInput | CreativeReviewDecisionSaveInput | CreativeRevisionSaveInput | CreativeRecheckSaveInput;
  function write(action: string, schema: TSchema, input: Write, ctx: ExecutionContext,
    change: (state: CreativeReviewState, tx: UnitOfWork) => { ref: string; issueRefs: string[] }): CreativeReviewWriteOutput {
    if (!Value.Check(schema, input)) fail('INVALID_INPUT', '审读保存参数不符合契约。'); nonempty(input.source.note); scope(input.scopeRef, ctx, 'write');
    const operation = { clientId: ctx.clientId, action, scopeRef: input.scopeRef, key: input.idempotencyKey }, fingerprint = system.fingerprint(input);
    return persistence.transaction(tx => {
      const prior = tx.operations.find(operation); if (prior) {
        if (prior.fingerprint !== fingerprint) return fail('IDEMPOTENCY_CONFLICT', '操作标识已经用于另一份审读内容。');
        if (!('issueRefs' in prior.result)) throw new Error('Unexpected creative review operation result'); return { ...prior.result, replayed: true };
      }
      const state = structuredClone(tx.reviews.read(input.scopeRef) ?? empty(input.scopeRef));
      if (state.revision !== input.expectedReviewRevision) return fail('REVISION_CONFLICT', '审读记录已变化，请重新读取。');
      const result = change(state, tx); state.revision = system.newRef('review_rev'); tx.reviews.save(state, input.expectedReviewRevision);
      const output = { ...result, revision: state.revision, replayed: false }; tx.operations.save({ ...operation, fingerprint, result: output }); return output;
    });
  }
  const meta = (input: Write, ctx: ExecutionContext) => ({ ref: system.newRef('creative_review'), source: input.source, clientId: ctx.clientId, createdAt: system.now() });
  return {
    creativeReviewSave(input: CreativeReviewSaveInput, ctx: ExecutionContext) {
      return write('creative_review_save', CreativeReviewSaveInputSchema, input, ctx, (state, tx) => {
        nonempty(input.goal, input.coverage); const selected = resolve(input.scopeRef, input.target, tx);
        for (const check of input.checks ?? []) nonempty(check.area, check.observation);
        if (!input.issues.length && !input.checks?.length) fail('INVALID_INPUT', '没有具体问题时，请记录实际检查项与未检查范围；空意见不代表已评审。');
        const issues = input.issues.map(row => {
          nonempty(row.observation, row.basis, row.suggestion, row.excerpt);
          const block = row.blockRef ? selected.blocks.find(item => item.blockRef === row.blockRef) : undefined;
          if (row.blockRef && !block) fail('INVALID_INPUT', '审读段落不属于所选场次版本。');
          if (row.excerpt && !(block?.text ?? selected.text).includes(row.excerpt)) fail('INVALID_INPUT', '引用原文不在所选版本或段落中。');
          return { ...row, issueRef: system.newRef('creative_issue') };
        });
        const record = { ...meta(input, ctx), basis: selected.basis, goal: input.goal, coverage: input.coverage,
          ...(input.checks ? { checks: input.checks } : {}), issues }; state.reviews.push(record);
        return { ref: record.ref, issueRefs: issues.map(row => row.issueRef) };
      });
    },
    creativeReviewDecisionSave(input: CreativeReviewDecisionSaveInput, ctx: ExecutionContext) {
      return write('creative_review_decision_save', CreativeReviewDecisionSaveInputSchema, input, ctx, state => {
        if (new Set(input.choices.map(row => row.issueRef)).size !== input.choices.length) fail('INVALID_INPUT', '一次取舍不能重复同一意见。');
        for (const row of input.choices) { issue(state, row.issueRef); nonempty(row.reason); }
        const record = { ...meta(input, ctx), choices: input.choices }; state.decisions.push(record);
        return { ref: record.ref, issueRefs: input.choices.map(row => row.issueRef) };
      });
    },
    creativeRevisionSave(input: CreativeRevisionSaveInput, ctx: ExecutionContext) {
      return write('creative_revision_save', CreativeRevisionSaveInputSchema, input, ctx, (state, tx) => {
        nonempty(input.changes); const reviews = input.issueRefs.map(ref => issue(state, ref)), before = reviews[0]!.basis, after = resolve(input.scopeRef, input.target, tx).basis;
        if (reviews.some(row => !sameObject(row.basis.target, before.target) || row.basis.fingerprint !== before.fingerprint) || !sameObject(before.target, after.target)) fail('INVALID_INPUT', '一次返修须关联同一稿件版本的意见和该稿件的新版本。');
        if (before.recordVersion === after.recordVersion || before.fingerprint === after.fingerprint) fail('INVALID_INPUT', '返修须引用实际已修改的新版本；保存意见不会改写原稿。');
        if (!current(input.scopeRef, after)) fail('REVISION_CONFLICT', '返修目标已有更新，请核对最新稿件。');
        const record = { ...meta(input, ctx), issueRefs: input.issueRefs, before, after, changes: input.changes }; state.revisions.push(record);
        return { ref: record.ref, issueRefs: input.issueRefs };
      });
    },
    creativeRecheckSave(input: CreativeRecheckSaveInput, ctx: ExecutionContext) {
      return write('creative_recheck_save', CreativeRecheckSaveInputSchema, input, ctx, (state, tx) => {
        const revision = state.revisions.find(row => row.ref === input.revisionRef); if (!revision) return fail('NOT_FOUND', '没有找到这次返修。');
        if (new Set(input.findings.map(row => row.issueRef)).size !== input.findings.length || input.findings.some(row => !revision.issueRefs.includes(row.issueRef))) fail('INVALID_INPUT', '复查须分别引用这次返修涉及的意见。');
        const after = resolve(input.scopeRef, revision.after.target, tx).basis;
        if (after.fingerprint !== revision.after.fingerprint) fail('REVISION_CONFLICT', '返修依据与保存版本不符。');
        for (const row of input.findings) nonempty(row.observation); nonempty(...input.newConcerns);
        const record = { ...meta(input, ctx), revisionRef: revision.ref, basis: after, findings: input.findings, newConcerns: input.newConcerns }; state.rechecks.push(record);
        return { ref: record.ref, issueRefs: input.findings.map(row => row.issueRef) };
      });
    },
    creativeReviewRead(input: CreativeReviewReadInput, ctx: ExecutionContext): CreativeReviewReadOutput {
      if (!Value.Check(CreativeReviewReadInputSchema, input)) fail('INVALID_INPUT', '审读读取参数无效。'); scope(input.scopeRef, ctx, 'read');
      const state = persistence.read.reviews.read(input.scopeRef) ?? empty(input.scopeRef);
      const rows: CreativeReviewReadOutput['records'] = [
        ...state.reviews.map(record => ({ kind: 'review' as const, record, current: current(input.scopeRef, record.basis) })),
        ...state.decisions.map(record => ({ kind: 'decision' as const, record })),
        ...state.revisions.map(record => ({ kind: 'revision' as const, record, current: current(input.scopeRef, record.after) })),
        ...state.rechecks.map(record => ({ kind: 'recheck' as const, record, current: current(input.scopeRef, record.basis) })),
      ];
      const matches = rows.filter(row => !input.targetRef || (row.kind === 'decision' ? row.record.choices.some(choice => issue(state, choice.issueRef).basis.target.ref === input.targetRef)
        : row.kind === 'revision' ? row.record.after.target.ref === input.targetRef : row.record.basis.target.ref === input.targetRef)).sort((a, b) => a.record.ref.localeCompare(b.record.ref));
      const revision = system.fingerprint({ revision: state.revision, rows: matches.map(row => [row.record.ref, 'current' in row ? row.current : null]) });
      if ((input.catalogVersion && input.catalogVersion !== revision) || (input.after && !input.catalogVersion)) fail('REVISION_CONFLICT', '审读或稿件版本已变化，请重新读取第一页。');
      const start = input.after ? matches.findIndex(row => row.record.ref === input.after) + 1 : 0; if (input.after && !start) fail('INVALID_INPUT', '审读游标无效。');
      const records = matches.slice(start, start + (input.limit ?? 20));
      return { scopeRef: input.scopeRef, revision: state.revision, catalogVersion: revision, records, total: matches.length, nextCursor: start + records.length < matches.length ? records.at(-1)!.record.ref : null,
      };
    },
  };
}
