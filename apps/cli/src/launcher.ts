import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
const root = fileURLToPath(new URL('../../', import.meta.url));
let active: { nodePath: string; packageDirectory: string };
try {
  let pending;
  try { pending = JSON.parse(await readFile(join(root, 'run', 'upgrade.json'), 'utf8')); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  if (pending) {
    if (process.argv[2] !== 'upgrade' || !process.argv.includes('--recover')) throw new Error('应用更新尚未完成，请执行此入口的 upgrade --recover。');
    active = pending.candidate;
  } else active = JSON.parse(await readFile(join(root, 'program', 'active.json'), 'utf8'));
} catch (error) { console.error(error instanceof Error && !('code' in error) ? error.message : '未找到可用安装，请使用发行包运行 setup；如曾中断更新，运行 upgrade --recover。'); process.exit(1); }
const child = spawn(active.nodePath, [join(active.packageDirectory, 'dist', 'cli.mjs'), ...process.argv.slice(2), '--root', root], { stdio: 'inherit' });
child.once('error', () => { console.error('启动入口失效，请运行安装包的 doctor 检查 Node 和程序目录。'); process.exitCode = 1; });
child.once('exit', code => { process.exitCode = code ?? 1; });
