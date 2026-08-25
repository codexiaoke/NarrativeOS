import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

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
  it('creates a local default and persists an idempotent DeepSeek selection across restart', async () => {
    const directory = await createTemporaryDirectory();
    const databasePath = path.join(directory, 'workspace.sqlite');
    const first = await SqliteWorkspaceRepository.open(databasePath, {
      createdAt: '2026-08-25T03:00:00.000Z',
      workspaceId: '00000000-0000-4000-8000-000000000001',
    });
    expect(await first.getTextModelSettings()).toEqual({
      baseUrl: 'http://127.0.0.1:11434/v1',
      modelId: 'qwen2.5:14b',
      providerId: 'loopback_openai',
      revision: 1,
      updatedAt: '2026-08-25T03:00:00.000Z',
    });

    const command = {
      expectedRevision: 1,
      idempotencyKey: '00000000-0000-4000-8000-000000000002',
      selection: { modelId: 'deepseek-chat', providerId: 'deepseek' as const },
      updatedAt: '2026-08-25T03:01:00.000Z',
    };
    const changed = await first.setTextModelSettings(command);
    expect(changed).toEqual({
      ...command.selection,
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
});

async function createTemporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(path.join(tmpdir(), 'narrativeos-text-model-settings-'));
  temporaryDirectories.push(directory);
  return directory;
}
