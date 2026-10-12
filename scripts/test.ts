import { readdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { availableParallelism } from 'node:os';
async function collect(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => { if (error.code === 'ENOENT') return []; throw error; });
  const results = await Promise.all(entries.filter(entry => !['node_modules', 'dist', 'acceptance'].includes(entry.name)).map(entry => entry.isDirectory() ? collect(join(directory, entry.name)) : /\.test\.ts$/.test(entry.name) ? [join(directory, entry.name)] : []));
  return results.flat();
}
const paths = (await Promise.all(['apps', 'packages', 'tests'].map(collect))).flat();
const testFiles = paths.filter(path => !path.includes('node_modules/') && !path.includes('/acceptance/')).sort();
if (!testFiles.length) throw new Error('No tests found.');
// Each file may fork additional runtime fixtures and compile the complete MCP schemas.
// Bound file concurrency so cold starts retain their original timeout under the full suite.
const child = spawn(process.execPath, ['--import', 'tsx', '--test', `--test-concurrency=${Math.min(4, availableParallelism())}`, ...testFiles], { stdio: 'inherit' });
child.once('exit', code => { process.exitCode = code ?? 1; });
