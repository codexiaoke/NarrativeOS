import { BusinessError, Value } from '@narrativeos/contracts/common';
import { ProjectOverviewInputSchema, type ProjectOverviewInput, type ProjectOverviewOutput } from '@narrativeos/contracts/projects/overview';
import type { VideoJobRecord } from '@narrativeos/contracts/production';
import type { Persistence } from '../../ports/persistence.js';
import type { System } from '../../ports/system.js';
import type { ExecutionContext } from '../execution-context.js';
import { authorize } from '../access/authorize.js';

const previewLimit = 5;
const short = (value: string, limit: number) => [...value].slice(0, limit).join('');
function latest<T extends { version: number }>(rows: readonly T[], ref: (row: T) => string): T[] {
  const selected = new Map<string, T>();
  for (const row of rows) if (!selected.has(ref(row)) || selected.get(ref(row))!.version < row.version) selected.set(ref(row), row);
  return [...selected.values()];
}
export function createProjectOverview({ persistence, system }: { persistence: Persistence; system: System }) {
  return (input: ProjectOverviewInput, ctx: ExecutionContext): ProjectOverviewOutput => {
    if (!Value.Check(ProjectOverviewInputSchema, input)) throw new BusinessError({ code: 'INVALID_INPUT', message: '请提供准确的作品引用。', retryable: false });
    authorize(ctx, 'read', input.projectRef);
    // One synchronous transaction reads a consistent scope and all persisted states.
    // No renderer, provider, creative model or write operation is involved.
    return persistence.transaction(tx => {
      const opened = tx.projects.open(input.projectRef, input.branchRef);
      if (!opened) throw new BusinessError({ code: 'NOT_FOUND', message: '未找到这部作品或分支，请重新读取作品列表。', retryable: false });
      authorize(ctx, 'read', opened.project.projectRef);
      const { scopeRef, revision } = opened.scope;
      const content = tx.content.read(scopeRef, revision), production = tx.production.read(scopeRef);
      const media = tx.media.read(scopeRef), studio = tx.studio.read(scopeRef);
      const entities = content?.entities ?? [], types = new Map<string, number>();
      for (const entity of entities) types.set(entity.payload.entityType, (types.get(entity.payload.entityType) ?? 0) + 1);
      const scenes = entities.filter(row => row.payload.entityType === 'Scene');
      const shots = latest(production?.shots ?? [], row => row.shotRef);
      const prompts = latest(production?.prompts ?? [], row => row.promptRef).filter(row => !row.deletedAt);
      const jobs = production?.jobs ?? [];
      const statuses = new Map<VideoJobRecord['status'], number>();
      for (const job of jobs) statuses.set(job.status, (statuses.get(job.status) ?? 0) + 1);
      const active = jobs.filter(row => !['succeeded', 'failed', 'cancelled'].includes(row.status)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      return {
        ...opened, capturedAt: system.now(), coverage: { contentInitialized: !!content, historyIncluded: false, previewLimit },
        content: { entities: entities.length, claims: content?.claims.length ?? 0,
          entityTypes: [...types].sort(([a], [b]) => a.localeCompare(b)).map(([entityType, count]) => ({ entityType, count })),
          scenes: scenes.length, scenePreviewTruncated: scenes.length > previewLimit,
          scenePreview: scenes.slice(0, previewLimit).map(row => ({ entityRef: row.entityRef,
            title: short(row.payload.entityType === 'Scene' ? row.payload.data.title : '', 120),
            blocks: row.payload.entityType === 'Scene' ? row.payload.data.blocks?.length ?? 0 : 0 })),
        },
        production: { revision: production?.revision ?? 'production:empty', shots: shots.length, prompts: prompts.length,
          plans: latest(production?.plans ?? [], row => row.planRef).length, projectWorkflows: latest(production?.workflows ?? [], row => row.workflowRef).length,
          sequences: latest(production?.sequences ?? [], row => row.sequenceRef).length,
          shotPreviewTruncated: shots.length > previewLimit,
          shotPreview: shots.slice(0, previewLimit).map(row => ({ shotRef: row.shotRef, sceneRef: row.sceneRef, version: row.version, title: short(row.title, 120) })),
          videoJobs: { total: jobs.length, statuses: [...statuses].map(([status, count]) => ({ status, count })), active: active.length,
            activePreviewTruncated: active.length > previewLimit, activePreview: active.slice(0, previewLimit).map(row => ({ jobRef: row.jobRef,
              planRef: row.planRef, status: row.status, stage: short(row.stage, 160), updatedAt: row.updatedAt })),
          },
        },
        assets: { characterCandidates: media?.candidates.length ?? 0, visualCandidates: studio?.candidates.length ?? 0,
          adoptedCharacterRequirements: new Set(media?.adoptions.map(row => row.requirementRef)).size,
          adoptedVisualSubjects: new Set(studio?.adoptions.map(row => row.subjectRef)).size },
        recycle: { deletedGroups: tx.recycle.read(scopeRef)?.entries.filter(row => !row.restoredAt).length ?? 0 },
        message: '这是当前保存状态的轻量概览：版本记录按稳定引用取最新项，预览仅列少量目录，未读取正文全文、提示词或工作流全文。工作流数量仅计本作，不含全局库；视频任务统计包含已结束任务，不代表其他任务队列。采用数量不是质量结论。只问现状时可据此回复，具体编辑再读取目标正文及必要图谱；完整目录、历史和制作详情按需另读。',
      };
    });
  };
}
