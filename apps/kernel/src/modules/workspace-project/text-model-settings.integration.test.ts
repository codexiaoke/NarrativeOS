import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';

import { SqliteWorkspaceRepository } from './infrastructure/sqlite-workspace-repository';

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { force: true, recursive: true })),
  );
});

describe('Workspace text model settings', () => {
  it('creates a local default and persists idempotent multi-Provider settings across restart', async () => {
    const directory = await createTemporaryDirectory();
    const databasePath = path.join(directory, 'workspace.sqlite');
    const first = await SqliteWorkspaceRepository.open(databasePath, {
      createdAt: '2026-08-25T03:00:00.000Z',
      workspaceId: '00000000-0000-4000-8000-000000000001',
    });
    const defaults = await first.getTextModelSettings();
    expect(defaults).toMatchObject({
      profiles: [
        {
          baseUrl: 'http://127.0.0.1:11434/v1',
          id: 'loopback-openai',
          models: [{ id: 'qwen2.5:14b' }],
          protocol: 'openai-completions',
        },
      ],
      revision: 1,
      selection: {
        modelId: 'qwen2.5:14b',
        providerId: 'loopback-openai',
        reasoningEffort: 'off',
      },
      updatedAt: '2026-08-25T03:00:00.000Z',
    });

    const command = {
      configuration: {
        profiles: [
          ...defaults.profiles,
          {
            authentication: {
              credentialRef: 'nos.credential.ai-provider.openrouter-personal',
              kind: 'api-key' as const,
            },
            baseUrl: 'https://openrouter.ai/api/v1',
            catalogProviderId: 'openrouter',
            displayName: 'OpenRouter',
            id: 'openrouter-personal',
            maxImageBytes: 20_971_520,
            models: [
              {
                contextWindow: 128_000,
                description: 'OpenRouter model',
                id: 'anthropic/claude-sonnet-4.5',
                input: ['text' as const, 'image' as const],
                maxOutputTokens: 16_384,
                name: 'Claude Sonnet 4.5',
                reasoningEfforts: ['off' as const, 'low' as const, 'high' as const],
              },
            ],
            protocol: 'dsh-catalog' as const,
            requestTimeoutMs: 120_000,
            source: 'dsh-catalog' as const,
          },
        ],
        selection: {
          modelId: 'anthropic/claude-sonnet-4.5',
          providerId: 'openrouter-personal',
          reasoningEffort: 'high' as const,
        },
      },
      expectedRevision: 1,
      idempotencyKey: '00000000-0000-4000-8000-000000000002',
      updatedAt: '2026-08-25T03:01:00.000Z',
    };
    const changed = await first.setTextModelSettings(command);
    expect(changed).toMatchObject({
      ...command.configuration,
      revision: 2,
      updatedAt: command.updatedAt,
    });
    await expect(first.setTextModelSettings(command)).resolves.toEqual(changed);
    await expect(
      first.setTextModelSettings({
        ...command,
        idempotencyKey: '00000000-0000-4000-8000-000000000003',
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    await first.close();

    const reopened = await SqliteWorkspaceRepository.open(databasePath, {
      createdAt: '2026-08-25T04:00:00.000Z',
      workspaceId: '00000000-0000-4000-8000-000000000099',
    });
    await expect(reopened.getTextModelSettings()).resolves.toEqual(changed);
    await reopened.close();
  });

  it('migrates the legacy DeepSeek selection into a Profile without losing its revision', async () => {
    const directory = await createTemporaryDirectory();
    const databasePath = path.join(directory, 'workspace.sqlite');
    const initial = await SqliteWorkspaceRepository.open(databasePath, {
      createdAt: '2026-08-25T03:00:00.000Z',
      workspaceId: '00000000-0000-4000-8000-000000000020',
    });
    await initial.close();

    const database = new Database(databasePath);
    try {
      database.exec(`
        DROP TABLE workspace_ai_model_setting_commands;
        DROP TABLE workspace_ai_model_settings;
        DELETE FROM schema_migrations
          WHERE migration_id = '0006_workspace_ai_model_profiles';
        INSERT INTO workspace_text_model_settings (
          workspace_id, provider_id, model_id, base_url, revision, updated_at
        )
        SELECT workspace_id, 'deepseek', 'deepseek-v4-flash', NULL, 7,
          '2026-08-25T03:30:00.000Z'
        FROM workspaces;
      `);
    } finally {
      database.close();
    }

    const migrated = await SqliteWorkspaceRepository.open(databasePath, {
      createdAt: '2026-08-25T04:00:00.000Z',
      workspaceId: '00000000-0000-4000-8000-000000000021',
    });
    await expect(migrated.getTextModelSettings()).resolves.toMatchObject({
      profiles: [
        {
          id: 'deepseek',
          models: expect.arrayContaining([expect.objectContaining({ id: 'deepseek-v4-flash' })]),
        },
      ],
      revision: 7,
      selection: {
        modelId: 'deepseek-v4-flash',
        providerId: 'deepseek',
        reasoningEffort: 'off',
      },
    });
    await migrated.close();
  });

  it('backs up a workspace v4 database before adding global text model settings', async () => {
    const directory = await createTemporaryDirectory();
    const databasePath = path.join(directory, 'workspace.sqlite');
    const initial = await SqliteWorkspaceRepository.open(databasePath, {
      createdAt: '2026-08-25T03:00:00.000Z',
      workspaceId: '00000000-0000-4000-8000-000000000010',
    });
    await initial.close();

    const database = new Database(databasePath);
    try {
      database.exec(`
        DELETE FROM library_cinematic_concept_versions WHERE vocabulary_release_id='nos.library.cinematic-vocabulary:v2';
        DELETE FROM library_cinematic_concepts WHERE created_in_vocabulary_release_id='nos.library.cinematic-vocabulary:v2';
        DELETE FROM library_cinematic_vocabulary_releases WHERE vocabulary_release_id='nos.library.cinematic-vocabulary:v2';
        ALTER TABLE project_creation_intents DROP COLUMN creative_brief_json;
        DROP TABLE media_generation_connections;
        DROP TABLE creative_asset_versions;
        DROP TABLE creative_assets;
        DROP TABLE prompt_template_versions;
        DROP TABLE prompt_templates;
        DROP TABLE workspace_ai_model_setting_commands;
        DROP TABLE workspace_ai_model_settings;
        DROP TABLE workspace_text_model_setting_commands;
        DROP TABLE workspace_text_model_settings;
        DELETE FROM schema_migrations
          WHERE migration_id IN (
            '0005_workspace_text_model_settings',
            '0006_workspace_ai_model_profiles',
            '0007_workspace_prompt_assets',
            '0008_workspace_media_generation',
            '0009_workspace_media_generation_connection_proxy',
            '0010_workspace_project_creative_brief',
            '0011_workspace_cinematic_vocabulary_v2'
          );
      `);
    } finally {
      database.close();
    }

    const migrated = await SqliteWorkspaceRepository.open(databasePath, {
      createdAt: '2026-08-25T04:00:00.000Z',
      workspaceId: '00000000-0000-4000-8000-000000000011',
    });
    await migrated.close();
    const manifest = JSON.parse(
      await readFile(
        path.join(
          directory,
          'backups/migrations/workspace/before-0005_workspace_text_model_settings/backup-manifest.json',
        ),
        'utf8',
      ),
    ) as {
      readonly beforeMigrationId: string;
      readonly sourceDatabaseMigrations: readonly string[];
    };
    expect(manifest.beforeMigrationId).toBe('0005_workspace_text_model_settings');
    expect(manifest.sourceDatabaseMigrations.at(-1)).toBe(
      '0004_workspace_directing_knowledge_library',
    );
  });
});

async function createTemporaryDirectory(): Promise<string> {
  const directory = await realpath(
    await mkdtemp(path.join(tmpdir(), 'narrativeos-text-model-settings-')),
  );
  temporaryDirectories.push(directory);
  return directory;
}
