import { createAutoDLVideoClient } from '@narrativeos/adapters/autodl-video';
import { createAutoDLClient } from '@narrativeos/adapters/autodl';
import { loadGuidanceCatalog, loadRecommendedWorkflows, loadStyleCatalog, loadCraftCatalog } from '@narrativeos/adapters/files';
import { BusinessError } from '@narrativeos/contracts/common';
import { initializeRuntime, acquireRuntimeLock, readPrivateJson, atomicJson, createAccountStore, createMediaFiles, createRecycleFiles, createVideoFiles, createOutputArtifactFiles, createReferenceMediaFiles, createH3LatentFiles } from '@narrativeos/adapters/files';
import { createComfyClient } from '@narrativeos/adapters/comfyui';
import { createFilmRenderer, createMediaInspector } from '@narrativeos/adapters/rendering';
import { readApplicationConfig, loadOntology } from '@narrativeos/adapters/files';
import { IdentitySchema, ActiveReleaseSchema, UpgradeJournalSchema } from '@narrativeos/contracts/runtime';
import { join, dirname, resolve } from 'node:path';
import { readFile, rm, access } from 'node:fs/promises';
import { createConfigurationStore } from '@narrativeos/adapters/files';
import type { ApplicationConfig } from '@narrativeos/contracts/configuration';
import { createApplication } from '@narrativeos/core/application';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { system } from '@narrativeos/adapters/system';
import { createServer, type ClientCredential } from './http/create-server.js';
export function bootstrap(options: { databasePath: string; migrationsDirectory: string; skillsDirectory?: string; guidanceCatalogPath?: string; recommendedWorkflowDirectory?: string; styleDirectory?: string; craftDirectory?: string; ontologyPath?: string; fontPath?: string; credentials: readonly ClientCredential[]; instanceId: string; config?: ApplicationConfig; configPath?: string; accountPath?: string; webDirectory?: string; version?: string; isMaintaining?: () => Promise<boolean> }) {
  const ontology = options.ontologyPath ? loadOntology(options.ontologyPath) : undefined;
  const persistence = createSqlitePersistence(options);
  const configuration = options.configPath ? createConfigurationStore(options.configPath) : undefined;
  const videoApiConfig = async () => (configuration ? (await configuration.read()).config : options.config)?.videoApi?.autodl;
  const videoApi = { client: createAutoDLVideoClient({ getToken: async () => (await videoApiConfig())?.token ?? '' }),
    settings: async () => { const config = await videoApiConfig(); return { configured: !!config?.token, enabled: config?.enabled ?? false, maxConcurrent: config?.maxConcurrent ?? 1 }; } };
  const application = createApplication({ persistence, system, videoApi, guidanceCatalog: loadGuidanceCatalog(options.skillsDirectory ?? resolve('skills'), options.guidanceCatalogPath ?? resolve('integrations/guidance/catalog.json')), recycleFiles: createRecycleFiles({ media: join(dirname(options.databasePath), 'media'), video: join(dirname(options.databasePath), 'video'), references: join(dirname(options.databasePath), 'references'), films: join(dirname(options.databasePath), 'films') }), mediaFiles: createMediaFiles(join(dirname(options.databasePath), 'media')),
    craftCatalog: loadCraftCatalog(options.craftDirectory ?? resolve('craft')),
    styleCatalog: loadStyleCatalog(options.styleDirectory ?? resolve('styles')),
    recommendedWorkflows: loadRecommendedWorkflows(options.recommendedWorkflowDirectory ?? resolve('integrations/autodl/recommended')),
    autodl: createAutoDLClient(), videoFiles: createVideoFiles(join(dirname(options.databasePath), 'video')), outputArtifactFiles: createOutputArtifactFiles(join(dirname(options.databasePath), 'video')), comfy: createComfyClient(),
    h3LatentFiles: createH3LatentFiles(join(dirname(options.databasePath), 'video')),
    referenceMediaFiles: createReferenceMediaFiles(join(dirname(options.databasePath), 'references')),
    mediaInspector: createMediaInspector({ root: join(dirname(options.databasePath), 'inspections'), videoRoot: join(dirname(options.databasePath), 'video') }),
    filmRenderer: createFilmRenderer({ root: join(dirname(options.databasePath), 'films'), videoRoot: join(dirname(options.databasePath), 'video'), imageRoot: join(dirname(options.databasePath), 'media'), referenceRoot: join(dirname(options.databasePath), 'references'), fontPath: options.fontPath ?? resolve('packaging/fonts/NotoSansSC-Regular.otf') }),
    getComfyUrl: async () => configuration ? (await configuration.read()).config.comfyui?.apiUrl ?? '' : options.config?.comfyui?.apiUrl ?? '',
    ...(ontology ? { ontology } : {}), ...(configuration ? { configuration } : {}) });
  const server = createServer({ ...options, ...(options.accountPath ? { accounts: createAccountStore(options.accountPath) } : {}), application });
  let timer: ReturnType<typeof setInterval> | undefined;
  const advancing = new Map<string, Promise<void>>();
  let nextJob = 0;
  let rendering: Promise<void> | undefined;
  let monitoring: Promise<void> | undefined;
  let nextMonitorAt = 0;
  const advance = () => {
    if (application.autodl && !monitoring && Date.now() >= nextMonitorAt) {
      nextMonitorAt = Date.now() + 30000;
      monitoring = application.autodl.tick().catch(() => {}).finally(() => { monitoring = undefined; });
    }
    if (!rendering && application.production?.films) { const pending = application.production.films.pendingExports()[0];
      if (pending) rendering = application.production.films.advanceExport(pending.scopeRef, pending.exportRef).catch(error => { server.log.error({ error }, 'Film worker step failed'); }).finally(() => { rendering = undefined; }); }
    if (!application.production || advancing.size >= 8) return;
    const queue = application.production.schedulableJobs(new Set(advancing.keys()), nextJob++, 8 - advancing.size);
    for (const pending of queue) {
      const key = JSON.stringify([pending.scopeRef, pending.jobRef]);
      const operation = application.production.advanceJob(pending.scopeRef, pending.jobRef).catch(error => { server.log.error({ error }, 'Video worker step failed'); })
        .finally(() => { advancing.delete(key); });
      advancing.set(key, operation);
    }
  };
  server.addHook('onListen', async () => { timer = setInterval(advance, 3000); timer.unref(); advance(); });
  server.addHook('onClose', async () => { if (timer) clearInterval(timer); application.production?.films?.stopExports(); await Promise.all([...advancing.values(), ...(rendering ? [rendering] : []), ...(monitoring ? [monitoring] : [])]); persistence.close(); });
  return server;
}

