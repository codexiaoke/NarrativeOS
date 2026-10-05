import { constants } from 'node:fs';
import { mkdir, open, rename, rm, realpath } from 'node:fs/promises';
import { join, dirname, resolve } from 'node:path';
import { homedir } from 'node:os';
import { randomBytes, randomUUID } from 'node:crypto';
import lockfile from 'proper-lockfile';
import { Value, type TSchema, type Static } from '@narrativeos/contracts/common';
import { IdentitySchema } from '@narrativeos/contracts/runtime';
import { ensureApplicationConfig } from './configuration.js';
export function defaultProductRoot(): string {
  if (process.env.NARRATIVEOS_HOME) return resolve(process.env.NARRATIVEOS_HOME);
  return join(homedir(), 'Library', 'Application Support', 'NarrativeOSService');
}
export function runtimePaths(root: string) {
  return { root, config: join(root, 'config', 'config.json'), identity: join(root, 'config', 'instance.json'), account: join(root, 'config', 'account.json'),
    data: join(root, 'data'), database: join(root, 'data', 'narrativeos.sqlite'), run: join(root, 'run'), state: join(root, 'run', 'service.json'),
    logs: join(root, 'logs'), releases: join(root, 'program', 'releases'), active: join(root, 'program', 'active.json'), launcher: join(root, 'program', 'bin', 'launcher.mjs'),
    upgrade: join(root, 'run', 'upgrade.json'), restore: join(root, 'run', 'restore.json'), backups: join(root, 'data', 'backups') };
}
export async function initializeRuntime(rootInput: string) {
  await mkdir(rootInput, { recursive: true, mode: 0o700 });
  const root = await realpath(rootInput); const paths = runtimePaths(root);
  for (const path of [dirname(paths.config), paths.data, paths.run, paths.logs, paths.releases, dirname(paths.launcher)]) await mkdir(path, { recursive: true, mode: 0o700 });
  await ensureApplicationConfig(paths.config);
  let handle;
  try { handle = await open(paths.identity, 'wx', 0o600); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
  if (handle) {
    const token = () => randomBytes(32).toString('base64url');
    try { await handle.writeFile(JSON.stringify({ instanceId: randomUUID(), adminToken: token(), clientTokens: { codex: token(), workbuddy: token() } })); await handle.sync(); }
    finally { await handle.close(); }
  }
  await readPrivateJson(paths.identity, IdentitySchema);
  return paths;
}
export async function readPrivateJson<T extends TSchema>(path: string, schema: T): Promise<Static<T>> {
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > 1024 * 1024 || (process.platform !== 'win32' && (stat.mode & 0o077) !== 0)) throw new Error('本机运行文件的格式或权限不正确。');
    let parsed: unknown;
    try { parsed = JSON.parse(await handle.readFile('utf8')); } catch { throw new Error('本机运行文件损坏，请运行 doctor 检查。'); }
    if (!Value.Check(schema, parsed)) throw new Error('本机运行文件版本或格式不正确。');
    return parsed;
  } finally { await handle.close(); }
}
export async function atomicJson(path: string, value: unknown) {
  return atomicFile(path, JSON.stringify(value, null, 2) + '\n');
}
export async function atomicFile(path: string, value: string | Uint8Array) {
  const temporary = `${path}.${randomUUID()}.tmp`;
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  try {
    const handle = await open(temporary, 'wx', 0o600);
    try { await handle.writeFile(value); await handle.sync(); } finally { await handle.close(); }
    await rename(temporary, path);
    const directory = await open(dirname(path), constants.O_RDONLY); try { await directory.sync(); } finally { await directory.close(); }
  } finally { await rm(temporary, { force: true }); }
}
export async function acquireRuntimeLock(path: string) {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  return lockfile.lock(path, { realpath: false, stale: 30000, update: 5000, retries: { retries: 70, minTimeout: 100, maxTimeout: 500 } });
}
export async function removePrivateFile(path: string) {
  await rm(path, { force: true });
  const directory = await open(dirname(path), constants.O_RDONLY);
  try { await directory.sync(); } finally { await directory.close(); }
}
