import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { InternalCreationTaskService, type InternalCreationTask } from './internal-creation-task';
import { ProjectAgentToolError } from './project-agent-query-service';

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((p) => rm(p, { recursive: true, force: true })));
});
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'nos-creation-'));
  roots.push(root);
  let source = 'v1';
  const generate = vi.fn(async () => ({ text: 'A grounded scene.' }));
  const save = vi.fn(async () => {
    source = 'v2';
    return { status: 'saved', version: 2 };
  });
  const task: InternalCreationTask = {
    projectId: randomUUID(),
    parentTaskId: randomUUID(),
    selection: { provider: 'test', modelId: 'test', reasoningEffort: 'medium' },
    instruction: 'Write one scene',
    signal: new AbortController().signal,
  };
  const options = { root, generate, modelConfigurationKey: async () => 'model-v1', timeoutMs: 50 };
  const recipe = {
    kind: 'screenplay',
    scope: { episodeNumber: 1 },
    context: { facts: ['formal fact'] },
    sourceKey: 'v1',
    readSourceKey: async () => source,
    schema: z.object({ text: z.string().min(3) }).strict(),
    systemPrompt: 'Write grounded text.',
    save,
    canReuse: async () => true,
  };
  return {
    root,
    task,
    recipe,
    options,
    generate,
    save,
    service: new InternalCreationTaskService(options),
    setSource: (value: string) => {
      source = value;
    },
  };
}

test('creates once with a parent-linked checkpoint and reuses only a verified current receipt', async () => {
  const f = await fixture();
  const saved = await f.service.run(f.task, f.recipe);
  expect(saved).toMatchObject({ status: 'saved', version: 2, reused: false });
  const restarted = new InternalCreationTaskService(f.options);
  expect(await restarted.run(f.task, { ...f.recipe, sourceKey: 'v2' })).toMatchObject({
    reused: true,
  });
  expect(f.generate).toHaveBeenCalledTimes(1);
  expect(f.save).toHaveBeenCalledTimes(1);
  expect(await readFile(join(f.root, f.task.projectId, `${saved.runId}.json`), 'utf8')).toContain(
    f.task.parentTaskId,
  );
});

test('a definite save rejection keeps validated output for retry without spending on creation again', async () => {
  const f = await fixture();
  f.save.mockRejectedValueOnce(
    new ProjectAgentToolError('VALIDATION_ERROR', 'Fix domain dependency'),
  );
  await expect(f.service.run(f.task, f.recipe)).rejects.toThrow('Fix domain dependency');
  expect(await new InternalCreationTaskService(f.options).run(f.task, f.recipe)).toMatchObject({
    status: 'saved',
  });
  expect(f.generate).toHaveBeenCalledTimes(1);
  expect(f.save.mock.calls).toHaveLength(2);
  expect(f.save.mock.calls[0]).toEqual(f.save.mock.calls[1]);
});

test('an unknown save outcome blocks another generation after restart', async () => {
  const f = await fixture();
  f.save.mockRejectedValueOnce(new Error('Transport lost'));
  await expect(f.service.run(f.task, f.recipe)).rejects.toThrow('正式保存尚未确认');
  await expect(
    new InternalCreationTaskService(f.options).run({ ...f.task, regenerate: true }, f.recipe),
  ).rejects.toThrow('上次创作的保存结果');
  expect(f.generate).toHaveBeenCalledTimes(1);
});

test('changed formal sources and invalid generated shapes are never saved', async () => {
  const f = await fixture();
  f.generate.mockImplementationOnce(async () => {
    f.setSource('new-version');
    return { text: 'Old content' };
  });
  await expect(f.service.run(f.task, f.recipe)).rejects.toThrow('正式来源已变化');
  expect(f.save).not.toHaveBeenCalled();
  f.setSource('v1');
  f.generate.mockResolvedValueOnce({ text: '' });
  await expect(f.service.run(f.task, f.recipe)).rejects.toThrow();
  expect(f.save).not.toHaveBeenCalled();
});

test('a hanging provider is bounded, cancelled, and its late response cannot save', async () => {
  const f = await fixture();
  let finish!: (result: { text: string }) => void;
  f.generate.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  await expect(f.service.run(f.task, f.recipe)).rejects.toThrow('超时');
  finish({ text: 'Late content' });
  await new Promise((resolve) => setImmediate(resolve));
  expect(f.save).not.toHaveBeenCalled();
  expect(await f.service.run(f.task, f.recipe)).toMatchObject({ status: 'saved' });
});

test('oversized context fails without silently truncating or invoking a model', async () => {
  const f = await fixture();
  await expect(f.service.run(f.task, { ...f.recipe, context: 'x'.repeat(120001) })).rejects.toThrow(
    '预算',
  );
  expect(f.generate).not.toHaveBeenCalled();
});

test('concurrent task requests cannot launch duplicate generation', async () => {
  const f = await fixture();
  const abort = new AbortController();
  let entered!: () => void;
  const started = new Promise<void>((resolve) => {
    entered = resolve;
  });
  f.generate.mockImplementationOnce(() => {
    entered();
    return new Promise(() => undefined);
  });
  const running = f.service.run({ ...f.task, signal: abort.signal }, f.recipe);
  const rejected = expect(running).rejects.toThrow();
  await started;
  await expect(f.service.run(f.task, f.recipe)).rejects.toThrow('已有内部创作');
  abort.abort();
  await rejected;
  expect(f.generate).toHaveBeenCalledTimes(1);
  expect((await readdir(join(f.root, f.task.projectId))).some((p) => p.endsWith('.tmp'))).toBe(
    false,
  );
});

test('a persisted in-flight generation blocks a second service instance without calling a model', async () => {
  const f = await fixture();
  const abort = new AbortController();
  let entered!: () => void;
  const started = new Promise<void>((resolve) => {
    entered = resolve;
  });
  f.generate.mockImplementationOnce(() => {
    entered();
    return new Promise(() => undefined);
  });
  const running = f.service.run({ ...f.task, signal: abort.signal }, f.recipe);
  const cancelled = expect(running).rejects.toThrow();
  await started;
  await expect(new InternalCreationTaskService(f.options).run(f.task, f.recipe)).rejects.toThrow(
    '在生成期间中断',
  );
  expect(f.generate).toHaveBeenCalledTimes(1);
  abort.abort();
  await cancelled;
});

test('stale context is rejected before spending any model tokens', async () => {
  const f = await fixture();
  f.setSource('changed-before-start');
  await expect(f.service.run(f.task, f.recipe)).rejects.toThrow('未调用模型');
  expect(f.generate).not.toHaveBeenCalled();
  expect(f.save).not.toHaveBeenCalled();
});

test('cancellation during an issued save reports the committed outcome truthfully', async () => {
  const f = await fixture();
  const abort = new AbortController();
  f.save.mockImplementationOnce(async () => {
    abort.abort();
    f.setSource('v2');
    return { status: 'saved', version: 2 };
  });
  expect(await f.service.run({ ...f.task, signal: abort.signal }, f.recipe)).toMatchObject({
    status: 'saved',
    cancellationRequested: true,
  });
});
