import { installWorkBuddyClient } from './clients/install-workbuddy.js';
import { exportClient } from './clients/export-client.js';
import { installCodexPlugin } from './clients/install-codex.js';
import { runStdioBridge } from './mcp/stdio-bridge.js';
import { parseArgs } from 'node:util';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { defaultProductRoot, runtimePaths } from '@narrativeos/adapters/files';
import { setup } from './commands/setup.js';
import { upgrade } from './commands/upgrade.js';
import { createArchive, inspectArchive, restoreArchive, importProjectArchive, recoverArchiveRestore } from './commands/archive.js';
import { startInstance, stopInstance, runningState, readActive } from './runtime/instance.js';
import { ensureLoginAgent, loginAgentStatus, unloadLoginAgent } from './runtime/login-agent.js';
async function webUrl(root: string): Promise<string> {
  const state = await startInstance(root);
  return state.address + '/';
}
async function openWeb(root: string, printOnly: boolean): Promise<void> {
  const url = await webUrl(root);
  if (printOnly) { console.log(url); return; }
  await new Promise<void>((resolve, reject) => {
    const child = spawn('open', [url], { stdio: 'ignore' });
    child.once('error', reject); child.once('exit', code => code === 0 ? resolve() : reject(new Error('浏览器未能打开，请使用 open --print-url。')));
  });
}
if (Number(process.versions.node.split('.')[0]) !== 24) { console.error('NarrativeOS 当前需要 Node.js 24。'); process.exit(1); }
try {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { root: { type: 'string' }, package: { type: 'string' }, 'print-url': { type: 'boolean' }, stdio: { type: 'boolean' }, client: { type: 'string' }, profile: { type: 'string' }, output: { type: 'string' }, input: { type: 'string' }, project: { type: 'string' }, recover: { type: 'boolean' }, install: { type: 'boolean' }, 'codex-cli': { type: 'string' } } });
  const root = resolve(values.root ?? defaultProductRoot());
  const command = positionals[0] ?? 'help';
  switch (command) {
    case 'setup': {
      console.log(JSON.stringify(await setup(root, values.package), null, 2));
      if (process.stdout.isTTY) await openWeb(root, false);
      break;
    }
    case 'upgrade': console.log(JSON.stringify(await upgrade(root, values.package, values.recover), null, 2)); break;
    case 'backup': case 'project-export': {
      if (!values.output || (command === 'project-export' && !values.project)) throw new Error('请指定 --output 新目录；作品导出还需要 --project。');
      console.log(JSON.stringify(await createArchive(root, resolve(values.output), command === 'project-export' ? values.project : undefined), null, 2)); break;
    }
    case 'archive-inspect': case 'restore': case 'project-import': {
      if (command === 'restore' && values.recover) { console.log(JSON.stringify(await recoverArchiveRestore(root), null, 2)); break; }
      if (!values.input) throw new Error('请指定 --input 备份或作品包目录。');
      console.log(JSON.stringify(command === 'archive-inspect' ? (await inspectArchive(resolve(values.input))).manifest : command === 'restore' ? await restoreArchive(root, resolve(values.input)) : await importProjectArchive(root, resolve(values.input)), null, 2)); break;
    }
    case 'start': {
      const state = await startInstance(root);
      await ensureLoginAgent(root);
      console.log(JSON.stringify(state, null, 2)); break;
    }
    case 'stop': {
      await unloadLoginAgent(root);
      console.log(JSON.stringify(await stopInstance(root), null, 2)); break;
    }
    case 'status': console.log(JSON.stringify({ running: (await runningState(root)) ?? null, autoStart: await loginAgentStatus(root), root }, null, 2)); break;
    case 'doctor': {
      const active = await readActive(root); const state = await runningState(root);
      console.log(JSON.stringify({ node: process.version, currentNode: process.execPath, installedNode: active.nodePath, version: active.version, service: state ? 'running' : 'not_running', config: runtimePaths(root).config, root }, null, 2)); break;
    }
    case 'connect': {
      if (!['codex', 'workbuddy'].includes(values.client ?? '')) throw new Error('使用 connect --client codex 或 workbuddy。');
      if (values['codex-cli'] && values.client !== 'codex') throw new Error('--codex-cli 仅适用于 Codex 自定义插件。');
      const bundle = await exportClient(root, values.client as 'codex' | 'workbuddy', values.output);
      const installation = values.install ? (values.client === 'workbuddy' ? await installWorkBuddyClient(bundle.directory) : await installCodexPlugin(bundle.directory, values['codex-cli'] ? { codexCli: values['codex-cli'] } : {})) : undefined;
      console.log(JSON.stringify({ ...bundle, ...(installation ?? {}) }, null, 2)); break;
    }
    case 'mcp': {
      if (!values.stdio || !['codex', 'workbuddy'].includes(values.client ?? '')) throw new Error('使用 mcp --stdio --client codex 或 workbuddy。');
      if (values.profile && !['creation', 'full'].includes(values.profile)) throw new Error('--profile 使用 creation 或 full。');
      await runStdioBridge(root, values.client as 'codex' | 'workbuddy', values.profile as 'creation' | 'full' | undefined); break;
    }
    case 'open': await openWeb(root, !!values['print-url']); break;
    default: console.log('NarrativeOS：setup | upgrade [--recover] | start | stop | status | doctor | open | backup --output <新目录> | archive-inspect --input <目录> | restore --input <目录> [--recover] | project-export --project <作品> --output <新目录> | project-import --input <目录> | connect --client codex|workbuddy [--install] [--codex-cli <路径>] | mcp --stdio --client codex|workbuddy [--profile creation|full]\n可用 --root 指定独立实例目录；本地安装使用 setup --package <tgz>，从新版发行包执行 upgrade --package <tgz>。'); if (command !== 'help') process.exitCode = 1;
  }
} catch (error) { console.error(error instanceof Error ? error.message : '操作失败，请运行 doctor。'); process.exitCode = 1; }
