import type { VideoApiAccess } from '../ports/video-api.js';
import type { GuidanceCatalog } from '../ports/guidance.js';
import { createGuidance } from './guidance/create-guidance.js';
import type { RecycleFiles } from '../ports/recycle.js';
import { createRecycle } from './recycle/create-recycle.js';
import type { CraftCatalog } from '../ports/craft.js';
import { createCraft } from './craft/create-craft.js';
import type { StyleCatalog } from '../ports/styles.js';
import { createStyles } from './styles/create-styles.js';
import { createAutoDL } from './configuration/create-autodl.js';
import { createProjectCovers } from './projects/create-project-covers.js';
import { createProjectOverview } from './projects/create-project-overview.js';
import type { AutoDLClient } from '../ports/autodl.js';
import type { RecommendedWorkflowCatalog } from '../ports/recommended-workflows.js';
import { createCreativeReviews } from './script/create-creative-reviews.js';
import { createNovelImport } from './development/create-novel-import.js';
import { createConfiguration } from './configuration/create-configuration.js';
import type { ConfigurationStore } from '../ports/configuration.js';
import type { GenerationServerCatalog } from '@narrativeos/contracts/configuration';
import { serverCatalog } from '../domain/production/server-catalog.js';
import { createDecisions } from './decisions/create-decisions.js';
import { BusinessError } from '@narrativeos/contracts/common';
import type { ProjectCreateInput, ProjectCreateOutput, ProjectListInput, ProjectListOutput, ProjectOpenInput } from '@narrativeos/contracts/projects';
import type { Persistence } from '../ports/persistence.js';
import type { System } from '../ports/system.js';
import { normalizeProjectName } from '../domain/projects/project-rules.js';
import { authorize } from './access/authorize.js';
import type { ExecutionContext } from './execution-context.js';
import type { Ontology } from '@narrativeos/contracts/ontology';
import { createContent } from './changes/create-content.js';
import { validateOntology } from '../domain/ontology/validate-content.js';
import { createMedia } from './media/create-media.js';
import { createLibrary } from './media/create-library.js';
import { createStudio } from './studio/create-studio.js';
import { createProduction } from './production/create-production.js';
import { createTasks } from './production/create-tasks.js';
import type { ComfyClient, VideoFiles, ReferenceMediaFiles, H3LatentFiles } from '../ports/production.js';
import type { MediaFiles } from '../ports/media.js';
import type { FilmRenderer } from '../ports/film-renderer.js';
import type { MediaInspector } from '../ports/media-inspector.js';
import { createInspections } from './production/create-inspections.js';
export type { ExecutionContext } from './execution-context.js';

