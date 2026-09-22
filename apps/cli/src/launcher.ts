import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
const root = fileURLToPath(new URL('../../', import.meta.url));
const active = JSON.parse(await readFile(join(root, 'program', 'active.json'), 'utf8')) as { nodePath: string; packageDirectory: string };
const child = spawn(active.nodePath, [join(active.packageDirectory, 'dist', 'cli.mjs'), ...process.argv.slice(2), '--root', root], { stdio: 'inherit' });
child.once('error', () => { console.error('启动入口失效，请运行安装包的 doctor 检查 Node 和程序目录。'); process.exitCode = 1; });
child.once('exit', code => { process.exitCode = code ?? 1; });
