import { bootstrap } from '@narrativeos/server/bootstrap';
import { resolve } from 'node:path';

const app = bootstrap({
  databasePath: process.argv[2]!,
  migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations'),
  ontologyPath: resolve('ontologies/filmmaking/versions/0.1.0/manifest.json'),
  instanceId: 'response-loss-test',
  credentials: [
    { token: 'test-writer', context: { clientId: 'codex-protocol-test', permissions: ['read', 'write'], allowedProjectRefs: null } },
    { token: 'test-reader', context: { clientId: 'workbuddy-protocol-test', permissions: ['read'], allowedProjectRefs: null } },
  ],
});
// Only this isolated test server has a barrier after commit and before the socket response.
app.addHook('onSend', async (request, reply, payload) => {
  if (request.url === '/api/changes/commit' && request.headers['x-test-hold-response'] === '1') {
    process.send!({ event: 'committed', statusCode: reply.statusCode, result: JSON.parse(String(payload)) });
    await new Promise(() => {});
  }
  return payload;
});
const address = await app.listen({ host: '127.0.0.1', port: 0 });
process.send!({ event: 'ready', address });
process.on('message', message => {
  if (message === 'stop') void app.close().then(() => process.disconnect());
});
