import { access, mkdir, realpath, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { acquireRuntimeLock, atomicJson, readApplicationConfig, readPrivateJson, runtimePaths } from '@narrativeos/adapters/files';
import { backupDatabase } from '@narrativeos/adapters/sqlite';
import { IdentitySchema } from '@narrativeos/contracts/runtime';
import { BusinessError } from '@narrativeos/contracts/common';
import { bootstrap } from '@narrativeos/server/bootstrap';
import { runningState, stopInstance } from '../apps/cli/src/runtime/instance.js';

const source = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));
async function hasUpgrade(path: string) {
  try { await access(path); return true; }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false; throw error; }
}

// Use the installed instance's identity and storage, while executing repository code.
// The start lock also coordinates with the installed launcher's periodic start attempts.
export async function serveLocalDevelopment(root: string, onClose?: () => Promise<void>) {
  const paths = runtimePaths(await realpath(root));
  const identity = await readPrivateJson(paths.identity, IdentitySchema);
  const config = await readApplicationConfig(paths.config);
  await access(paths.database); // A misspelled root must never create an empty replacement instance.
  await access(source('apps/web/dist/index.html'));
  const unlockStart = await acquireRuntimeLock(join(paths.run, 'start'));
  let releaseService: (() => Promise<void>) | undefined;
  let app: ReturnType<typeof bootstrap> | undefined;
  let ownsState = false;
  const cleanup = async () => {
    try { if (ownsState) { await rm(paths.state, { force: true }); ownsState = false; } }
    finally { const release = releaseService; releaseService = undefined; await release?.(); }
  };
  try {
    if (await hasUpgrade(paths.upgrade)) throw new Error('当前实例有未完成的更新，请先恢复更新再启动开发服务。');
    const running = await runningState(paths.root);
    if (running?.version === 'development') throw new Error(`开发服务已在 ${running.address} 运行，请先停止该开发进程。`);
    if (running) await stopInstance(paths.root);
    releaseService = await acquireRuntimeLock(join(paths.run, 'service'));
    await mkdir(paths.backups, { recursive: true, mode: 0o700 });
    const backupPath = join(paths.backups, `development-${Date.now()}-${randomUUID()}.sqlite`);
    await backupDatabase(paths.database, backupPath);
    app = bootstrap({
      databasePath: paths.database, configPath: paths.config, accountPath: paths.account, config,
      migrationsDirectory: source('packages/adapters/src/sqlite/migrations'),
      ontologyPath: source('ontologies/filmmaking/versions/0.2.0/manifest.json'),
      webDirectory: source('apps/web/dist'), instanceId: identity.instanceId, version: 'development',
      isMaintaining: () => hasUpgrade(paths.upgrade),
      credentials: [
        { token: identity.adminToken, context: { clientId: 'local-admin', permissions: ['read', 'write', 'admin'], allowedProjectRefs: null } },
        { token: identity.clientTokens.codex, context: { clientId: 'codex', permissions: ['read', 'write'], allowedProjectRefs: null } },
        { token: identity.clientTokens.workbuddy, context: { clientId: 'workbuddy', permissions: ['read', 'write'], allowedProjectRefs: null } },
      ],
    });
    const server = app;
    server.addHook('onClose', cleanup);
    if (onClose) server.addHook('onClose', onClose);
    server.post('/api/admin/stop', async request => {
      if (request.headers.authorization !== `Bearer ${identity.adminToken}`) throw new BusinessError({ code: 'FORBIDDEN', message: '仅允许本机管理入口停止服务。', retryable: false });
      setTimeout(() => { void server.close(); }, 100).unref();
      return { stopping: true };
    });
    const address = await server.listen({ host: config.server.host, port: config.server.port });
    ownsState = true;
    await atomicJson(paths.state, { instanceId: identity.instanceId, pid: process.pid, address, version: 'development', startedAt: new Date().toISOString() });
    return { app: server, address, backupPath, root: paths.root };
  } catch (error) {
    try { await app?.close(); } finally { await cleanup(); }
    throw error;
  } finally { await unlockStart(); }
}
