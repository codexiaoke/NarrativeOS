import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { installCodexPlugin, mergeCodexCatalog } from './install-codex.js';

const original = JSON.stringify({ name: 'personal', interface: { displayName: 'My plugins' }, plugins: [
  { name: 'other-plugin', source: { source: 'local', path: './other' }, policy: { installation: 'AVAILABLE', authentication: 'ON_INSTALL' }, category: 'Productivity' },
  { name: 'narrativeos', source: { source: 'local', path: './old' }, custom: 'retain' },
] });
async function fixture(t: { after(fn: () => Promise<void>): void }) {
  const home = await mkdtemp(join(tmpdir(), 'narrativeos plugin ')), directory = join(home, 'export');
  t.after(() => rm(home, { recursive: true, force: true }));
  await mkdir(join(directory, '.codex-plugin'), { recursive: true });
  await writeFile(join(directory, '.codex-plugin/plugin.json'), JSON.stringify({ name: 'narrativeos', version: '0.1.0' }));
  await mkdir(join(home, '.agents/plugins'), { recursive: true });
  const catalog = join(home, '.agents/plugins/marketplace.json'); await writeFile(catalog, original);
  return { home, directory, catalog };
}
test('Codex 目录合并保留其他插件及元信息，拒绝多重条目和越界路径', () => {
  const merged = mergeCodexCatalog(original, './.codex/plugins/local/narrativeos/0.1.0');
  assert.deepEqual(merged.plugins[0], JSON.parse(original).plugins[0]);
  assert.equal(merged.plugins[1].custom, 'retain'); assert.equal(merged.interface.displayName, 'My plugins');
  assert.throws(() => mergeCodexCatalog('{', './safe'));
  assert.throws(() => mergeCodexCatalog(original, '../outside'));
  assert.throws(() => mergeCodexCatalog(original, './x/../outside'));
  assert.throws(() => mergeCodexCatalog(JSON.stringify({ name: 'personal', plugins: [{ name: 'narrativeos' }, { name: 'narrativeos' }] }), './safe'));
});
test('插件安装使用独立源目录、备份和准确官方命令，验证实际安装版本', async t => {
  const { home, directory, catalog } = await fixture(t), calls: string[][] = [];
  const installedPath = join(home, 'cache/narrativeos/0.1.0');
  const result = await installCodexPlugin(directory, { homeDirectory: home, codexCli: '/Codex app/codex', run: async (binary, args) => {
    assert.equal(binary, '/Codex app/codex'); calls.push(args);
    if (args.includes('--help')) return 'Commands: add marketplace';
    assert.deepEqual(args, ['plugin', 'add', 'narrativeos@personal', '--json']);
    const state = JSON.parse(await readFile(catalog, 'utf8')), path = state.plugins.find((row: { name: string }) => row.name === 'narrativeos').source.path;
    await mkdir(join(home, 'cache/narrativeos'), { recursive: true }); await cp(join(home, path), installedPath, { recursive: true });
    return JSON.stringify({ pluginId: 'narrativeos@personal', version: '0.1.0', installedPath });
  } });
  assert.equal(result.installed, true); assert.equal(result.installedPath, installedPath);
  assert.equal(await readFile(result.backup!, 'utf8'), original);
  assert.deepEqual(JSON.parse(await readFile(catalog, 'utf8')).plugins[0], JSON.parse(original).plugins[0]);
  assert.equal(calls.length, 2);
});
test('安装失败恢复原目录，回执丢失或错误不能冒称安装通过', async t => {
  const { home, directory, catalog } = await fixture(t);
  await assert.rejects(installCodexPlugin(directory, { homeDirectory: home, codexCli: '/codex', run: async (_binary, args) => args.includes('--help') ? 'add marketplace' : JSON.stringify({ pluginId: 'other@personal', version: '0.1.0' }) }), /回执/);
  assert.equal(await readFile(catalog, 'utf8'), original);
});
test('拒绝覆盖目录符号链接；失败时保留第三方并发修改', async t => {
  const { home, directory, catalog } = await fixture(t);
  await rm(catalog); await symlink(join(home, 'target.json'), catalog);
  await assert.rejects(installCodexPlugin(directory, { homeDirectory: home, codexCli: '/codex', run: async () => 'add marketplace' }), /普通 JSON/);
  await rm(catalog); await writeFile(catalog, original);
  const changed = JSON.stringify({ name: 'personal', plugins: [{ name: 'another-plugin' }] });
  await assert.rejects(installCodexPlugin(directory, { homeDirectory: home, codexCli: '/codex', run: async (_binary, args) => {
    if (args.includes('--help')) return 'add marketplace';
    await writeFile(catalog, changed); throw new Error('network failure');
  } }), /未确认安装成功/);
  assert.equal(await readFile(catalog, 'utf8'), changed);
});
