import { createHash, randomUUID } from 'node:crypto';
import { cp, lstat, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { runtimePaths } from '@narrativeos/adapters/files';
import { readActive } from '../runtime/instance.js';
import { writeContractReferences } from './write-contract-references.js';

export type ClientName = 'codex' | 'workbuddy';
type Integration = {
  schemaVersion: number; client: ClientName; resourceVersion: string; contractVersion: string; skills: string[]; transport: string;
  skillMetadata?: Record<string, { display_name: string; display_name_en?: string; description_en: string }>;
};

export async function exportClient(root: string, client: ClientName, output?: string) {
  const active = await readActive(root);
  const destination = resolve(output ?? join(root, 'clients', client, randomUUID(), 'narrativeos'));
  await buildClientBundle({ resources: join(active.packageDirectory, 'resources'), destination, client, nodePath: active.nodePath, launcher: runtimePaths(root).launcher, releaseVersion: active.version });
  return { client, directory: destination, mcpConfig: join(destination, client === 'codex' ? '.mcp.json' : 'mcp.json'),
    installed: false, message: '已生成本机接入包，尚未安装到客户端；包内不含服务凭证。' };
}

export async function buildClientBundle(input: { resources: string; destination: string; client: ClientName; nodePath: string; launcher: string; releaseVersion: string }) {
  const source = join(input.resources, 'integrations', input.client);
  const integration = JSON.parse(await readFile(join(source, 'integration.json'), 'utf8')) as Integration;
  if (integration.schemaVersion !== 1 || integration.client !== input.client || integration.transport !== 'stdio' || !Array.isArray(integration.skills) ||
    !integration.skills.length || !integration.skills.every(name => /^[a-z][a-z0-9-]{0,63}$/.test(name)) || new Set(integration.skills).size !== integration.skills.length) throw new Error('客户端资源清单无效。');
  await mkdir(dirname(input.destination), { recursive: true, mode: 0o700 });
  // Never overwrite a user's existing export or client configuration.
  await mkdir(input.destination, { mode: 0o700 });
  try {
    const mcp = { mcpServers: { narrativeos: { command: input.nodePath, args: [input.launcher, 'mcp', '--stdio', '--client', input.client, ...(input.client === 'workbuddy' ? ['--profile', 'creation'] : [])] } } };
    if (input.client === 'codex') {
      await mkdir(join(input.destination, '.codex-plugin'));
      const plugin = JSON.parse(await readFile(join(source, 'templates', 'plugin.json'), 'utf8'));
      // Installed plugin caches are versioned. A release must not keep the
      // template version and accidentally reuse an older skill bundle.
      await json(join(input.destination, '.codex-plugin', 'plugin.json'), { ...plugin, version: input.releaseVersion });
      await json(join(input.destination, '.mcp.json'), mcp);
      await cp(join(source, 'README.md'), join(input.destination, 'README.md'));
    } else {
      const connector = JSON.parse(await readFile(join(source, 'templates', 'connector-meta.json'), 'utf8'));
      await json(join(input.destination, 'connector-meta.json'), { ...connector, version: integration.resourceVersion });
      await cp(join(source, 'templates', 'icon.svg'), join(input.destination, 'icon.svg'));
      await json(join(input.destination, 'mcp.json'), mcp);
      await mkdir(join(input.destination, '.codebuddy-plugin'));
      await mkdir(join(input.destination, 'agents'));
      await mkdir(join(input.destination, 'avatars'));
      const expert = JSON.parse(await readFile(join(source, 'templates', 'expert.json'), 'utf8'));
      await json(join(input.destination, '.codebuddy-plugin', 'plugin.json'), { ...expert, version: input.releaseVersion });
      await cp(join(source, 'templates', 'agent.md'), join(input.destination, 'agents', 'narrativeos.md'));
      await cp(join(source, 'templates', 'expert.png'), join(input.destination, 'avatars', 'expert.png'));
      await cp(join(source, 'README.md'), join(input.destination, 'README.md'));
    }
    for (const name of integration.skills) {
      const target = join(input.destination, 'skills', name);
      await copySkill(join(input.resources, 'skills', name), target);
      await materializeSharedReferences(join(input.resources, 'skills', '_shared'), target);
      await writeContractReferences(target);
      if (input.client === 'workbuddy') {
        const path = join(target, 'SKILL.md'); const skill = await readFile(path, 'utf8');
        const description = /^description: (.+)$/m.exec(skill)?.[1]; const metadata = integration.skillMetadata?.[name];
        if (!description || !metadata || !skill.startsWith('---\n') || !skill.includes('\n---\n')) throw new Error('技能元信息不完整。');
        const end = skill.indexOf('\n---\n');
        const added = { ...metadata, description_zh: description, version: integration.resourceVersion, author: 'NarrativeOS' };
        const yaml = Object.entries(added).map(([key, value]) => `${key}: ${JSON.stringify(value)}`).join('\n');
        const body = skill.slice(end + 5).replace(/\[([^\]]+)\]\((references\/[^)]+)\)/g, '$1（@$2）');
        await writeFile(path, `${skill.slice(0, end)}\n${yaml}\n---\n${body}`);
      }
    }
    const files = await hashes(input.destination);
    await json(join(input.destination, 'narrativeos-resources.json'), { schemaVersion: 1, client: input.client, resourceVersion: integration.resourceVersion, contractVersion: integration.contractVersion, releaseVersion: input.releaseVersion, files });
  } catch (error) { await rm(input.destination, { recursive: true, force: true }); throw error; }
}
async function materializeSharedReferences(shared: string, target: string) {
  const entry = join(target, 'SKILL.md');
  const skill = await readFile(entry, 'utf8');
  const referencePattern = /\]\(\.\.\/_shared\/([a-z][a-z0-9-]*\.md)(#[^)]*)?\)/g;
  const files = new Set([...skill.matchAll(referencePattern)].map(match => match[1]!));
  await mkdir(join(target, 'references'), { recursive: true });
  for (const file of files) {
    const source = join(shared, file);
    if (!(await lstat(source)).isFile()) throw new Error('共享技能资料必须是普通文件，不允许符号链接。');
    // Each skill remains portable when installed or enabled on its own.
    // A collision is a packaging error, never silently overwrite a local reference.
    const content = await readFile(source, 'utf8');
    await writeFile(join(target, 'references', file), content, { flag: 'wx' });
    // Shared guides may reference other shared guides. The Set is also the
    // visited set, so cycles are copied once and each standalone skill is complete.
    for (const match of content.matchAll(/\]\(([a-z][a-z0-9-]*\.md)(?:#[^)]*)?\)/g)) files.add(match[1]!);
  }
  await writeFile(entry, skill.replace(referencePattern, (_match, file: string, anchor: string | undefined) => `](references/${file}${anchor ?? ''})`));
}
async function copySkill(source: string, destination: string) {
  await mkdir(destination, { recursive: true });
  for (const file of await readdir(source, { withFileTypes: true })) {
    if (file.isSymbolicLink() || (!file.isFile() && !file.isDirectory())) throw new Error('技能资源不允许符号链接或特殊文件。');
    if (file.isDirectory()) await copySkill(join(source, file.name), join(destination, file.name));
    else await cp(join(source, file.name), join(destination, file.name));
  }
}
async function hashes(root: string, path = ''): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  for (const file of (await readdir(join(root, path), { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    const name = path ? `${path}/${file.name}` : file.name;
    if (file.isDirectory()) Object.assign(result, await hashes(root, name));
    else result[name] = createHash('sha256').update(await readFile(join(root, name))).digest('hex');
  }
  return result;
}
async function json(path: string, data: unknown) { await writeFile(path, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 }); }
