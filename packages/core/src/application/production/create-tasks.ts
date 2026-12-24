import { BusinessError, Value } from '@narrativeos/contracts/common';
import { TaskReadInputSchema, type TaskReadInput, type TaskReadOutput, type Task } from '@narrativeos/contracts/tasks';
import type { ProductionReadOutput } from '@narrativeos/contracts/production';
import type { Persistence } from '../../ports/persistence.js';
import type { System } from '../../ports/system.js';
import type { ExecutionContext } from '../execution-context.js';
import { authorize } from '../access/authorize.js';
import { isTerminal, jobTiming } from '../../domain/production/job-timing.js';
import { canCloseVideoJob, videoJobControlVersion } from '../../domain/production/job-control.js';
import { filmSummaries } from './create-films.js';
export function createTasks(ports: { persistence: Persistence; system: System; readProduction?: (scopeRef: string, ctx: ExecutionContext) => ProductionReadOutput }) {
  const { persistence, system } = ports;
  return {
    taskRead(input: TaskReadInput, ctx: ExecutionContext): TaskReadOutput {
      authorize(ctx, 'read'); if (input.projectRef) authorize(ctx, 'read', input.projectRef);
      if (!Value.Check(TaskReadInputSchema, input) || (input.after && !input.catalogVersion) || (input.query && !input.query.trim())) throw new BusinessError({ code: 'INVALID_INPUT', message: '任务检索参数不符合契约；翻页请沿用目录版本。', retryable: false });
      const observedAt = system.now(), query = input.query?.trim().toLocaleLowerCase(); const tasks: Task[] = []; const versions: unknown[] = [];
      const scopes = persistence.read.projects.listScopes({ allowedProjectRefs: ctx.allowedProjectRefs }).filter(row => !input.projectRef || row.project.projectRef === input.projectRef);
      for (const project of scopes) {
        const scopeRef = project.scope.scopeRef, state = persistence.read.production.read(scopeRef);
        versions.push([scopeRef, project.scope.revision, state?.revision]); if (!state) continue;
        const production = ports.readProduction?.(scopeRef, ctx), reviews = production ? new Set(production.planReviews.map(row => row.ref)) : undefined;
        for (const saved of input.kinds && !input.kinds.includes('video') ? [] : state.jobs) {
          const { providerUrl: _url, remoteVideoUrl: _apiUrl, remoteOutput: _remote, remotePack: _pack, ...job } = saved;
          const plan = state.plans.find(row => row.planRef === saved.planRef && row.version === saved.planVersion);
          const shot = plan && state.shots.find(row => row.shotRef === plan.shotRef && row.version === plan.shotVersion);
          const latest = state.plans.filter(row => row.planRef === saved.planRef).at(-1);
          const needsReview = !plan || !reviews || reviews.has(saved.planRef) || latest?.version !== saved.planVersion;
          const title = shot?.title ?? '历史视频任务';
          const batch = state.batches?.find(row => row.batchRef === job.batchRef);
          if (input.batchRef && job.batchRef !== input.batchRef) continue;
          if (input.serverRef && saved.serverRef !== input.serverRef) continue;
          if (input.statuses && !input.statuses.includes(job.status)) continue;
          if (query && !`${job.jobRef}\n${project.project.name}\n${title}\n${job.stage}\n${job.serverName ?? ''}\n${batch?.name ?? ''}`.toLocaleLowerCase().includes(query)) continue;
          tasks.push({ taskRef: job.jobRef, kind: 'video', projectRef: project.project.projectRef, projectName: project.project.name,
            branchRef: project.scope.branchRef, scopeRef, productionRevision: state.revision, title, job, timing: jobTiming(saved, observedAt), needsReview, ...(batch ? { batchName: batch.name } : {}),
            jobControlVersion: videoJobControlVersion(saved, system.fingerprint), canClose: canCloseVideoJob(saved),
            canCancel: !isTerminal(job.status) && !job.cancelRequestedAt, canRetry: !job.localClosure && ['failed', 'cancelled'].includes(job.status) && !needsReview,
            adopted: (state.videoAdoptions ?? []).filter(row => row.planRef === job.planRef && row.planVersion === job.planVersion).at(-1)?.jobRef === job.jobRef });
        }
        if ((!input.kinds || input.kinds.includes('film')) && !input.serverRef && !input.batchRef) for (const row of filmSummaries(state, system.fingerprint)) {
          if (input.statuses && !input.statuses.includes(row.status)) continue;
          if (query && !`${project.project.name}\n${row.title}\n${row.stage}\n${row.format === 'otio_bundle' ? '剪辑工程 OTIO' : '成片 MP4'}`.toLocaleLowerCase().includes(query)) continue;
          const needsReview = row.needsReview || !production || production.sequenceReviews.some(review => review.ref === row.sequenceRef);
          const terminal = ['succeeded', 'failed', 'cancelled'].includes(row.status), end = terminal ? row.updatedAt : observedAt;
          const totalMs = Date.parse(end) - Date.parse(row.createdAt);
          tasks.push({ taskRef: row.exportRef, kind: 'film', projectRef: project.project.projectRef, projectName: project.project.name, branchRef: project.scope.branchRef,
            scopeRef, productionRevision: state.revision, title: row.title, export: row, needsReview,
            timing: { totalMs: Number.isFinite(totalMs) ? Math.max(0, totalMs) : 0, partial: true, stages: [] }, canCancel: !terminal,
            canRetry: ['failed', 'cancelled'].includes(row.status) && !needsReview });
        }
      }
      const catalogVersion = system.fingerprint({ versions, projectRef: input.projectRef ?? null, serverRef: input.serverRef ?? null, batchRef: input.batchRef ?? null, kinds: input.kinds?.toSorted() ?? null, statuses: input.statuses ?? null, query: query ?? null });
      if (input.catalogVersion && input.catalogVersion !== catalogVersion) throw new BusinessError({ code: 'REVISION_CONFLICT', message: '任务目录已有新进度，请刷新后继续读取。', currentRevision: catalogVersion, retryable: false });
      const job = (task: Task) => task.kind === 'video' ? task.job : task.export;
      tasks.sort((a, b) => job(b).createdAt.localeCompare(job(a).createdAt) || a.taskRef.localeCompare(b.taskRef));
      const start = input.after ? tasks.findIndex(row => row.taskRef === input.after) + 1 : 0;
      if (input.after && !start) throw new BusinessError({ code: 'NOT_FOUND', message: '没有找到这页任务，请重新读取。', retryable: false });
      const page = tasks.slice(start, start + (input.limit ?? 20));
      return { observedAt, catalogVersion, tasks: page, total: tasks.length, active: tasks.filter(row => !['succeeded', 'failed', 'cancelled'].includes(job(row).status)).length,
        succeeded: tasks.filter(row => job(row).status === 'succeeded').length, failed: tasks.filter(row => job(row).status === 'failed').length,
        cancelled: tasks.filter(row => job(row).status === 'cancelled').length, nextCursor: start + page.length < tasks.length ? page.at(-1)!.taskRef : null };
    },
  };
}
