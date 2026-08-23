import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  createProjectCreateRequest,
  createProjectListRequest,
  createProjectOpenRequest,
  createSystemHealthRequest,
  type DeliveryClassificationSelection,
} from '@narrativeos/contracts';
import { afterEach, describe, expect, it } from 'vitest';

import { createKernelService } from './kernel-service';

const cleanupPaths: string[] = [];
const logger = {
  error: () => undefined,
  info: () => undefined,
  warn: () => undefined,
};
const deliveryClassification: DeliveryClassificationSelection = {
  aspectRatio: '9:16',
  contentFormTermId: 'nos.delivery.form.dynamic_comic',
  language: 'zh-CN',
  primaryPlatform: 'douyin',
  privacy: 'local-only',
  quality: 'standard',
  rights: 'original',
  structure: {
    kind: 'series',
    targetEpisodeCount: 24,
    targetEpisodeDurationSeconds: 90,
  },
};

afterEach(async () => {
  for (const cleanupPath of cleanupPaths.splice(0)) {
    await rm(cleanupPath, { force: true, recursive: true });
  }
});

describe('KernelService', () => {
  it('routes health and project commands through the typed protocol', async () => {
    const service = await createService();
    const health = await service.handle(createSystemHealthRequest(randomUUID()));
    expect(health).toMatchObject({ ok: true, operation: 'system.getHealth' });

    const createResponse = await service.handle(
      createProjectCreateRequest(randomUUID(), {
        creationSource: 'blank',
        deliveryClassification,
        idempotencyKey: randomUUID(),
        name: '长夜项目',
      }),
    );
    expect(createResponse).toMatchObject({ ok: true, operation: 'project.create' });
    const projectId =
      createResponse?.ok === true && createResponse.operation === 'project.create'
        ? createResponse.result.projectId
        : undefined;
    expect(projectId).toBeDefined();

    const listResponse = await service.handle(createProjectListRequest(randomUUID()));
    expect(listResponse).toMatchObject({
      ok: true,
      operation: 'project.list',
      result: { items: [{ name: '长夜项目', projectId }] },
    });

    const openResponse = await service.handle(
      createProjectOpenRequest(randomUUID(), projectId ?? randomUUID()),
    );
    expect(openResponse).toMatchObject({
      ok: true,
      operation: 'project.open',
      result: {
        creationSource: 'blank',
        deliveryClassification: { ...deliveryClassification, version: 1 },
        projectId,
      },
    });
    await service.close();
  });

  it('maps domain failures to stable errors without storage paths', async () => {
    const service = await createService();
    const response = await service.handle(createProjectOpenRequest(randomUUID(), randomUUID()));

    expect(response).toMatchObject({
      error: { code: 'NOT_FOUND', message: 'Project was not found.', retryable: false },
      ok: false,
      operation: 'project.open',
    });
    expect(JSON.stringify(response)).not.toContain(os.tmpdir());
    await service.close();
  });

  it('silently rejects messages outside the versioned protocol', async () => {
    const service = await createService();
    await expect(
      service.handle({ operation: 'project.open', payload: { projectId: '../../escape' } }),
    ).resolves.toBeUndefined();
    await service.close();
  });
});

async function createService() {
  const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), 'narrativeos-kernel-'));
  cleanupPaths.push(workspaceRoot);
  return createKernelService({
    logger,
    startedAt: '2026-08-23T10:00:00.000Z',
    workspaceRoot,
  });
}
