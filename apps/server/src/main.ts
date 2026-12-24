import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { serveInstalled } from './bootstrap.js';
const { values } = parseArgs({ options: { root: { type: 'string' } } });
if (!values.root) throw new Error('缺少实例目录。');
try { await serveInstalled(values.root, fileURLToPath(new URL('..', import.meta.url))); }
catch (error) { console.error(error && typeof error === 'object' && 'code' in error ? `服务启动失败：${String(error.code)}` : '服务启动失败，请检查配置、数据库和端口。'); process.exitCode = 1; }
