import { BusinessError, Value } from '@narrativeos/contracts/common';
import { VideoBatchSubmitInputSchema, VideoBatchCancelInputSchema, type VideoBatchSubmitInput, type VideoBatchCancelInput, type ProductionWriteOutput, type ProductionState, type VideoPlanRecord, type ContinuationDependencyInput } from '@narrativeos/contracts/production';
import type { ContentSnapshot } from '@narrativeos/contracts/changes';
import type { GenerationServer } from '@narrativeos/contracts/configuration';
import type { System } from '../../ports/system.js';
import type { ExecutionContext } from '../execution-context.js';
import type { ProductionWriter } from './production-writer.js';
import { requestVideoCancellation } from '../../domain/production/job-cancellation.js';
const invalid = (message: string): never => { throw new BusinessError({ code: 'INVALID_INPUT', message, retryable: false }); };
export function createBatches(ports: { system: System; write: ProductionWriter; getServer(scopeRef: string, planRef: string, serverRef?: string): Promise<GenerationServer>;
  authorizeWrite(scopeRef: string, ctx: ExecutionContext): void;
  replay(action: string, input: { scopeRef: string; idempotencyKey: string }, ctx: ExecutionContext): ProductionWriteOutput | undefined;
  validatePlanFiles?(scopeRef: string, planRef: string, expectedVersion: number, dependency?: ContinuationDependencyInput): Promise<void>;
  executablePlan(state: ProductionState, narrative: ContentSnapshot, planRef: string, expectedVersion: number, dependency?: ContinuationDependencyInput): VideoPlanRecord }) {
  return {
    async videoBatchSubmit(input: VideoBatchSubmitInput, ctx: ExecutionContext): Promise<ProductionWriteOutput> {
      if (!Value.Check(VideoBatchSubmitInputSchema, input) || !input.name.trim()) invalid('请填写批次名称并选择1至50项当前执行方案。');
      ports.authorizeWrite(input.scopeRef, ctx); const replay = ports.replay('video_batch_submit', input, ctx); if (replay) return replay;
      if (new Set(input.items.map(row => row.planRef)).size !== input.items.length) invalid('同一执行方案不能在一批中重复提交。');
      for (const [index, item] of input.items.entries()) {
        if (item.continuationFrom?.source.kind === 'batch_item' && item.continuationFrom.source.itemIndex >= index)
          invalid('潜空间队列来源只能指向本批次更早一项，不能引用自身或未来项。');
        await ports.validatePlanFiles?.(input.scopeRef, item.planRef, item.expectedPlanVersion, item.continuationFrom);
      }
      const servers = await Promise.all(input.items.map(row => ports.getServer(input.scopeRef, row.planRef, row.serverRef ?? input.serverRef)));
      return ports.write('video_batch_submit', input, ctx, (state, narrative) => {
        const plans = input.items.map(row => ports.executablePlan(state, narrative, row.planRef, row.expectedPlanVersion, row.continuationFrom));
        const batchRef = ports.system.newRef('video_batch'), now = ports.system.now(), executionOrder = input.executionOrder ?? 'ordered';
        const jobRefs = plans.map(() => ports.system.newRef('video_job'));
        const items = plans.map((plan, index) => {
          const server = servers[index]!, jobRef = jobRefs[index]!;
          const declared = input.items[index]!.continuationFrom;
          let continuationDependency;
          if (declared) {
            const { source, ...window } = declared;
            const sourceJobRef = source.kind === 'batch_item' ? jobRefs[source.itemIndex]! : source.jobRef;
            if (source.kind === 'job') {
              const sourceJob = state.jobs.find(row => row.jobRef === sourceJobRef);
              if (!sourceJob || sourceJob.planRef === plan.planRef || ['failed', 'cancelled'].includes(sourceJob.status))
                invalid('请指定本作品可接续的源任务；不能引用自身计划、失败或取消的来源。');
            }
            continuationDependency = { ...window, sourceJobRef, draftPlanVersion: plan.version };
          }
          state.jobs.push({ jobRef, batchRef, planRef: plan.planRef, planVersion: plan.version, status: 'queued',
            ...(continuationDependency ? { continuationDependency } : {}),
            ...(executionOrder === 'ordered' && index > 0 ? { dispatchAfterJobRef: jobRefs[index - 1]! } : {}),
            ...(plan.api ? { provider: 'autodl' as const } : {}), providerUrl: server.apiUrl.trim(), serverRef: server.serverRef, serverName: server.name, serverMaxConcurrent: server.maxConcurrent,
            stage: continuationDependency ? '已入队，等待指定上段AV归档后自动续接' : '批次已保存，等待后台处理', createdAt: now, updatedAt: now, statusHistory: [{ status: 'queued', enteredAt: now }] });
          return { jobRef, planRef: plan.planRef, planVersion: plan.version };
        });
        (state.batches ??= []).push({ batchRef, name: input.name.trim(), executionOrder, items, source: input.source, clientId: ctx.clientId, createdAt: now });
        return { ref: batchRef };
      });
    },
    videoBatchCancel(input: VideoBatchCancelInput, ctx: ExecutionContext): ProductionWriteOutput {
      if (!Value.Check(VideoBatchCancelInputSchema, input)) invalid('批次取消参数无效。');
      return ports.write('video_batch_cancel', input, ctx, state => {
        const batch = state.batches?.find(row => row.batchRef === input.batchRef);
        if (!batch) throw new BusinessError({ code: 'NOT_FOUND', message: '没有找到这个视频批次。', retryable: false });
        const jobs = batch.items.map(item => state.jobs.find(row => row.jobRef === item.jobRef));
        if (jobs.some(row => !row)) invalid('批次的任务记录不完整，请读取后核对。');
        let changed = false; const now = ports.system.now();
        for (const job of jobs) if (requestVideoCancellation(job!, now)) changed = true;
        if (!changed) invalid('这个批次的任务均已结束。');
        return { ref: batch.batchRef };
      });
    },
  };
}
