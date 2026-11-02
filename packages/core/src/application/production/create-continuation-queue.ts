import { BusinessError } from '@narrativeos/contracts/common';
import type { ContentSnapshot } from '@narrativeos/contracts/changes';
import type { ContinuationSelection, ContinuationRecord, LatentInspectOutput, ProductionState, QueuedContinuationRecord, VideoPlanRecord, WorkflowRecord } from '@narrativeos/contracts/production';
import type { Persistence, UnitOfWork } from '../../ports/persistence.js';
import type { System } from '../../ports/system.js';
import { continuationMetadataErrors, continuationWindowErrors } from '../../domain/production/continuation.js';

const invalid = (message: string): never => { throw new BusinessError({ code: 'INVALID_INPUT', message, retryable: false }); };
export function createContinuationQueue(ports: { persistence: Persistence; system: System;
  readState(scopeRef: string, tx?: Persistence['read']): ProductionState;
  saveState(state: ProductionState, revision: string, tx: UnitOfWork): void;
  readNarrative(scopeRef: string, tx?: Persistence['read']): ContentSnapshot;
  inspect(state: ProductionState, narrative: ContentSnapshot, jobRef: string): Promise<LatentInspectOutput>;
  validateDraft(state: ProductionState, narrative: ContentSnapshot, ref: string, version: number, dependency: QueuedContinuationRecord): VideoPlanRecord;
  source(state: ProductionState, selection: ContinuationSelection, narrative: ContentSnapshot, targetRef: string): ContinuationRecord;
  workflow(state: ProductionState, ref: string | undefined): WorkflowRecord;
  seconds(workflow: WorkflowRecord, requested?: number): number;
  reasons(state: ProductionState, plan: VideoPlanRecord, narrative: ContentSnapshot): string[];
}) {
  async function inspectSource(state: ProductionState, narrative: ContentSnapshot, plan: VideoPlanRecord, dependency: QueuedContinuationRecord) {
    const inspected = await ports.inspect(state, narrative, dependency.sourceJobRef);
    if (inspected.status !== 'available' || !inspected.metadata) invalid(inspected.message);
    if (inspected.sourceNeedsReview) invalid('指定上段的方案或参考已变化，请客户端复核来源后再安排续接；队列不会自动复用旧源。');
    const { sourceEnd: _end, draftPlanVersion: _version, ...window } = dependency;
    const selection: ContinuationSelection = { ...window, sha256: inspected.metadata!.sha256,
      sourceEndSeconds: inspected.metadata!.video.frameCount / 24 };
    const workflow = ports.workflow(state, plan.workflowRef);
    const errors = continuationWindowErrors(selection, ports.seconds(workflow, plan.generationDuration), workflow);
    if (errors.length) invalid(errors.join(' '));
    return { selection, metadata: inspected.metadata! };
  }
  return {
    inspectSource,
    async resolveJob(scopeRef: string, jobRef: string): Promise<boolean> {
      const state = ports.readState(scopeRef), job = state.jobs.find(row => row.jobRef === jobRef);
      if (!job || job.status !== 'queued') return false;
      if (!job.continuationDependency) return true;
      const dependency = job.continuationDependency;
      const draft = state.plans.find(row => row.planRef === job.planRef && row.version === job.planVersion);
      if (!draft) return false;
      if (draft.continuation) return true;
      const source = state.jobs.find(row => row.jobRef === dependency.sourceJobRef);
      if (source && !['succeeded', 'failed', 'cancelled'].includes(source.status)) return false;
      try {
        if (!source || source.status !== 'succeeded') invalid('指定上段未成功或已取消，依赖续段没有提交云端；请客户端处理失败来源。');
        const narrative = ports.readNarrative(scopeRef);
        const checked = await inspectSource(state, narrative, draft, dependency);
        return ports.persistence.transaction(tx => {
          const current = structuredClone(ports.readState(scopeRef, tx)), revision = current.revision;
          const row = current.jobs.find(item => item.jobRef === jobRef);
          if (!row || row.status !== 'queued') return false;
          const saved = current.plans.find(item => item.planRef === row.planRef && item.version === row.planVersion);
          if (saved?.continuation) return true; // Another driver already committed this binding.
          const currentNarrative = ports.readNarrative(scopeRef, tx);
          const selected = ports.validateDraft(current, currentNarrative, row.planRef, dependency.draftPlanVersion, dependency);
          const workflow = ports.workflow(current, selected.workflowRef);
          const continuation = { ...ports.source(current, checked.selection, currentNarrative, selected.planRef),
            strategy: workflow.continuationControls!.strategy };
          const resolved: VideoPlanRecord = { ...selected, version: selected.version + 1, continuation, createdAt: ports.system.now() };
          const errors = continuationMetadataErrors(resolved, checked.metadata);
          if (errors.length) invalid(errors.join(' '));
          if (ports.reasons(current, resolved, currentNarrative).length) invalid('目标或指定上段的版本、参考已变化，不能自动绑定或覆盖新版方案。');
          current.plans.push(resolved);
          row.planVersion = resolved.version;
          row.stage = '指定上段AV归档已核对并绑定，等待后台提交续段';
          row.updatedAt = ports.system.now();
          const batchItem = current.batches?.find(item => item.batchRef === row.batchRef)?.items.find(item => item.jobRef === jobRef);
          if (batchItem) batchItem.planVersion = resolved.version;
          current.revision = ports.system.newRef('production_rev');
          ports.saveState(current, revision, tx);
          return true;
        });
      } catch (error) {
        ports.persistence.transaction(tx => {
          const current = structuredClone(ports.readState(scopeRef, tx)), revision = current.revision;
          const row = current.jobs.find(item => item.jobRef === jobRef);
          if (!row || row.status !== 'queued') return;
          row.status = 'failed';
          row.errorCode = !source || source.status !== 'succeeded' ? 'continuation_source_failed' : 'continuation_dependency_failed';
          row.stage = error instanceof BusinessError ? error.detail.message : '指定潜空间来源尚未通过归档核对，续段未提交。';
          row.updatedAt = ports.system.now();
          (row.statusHistory ??= []).push({ status: row.status, enteredAt: row.updatedAt });
          current.revision = ports.system.newRef('production_rev'); ports.saveState(current, revision, tx);
        });
        return false;
      }
    },
  };
}
