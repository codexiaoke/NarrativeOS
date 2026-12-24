import { constants, createReadStream } from 'node:fs';
import { copyFile, mkdir, lstat, readdir, readFile, rename, rm, realpath, chmod, rmdir } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { dirname, basename, join, resolve, relative } from 'node:path';
import { Value } from '@narrativeos/contracts/common';
import { ArchiveManifestSchema, type ArchiveManifest } from '@narrativeos/contracts/archives';
import { readApplicationConfig } from './configuration.js';
import { atomicJson } from './runtime.js';

const validPath = (path: string) => path === 'data/narrativeos.sqlite' || path === 'config/config.json' || /^data\/(media|video|references)\/[a-f0-9]{2}\/[a-f0-9]{64}$/.test(path) || /^data\/films\/(objects\/[a-f0-9]{2}\/[a-f0-9]{64}|receipts\/[a-f0-9]{64}\.json)$/.test(path);
async function hash(path: string) { const digest = createHash('sha256'); for await (const bytes of createReadStream(path)) digest.update(bytes); return digest.digest('hex'); }
async function safeFile(root: string, path: string) {
  if (!validPath(path)) throw new Error('备份包含不支持的文件路径。');
  let current = root;
  for (const part of path.split('/')) { current = join(current, part); const info = await lstat(current); if (info.isSymbolicLink()) throw new Error('备份不接受符号链接。'); }
  if (!(await lstat(current)).isFile()) throw new Error('备份条目不是普通文件。');
  return current;
}
async function enumerate(root: string, prefix: string): Promise<string[]> {
  let entries; try { entries = await readdir(join(root, prefix), { withFileTypes: true }); } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []; throw error; }
  const paths: string[] = [];
  for (const entry of entries) {
    const path = `${prefix}/${entry.name}`;
    if (entry.isSymbolicLink()) throw new Error('素材目录包含符号链接，备份已停止。');
    if (entry.isDirectory()) paths.push(...await enumerate(root, path));
    else if (validPath(path)) paths.push(path);
  }
  return paths;
}
export async function writeArchiveFiles(input: { root: string; destination: string; databasePath: string; kind: ArchiveManifest['kind']; projects: ArchiveManifest['projects']; activeTasks: number; hashes: Set<string> }): Promise<ArchiveManifest> {
  const root = await realpath(input.root), destination = await resolvedDestination(input.destination);
  if (!relative(root, destination) || ['data/media','data/video','data/references','data/films','config','program','run'].some(folder => { const rel = relative(join(root, folder), destination); return !rel || (!rel.startsWith('..') && !rel.startsWith('/')); })) throw new Error('备份输出目录不能位于运行文件或素材目录中。');
  const temporary = `${destination}.${randomUUID()}.partial`;
  await mkdir(dirname(destination), { recursive: true, mode: 0o700 }); await mkdir(destination, { mode: 0o700 });
  try {
    await mkdir(join(temporary, 'data'), { recursive: true, mode: 0o700 });
    const paths = ['data/narrativeos.sqlite'];
    await copyFile(input.databasePath, join(temporary, paths[0]!), constants.COPYFILE_EXCL);
    const found = new Set<string>();
    for (const folder of ['media','video','references','films/objects','films/receipts']) for (const path of await enumerate(root, `data/${folder}`)) {
      const name = path.split('/').at(-1)!;
      if (input.kind === 'project' && !input.hashes.has(name)) continue;
      const source = await safeFile(root, path); await mkdir(dirname(join(temporary, path)), { recursive: true, mode: 0o700 });
      await copyFile(source, join(temporary, path), constants.COPYFILE_EXCL); await chmod(join(temporary, path), 0o600); paths.push(path); found.add(name);
    }
    for (const digest of input.hashes) if (!found.has(digest)) throw new Error('作品引用的素材文件缺失，未生成完整备份。');
    if (input.kind === 'instance') { const config = await readApplicationConfig(join(root, 'config', 'config.json')); await atomicJson(join(temporary, 'config', 'config.json'), config); paths.push('config/config.json'); }
    const files: ArchiveManifest['files'] = [];
    for (const path of paths.sort()) { const target = join(temporary, path); files.push({ path, sha256: await hash(target), sizeBytes: (await lstat(target)).size }); }
    const manifest: ArchiveManifest = { format: 'narrativeos-archive', version: 1, archiveRef: `archive_${randomUUID()}`, kind: input.kind, createdAt: new Date().toISOString(), projects: input.projects, activeTasks: input.activeTasks, files };
    await atomicJson(join(temporary, 'manifest.json'), manifest); await rmdir(destination); await rename(temporary, destination); return manifest;
  } catch (error) { await rm(temporary, { recursive: true, force: true }); await rmdir(destination).catch(() => {}); throw error; }
}
// Resolve even a not-yet-created destination through its existing ancestors,
// so an output alias cannot bypass protected runtime/media directory checks.
async function resolvedDestination(path: string) {
  let parent = dirname(resolve(path)), suffix = basename(resolve(path));
  for (;;) {
    try { return join(await realpath(parent), suffix); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; suffix = join(basename(parent), suffix); parent = dirname(parent); }
  }
}
export async function verifyArchiveFiles(sourceInput: string) {
  const source = await realpath(sourceInput), manifestPath = join(source, 'manifest.json');
  const info = await lstat(manifestPath);
  if (!info.isFile() || info.isSymbolicLink() || info.size > 32 * 1024 * 1024) throw new Error('备份清单格式无效。');
  const manifest: unknown = JSON.parse(await readFile(manifestPath, 'utf8'));
  if (!Value.Check(ArchiveManifestSchema, manifest)) throw new Error('备份清单版本或字段不受支持。');
  const paths = new Set<string>();
  for (const file of manifest.files) {
    if (paths.has(file.path)) throw new Error('备份包含重复条目。'); paths.add(file.path);
    const path = await safeFile(source, file.path);
    if ((await lstat(path)).size !== file.sizeBytes || await hash(path) !== file.sha256) throw new Error(`备份文件校验失败：${file.path}`);
    if (/^data\/(media|video|references)\//.test(file.path) || file.path.startsWith('data/films/objects/')) if (file.path.split('/').at(-1) !== file.sha256) throw new Error('素材文件名与内容校验不一致。');
  }
  if (!paths.has('data/narrativeos.sqlite') || (manifest.kind === 'instance' && !paths.has('config/config.json')) || (manifest.kind === 'project' && (manifest.projects.length !== 1 || paths.has('config/config.json')))) throw new Error('备份缺少数据库或作品包包含实例配置。');
  return { source, manifest };
}
export async function copyArchiveData(source: string, manifest: ArchiveManifest, destination: string) {
  for (const file of manifest.files.filter(row => row.path.startsWith('data/'))) {
    const from = await safeFile(source, file.path), to = join(destination, file.path.slice(5));
    await mkdir(dirname(to), { recursive: true, mode: 0o700 });
    try { await copyFile(from, to, constants.COPYFILE_EXCL); await chmod(to, 0o600); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST' || (await lstat(to)).isSymbolicLink() || await hash(to) !== file.sha256) throw error; }
    if (await hash(to) !== file.sha256) throw new Error('复制过程中备份内容发生变化。');
  }
}
