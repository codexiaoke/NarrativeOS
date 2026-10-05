// Runs archive commands from an already-installed release in disposable roots.
// Does not back up, restore, or modify the source installation's formal data.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm, readFile, copyFile, mkdir, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { initializeRuntime, atomicJson, readPrivateJson } from '@narrativeos/adapters/files';
import { ActiveReleaseSchema, IdentitySchema } from '@narrativeos/contracts/runtime';
import { ProjectCreateOutputSchema } from '@narrativeos/contracts/projects';
import { ChangesCommitOutputSchema, ContentReadOutputSchema } from '@narrativeos/contracts/changes';
import { Value } from '@narrativeos/contracts/common';

const sourceRoot = process.argv[2];
if (!sourceRoot) throw new Error('请提供已安装的实例目录；仅使用其发行程序，所有数据操作均在临时实例。');
const active = await readPrivateJson(join(resolve(sourceRoot), 'program', 'active.json'), ActiveReleaseSchema);
const scratch = await realpath(await mkdtemp(join(tmpdir(), 'narrativeos-archive-cli-')));
const roots: string[] = [], checks: string[] = [];
async function command(root: string, args: string[], shouldFail = false) {
  return new Promise<string>((done, reject) => {
    const child = spawn(active.nodePath, [join(root,'program','bin','launcher.mjs'), ...args], { cwd: scratch, stdio: ['ignore','pipe','pipe'] });
    let stdout = '', stderr = '';
    child.stdout.on('data', part => { stdout += part; }); child.stderr.on('data', part => { stderr += part; });
    child.once('error', reject); child.once('exit', code => shouldFail ? code !== 0 ? done(stderr + stdout) : reject(new Error('应拒绝的命令成功了。')) : code === 0 ? done(stdout) : reject(new Error(`${args[0]} 失败 (${code})\n${stderr}`)));
  });
}
async function fixture(name: string) {
  const root = join(scratch, name); roots.push(root); await initializeRuntime(root);
  const server = createServer(); await new Promise<void>(done => server.listen(0,'127.0.0.1',done));
  const address = server.address(); assert.ok(address && typeof address !== 'string');
  const port = address.port; await new Promise<void>((done,reject) => server.close(error => error ? reject(error) : done()));
  const configPath = join(root,'config','config.json'), config = JSON.parse(await readFile(configPath,'utf8'));
  config.server.port = port; await atomicJson(configPath, config);
  await mkdir(join(root,'program','bin'), { recursive: true });
  await copyFile(join(active.packageDirectory,'dist','launcher.mjs'), join(root,'program','bin','launcher.mjs'));
  await atomicJson(join(root,'program','active.json'), active);
  await command(root,['start']);
  const identity = await readPrivateJson(join(root,'config','instance.json'), IdentitySchema);
  return { root, request: async (path: string, body: unknown) => {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, { method: 'POST', headers: { authorization: `Bearer ${identity.clientTokens.codex}`, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000) });
    assert.equal(response.status,200); return response.json() as Promise<Record<string, unknown>>;
  } };
}
try {
  const a = await fixture('source'), b = await fixture('target');
  const created = await a.request('/api/projects/create',{ name: '发行命令迁移验收', idempotencyKey: 'created' });
  assert.ok(Value.Check(ProjectCreateOutputSchema, created));
  const saved = await a.request('/api/changes/commit',{ scopeRef: created.scope.scopeRef, expectedRevision: created.scope.revision, idempotencyKey: 'draft', summary: '隔离正文历史', operations: [{ action: 'entity_create', localRef: 'new:scene', payload: { entityType: 'Scene', data: { title: '门开了', blocks: [{ blockRef: 'new:action', kind: 'action', text: '小满推开门，众人把饭碗藏到身后。' }] } } }] });
  assert.ok(Value.Check(ChangesCommitOutputSchema, saved));
  const content = await a.request('/api/context/read',{ scopeRef: created.scope.scopeRef }); assert.ok(Value.Check(ContentReadOutputSchema, content));
  const credentials = await readFile(join(a.root,'config','instance.json'));
  const backup = join(scratch,'backup'); await command(a.root,['backup','--output',backup]);
  const manifest = JSON.parse(await command(a.root,['archive-inspect','--input',backup])); assert.equal(manifest.kind,'instance'); assert.equal(manifest.projects.length,1);
  assert.deepEqual(await a.request('/api/context/read',{ scopeRef: created.scope.scopeRef }), content);
  checks.push('running packaged CLI backup and inspect preserve data and resume service');
  await a.request('/api/projects/create',{ name: '只在恢复前存在的测试作品', idempotencyKey: 'later' });
  const restored = JSON.parse(await command(a.root,['restore','--input',backup])); assert.ok(restored.recovery.startsWith(join(a.root,'recovery')));
  assert.deepEqual(await readFile(join(a.root,'config','instance.json')), credentials);
  assert.equal((await a.request('/api/projects/list',{})).projects instanceof Array,true);
  const projects = await a.request('/api/projects/list',{}); assert.equal((projects.projects as unknown[]).length,1);
  assert.deepEqual(await a.request('/api/context/read',{ scopeRef: created.scope.scopeRef }), content);
  checks.push('packaged restore resumes original address/login, retains historical revision and creates recovery copy');
  const project = join(scratch,'project'); await command(a.root,['project-export','--project',created.project.projectRef,'--output',project]);
  const imported = JSON.parse(await command(b.root,['project-import','--input',project])); assert.equal(imported.projectRef,created.project.projectRef);
  assert.deepEqual(await b.request('/api/context/read',{ scopeRef: created.scope.scopeRef }), content);
  const history = await b.request('/api/context/read',{ scopeRef: created.scope.scopeRef, revision: created.scope.revision }); assert.ok(Value.Check(ContentReadOutputSchema, history)); assert.equal(history.entities.length,0);
  assert.match(await command(b.root,['project-import','--input',project],true),/已有同一作品/);
  checks.push('packaged project export/import preserve stable references and full history; repeat import rejects overwrite');
  console.log(JSON.stringify({ version: active.version, checks, isolated: true, sourceDataModified: false },null,2));
} finally {
  for (const root of roots) await command(root,['stop']).catch(error => console.error(error.message));
  await rm(scratch,{ recursive: true, force: true });
}
