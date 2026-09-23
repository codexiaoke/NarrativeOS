import { applicationConfigPath, createAccountStore, ensureApplicationConfig, readApplicationConfig } from '@narrativeos/adapters/files';
import { bootstrap } from '@narrativeos/server/bootstrap';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { randomBytes, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
const configPath = applicationConfigPath();
await ensureApplicationConfig(configPath);
const config = await readApplicationConfig(configPath);
const data = new URL('../.narrativeos/dev/', import.meta.url);
await mkdir(data, { recursive: true, mode: 0o700 });
const credentialFile = new URL('connection.json', data);
const accountPath = fileURLToPath(new URL('account.json', data));
try {
  await writeFile(credentialFile, JSON.stringify({ instanceId: randomUUID(), token: randomBytes(32).toString('hex') }), { flag: 'wx', mode: 0o600 });
} catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
const credential = JSON.parse(await readFile(credentialFile, 'utf8')) as { instanceId: string; token: string };
const app = bootstrap({
  config, configPath, accountPath,
  ontologyPath: fileURLToPath(new URL('../ontologies/filmmaking/versions/0.1.0/manifest.json', import.meta.url)),
  webDirectory: fileURLToPath(new URL('../apps/web/dist/', import.meta.url)),
  databasePath: fileURLToPath(new URL('narrativeos.sqlite', data)),
  migrationsDirectory: fileURLToPath(new URL('../packages/adapters/src/sqlite/migrations/', import.meta.url)),
  instanceId: credential.instanceId,
  credentials: [{ token: credential.token, context: { clientId: 'local-dev', permissions: ['read', 'write', 'admin'], allowedProjectRefs: null } }],
});
const address = await app.listen({ host: config.server.host, port: config.server.port });
console.log(`应用配置：${configPath}`);
console.log(`NarrativeOS 开发服务：${address}；凭证仅保存在 ${fileURLToPath(credentialFile)}`);
if (!await createAccountStore(accountPath).configured()) {
  const response = await fetch(`${address}/api/session/bootstrap`, { method: 'POST', headers: { authorization: `Bearer ${credential.token}`, 'content-type': 'application/json' }, body: '{}' });
  if (response.ok) console.log(`首次设置管理员账号：${address}/#setup=${(await response.json() as { code: string }).code}`);
}
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => { void app.close(); });
