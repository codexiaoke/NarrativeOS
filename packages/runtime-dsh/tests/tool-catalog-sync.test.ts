import { expect, test } from 'vitest';

const pluginUrl = new URL('../../../resources/dsh/plugins/tool-catalog-sync.mjs', import.meta.url);
const { waitForCatalog } = await import(pluginUrl.href);

function registry() {
  const visible = new Set<string>();
  const listeners = new Set<() => void>();
  const agent = {};
  const ctx = {
    tools: {
      get: (name: string, scope: object) => (scope === agent && visible.has(name) ? {} : undefined),
    },
    on: (_event: string, callback: () => void) => {
      listeners.add(callback);
      return () => listeners.delete(callback);
    },
  };
  return { agent, ctx, visible, listeners };
}

test('waits for the whole caller-visible generation and cleans its listener', async () => {
  const { agent, ctx, visible, listeners } = registry();
  const controller = new AbortController();
  let resolved = false;
  const ready = waitForCatalog(ctx, ['read', 'write'], agent, controller.signal).then(
    (result: boolean) => {
      resolved = true;
      return result;
    },
  );
  visible.add('read');
  listeners.forEach((listener) => listener());
  await Promise.resolve();
  expect(resolved).toBe(false);
  visible.add('write');
  listeners.forEach((listener) => listener());
  expect(await ready).toBe(true);
  expect(listeners.size).toBe(0);
});

test('stops waiting on cancellation and on a missing generation without leaking listeners', async () => {
  const { agent, ctx, listeners } = registry();
  const controller = new AbortController();
  const cancelled = waitForCatalog(ctx, ['missing'], agent, controller.signal);
  controller.abort();
  expect(await cancelled).toBe(false);
  expect(listeners.size).toBe(0);
  expect(await waitForCatalog(ctx, ['missing'], agent, new AbortController().signal, 5)).toBe(
    false,
  );
  expect(listeners.size).toBe(0);
});
