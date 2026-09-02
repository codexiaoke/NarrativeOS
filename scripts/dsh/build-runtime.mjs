import { spawn } from 'node:child_process';
import { access, chmod, copyFile, mkdir, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

const projectRoot = path.resolve(import.meta.dirname, '../..');
const sourceRoot = await resolveSourceRoot(projectRoot);
const sourcePnpm = await resolveSourcePnpm(sourceRoot);
const sourceOutput = path.join(sourceRoot, 'dist-exe');
const platform = process.platform === 'darwin' ? 'macos' : process.platform;

if (!['macos', 'linux'].includes(platform) || !['arm64', 'x64'].includes(process.arch)) {
  throw new Error(`Unsupported DSH runtime target: ${process.platform}-${process.arch}`);
}

const target = `node24-${platform}-${process.arch}`;
const artifactPrefix = `deepseek-harness-sdk-runtime-${platform}-${process.arch}`;
const destination = path.join(
  projectRoot,
  'resources',
  'dsh',
  'bin',
  `${process.platform}-${process.arch}`,
);

await run('corepack', [sourcePnpm, 'install', '--frozen-lockfile'], sourceRoot);
await run(
  process.execPath,
  [path.join(projectRoot, 'scripts', 'dsh', 'generate-model-catalog.mjs')],
  projectRoot,
);
await run(
  'corepack',
  [sourcePnpm, 'exec', 'tsx', 'scripts/build-exe-for-python-sdk.ts', `--targets=${target}`],
  sourceRoot,
);

const artifacts = (await readdir(sourceOutput)).filter(
  (name) => name === artifactPrefix || name.startsWith(`${artifactPrefix}-`),
);
if (artifacts.length === 0) throw new Error(`DSH build produced no artifacts for ${target}`);

await mkdir(destination, { recursive: true });
for (const name of artifacts) {
  const output = path.join(destination, path.basename(name));
  await copyFile(path.join(sourceOutput, name), output);
  await chmod(output, 0o755);
  console.log(`DSH runtime copied: ${output}`);
}

async function resolveSourceRoot(root) {
  const explicit = process.env.NARRATIVEOS_DSH_SOURCE_ROOT;
  const candidates = [
    ...(explicit === undefined ? [] : [path.resolve(explicit)]),
    path.join(root, 'third_party', 'deepseek-harness'),
    path.join(path.dirname(root), 'opc-desktop', 'third_party', 'deepseek-harness'),
  ];

  for (const candidate of candidates) {
    try {
      await access(path.join(candidate, 'pnpm-lock.yaml'));
      return candidate;
    } catch {
      // Try the next supported local source location.
    }
  }

  throw new Error(
    'DeepSeek Harness source is missing. Set NARRATIVEOS_DSH_SOURCE_ROOT or place it in third_party/deepseek-harness.',
  );
}

async function resolveSourcePnpm(root) {
  const manifest = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  if (
    typeof manifest.packageManager !== 'string' ||
    !/^pnpm@\d+\.\d+\.\d+$/u.test(manifest.packageManager)
  ) {
    throw new Error('DeepSeek Harness packageManager must pin an exact pnpm version.');
  }
  return manifest.packageManager;
}

function run(command, args, cwd) {
  console.log(`Running: ${command} ${args.join(' ')}`);
  return new Promise((resolvePromise, reject) => {
    const environment = { ...process.env, CI: 'true' };
    delete environment.npm_execpath;
    delete environment.npm_node_execpath;
    delete environment.npm_config_user_agent;
    const child = spawn(command, args, {
      cwd,
      env: environment,
      stdio: 'inherit',
    });
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      if (code === 0) resolvePromise();
      else {
        reject(
          new Error(
            `${command} failed: ${code === null ? `signal ${String(signal)}` : `exit ${code}`}`,
          ),
        );
      }
    });
  });
}
