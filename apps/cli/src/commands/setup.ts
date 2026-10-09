import { spawn } from 'node:child_process';
import { mkdir, readFile, copyFile, access, realpath, stat, chmod } from 'node:fs/promises';
import { join, dirname, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { defaultProductRoot, initializeRuntime, runtimePaths, atomicJson, acquireRuntimeLock } from '@narrativeos/adapters/files';
import { startInstance, readActive } from '../runtime/instance.js';
import { installLoginAgent } from '../runtime/login-agent.js';
import { installRenderer } from './install-renderer.js';
import { PUBLIC_PACKAGE_NAME, parseReleaseVersion } from '../runtime/release-version.js';
export const packageRoot = fileURLToPath(new URL('..', import.meta.url));
export async function setup(root = defaultProductRoot(), source?: string) {
  if (process.platform !== 'darwin') throw new Error('当前安装只验收 macOS，其他系统尚未发布支持。');
  await mkdir(join(root, 'run'), { recursive: true, mode: 0o700 });
  const paths = runtimePaths(await realpath(root));
  const unlock = await acquireRuntimeLock(join(paths.run, 'install'));
  try {
    await initializeRuntime(paths.root);
    try { await access(paths.upgrade); throw new Error('有未完成更新，请先执行 upgrade --recover。'); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    try {
      const active = await readActive(paths.root);
      const state = await startInstance(paths.root, active);
      await installLoginAgent(paths.root, active.nodePath, paths.launcher, join(paths.logs, 'launch-agent.log'));
      return { reused: true, ...state, launcher: paths.launcher, config: paths.config };
    } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    const active = await installRelease(paths.root, source);
    const installedPackage = active.packageDirectory;
    const state = await startInstance(paths.root, active);
    await mkdir(dirname(paths.launcher), { recursive: true, mode: 0o700 });
    await copyFile(join(installedPackage, 'dist', 'launcher.mjs'), paths.launcher);
    await chmod(paths.launcher, 0o700);
    await access(paths.launcher);
    await atomicJson(paths.active, active);
    await installLoginAgent(paths.root, active.nodePath, paths.launcher, join(paths.logs, 'launch-agent.log'));
    return { reused: false, ...state, launcher: paths.launcher, config: paths.config };
  } finally { await unlock(); }
}
export async function installRelease(root: string, source?: string) {
  const paths = runtimePaths(root);
  const own = JSON.parse(await readFile(join(packageRoot, 'package.json'), 'utf8')) as { name: string; version: string };
  if (own.name !== PUBLIC_PACKAGE_NAME) throw new Error('请从构建后的发行包执行 setup。');
  parseReleaseVersion(own.version);
  const sourceSpec = source ? resolve(source) : `${own.name}@${own.version}`;
  if (source && (!(await stat(sourceSpec)).isFile() || !sourceSpec.endsWith('.tgz'))) throw new Error('--package 需要本地 .tgz 发行文件。');
  const releaseDirectory = join(paths.releases, `${own.version}-${randomUUID().slice(0, 8)}`);
  await mkdir(releaseDirectory, { recursive: true, mode: 0o700 });
  // npm installs the complete release into a durable prefix; the background process never runs from npx cache.
  await command('npm', ['install', '--prefix', releaseDirectory, '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund', sourceSpec]);
  const installedPackage = join(releaseDirectory, 'node_modules', ...own.name.split('/'));
  const installed = JSON.parse(await readFile(join(installedPackage, 'package.json'), 'utf8')) as { name: string; version: string };
  if (installed.name !== own.name || installed.version !== own.version) throw new Error('安装来源与当前入口的精确版本不一致，未激活。');
  let previousPackageDirectory: string | undefined;
  try { previousPackageDirectory = (await readActive(root)).packageDirectory; }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  await installRenderer(installedPackage, previousPackageDirectory);
  const active = { version: own.version, packageDirectory: installedPackage, nodePath: process.execPath, activatedAt: new Date().toISOString() };
  return active;
}
async function command(binary: string, args: string[]) {
  await new Promise<void>((resolve, reject) => { const child = spawn(binary, args, { stdio: ['ignore', 'inherit', 'inherit'] }); child.once('error', reject); child.once('exit', code => code === 0 ? resolve() : reject(new Error(`发行包安装失败（退出码 ${code}）。已保留原数据和未激活目录。`))); });
}
