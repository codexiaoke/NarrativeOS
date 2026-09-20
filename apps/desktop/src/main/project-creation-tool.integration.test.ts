import { createProjectGetSettingsRequest } from '@narrativeos/contracts';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import {
  createProjectListRequest,
  DEFAULT_PROJECT_DELIVERY_CLASSIFICATION,
} from '@narrativeos/contracts';
import type { InternalKernelRequest } from '@narrativeos/contracts/internal';
import type { KernelClient } from '@narrativeos/kernel-client';
import { afterEach, expect, test, vi } from 'vitest';
import { createKernelService } from '../../../kernel/src/kernel-service';
import { NarrativeToolGateway } from './narrative-tool-gateway';

const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

async function fixture(allowCreation = true, loseFirstResponse = false) {
  const workspaceRoot = await mkdtemp(join(tmpdir(), 'nos-project-create-tool-'));
  cleanup.push(() => rm(workspaceRoot, { recursive: true, force: true }));
  const logger = { info: vi.fn(), error: vi.fn(), warn: vi.fn() };
  const kernel = await createKernelService({ workspaceRoot, logger });
  cleanup.push(() => kernel.close());
  let loseResponse = loseFirstResponse;
  const request = vi.fn(async (input: InternalKernelRequest) => {
    const result = await kernel.handle(input);
    if (loseResponse && input.operation === 'project.create') {
      loseResponse = false;
      throw new Error('Simulated lost response after commit');
    }
    return result;
  });
  const gateway = new NarrativeToolGateway({ request } as unknown as KernelClient, logger);
  await gateway.start();
  cleanup.push(() => gateway.close());
  const onProjectCreated = vi.fn();
  const binding = gateway.issue(null, undefined, {
    idempotencyKey: randomUUID(),
    onProjectCreated,
  });
  binding.beginTurn?.({ allowWrites: allowCreation, allowProjectCreation: allowCreation });
  const client = new Client({ name: 'project-creation-test', version: '1' });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(binding.url), {
      requestInit: { headers: { Authorization: binding.authorization } },
    }) as Transport,
  );
  cleanup.push(() => client.close());
  return { binding, client, kernel, onProjectCreated, request };
}

test('creates without an existing project, persists the brief, and scopes subsequent writing context', async () => {
  const { client, kernel, onProjectCreated, request } = await fixture();
  expect((await client.listTools()).tools.map((tool) => tool.name)).toEqual(
    expect.arrayContaining(['project.create', 'project.get_settings']),
  );
  const args = {
    name: '雾城来信',
    genre: '家庭悬疑',
    exclusions: '不要失忆反转',
    structureKind: 'series',
    targetEpisodeCount: 6,
    targetEpisodeDurationSeconds: 120,
  };
  const created = await client.callTool({ name: 'project.create', arguments: args });
  expect(created.isError).not.toBe(true);
  expect(created.structuredContent).toMatchObject({
    project: {
      name: args.name,
      creativeBrief: { content: { genre: args.genre, exclusions: args.exclusions } },
      deliveryClassification: {
        ...DEFAULT_PROJECT_DELIVERY_CLASSIFICATION,
        structure: {
          kind: args.structureKind,
          targetEpisodeCount: 6,
          targetEpisodeDurationSeconds: 120,
        },
      },
    },
  });
  await client.callTool({ name: 'project.create', arguments: args });
  expect(onProjectCreated).toHaveBeenCalledOnce();
  const projectId = onProjectCreated.mock.calls[0]?.[0].projectId as string;
  const list = await kernel.handle(createProjectListRequest(randomUUID()));
  expect(list).toMatchObject({ ok: true, result: { items: [{ projectId }] } });
  if (list?.ok && list.operation === 'project.list') expect(list.result.items).toHaveLength(1);
  const changed = await client.callTool({
    name: 'project.create',
    arguments: { ...args, name: '另一项目' },
  });
  expect(changed.isError).toBe(true);
  const context = await client.callTool({ name: 'series.read_context', arguments: {} });
  expect(context.isError).not.toBe(true);
  expect(context.structuredContent).toMatchObject({
    project: {
      projectId,
      creativeBrief: { content: { genre: args.genre, exclusions: args.exclusions } },
    },
    story: null,
  });
  expect(
    request.mock.calls
      .filter(([input]) => input.operation === 'creativeDocument.getSeriesContext')
      .at(-1)?.[0].payload,
  ).toEqual({ projectId });
});

