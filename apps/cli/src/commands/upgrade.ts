import { mkdir, readFile, realpath, access, chmod } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { runtimePaths, readPrivateJson, atomicJson, acquireRuntimeLock, removePrivateFile, atomicFile } from '@narrativeos/adapters/files';
import { backupDatabase, restoreDatabase } from '@narrativeos/adapters/sqlite';
import { UpgradeJournalSchema, type UpgradeJournal } from '@narrativeos/contracts/runtime';
import { installRelease } from './setup.js';
import { readActive, startInstanceLocked, stopInstance } from '../runtime/instance.js';
import { installLoginAgent } from '../runtime/login-agent.js';
import { compareReleaseVersions } from '../runtime/release-version.js';

export async function upgrade(rootInput: string, source?: string, recover = false) {
  if (process.platform !== 'darwin') throw new Error('当前更新仅在 macOS 验收。');
  const root = await realpath(rootInput); const paths = runtimePaths(root);
  const releaseInstall = await acquireRuntimeLock(join(paths.run, 'install'));
  try {
    const pending = await journal(root);
    if (pending && !recover) throw new Error('上次更新尚未完成，请运行 upgrade --recover。');
    if (recover && !pending) return { recovered: false, message: '没有待恢复的更新。' };
    // Download first while the old server can continue serving. Never switch on implicit setup.
    const previous = pending?.previous ?? await readActive(root);
    const candidate = pending?.candidate ?? await installRelease(root, source);
    if (!pending) {
      const manifest = JSON.parse(await readFile(join(candidate.packageDirectory, 'package.json'), 'utf8'));
      if (manifest.narrativeosRuntime?.upgradeProtocol !== 1) throw new Error('目标发行包不支持维护期间停写，未停止当前服务。');
      if (candidate.version === previous.version) return { reused: true, version: previous.version };
      if (compareReleaseVersions(candidate.version, previous.version) < 0) throw new Error('upgrade 不执行降级；旧版恢复需要明确的数据恢复操作。');
    }
    // Existing launchers also use this lock, including launchers from before upgrade support.
    const releaseStart = await acquireRuntimeLock(join(paths.run, 'start'));
    try {
      if (pending) return await recoverUpgrade(root, pending);
      const record: UpgradeJournal = { schemaVersion: 1, phase: 'prepared', previous, candidate, backupId: randomUUID(), createdAt: new Date().toISOString() };
      const backup = join(paths.backups, record.backupId);
      await mkdir(backup, { recursive: true, mode: 0o700 });
      await atomicJson(paths.upgrade, record);
      try {
        // With no active pointer, even an older start command cannot open a migrated database.
        await removePrivateFile(paths.active);
        await stopInstance(root);
        const releaseService = await acquireRuntimeLock(join(paths.run, 'service'));
        try {
          record.databaseHash = await backupDatabase(paths.database, join(backup, 'narrativeos.sqlite'));
          record.phase = 'backed_up';
          await atomicJson(join(backup, 'manifest.json'), record);
          await atomicJson(paths.upgrade, record);
        } finally { await releaseService(); }
        const state = await startInstanceLocked(root, candidate);
        if (state.version !== candidate.version) throw new Error('启动的服务版本与目标不一致。');
        await atomicFile(paths.launcher, await readFile(join(candidate.packageDirectory, 'dist', 'launcher.mjs')));
        await chmod(paths.launcher, 0o700);
        // Commit point. A crash after this point recovers forward, never discards new user writes.
        await atomicJson(paths.active, candidate);
        await removePrivateFile(paths.upgrade);
        let autoStartWarning: string | undefined;
        try { await installLoginAgent(root, candidate.nodePath, paths.launcher, join(paths.logs, 'launch-agent.log')); }
        catch (error) { autoStartWarning = error instanceof Error ? error.message : '开机启动未能更新。'; }
        return { upgraded: true, previousVersion: previous.version, ...state, backup, ...(autoStartWarning ? { autoStartWarning } : {}) };
      } catch (error) {
        const latest = await journal(root);
        if (!latest) throw error;
        try {
          const result = await recoverUpgrade(root, latest);
          if (result.completed) return result;
        } catch {
          if (!await journal(root)) throw new Error('原版本和数据已恢复，但服务未能启动。请检查日志并运行 start；备份已保留。');
          throw new Error('更新尚未完成，已保留恢复记录和备份。请运行 upgrade --recover；未强行终止未知进程或丢弃作品。');
        }
        throw new Error('更新未通过，已恢复原版本和更新前数据。请检查 logs/server.log 后重试。');
      }
    } finally { await releaseStart(); }
  } finally { await releaseInstall(); }
}
async function journal(root: string): Promise<UpgradeJournal | undefined> {
  try { return await readPrivateJson(runtimePaths(root).upgrade, UpgradeJournalSchema); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined; throw error; }
}
async function recoverUpgrade(root: string, record: UpgradeJournal) {
  const paths = runtimePaths(root); const backup = join(paths.backups, record.backupId);
  let active;
  try { active = await readActive(root); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  if (active?.version === record.candidate.version && active.packageDirectory === record.candidate.packageDirectory) {
    const state = await startInstanceLocked(root, record.candidate);
    if (state.version !== record.candidate.version) throw new Error('恢复目标版本不一致。');
    await removePrivateFile(paths.upgrade);
    return { recovered: true, completed: true, ...state, backup };
  }
  if (active && (active.version !== record.previous.version || active.packageDirectory !== record.previous.packageDirectory)) throw new Error('当前激活记录已变化，不能自动回退。');
  // Preserve the fence across interrupted restoration, including when the old release ignores it.
  await removePrivateFile(paths.active);
  await stopInstance(root);
  const releaseService = await acquireRuntimeLock(join(paths.run, 'service'));
  try {
    if (record.phase === 'backed_up') {
      if (!record.databaseHash) throw new Error('备份记录缺少校验，未恢复。');
      await restoreDatabase(join(backup, 'narrativeos.sqlite'), paths.database, record.databaseHash);
    }
    record.phase = 'restored';
    await atomicJson(paths.upgrade, record);
  } finally { await releaseService(); }
  await access(join(record.previous.packageDirectory, 'dist', 'server.mjs'));
  // Rollback commits before starting an older server that may not know the write fence.
  await atomicJson(paths.active, record.previous);
  await removePrivateFile(paths.upgrade);
  const state = await startInstanceLocked(root, record.previous);
  if (state.version !== record.previous.version) throw new Error('恢复的服务版本不一致。');
  return { recovered: true, completed: false, ...state, backup };
}
