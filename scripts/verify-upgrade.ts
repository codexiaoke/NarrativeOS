import { packageArchiveName, parseReleaseVersion } from '../apps/cli/src/runtime/release-version.js';
// Real local tgz installation/update. Fault packages and checkpoint state are isolated test fixtures.
import { mkdtemp, mkdir, readFile, writeFile, rm, cp, readdir, copyFile, chmod } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { defaultApplicationConfig } from '@narrativeos/contracts/configuration';
import { ActiveReleaseSchema, IdentitySchema, type UpgradeJournal } from '@narrativeos/contracts/runtime';
import { readPrivateJson, runtimePaths, atomicJson, removePrivateFile, initializeRuntime } from '@narrativeos/adapters/files';
import { backupDatabase } from '@narrativeos/adapters/sqlite';
const priorArchive = process.argv[2] ? resolve(process.argv[2]) : undefined;
if (!priorArchive) throw new Error('请提供此前已验证的旧版 tgz 路径。');
const reuseIndex = process.argv.indexOf('--reuse-installed-root');
const reuseRoot = reuseIndex >= 0 ? process.argv[reuseIndex + 1] : undefined;
if (reuseIndex >= 0 && !reuseRoot) throw new Error('--reuse-installed-root requires an old installed instance root');
const publicRegistry = process.argv.includes('--public-registry');
const manifest = JSON.parse(await readFile('dist/package/package.json', 'utf8')) as { name: string; version: string };
const archive = resolve(`dist/${packageArchiveName(manifest.name, manifest.version)}`);
const scratch = await mkdtemp(join(tmpdir(), 'narrativeos-upgrade-'));
const root = join(scratch, 'instance'); const paths = runtimePaths(root);
const env = { ...process.env, npm_config_registry: 'https://registry.npmjs.org/', ...(publicRegistry ? { npm_config_userconfig: join(scratch, 'anonymous.npmrc') } : {}), npm_config_cache: join(scratch, 'npm-cache'), npm_config_ignore_scripts: 'true', CC: '/usr/bin/false', CXX: '/usr/bin/false' };
const checks: string[] = [];
async function command(binary: string, args: string[], cwd = scratch, expectFailure = false) {
  return new Promise<string>((done, reject) => {
    const child = spawn(binary, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] }); let output = ''; let error = '';
    child.stdout.on('data', part => { output += String(part); }); child.stderr.on('data', part => { error += String(part); });
    child.once('error', reject); child.once('exit', code => (code === 0) !== expectFailure ? done(output + (expectFailure ? error : '')) : reject(new Error(`更新验收命令异常 (${code})\n${output}\n${error}`)));
  });
}
const fromArchive = (file: string, action: string, extra: string[] = [], fail = false) => command('npm', ['exec', '--yes', '--package', file, '--', 'narrativeos', action, '--package', file, '--root', root, ...extra], scratch, fail);
const cli = (args: string[]) => command(process.execPath, [paths.launcher, ...args]);
async function availablePort() {
  const server = createServer(); await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  const address = server.address(); assert.ok(address && typeof address !== 'string');
  await new Promise<void>((done, reject) => server.close(error => error ? reject(error) : done())); return address.port;
}
try {
  if (publicRegistry) await writeFile(join(scratch, 'anonymous.npmrc'), '', { mode: 0o600 });
  await mkdir(join(root, 'config'), { recursive: true, mode: 0o700 });
  const config = defaultApplicationConfig(); config.server.port = await availablePort();
  await writeFile(paths.config, JSON.stringify(config), { mode: 0o600 });
  if (reuseRoot) {
    const source = await readPrivateJson(runtimePaths(reuseRoot).active, ActiveReleaseSchema);
    const prior = JSON.parse(await command('tar', ['-xOzf', priorArchive, 'package/package.json'])) as { name: string; version: string };
    const installed = JSON.parse(await readFile(join(source.packageDirectory, 'package.json'), 'utf8')) as { name: string; version: string };
    assert.equal(source.version, prior.version);
    assert.equal(installed.name, prior.name); assert.equal(installed.version, prior.version);
    for (const file of ['dist/cli.mjs', 'dist/server.mjs', 'dist/launcher.mjs']) {
      const shipped = await command('tar', ['-xOzf', priorArchive, `package/${file}`]);
      assert.equal(await readFile(join(source.packageDirectory, file), 'utf8'), shipped, `Old installed ${file} matches the original distributed archive`);
    }
    const destination = join(paths.releases, 'isolated-old-release');
    await cp(dirname(dirname(dirname(source.packageDirectory))), destination, { recursive: true });
    await initializeRuntime(root);
    const packageDirectory = join(destination, 'node_modules', ...prior.name.split('/'));
    await atomicJson(paths.active, { ...source, packageDirectory, nodePath: process.execPath });
    await mkdir(dirname(paths.launcher), { recursive: true });
    await copyFile(join(packageDirectory, 'dist/launcher.mjs'), paths.launcher); await chmod(paths.launcher, 0o700);
    checks.push('isolated old installed-release fixture matches original tgz entrypoints; fresh old FFmpeg download is not tested');
  }
  console.log(`准备旧版，再使用${publicRegistry ? '公开 npm 包' : '新 tgz'}走显式更新入口。`);
  if (reuseRoot) await cli(['setup']);
  else await fromArchive(priorArchive, 'setup');
  const previous = await readPrivateJson(paths.active, ActiveReleaseSchema);
  const originalConfig = await readFile(paths.config); const originalIdentity = await readFile(paths.identity);
  const identity = await readPrivateJson(paths.identity, IdentitySchema);
  const origin = `http://127.0.0.1:${config.server.port}`;
  const request = async (path: string, body: unknown, expectedStatus = 200) => {
    const response = await fetch(origin + path, { method: 'POST', headers: { authorization: `Bearer ${identity.clientTokens.codex}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    assert.equal(response.status, expectedStatus); return response.json();
  };
  const project = await request('/api/projects/create', { name: '更新保留的作品', idempotencyKey: 'one' });
  await request('/api/changes/commit', { scopeRef: project.scope.scopeRef, expectedRevision: project.scope.revision, idempotencyKey: 'draft', summary: '保留场次和未知项', operations: [
    { action: 'entity_create', localRef: 'new:scene', payload: { entityType: 'Scene', data: { title: '柜台前', body: '女儿把修好的鞋放到柜台上。父亲没有说话。' } } },
    { action: 'entity_create', localRef: 'new:question', payload: { entityType: 'OpenQuestion', data: { question: '父亲为何不肯开口？', status: 'open' } } },
  ] });
  const content = await request('/api/context/read', { scopeRef: project.scope.scopeRef });
  if (publicRegistry) {
    await rm(join(scratch, 'npm-cache'), { recursive: true, force: true });
    await command('npm', ['exec', '--yes', '--package', `${manifest.name}@${manifest.version}`, '--', 'narrativeos', 'upgrade', '--root', root]);
  } else await fromArchive(archive, 'upgrade');
  const active = await readPrivateJson(paths.active, ActiveReleaseSchema); assert.equal(active.version, manifest.version);
  assert.deepEqual(await readFile(paths.config), originalConfig); assert.deepEqual(await readFile(paths.identity), originalIdentity);
  assert.deepEqual(await request('/api/context/read', { scopeRef: project.scope.scopeRef }), content);
  assert.deepEqual(await request('/api/projects/create', { name: '更新保留的作品', idempotencyKey: 'one' }), { ...project, replayed: true });
  checks.push(`old release upgraded through ${publicRegistry ? 'anonymous public registry with empty npm cache and npmrc' : 'new tgz'}; config, credentials, scene, unknowns, revisions and idempotency retained`);
  assert.equal((await readdir(paths.backups)).length, 1);
  await cli(['stop']); await rm(join(scratch, 'npm-cache'), { recursive: true, force: true }); await cli(['start']);
  assert.equal(JSON.parse(await cli(['status'])).running.version, manifest.version);
  checks.push('new stable launcher restarts installed release after npm cache removal');

  // A real failed release writes a schema marker before exiting, forcing database restoration.
  const badDirectory = join(scratch, 'fault-package'); await cp(resolve('dist/package'), badDirectory, { recursive: true });
  const [major, minor, patch] = parseReleaseVersion(manifest.version).core;
  const badVersion = `${major}.${minor}.${patch! + 1}`;
  for (const file of ['package.json', 'npm-shrinkwrap.json']) {
    const data = JSON.parse(await readFile(join(badDirectory, file), 'utf8')); data.version = badVersion;
    if (data.packages?.['']) data.packages[''].version = badVersion;
    await writeFile(join(badDirectory, file), JSON.stringify(data, null, 2));
  }
  await writeFile(join(badDirectory, 'dist/server.mjs'), `import Database from 'better-sqlite3'; import { join } from 'node:path';\nconst root = process.argv[process.argv.indexOf('--root') + 1]; const db = new Database(join(root, 'data/narrativeos.sqlite')); db.exec('CREATE TABLE failed_upgrade_probe (value TEXT)'); db.close(); process.exitCode = 1;\n`);
  await command('npm', ['pack', '--ignore-scripts', '--pack-destination', scratch], badDirectory);
  const badArchive = join(scratch, packageArchiveName(manifest.name, badVersion));
  const failure = await fromArchive(badArchive, 'upgrade', [], true); assert.match(failure, /已恢复原版本/);
  assert.equal((await readPrivateJson(paths.active, ActiveReleaseSchema)).version, active.version);
  assert.deepEqual(await request('/api/context/read', { scopeRef: project.scope.scopeRef }), content);
  const Database = createRequire(join(active.packageDirectory, 'package.json'))('better-sqlite3');
  const db = new Database(paths.database, { readonly: true });
  assert.equal(db.prepare("SELECT count(*) FROM sqlite_master WHERE name = 'failed_upgrade_probe'").pluck().get(), 0); db.close();
  checks.push('failed candidate changed SQLite before exit; automatic rollback restored schema and content, then restarted prior version');

  // Recreate an interrupted pre-activation checkpoint; this is fault injection, not an OS crash test.
  await cli(['stop']);
  const backupId = randomUUID(); const backup = join(paths.backups, backupId); await mkdir(backup, { recursive: true, mode: 0o700 });
  const hash = await backupDatabase(paths.database, join(backup, 'narrativeos.sqlite'));
  const pending: UpgradeJournal = { schemaVersion: 1, phase: 'backed_up', previous: active, candidate: active, backupId, databaseHash: hash, createdAt: new Date().toISOString() };
  await atomicJson(paths.upgrade, pending); await removePrivateFile(paths.active);
  const changed = new Database(paths.database); changed.exec('CREATE TABLE interrupted_upgrade_probe (value TEXT)'); changed.close();
  await cli(['upgrade', '--recover']);
  assert.deepEqual(await request('/api/context/read', { scopeRef: project.scope.scopeRef }), content);
  const recovered = new Database(paths.database, { readonly: true });
  assert.equal(recovered.prepare("SELECT count(*) FROM sqlite_master WHERE name = 'interrupted_upgrade_probe'").pluck().get(), 0); recovered.close();
  checks.push('injected pre-activation checkpoint recovers from durable backup through stable launcher');

  // Active pointer is the commit point: recovery must preserve writes after that point.
  const later = await request('/api/projects/create', { name: '更新后新增，禁止回退丢失', idempotencyKey: 'after-upgrade' });
  await atomicJson(paths.upgrade, { ...pending, previous, candidate: active });
  const blocked = await request('/api/projects/create', { name: '维护中不该创建', idempotencyKey: 'blocked' }, 503); assert.equal(blocked.error.code, 'MAINTENANCE');
  await cli(['upgrade', '--recover']);
  assert.equal((await request('/api/projects/open', { projectRef: later.project.projectRef })).project.name, '更新后新增，禁止回退丢失');
  checks.push('injected post-activation checkpoint blocks writes then recovers forward without restoring old data');
  assert.deepEqual(await readFile(paths.config), originalConfig); assert.deepEqual(await readFile(paths.identity), originalIdentity);
  const evidence = { checkedAt: new Date().toISOString(), previousVersion: previous.version, version: manifest.version, platform: process.platform, architecture: process.arch, node: process.version, checks, actualClientAppsTested: false, operatingSystemCrashTested: false, publicRegistryTested: publicRegistry };
  await mkdir('.narrativeos/evidence', { recursive: true }); await writeFile('.narrativeos/evidence/upgrade.json', JSON.stringify(evidence, null, 2) + '\n');
  console.log(JSON.stringify(evidence, null, 2));
} finally {
  try { await cli(['stop']); await rm(scratch, { recursive: true, force: true }); }
  catch { console.error(`测试实例未确认停止，保留诊断目录：${scratch}`); }
}