export async function serveInstalled(root: string, packageDirectory: string) {
  const paths = await initializeRuntime(root);
  const release = await acquireRuntimeLock(join(paths.run, 'service'));
  let server: ReturnType<typeof bootstrap> | undefined;
  try {
    try { await access(paths.restore); throw new Error('实例数据恢复尚未完成。'); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    const identity = await readPrivateJson(paths.identity, IdentitySchema);
    const config = await readApplicationConfig(paths.config);
    const manifest = JSON.parse(await readFile(join(packageDirectory, 'package.json'), 'utf8')) as { version: string };
    // A delayed child from an interrupted upgrade must not migrate a restored database.
    let pending;
    try { pending = await readPrivateJson(paths.upgrade, UpgradeJournalSchema); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    if (pending) {
      if (pending.phase !== 'backed_up' || pending.candidate.version !== manifest.version) throw new Error('此进程不属于当前更新阶段。');
    } else {
      let active;
      try { active = await readPrivateJson(paths.active, ActiveReleaseSchema); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
      if (active && active.version !== manifest.version) throw new Error('此进程不是当前激活版本。');
    }
    server = bootstrap({ databasePath: paths.database, migrationsDirectory: join(packageDirectory, 'resources', 'migrations'), webDirectory: join(packageDirectory, 'dist', 'web'),
      skillsDirectory: join(packageDirectory, 'resources', 'skills'), guidanceCatalogPath: join(packageDirectory, 'resources', 'integrations', 'guidance', 'catalog.json'),
      styleDirectory: join(packageDirectory, 'resources', 'styles'),
      craftDirectory: join(packageDirectory, 'resources', 'craft'),
      recommendedWorkflowDirectory: join(packageDirectory, 'resources', 'integrations', 'autodl', 'recommended'),
      ontologyPath: join(packageDirectory, 'resources', 'ontologies', 'filmmaking', 'versions', '0.4.0', 'manifest.json'),
      isMaintaining: async () => { try { await access(paths.upgrade); return true; } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false; throw error; } },
      fontPath: join(packageDirectory, 'resources', 'fonts', 'NotoSansSC-Regular.otf'),
      configPath: paths.config, accountPath: paths.account, config, instanceId: identity.instanceId, version: manifest.version, credentials: [
        { token: identity.adminToken, context: { clientId: 'local-admin', permissions: ['read', 'write', 'admin'], allowedProjectRefs: null } },
        { token: identity.clientTokens.codex, context: { clientId: 'codex', permissions: ['read', 'write'], allowedProjectRefs: null } },
        { token: identity.clientTokens.workbuddy, context: { clientId: 'workbuddy', permissions: ['read', 'write'], allowedProjectRefs: null } },
      ] });
    const app = server;
    app.post('/api/admin/stop', async request => {
      if (request.headers.authorization !== `Bearer ${identity.adminToken}`) throw new BusinessError({ code: 'FORBIDDEN', message: '仅允许本机管理入口停止服务。', retryable: false });
      setTimeout(() => { void app.close(); }, 100).unref();
      return { stopping: true };
    });
    app.addHook('onClose', async () => { await rm(paths.state, { force: true }); await release(); });
    const address = await app.listen({ host: config.server.host, port: config.server.port });
    await atomicJson(paths.state, { instanceId: identity.instanceId, pid: process.pid, address, version: manifest.version, startedAt: new Date().toISOString() });
    console.log(`NarrativeOS ${manifest.version} running at ${address}`);
    for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => { void app.close(); });
    return app;
  } catch (error) { if (server) await server.close(); else await release(); throw error; }
}