export function createApplication(ports: { persistence: Persistence; system: System; ontology?: Ontology; mediaFiles?: MediaFiles;
  outputArtifactFiles?: import('../ports/production.js').OutputArtifactFiles; h3LatentFiles?: H3LatentFiles; videoFiles?: VideoFiles; referenceMediaFiles?: ReferenceMediaFiles; filmRenderer?: FilmRenderer; mediaInspector?: MediaInspector; comfy?: ComfyClient; getComfyUrl?: () => Promise<string>; getComfyServers?: () => Promise<GenerationServerCatalog>;
  videoApi?: VideoApiAccess; guidanceCatalog?: GuidanceCatalog; recycleFiles?: RecycleFiles; craftCatalog?: CraftCatalog; styleCatalog?: StyleCatalog; configuration?: ConfigurationStore; autodl?: AutoDLClient; recommendedWorkflows?: RecommendedWorkflowCatalog }) {
  const { persistence, system } = ports;
  const decisions = createDecisions({ persistence });
  const ontology = ports.ontology ? structuredClone(validateOntology(ports.ontology)) : undefined;
  const media = ports.mediaFiles ? createMedia({ persistence, system, files: ports.mediaFiles }) : undefined;
  const studio = ports.mediaFiles ? createStudio({ persistence, system, files: ports.mediaFiles }) : undefined;
  const autodl = ports.configuration && ports.autodl && ports.comfy ? createAutoDL({ persistence, system, ...(ports.recommendedWorkflows ? { recommendedWorkflows: ports.recommendedWorkflows } : {}), configuration: ports.configuration, provider: ports.autodl, comfy: ports.comfy, now: system.now,
    pendingJobs: () => persistence.read.production.pending().flatMap(row => { const job = persistence.read.production.read(row.scopeRef)?.jobs.find(item => item.jobRef === row.jobRef); return job ? [job] : []; }) }) : undefined;
  const production = ports.mediaFiles && ports.videoFiles && ports.comfy && ports.getComfyUrl
    ? createProduction({ persistence, system, ...(ports.videoApi ? { videoApi: ports.videoApi } : {}), ...(ports.recommendedWorkflows ? { recommendedWorkflows: ports.recommendedWorkflows } : {}), ...(autodl ? { withSubmissionGate: autodl.withSubmissionGate } : {}), imageFiles: ports.mediaFiles, videoFiles: ports.videoFiles, ...(ports.outputArtifactFiles ? { outputArtifactFiles: ports.outputArtifactFiles } : {}),
      ...(ports.h3LatentFiles ? { h3LatentFiles: ports.h3LatentFiles } : {}),
      ...(ports.filmRenderer ? { filmRenderer: ports.filmRenderer } : {}),
      ...(ports.mediaInspector ? { mediaInspector: ports.mediaInspector } : {}),
      ...(ports.referenceMediaFiles ? { referenceMediaFiles: ports.referenceMediaFiles } : {}), comfy: ports.comfy, getComfyUrl: ports.getComfyUrl,
      getComfyServers: ports.getComfyServers ?? (async () => { if (ports.configuration) { const current = await ports.configuration.read(); return serverCatalog(current.config.comfyui, current.revision); }
        const apiUrl = await ports.getComfyUrl!(); return serverCatalog({ apiUrl }, system.fingerprint(apiUrl)); }) }) : undefined;
  const content = createContent({ persistence, system, ...(ontology ? { ontology } : {}) });
  function projectCreate(input: ProjectCreateInput, ctx: ExecutionContext): ProjectCreateOutput {
      authorize(ctx, 'write');
      // A project-limited token cannot expand its own access by creating a project.
      if (ctx.allowedProjectRefs !== null) throw new BusinessError({ code: 'FORBIDDEN', message: '请使用有创建项目权限的连接。', retryable: false });
      const name = normalizeProjectName(input.name);
      const operation = { clientId: ctx.clientId, action: 'project_create', scopeRef: 'instance', key: input.idempotencyKey };
      const fingerprint = system.fingerprint({ name: input.name });
      return persistence.transaction(tx => {
        const prior = tx.operations.find(operation);
        if (prior) {
          if (prior.fingerprint !== fingerprint) throw new BusinessError({ code: 'IDEMPOTENCY_CONFLICT', message: '这个操作标识已用于另一份内容，请读取原结果后再提交新操作。', retryable: false });
          if (!('project' in prior.result)) throw new Error('Unexpected stored operation result.');
          return { ...prior.result, replayed: true };
        }
        const projectRef = system.newRef('project');
        const result: ProjectCreateOutput = {
          project: { projectRef, name, createdAt: system.now() },
          scope: { projectRef, branchRef: system.newRef('branch'), scopeRef: system.newRef('scope'), revision: system.newRef('rev') },
          replayed: false,
        };
        tx.projects.create(result);
        tx.appendProjectCreated(result, ctx.clientId);
        if (ontology) tx.content.initialize({ scopeRef: result.scope.scopeRef, revision: result.scope.revision, ontology, entities: [], claims: [] });
        tx.operations.save({ ...operation, fingerprint, result });
        return result;
      });
    }
  return {
    guidance: createGuidance(ports.guidanceCatalog),
    recycle: createRecycle({ persistence, system, ...(ports.recycleFiles ? { files: ports.recycleFiles } : {}) }),
    craft: createCraft({ persistence, system, content, projectCreate, ...(media ? { media } : {}), ...(studio ? { studio } : {}), ...(production ? { production } : {}), ...(ports.craftCatalog ? { catalog: ports.craftCatalog } : {}), ...(ports.mediaFiles ? { files: ports.mediaFiles } : {}) }),
    styles: createStyles({ persistence, system, content, ...(ports.styleCatalog ? { catalog: ports.styleCatalog } : {}), ...(ports.mediaFiles ? { files: ports.mediaFiles } : {}) }),
    ...createProjectCovers({ persistence, system, ...(ports.mediaFiles ? { files: ports.mediaFiles } : {}) }),
    ...createNovelImport(content.changesCommit, system),
    configuration: ports.configuration ? createConfiguration({ configuration: ports.configuration }) : undefined,
    ...decisions,
    ...createCreativeReviews({ persistence, system }),
    ...content,
    media, studio, autodl,
    library: ports.mediaFiles && media && studio ? createLibrary({ persistence, system, files: ports.mediaFiles, media, studio,
      ...(production ? { readProduction: (scopeRef, ctx) => production.productionRead({ scopeRef }, ctx) } : {}) }) : undefined,
    production,
    inspections: ports.mediaInspector ? createInspections({ persistence, inspector: ports.mediaInspector }) : undefined,
    ...createTasks({ persistence, system, ...(production ? { readProduction: (scopeRef, ctx) => production.productionRead({ scopeRef }, ctx) } : {}) }),
    projectCreate,
    projectOverview: createProjectOverview({ persistence, system }),
    projectOpen(input: ProjectOpenInput, ctx: ExecutionContext) {
      authorize(ctx, 'read', input.projectRef);
      const project = persistence.read.projects.open(input.projectRef, input.branchRef);
      if (!project) throw new BusinessError({ code: 'NOT_FOUND', message: '未找到这个项目或分支，请重新读取项目列表。', retryable: false });
      return project;
    },
    projectList(input: ProjectListInput, ctx: ExecutionContext): ProjectListOutput {
      authorize(ctx, 'read');
      const limit = input.limit ?? 20;
      const rows = persistence.read.projects.list({ ...input, limit: limit + 1, allowedProjectRefs: ctx.allowedProjectRefs });
      return { projects: rows.slice(0, limit), nextCursor: rows.length > limit ? rows[limit - 1]!.projectRef : null };
    },
  };
}
export type Application = ReturnType<typeof createApplication>;
