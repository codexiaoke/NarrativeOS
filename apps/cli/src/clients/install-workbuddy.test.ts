import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile, symlink, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { buildClientBundle } from './export-client.js';
import { installWorkBuddyClient, mergeWorkBuddyConfig } from './install-workbuddy.js';
import { GuidanceReadInputSchema } from '@narrativeos/contracts/guidance';

const original = JSON.stringify({ setting: 'preserve', mcpServers: { other: { command: '/other', args: ['stay'] }, narrativeos: { command: '/old', args: [], timeout: 40000 } } });
async function fixture(t: { after(fn: () => Promise<void>): void }) {
  const home = await mkdtemp(join(tmpdir(), 'narrativeos workbuddy ')), directory = join(home, 'export');
  t.after(() => rm(home, { recursive: true, force: true }));
  const input = { resources: resolve('.'), destination: directory, client: 'workbuddy' as const, nodePath: '/Node 24/$(literal)/node', launcher: '/用户/NarrativeOS "x"/launcher.mjs', releaseVersion: '0.1.1-beta.9+entry.test' };
  await buildClientBundle(input);
  const root = join(home, '.workbuddy'); await mkdir(join(root, 'skills', 'storycraft'), { recursive: true }); await mkdir(join(root, 'skills', 'other'));
  await writeFile(join(root, 'mcp.json'), original);
  await writeFile(join(root, 'skills/storycraft/SKILL.md'), '---\nname: storycraft\nauthor: "NarrativeOS"\n---\nold custom notes');
  await writeFile(join(root, 'skills/other/SKILL.md'), 'unrelated user skill');
  return { home, directory, root, input };
}

test('WorkBuddy 导出只有一个可发现入口，专家预加载它并声明同一 MCP，专业方法不再平铺安装', async t => {
  const f = await fixture(t);
  assert.deepEqual(await readdir(join(f.directory, 'skills')), ['narrativeos']);
  const mcp = JSON.parse(await readFile(join(f.directory, 'mcp.json'), 'utf8'));
  assert.deepEqual(mcp.mcpServers.narrativeos, { command: f.input.nodePath, args: [f.input.launcher, 'mcp', '--stdio', '--client', 'workbuddy', '--profile', 'creation'] });
  const plugin = JSON.parse(await readFile(join(f.directory, '.codebuddy-plugin/plugin.json'), 'utf8'));
  assert.deepEqual(plugin.skills, ['./skills/narrativeos']); assert.deepEqual(plugin.dependencies, { mcpServers: './mcp.json' });
  assert.equal(plugin.version, f.input.releaseVersion);
  assert.ok((await readFile(join(f.directory, 'agents/narrativeos.md'), 'utf8')).includes('  - narrativeos'));
  assert.deepEqual(JSON.parse(await readFile(join(f.directory, 'skills/narrativeos/references/contracts/tools/narrativeos_guide.json'), 'utf8')), JSON.parse(JSON.stringify(GuidanceReadInputSchema)));
  const manifest = JSON.parse(await readFile(join(f.directory, 'narrativeos-resources.json'), 'utf8'));
  for (const [file, digest] of Object.entries(manifest.files)) assert.equal(createHash('sha256').update(await readFile(join(f.directory, file))).digest('hex'), digest);
  assert.ok(!(await readFile(join(f.directory, 'mcp.json'), 'utf8')).includes('env'));
});

test('安装入口与 MCP 时备份旧技能，保留其他技能和连接器，不把文件复制冒称专家已注册', async t => {
  const f = await fixture(t), result = await installWorkBuddyClient(f.directory, { homeDirectory: f.home });
  assert.equal(result.resourcesInstalled, true); assert.equal(result.expertRegistered, false); assert.equal(result.installed, false);
  assert.deepEqual(result.archivedSkills, ['storycraft']);
  assert.equal(await readFile(join(result.backup, 'mcp.json'), 'utf8'), original);
  assert.match(await readFile(join(result.backup, 'storycraft/SKILL.md'), 'utf8'), /old custom notes/);
  const current = JSON.parse(await readFile(join(f.root, 'mcp.json'), 'utf8'));
  assert.deepEqual(current.mcpServers.other, JSON.parse(original).mcpServers.other); assert.equal(current.setting, 'preserve');
  assert.equal(current.mcpServers.narrativeos.timeout, 40000);
  assert.deepEqual(current.mcpServers.narrativeos.args, [f.input.launcher, 'mcp', '--stdio', '--client', 'workbuddy', '--profile', 'creation']);
  assert.equal(await readFile(join(f.root, 'skills/other/SKILL.md'), 'utf8'), 'unrelated user skill');
  assert.equal(await readFile(join(f.root, 'skills/narrativeos/SKILL.md'), 'utf8'), await readFile(join(f.directory, 'skills/narrativeos/SKILL.md'), 'utf8'));
  const again = await installWorkBuddyClient(f.directory, { homeDirectory: f.home });
  assert.deepEqual(again.archivedSkills, ['narrativeos']); assert.notEqual(result.backup, again.backup);
  assert.ok(await readFile(join(again.backup, 'narrativeos/SKILL.md')));
});

test('破损、越界或链接的接入包在修改 WorkBuddy 前拒绝', async t => {
  const f = await fixture(t), entry = join(f.directory, 'skills/narrativeos/SKILL.md'), good = await readFile(entry);
  await writeFile(entry, 'modified'); await assert.rejects(installWorkBuddyClient(f.directory, { homeDirectory: f.home }), /校验失败/);
  assert.equal(await readFile(join(f.root, 'mcp.json'), 'utf8'), original);
  await rm(entry); await symlink(join(f.root, 'mcp.json'), entry);
  await assert.rejects(installWorkBuddyClient(f.directory, { homeDirectory: f.home }), /符号链接/);
  await rm(entry); await writeFile(entry, good);
  const manifestPath = join(f.directory, 'narrativeos-resources.json'), manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  manifest.files['../outside'] = 'fake'; await writeFile(manifestPath, JSON.stringify(manifest));
  await assert.rejects(installWorkBuddyClient(f.directory, { homeDirectory: f.home }), /越界/);
  assert.equal(await readFile(join(f.root, 'mcp.json'), 'utf8'), original);
});

test('冲突的个人入口、无效配置及目录符号链接不覆盖用户文件', async t => {
  const f = await fixture(t);
  await mkdir(join(f.root, 'skills/narrativeos')); await writeFile(join(f.root, 'skills/narrativeos/SKILL.md'), 'my unrelated entry');
  await assert.rejects(installWorkBuddyClient(f.directory, { homeDirectory: f.home }), /非 NarrativeOS/);
  assert.equal(await readFile(join(f.root, 'skills/narrativeos/SKILL.md'), 'utf8'), 'my unrelated entry');
  assert.match(await readFile(join(f.root, 'skills/storycraft/SKILL.md'), 'utf8'), /old custom notes/);
  assert.equal(await readFile(join(f.root, 'mcp.json'), 'utf8'), original);
  assert.throws(() => mergeWorkBuddyConfig('{', { command: '/node', args: [] }));
  assert.throws(() => mergeWorkBuddyConfig('{"mcpServers":[]}', { command: '/node', args: [] }), /无效/);
  await rm(join(f.root, 'mcp.json')); await symlink(join(f.home, 'outside'), join(f.root, 'mcp.json'));
  await assert.rejects(installWorkBuddyClient(f.directory, { homeDirectory: f.home }), /普通文件/);
});
