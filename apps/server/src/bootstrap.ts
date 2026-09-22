import { createJevProvider } from '@narrativeos/adapters/jev';
import type { ApplicationConfig } from '@narrativeos/contracts/settings';
import { createApplication } from '@narrativeos/core/application';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { system } from '@narrativeos/adapters/system';
import { createServer, type ClientCredential } from './http/create-server.js';
export function bootstrap(options: { databasePath: string; migrationsDirectory: string; credentials: readonly ClientCredential[]; instanceId: string; config?: ApplicationConfig }) {
  const persistence = createSqlitePersistence(options);
  const application = createApplication({ persistence, system, ...(options.config ? { decisionProvider: createJevProvider(options.config.jev) } : {}) });
  const server = createServer({ ...options, application });
  server.addHook('onClose', async () => { persistence.close(); });
  return server;
}
