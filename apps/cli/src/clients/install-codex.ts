import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { cp, mkdir, readFile, lstat, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { atomicFile, acquireRuntimeLock } from '@narrativeos/adapters/files';
import { parseReleaseVersion } from '../runtime/release-version.js';

type Run = (binary: string, args: string[]) => Promise<string>;
const name = 'narrativeos';
async function execute(binary: string, args: string[]): Promise<string> {
  return new Promise((done, reject) => {
    const child = spawn(binary, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    const timeout = setTimeout(() => { child.kill('SIGTERM'); reject(new Error('Codex 插件命令超时，未确认安装成功。')); }, 60_000);
    child.stdout.on('data', data => { stdout += String(data); }); child.stderr.on('data', data => { stderr += String(data); });
    child.once('error', error => { clearTimeout(timeout); reject(error); });
    child.once('exit', code => { clearTimeout(timeout); code === 0 ? done(stdout) : reject(new Error(stderr.slice(0, 2000) || 'Codex 插件命令失败。')); });
  });
}
async function readCatalog(path: string): Promise<string | undefined> {
  try {
    const stat = await lstat(path);
    if (!stat.isFile() || stat.size > 1_000_000) throw new Error('个人插件目录不是有效的普通 JSON 文件，未覆盖。');
    return await readFile(path, 'utf8');
  } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined; throw error; }
}
export function mergeCodexCatalog(original: string | undefined, pluginPath: string) {
  const catalog = original === undefined ? { name: 'personal', interface: { displayName: 'Personal' }, plugins: [] } : JSON.parse(original);
  if (!catalog || !/^[a-z][a-z0-9-]*$/.test(catalog.name) || !Array.isArray(catalog.plugins)) throw new Error('个人插件目录格式无效，未覆盖。');
  if (!pluginPath.startsWith('./') || pluginPath.split('/').includes('..')) throw new Error('插件源路径必须位于个人 marketplace 根目录内。');
  const matching = catalog.plugins.filter((row: { name?: unknown } | null) => row?.name === name);
  if (matching.length > 1) throw new Error('个人目录有多个 NarrativeOS 条目，请先明确保留哪个。');
  const entry = { ...(matching[0] ?? {}), name, source: { source: 'local', path: pluginPath },
    policy: { installation: 'AVAILABLE', authentication: 'ON_INSTALL' }, category: 'Productivity' };
  return { ...catalog, plugins: [...catalog.plugins.filter((row: { name?: unknown } | null) => row?.name !== name), entry] };
}
export async function installCodexPlugin(directory: string, options: { codexCli?: string; homeDirectory?: string; run?: Run } = {}) {
  const home = resolve(options.homeDirectory ?? homedir()), run = options.run ?? execute;
  const candidates = options.codexCli ? [options.codexCli] : ['codex', '/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex', '/Applications/Codex.app/Contents/Resources/codex'];
  let binary: string | undefined;
  for (const candidate of candidates) {
    try { const help = await run(candidate, ['plugin', '--help']); if (/\badd\b/.test(help) && /\bmarketplace\b/.test(help)) { binary = candidate; break; } } catch { /* Try the next existing CLI. */ }
  }
  if (!binary) throw new Error(`接入包已生成：${directory}。未找到支持插件的 Codex CLI；可用 --codex-cli 指定应用内 CLI，或手动导入此目录。`);
  const plugin = JSON.parse(await readFile(join(directory, '.codex-plugin/plugin.json'), 'utf8'));
  if (plugin.name !== name || typeof plugin.version !== 'string') throw new Error('NarrativeOS 插件元信息无效。');
  parseReleaseVersion(plugin.version);
  const catalogPath = join(home, '.agents/plugins/marketplace.json');
  const unlock = await acquireRuntimeLock(join(dirname(catalogPath), 'narrativeos-install'));
  try {
    const original = await readCatalog(catalogPath);
    const source = join(home, '.codex/plugins/local/narrativeos', `${plugin.version}-${randomUUID()}`);
    const catalog = mergeCodexCatalog(original, './' + relative(home, source).split('\\').join('/'));
    await mkdir(dirname(source), { recursive: true, mode: 0o700 });
    await cp(directory, source, { recursive: true, errorOnExist: true, force: false });
    const backup = original === undefined ? undefined : join(dirname(catalogPath), 'backups', `marketplace-${randomUUID()}.json`);
    if (backup) { await mkdir(dirname(backup), { recursive: true, mode: 0o700 }); await writeFile(backup, original!, { mode: 0o600, flag: 'wx' }); }
    if (await readCatalog(catalogPath) !== original) throw new Error('个人插件目录刚被其他程序更新，请重试，未覆盖。');
    const written = JSON.stringify(catalog, null, 2) + '\n';
    await atomicFile(catalogPath, written);
    try {
      const receipt = JSON.parse(await run(binary, ['plugin', 'add', `${name}@${catalog.name}`, '--json']));
      if (receipt.pluginId !== `${name}@${catalog.name}` || receipt.version !== plugin.version || typeof receipt.installedPath !== 'string')
        throw new Error('Codex 返回的插件安装回执与本次版本不符。');
      const installed = JSON.parse(await readFile(join(receipt.installedPath, '.codex-plugin/plugin.json'), 'utf8'));
      if (installed.name !== name || installed.version !== plugin.version) throw new Error('Codex 安装目录未包含本次插件版本。');
      return { installed: true, pluginId: receipt.pluginId as string, version: plugin.version as string, installedPath: receipt.installedPath as string, source, marketplace: catalogPath,
        ...(backup ? { backup } : {}), message: '已通过 Codex 官方 CLI 安装插件；可在插件页确认启用，并在新对话中使用。' };
    } catch (error) {
      // Preserve concurrent edits. Back up the former catalog for manual recovery.
      if (original !== undefined && await readCatalog(catalogPath) === written) await atomicFile(catalogPath, original);
      throw new Error(`接入包保留在 ${directory}。Codex 未确认安装成功：${error instanceof Error ? error.message : '安装失败'}${backup ? `；原目录备份：${backup}` : ''}`);
    }
  } finally { await unlock(); }
}
