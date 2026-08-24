import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';

import { DEEPSEEK_PROVIDER_MIGRATION_SQL } from './infrastructure/deepseek-provider-migration';

describe('DeepSeek Provider migration', () => {
  it('maps existing Story Agent runs to credential-free loopback provenance', () => {
    const database = new Database(':memory:');
    try {
      database.exec(`
        CREATE TABLE agent_runs (
          run_id TEXT PRIMARY KEY NOT NULL,
          project_id TEXT NOT NULL,
          provider_base_url TEXT NOT NULL,
          model_id TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        INSERT INTO agent_runs (
          run_id, project_id, provider_base_url, model_id, created_at
        ) VALUES (
          'run-1', 'project-1', 'http://127.0.0.1:11434/v1', 'local-model',
          '2026-08-24T00:00:00.000Z'
        );
      `);
      database.exec(DEEPSEEK_PROVIDER_MIGRATION_SQL);

      expect(
        database
          .prepare(
            `SELECT provider_kind AS providerKind, credential_ref AS credentialRef,
              data_outbound_approved AS dataOutboundApproved FROM agent_runs`,
          )
          .get(),
      ).toEqual({
        credentialRef: null,
        dataOutboundApproved: 0,
        providerKind: 'loopback_openai',
      });
    } finally {
      database.close();
    }
  });
});
