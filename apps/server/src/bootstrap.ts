import { createConfigurationStore } from '@narrativeos/adapters/files';
import { createJevProvider } from '@narrativeos/adapters/jev';
import type { ApplicationConfig } from '@narrativeos/contracts/configuration';
import { createApplication } from '@narrativeos/core/application';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { system } from '@narrativeos/adapters/system';
import { createServer, type ClientCredential } from './http/create-server.js';
export function bootstrap(options: { databasePath: string; migrationsDirectory: string; credentials: readonly ClientCredential[]; instanceId: string; config?: ApplicationConfig; configPath?: string; webDirectory?: string }) {
  const persistence = createSqlitePersistence(options);
  const configuration = options.configPath ? createConfigurationStore(options.configPath) : undefined;
  const application = createApplication({ persistence, system, ...(configuration ? { configuration, getDecisionProvider: async () => createJevProvider((await configuration.read()).config.jev) } : {}), ...(options.config ? { decisionProvider: createJevProvider(options.config.jev) } : {}) });
  const server = createServer({ ...options, application });
  server.addHook('onClose', async () => { persistence.close(); });
  return server;
}
