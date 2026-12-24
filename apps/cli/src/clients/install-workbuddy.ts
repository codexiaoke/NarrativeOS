import { createHash, randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { mkdir, readFile, writeFile, lstat, rename, rm } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { atomicFile, acquireRuntimeLock } from '@narrativeos/adapters/files';

const legacySkills = ['co-creation', 'storycraft', 'creative-research', 'revision-review', 'visual-assets', 'shot-planning', 'video-prompting', 'video-plan-review', 'fantasy-drama', 'revenge-drama', 'family-drama', 'period-power-drama', 'serial-creation', 'romance-drama', 'suspense-drama', 'comedy-drama', 'novel-adaptation', 'plot-development', 'literary-drama', 'art-direction', 'voice-performance', 'video-review', 'scene-direction', 'cinematography', 'film-editing', 'script-review', 'sound-design'];
async function optionalText(path: string): Promise<string | undefined> {
  try { const stat = await lstat(path); if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 2 * 1024 * 1024) throw new Error('WorkBuddy 配置不是有效的普通文件，未覆盖。'); return await readFile(path, 'utf8'); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined; throw error; }
}
export function mergeWorkBuddyConfig(original: string | undefined, server: { command: string; args: string[] }) {
  const config = original === undefined ? { mcpServers: {} } : JSON.parse(original);
  if (!config || typeof config !== 'object' || Array.isArray(config) || !config.mcpServers || typeof config.mcpServers !== 'object' || Array.isArray(config.mcpServers)) throw new Error('WorkBuddy MCP 配置格式无效，未覆盖。');
  const existing = config.mcpServers.narrativeos;
  if (existing !== undefined && (!existing || typeof existing !== 'object' || Array.isArray(existing))) throw new Error('NarrativeOS MCP 配置无效，未覆盖。');
  return { ...config, mcpServers: { ...config.mcpServers, narrativeos: { ...existing, ...server } } };
}

// Documented local Skill/MCP files only. Expert registration remains a separate
// host action and is deliberately never reported as installed by this function.
export async function installWorkBuddyClient(directory: string, options: { homeDirectory?: string } = {}) {
  const bundle = resolve(directory), home = resolve(options.homeDirectory ?? homedir()), target = join(home, '.workbuddy');
  const manifest = JSON.parse(await readFile(join(bundle, 'narrativeos-resources.json'), 'utf8'));
  if (manifest.client !== 'workbuddy' || !manifest.files || typeof manifest.files !== 'object') throw new Error('不是有效的 WorkBuddy 接入包。');
  const verified = new Map<string, Buffer>();
  for (const [file, hash] of Object.entries(manifest.files)) {
    const path = resolve(bundle, file), local = relative(bundle, path);
    if (!local || local.startsWith('..') || resolve(path) === bundle) throw new Error('接入包文件越界。');
    let part = bundle;
    for (const segment of local.split(sep)) { part = join(part, segment); if ((await lstat(part)).isSymbolicLink()) throw new Error('接入包不允许符号链接。'); }
    if (!(await lstat(path)).isFile()) throw new Error('接入包包含非普通文件。');
    const bytes = await readFile(path);
    if (createHash('sha256').update(bytes).digest('hex') !== hash) throw new Error('接入包文件校验失败，未修改 WorkBuddy。');
    verified.set(file, bytes);
  }
  for (const required of ['skills/narrativeos/SKILL.md', 'mcp.json', '.codebuddy-plugin/plugin.json', 'agents/narrativeos.md']) if (!manifest.files[required]) throw new Error('接入包缺少统一入口或专家声明。');
  const generated = JSON.parse(verified.get('mcp.json')!.toString('utf8')).mcpServers?.narrativeos;
  if (typeof generated?.command !== 'string' || !Array.isArray(generated.args) || !generated.args.every((x: unknown) => typeof x === 'string')) throw new Error('接入包 MCP 启动参数无效。');
  await mkdir(target, { recursive: true, mode: 0o700 });
  if ((await lstat(target)).isSymbolicLink()) throw new Error('WorkBuddy 配置目录不允许符号链接。');
  const unlock = await acquireRuntimeLock(join(target, 'narrativeos-install'));
  const configPath = join(target, 'mcp.json'), skills = join(target, 'skills');
  const backup = join(target, 'narrativeos-backups', randomUUID());
  const moved: string[] = []; let staged: string | undefined, installed = false, written: string | undefined, original: string | undefined;
  try {
    original = await optionalText(configPath);
    const merged = mergeWorkBuddyConfig(original, generated);
    await mkdir(backup, { recursive: true, mode: 0o700 });
    if (original !== undefined) await atomicFile(join(backup, 'mcp.json'), original);
    await mkdir(skills, { recursive: true }); if ((await lstat(skills)).isSymbolicLink()) throw new Error('WorkBuddy 技能目录不允许符号链接。');
    const owned: string[] = [];
    for (const name of ['narrativeos', ...legacySkills]) {
      const path = join(skills, name);
      try {
        const stat = await lstat(path); if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('同名技能不是普通目录，未覆盖。');
        const content = await optionalText(join(path, 'SKILL.md'));
        const ours = !!content && /^author:\s*["']?NarrativeOS["']?\s*$/m.test(content);
        if (name === 'narrativeos' && !ours) throw new Error('已有非 NarrativeOS 的同名入口技能，未覆盖。');
        if (ours) owned.push(name);
      } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    }
    staged = join(skills, `.narrativeos-${randomUUID()}`);
    await mkdir(staged, { mode: 0o700 });
    for (const [file, bytes] of verified) if (file.startsWith('skills/narrativeos/')) {
      const to = join(staged, file.slice('skills/narrativeos/'.length));
      await mkdir(dirname(to), { recursive: true }); await writeFile(to, bytes, { flag: 'wx', mode: 0o600 });
    }
    for (const name of owned) { await rename(join(skills, name), join(backup, name)); moved.push(name); }
    await rename(staged, join(skills, 'narrativeos')); staged = undefined; installed = true;
    if (await optionalText(configPath) !== original) throw new Error('WorkBuddy 配置被其他程序更新，未覆盖。');
    written = JSON.stringify(merged, null, 2) + '\n'; await atomicFile(configPath, written);
    return { installed: false, resourcesInstalled: true, expertRegistered: false, version: manifest.releaseVersion as string,
      installedSkill: join(skills, 'narrativeos'), configPath, backup, archivedSkills: moved,
      expertDirectory: bundle, message: '已安装统一入口技能与固定常用 MCP 配置，并保留原配置及旧技能备份。专家包已生成，仍须通过 WorkBuddy 的专家创建/注册入口确认；文件安装不代表宿主已刷新或对话已验收。' };
  } catch (error) {
    if (written && await optionalText(configPath) === written) {
      if (original === undefined) await rm(configPath); else await atomicFile(configPath, original);
    }
    if (installed) await rm(join(skills, 'narrativeos'), { recursive: true, force: true });
    if (staged) await rm(staged, { recursive: true, force: true });
    for (const name of moved.reverse()) await rename(join(backup, name), join(skills, name));
    throw error;
  } finally { await unlock(); }
}
