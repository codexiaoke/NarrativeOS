import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { DshRuntimeAdapter } from '../src/index.ts';

void test('reports a source-only DSH checkout as needing a local build', async (context) => {
  const root = await mkdtemp(join(tmpdir(), 'narrativeos-dsh-status-'));
  context.after(async () => rm(root, { force: true, recursive: true }));
  const resources = join(root, 'resources');
  const source = join(root, 'source');
  const sessions = join(root, 'sessions');
  await mkdir(resources, { recursive: true });
  await mkdir(source, { recursive: true });
  await writeFile(join(resources, 'cordis.yml'), '[]\n');
  await writeFile(join(source, 'package.json'), '{}\n');

  const runtime = new DshRuntimeAdapter({
    credentialRef: 'test.deepseek',
    credentialResolver: { resolve: async () => 'sk-test-only' },
    dataRoot: sessions,
    deepSeekBaseUrl: 'https://api.deepseek.com',
    environment: { PATH: process.env.PATH },
    resourceRoot: resources,
    sourceRoot: source,
    workspaceRoot: root,
  });

  assert.equal((await runtime.status()).availability, 'needs-build');
});

void test('creates stable sessions and rejects invalid external session ids', () => {
  const root = join(tmpdir(), 'narrativeos-dsh-session-contract');
  const runtime = new DshRuntimeAdapter({
    credentialRef: 'test.deepseek',
    credentialResolver: { resolve: async () => 'sk-test-only' },
    dataRoot: join(root, 'sessions'),
    deepSeekBaseUrl: 'https://api.deepseek.com',
    resourceRoot: join(root, 'resources'),
    sourceRoot: join(root, 'source'),
    workspaceRoot: root,
  });

  assert.equal(runtime.startSession('story-1'), 'story-1');
  assert.equal(runtime.startSession('story-1'), 'story-1');
  assert.throws(() => runtime.startSession('../escape'), /sessionId/u);
});