test('retries a lost response with the same creation intent and applies wizard defaults', async () => {
  const { client, kernel, onProjectCreated } = await fixture(true, true);
  const defaults = {
    structureKind: 'series',
    targetEpisodeCount: 24,
    targetEpisodeDurationSeconds: 90,
  };
  expect(
    (await client.callTool({ name: 'project.create', arguments: defaults })).isError,
  ).toBe(true);
  const result = await client.callTool({ name: 'project.create', arguments: defaults });
  expect(result.isError).not.toBe(true);
  expect(result.structuredContent).toMatchObject({
    project: {
      name: '未命名项目',
      deliveryClassification: DEFAULT_PROJECT_DELIVERY_CLASSIFICATION,
    },
  });
  expect(onProjectCreated).toHaveBeenCalledOnce();
  const list = await kernel.handle(createProjectListRequest(randomUUID()));
  if (!list?.ok || list.operation !== 'project.list') throw new Error('Project listing failed');
  expect(list.result.items).toHaveLength(1);
});

test('keeps creation inaccessible without explicit turn authorization and rejects scope injection', async () => {
  const { client, request, binding } = await fixture(false);
  expect((await client.listTools()).tools.map((tool) => tool.name)).not.toContain('project.create');
  expect(
    (await client.callTool({ name: 'project.create', arguments: { name: '越权项目' } })).isError,
  ).toBe(true);
  expect(request).not.toHaveBeenCalled();
  binding.beginTurn?.({ allowWrites: true, allowProjectCreation: true });
  expect(
    (
      await client.callTool({
        name: 'project.create',
        arguments: { projectId: randomUUID(), path: '/tmp/forged', name: '伪造范围' },
      })
    ).isError,
  ).toBe(true);
  expect(request).not.toHaveBeenCalled();
});

test('project settings tools load the version automatically, patch supplied fields, and retry safely', async () => {
  const { client, binding, kernel } = await fixture();
  const created = await client.callTool({
    name: 'project.create',
    arguments: {
      name: '旧名',
      genre: '悬疑',
      tone: '冷峻',
      structureKind: 'series',
      targetEpisodeCount: 24,
      targetEpisodeDurationSeconds: 90,
    },
  });
  expect(created.isError).not.toBe(true);
  const projectId = (created.structuredContent as { project: { projectId: string } }).project
    .projectId;
  expect((await client.listTools()).tools.map((tool) => tool.name)).not.toContain(
    'project.update_settings',
  );
  binding.beginTurn?.({ allowWrites: true, allowProjectUpdate: true });
  const automatic = await client.callTool({
    name: 'project.update_settings',
    arguments: { name: '新名' },
  });
  expect(automatic.isError).not.toBe(true);
  expect(automatic.structuredContent).toMatchObject({
    revision: 1,
    project: { name: '新名', creativeBrief: { content: { genre: '悬疑', tone: '冷峻' } } },
  });
  expect((await client.callTool({ name: 'project.get_settings', arguments: {} })).isError).not.toBe(
    true,
  );
  const bad = await client.callTool({
    name: 'project.update_settings',
    arguments: { name: '新名', projectId: randomUUID() },
  });
  expect(bad.isError).toBe(true);
  const args = {
    name: '新名',
    genre: '家庭悬疑',
    targetEpisodeCount: 6,
  };
  const updated = await client.callTool({ name: 'project.update_settings', arguments: args });
  expect(updated.isError).not.toBe(true);
  expect(updated.structuredContent).toMatchObject({
    project: {
      name: '新名',
      creativeBrief: { content: { genre: '家庭悬疑', tone: '冷峻' } },
      deliveryClassification: {
        structure: { targetEpisodeCount: 6, targetEpisodeDurationSeconds: 90 },
      },
    },
    revision: 2,
  });
  expect(
    (await client.callTool({ name: 'project.update_settings', arguments: args })).structuredContent,
  ).toEqual(updated.structuredContent);
  const stored = await kernel.handle(createProjectGetSettingsRequest(randomUUID(), projectId));
  expect(stored).toMatchObject({ ok: true, result: { revision: 2, project: { name: '新名' } } });
  await client.callTool({ name: 'project.get_settings', arguments: {} });
  const invalid = await client.callTool({
    name: 'project.update_settings',
    arguments: {
      structureKind: 'single',
      targetEpisodeDurationSeconds: 600,
    },
  });
  expect(invalid.isError).toBe(true);
  const single = await client.callTool({
    name: 'project.update_settings',
    arguments: { structureKind: 'single', targetDurationSeconds: 600 },
  });
  expect(single.isError).not.toBe(true);
  expect(single.structuredContent).toMatchObject({
    project: {
      deliveryClassification: { structure: { kind: 'single', targetDurationSeconds: 600 } },
    },
  });
  binding.beginTurn?.({ allowWrites: false });
  expect((await client.listTools()).tools.map((tool) => tool.name)).not.toContain(
    'project.update_settings',
  );
  expect(
    (await client.callTool({ name: 'project.update_settings', arguments: { name: '不允许' } }))
      .isError,
  ).toBe(true);
});
