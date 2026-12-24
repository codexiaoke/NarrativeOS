import { build } from 'esbuild';
import { readFile, writeFile, mkdir, rm, cp, readdir, chmod } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { resolve, join } from 'node:path';
import { packageResourceFilter } from './package-resource-filter.js';
import { parseArgs } from 'node:util';
import { PUBLIC_PACKAGE_NAME, parseReleaseVersion } from '../apps/cli/src/runtime/release-version.js';
const { values } = parseArgs({ options: { release: { type: 'boolean' }, version: { type: 'string' } } });
const manifest = JSON.parse(await readFile('packaging/npm/package.template.json', 'utf8'));
if (manifest.name !== PUBLIC_PACKAGE_NAME) throw new Error('发行模板包名与安装器不一致。');
manifest.version = values.version ?? (values.release ? manifest.version : `0.1.0-dev.${Date.now()}`);
parseReleaseVersion(manifest.version);
if (!values.release) manifest.private = true;
else if (manifest.private) throw new Error('正式发行包不能设置 private。');
const destination = resolve('dist/package');
await rm(destination, { recursive: true, force: true }); await mkdir(destination, { recursive: true });
const aliases: Record<string, string> = {};
for (const parent of ['apps', 'packages']) for (const name of await readdir(parent)) {
  const directory = resolve(parent, name); const pkg = JSON.parse(await readFile(join(directory, 'package.json'), 'utf8'));
  for (const [entry, source] of Object.entries(pkg.exports ?? {})) aliases[pkg.name + entry.slice(1)] = join(directory, String(source));
  if (name !== 'web') for (const [dependency, version] of Object.entries(pkg.dependencies ?? {})) if (!dependency.startsWith('@narrativeos/')) manifest.dependencies[dependency] = version;
}
await build({ entryPoints: { cli: 'apps/cli/src/main.ts', server: 'apps/server/src/main.ts', launcher: 'apps/cli/src/launcher.ts' }, outdir: join(destination, 'dist'), outExtension: { '.js': '.mjs' }, bundle: true, platform: 'node', format: 'esm', target: 'node24', packages: 'external', alias: aliases, banner: { js: '#!/usr/bin/env node' } });
await chmod(join(destination, 'dist/cli.mjs'), 0o755);
const resources = JSON.parse(await readFile('packaging/npm/resources.json', 'utf8')) as { copies: { from: string; to: string }[] };
for (const item of resources.copies) await cp(item.from, join(destination, item.to), { recursive: true,
  filter: source => packageResourceFilter(item.from, source) });
await writeFile(join(destination, 'package.json'), JSON.stringify(manifest, null, 2) + '\n');
const integration = JSON.parse(await readFile('integrations/codex/integration.json', 'utf8')) as { resourceVersion: string; contractVersion: string; skills: string[] };
const readme = (await readFile('packaging/npm/README.template.md', 'utf8'))
  .replaceAll('{{RESOURCE_VERSION}}', integration.resourceVersion).replaceAll('{{CONTRACT_VERSION}}', integration.contractVersion)
  .replaceAll('{{SKILL_COUNT}}', String(integration.skills.length));
await writeFile(join(destination, 'README.md'), readme);
await run('npm', ['install', '--package-lock-only', '--ignore-scripts', '--no-audit', '--no-fund'], destination);
await run('npm', ['shrinkwrap'], destination);
await run('npm', ['pack', '--ignore-scripts', '--pack-destination', '..'], destination);
console.log(`${values.release ? '正式发行候选' : '本地验收版本'} ${manifest.name}@${manifest.version} 已打包。尚未公开发布。`);
async function run(command: string, args: string[], cwd: string) {
  await new Promise<void>((done, reject) => { const child = spawn(command, args, { cwd, stdio: 'inherit' }); child.once('error', reject); child.once('exit', code => code === 0 ? done() : reject(new Error(`Packaging step failed: ${command} (${code})`))); });
}
