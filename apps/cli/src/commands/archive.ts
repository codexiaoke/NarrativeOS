import { access, mkdtemp, mkdir, rename, rm, readFile } from 'node:fs/promises';
import { join, basename } from 'node:path';
import { randomUUID } from 'node:crypto';
import { runtimePaths, acquireRuntimeLock, writeArchiveFiles, verifyArchiveFiles, copyArchiveData, atomicJson, readPrivateJson, removePrivateFile } from '@narrativeos/adapters/files';
import { backupDatabase, archiveDatabaseInfo, selectArchiveProject, importArchiveProject, assertArchiveDatabaseCompatibility } from '@narrativeos/adapters/sqlite';
import { ApplicationConfigSchema } from '@narrativeos/contracts/configuration';
import { Value } from '@narrativeos/contracts/common';
import { RestoreJournalSchema } from '@narrativeos/contracts/runtime';
import { runningState, stopInstance, startInstanceLocked } from '../runtime/instance.js';

export async function withArchiveMaintenance<T>(root: string, work: () => Promise<T>, recover = false): Promise<T> {
  const paths = runtimePaths(root), install = await acquireRuntimeLock(join(paths.run, 'install'));
  let start: (() => Promise<void>) | undefined, service: (() => Promise<void>) | undefined, running = false;
  try {
    try { await access(paths.upgrade); throw new Error('更新尚未完成，请先运行 upgrade --recover。'); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    if (!recover) try { await access(paths.restore); throw new Error('恢复尚未完成，请先运行 restore --recover。'); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    start = await acquireRuntimeLock(join(paths.run, 'start')); running = !!await runningState(root);
    if (running) await stopInstance(root);
    service = await acquireRuntimeLock(join(paths.run, 'service'));
    return await work();
  } finally {
    if (service) await service();
    try { if (running && start) { try { await access(paths.restore); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; await startInstanceLocked(root); } } }
    finally { if (start) await start(); await install(); }
  }
}
export async function createArchive(root: string, destination: string, projectRef?: string) {
  return withArchiveMaintenance(root, async () => {
    const paths = runtimePaths(root), directory = await mkdtemp(join(paths.run, 'archive-'));
    try {
      const databasePath = join(directory, 'snapshot.sqlite'); await backupDatabase(paths.database, databasePath);
      if (projectRef) selectArchiveProject(databasePath, projectRef);
      const info = archiveDatabaseInfo(databasePath);
      const manifest = await writeArchiveFiles({ root, destination, databasePath, ...info, kind: projectRef ? 'project' : 'instance' });
      return { destination, manifest };
    } finally { await rm(directory, { recursive: true, force: true }); }
  });
}
export async function inspectArchive(source: string) {
  const checked = await verifyArchiveFiles(source), info = archiveDatabaseInfo(join(checked.source, 'data', 'narrativeos.sqlite'));
  if (JSON.stringify(info.projects) !== JSON.stringify(checked.manifest.projects) || info.activeTasks !== checked.manifest.activeTasks) throw new Error('备份清单与数据库不一致。');
  const stored = new Set(checked.manifest.files.filter(row => row.path.startsWith('data/')).map(row => row.path.split('/').at(-1)));
  for (const hash of info.hashes) if (!stored.has(hash)) throw new Error('备份缺少作品引用的素材。');
  return checked;
}
export async function importProjectArchive(root: string, source: string) {
  const checked = await inspectArchive(source);
  if (checked.manifest.kind !== 'project') throw new Error('请选择作品包，实例备份请使用 restore。');
  if (checked.manifest.activeTasks) throw new Error('作品包仍有未结束任务，请在来源实例完成或取消后重新导出。');
  return withArchiveMaintenance(root, async () => {
    const paths = runtimePaths(root), stage = await mkdtemp(join(paths.run, 'import-'));
    try {
      await copyArchiveData(checked.source, checked.manifest, stage);
      const target = join(stage, 'target.sqlite'); await backupDatabase(paths.database, target);
      const result = importArchiveProject(join(stage, 'narrativeos.sqlite'), target);
      await copyArchiveData(checked.source, { ...checked.manifest, files: checked.manifest.files.filter(row => row.path !== 'data/narrativeos.sqlite') }, paths.data);
      importArchiveProject(join(stage, 'narrativeos.sqlite'), paths.database);
      return { imported: true, ...result, archiveRef: checked.manifest.archiveRef };
    } finally { await rm(stage, { recursive: true, force: true }); }
  });
}
export async function restoreArchive(root: string, source: string) {
  const checked = await inspectArchive(source);
  if (checked.manifest.kind !== 'instance') throw new Error('请选择完整实例备份。');
  if (checked.manifest.activeTasks) throw new Error('备份含未结束的云端或导出任务，请使用没有未结束任务的备份。');
  return withArchiveMaintenance(root, async () => {
    const paths = runtimePaths(root), stage = await mkdtemp(join(paths.run, 'restore-'));
    const recoveryId = randomUUID(), recovery = join(root, 'recovery', recoveryId); let swapped = false, committed = false;
    try {
      await copyArchiveData(checked.source, checked.manifest, stage);
      const candidate = archiveDatabaseInfo(join(stage, 'narrativeos.sqlite'));
      assertArchiveDatabaseCompatibility(join(stage, 'narrativeos.sqlite'), paths.database);
      if (candidate.activeTasks) throw new Error('备份含未结束任务。');
      const config: unknown = JSON.parse(await readFile(join(checked.source, 'config', 'config.json'), 'utf8'));
      if (!Value.Check(ApplicationConfigSchema, config)) throw new Error('备份配置不符合当前版本。');
      const current: unknown = JSON.parse(await readFile(paths.config, 'utf8'));
      if (!Value.Check(ApplicationConfigSchema, current)) throw new Error('当前配置不可读取。');
      await mkdir(recovery, { recursive: true, mode: 0o700 }); await atomicJson(join(recovery, 'config.json'), current);
      await atomicJson(paths.restore, { version: 1, phase: 'prepared', recoveryId, stageName: basename(stage) });
      await rename(paths.data, join(recovery, 'data')); swapped = true; await rename(stage, paths.data);
      await atomicJson(paths.config, { ...config, server: current.server });
      await atomicJson(paths.restore, { version: 1, phase: 'committed', recoveryId, stageName: basename(stage) });
      committed = true;
      await removePrivateFile(paths.restore);
      return { restored: true, archiveRef: checked.manifest.archiveRef, recovery, projects: candidate.projects };
    } catch (error) {
      if (committed) throw error;
      if (swapped) { await rm(paths.data, { recursive: true, force: true }); await rename(join(recovery, 'data'), paths.data); await atomicJson(paths.config, JSON.parse(await readFile(join(recovery, 'config.json'), 'utf8'))); }
      await removePrivateFile(paths.restore).catch(() => {});
      throw error;
    } finally { await rm(stage, { recursive: true, force: true }); }
  });
}
export async function recoverArchiveRestore(root: string) {
  return withArchiveMaintenance(root, async () => {
    const paths = runtimePaths(root);
    let journal; try { journal = await readPrivateJson(paths.restore, RestoreJournalSchema); } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { recovered: false }; throw error; }
    const recovery = join(root, 'recovery', journal.recoveryId);
    if (journal.phase === 'prepared') {
      let saved = false; try { await access(join(recovery, 'data')); saved = true; } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
      if (saved) { await rm(paths.data, { recursive: true, force: true }); await rename(join(recovery, 'data'), paths.data); }
      await atomicJson(paths.config, JSON.parse(await readFile(join(recovery, 'config.json'), 'utf8')));
    }
    await rm(join(paths.run, journal.stageName), { recursive: true, force: true }); await removePrivateFile(paths.restore);
    return { recovered: true, restored: journal.phase === 'committed', recovery };
  }, true);
}
