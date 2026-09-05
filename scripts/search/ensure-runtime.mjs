import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { access, copyFile, cp, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../..');
const target = `${process.platform}-${process.arch}`;
if (process.env.npm_config_arch && process.env.npm_config_arch !== process.arch) {
  throw new Error(
    'Build bundled search on a host matching the package architecture; cross-architecture packaging is not supported.',
  );
}
const lockPath = path.join(import.meta.dirname, 'runtime-lock.json');
const requirementsPath = path.join(import.meta.dirname, 'requirements.lock');
const lock = JSON.parse(await readFile(lockPath, 'utf8'));
if (!lock.python[target])
  throw new Error(
    `Bundled search runtime is not supported on ${target}. Build on a supported macOS/Linux host.`,
  );
const digest = createHash('sha256')
  .update(await readFile(lockPath))
  .update(await readFile(requirementsPath))
  .digest('hex');
const destination = path.join(root, 'resources/search/runtime', target);
try {
  const installed = JSON.parse(await readFile(path.join(destination, 'manifest.json'), 'utf8'));
  await access(path.join(destination, 'python/bin/python3'));
  if (installed.digest === digest) {
    await syncSources(destination);
    process.exit(0);
  }
} catch {
  /* Build a complete replacement; never install into a running runtime. */
}
const staging = `${destination}.building`;
await rm(staging, { recursive: true, force: true });
await mkdir(staging, { recursive: true });
const cache = path.join(root, '.cache/searxng');
await mkdir(cache, { recursive: true });
async function download(artifact, name) {
  const file = path.join(cache, name);
  const valid = async () => {
    try {
      return (
        createHash('sha256')
          .update(await readFile(file))
          .digest('hex') === artifact.sha256
      );
    } catch {
      return false;
    }
  };
  if (!(await valid())) {
    await run('curl', [
      '--fail',
      '--location',
      '--retry',
      '2',
      '--max-time',
      '600',
      ...(process.env.NARRATIVEOS_BUILD_PROXY
        ? ['--proxy', process.env.NARRATIVEOS_BUILD_PROXY]
        : []),
      artifact.url,
      '--output',
      `${file}.download`,
    ]);
    await rename(`${file}.download`, file);
  }
  if (!(await valid())) throw new Error(`SHA-256 verification failed: ${name}`);
  return file;
}
try {
  const pythonArchive = await download(lock.python[target], `${target}-python.tar.gz`);
  const sourceArchive = await download(lock.searxng, 'searxng.tar.gz');
  await run('tar', ['-xzf', pythonArchive, '-C', staging]);
  const python = path.join(staging, 'python/bin/python3');
  await run(python, [
    '-I',
    '-m',
    'pip',
    'install',
    '--disable-pip-version-check',
    '--only-binary=:all:',
    '--require-hashes',
    ...(process.env.NARRATIVEOS_BUILD_PROXY
      ? ['--proxy', process.env.NARRATIVEOS_BUILD_PROXY]
      : []),
    '--find-links',
    path.join(cache, 'pinned-wheels'),
    '-r',
    requirementsPath,
  ]);
  const sourceRoot = path.join(staging, 'source');
  await mkdir(sourceRoot);
  await run('tar', ['-xzf', sourceArchive, '-C', sourceRoot]);
  const source = path.join(sourceRoot, `searxng-${lock.searxng.revision}`);
  const site = path.join(staging, 'python/lib/python3.13/site-packages');
  await cp(path.join(source, 'searx'), path.join(site, 'searx'), { recursive: true });
  const version = `2026.9.5+${lock.searxng.revision.slice(0, 9)}`;
  await writeFile(
    path.join(site, 'searx/version_frozen.py'),
    `# SPDX-License-Identifier: AGPL-3.0-or-later\nVERSION_STRING = ${JSON.stringify(version)}\nVERSION_TAG = ${JSON.stringify(version)}\nDOCKER_TAG = ${JSON.stringify(version)}\nGIT_URL = 'https://github.com/searxng/searxng'\nGIT_BRANCH = ${JSON.stringify(lock.searxng.revision)}\n`,
  );
  await run(python, [
    '-I',
    '-m',
    'babel.messages.frontend',
    'compile',
    '-d',
    path.join(site, 'searx/translations'),
  ]);
  // Carry the full upstream source AND the exact integration/build sources next to the binary.
  await copyFile(sourceArchive, path.join(sourceRoot, 'searxng-source.tar.gz'));
  await cp(path.join(root, 'scripts/search'), path.join(sourceRoot, 'build'), { recursive: true });
  await copyFile(path.join(source, 'LICENSE'), path.join(staging, 'SEARXNG-LICENSE'));
  await rm(source, { recursive: true });
  await writeFile(
    path.join(staging, 'manifest.json'),
    JSON.stringify(
      {
        digest,
        target,
        searxngRevision: lock.searxng.revision,
        python: '3.13.15',
        builtAt: new Date().toISOString(),
      },
      null,
      2,
    ),
  );
  await rm(destination, { recursive: true, force: true });
  await rename(staging, destination);
  await syncSources(destination);
  console.log(`Bundled search runtime ready: ${target}`);
} catch (error) {
  await rm(staging, { recursive: true, force: true });
  throw error;
}
function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: 'inherit', cwd: root });
    child.once('error', reject);
    child.once('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`${path.basename(command)} exited with ${code}`)),
    );
  });
}

async function syncSources(runtimeRoot) {
  const sources = path.join(runtimeRoot, 'source');
  await cp(path.join(root, 'scripts/search'), path.join(sources, 'build'), { recursive: true });
  await mkdir(path.join(sources, 'integration'), { recursive: true });
  for (const file of ['launcher.py', 'web_fetch.py', 'test_web_fetch.py', 'README.md']) {
    await copyFile(
      path.join(root, 'resources/search', file),
      path.join(sources, 'integration', file),
    );
  }
  await copyFile(path.join(runtimeRoot, 'SEARXNG-LICENSE'), path.join(sources, 'LICENSE'));
  await copyFile(path.join(root, 'resources/search/README.md'), path.join(sources, 'README.md'));
}
