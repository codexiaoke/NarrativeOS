import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SCREENPLAY_WORKSPACE_CHANNELS } from '@narrativeos/contracts';
import type { KernelClient } from '@narrativeos/kernel-client';
import type { DshRuntimeAdapter } from '@narrativeos/runtime-dsh';

const { handlers, fromId, exportDocument } = vi.hoisted(() => ({
  handlers: new Map<string, (...args: unknown[]) => unknown>(),
  fromId: vi.fn(),
  exportDocument: vi.fn(),
}));
vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: (...args: unknown[]) => unknown) =>
      handlers.set(channel, handler),
    removeHandler: (channel: string) => handlers.delete(channel),
  },
  webContents: { fromId },
  BrowserWindow: { fromWebContents: () => null },
}));
vi.mock('./screenplay-export', () => ({ exportSavedScreenplay: exportDocument }));
vi.mock('./screenplay-rewrite', () => ({ previewScreenplayRewrite: vi.fn() }));
import { registerScreenplayWorkspaceIpc } from './screenplay-workspace-ipc';

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  dispose = undefined;
  vi.resetAllMocks();
});
function setup() {
  const sender = Object.assign(new EventEmitter(), {
    id: 7,
    mainFrame: { url: 'http://localhost:43123/' },
  });
  fromId.mockReturnValue(sender);
  dispose = registerScreenplayWorkspaceIpc(
    {} as KernelClient,
    {} as Pick<DshRuntimeAdapter, 'handleAgentRuntimeRequest'>,
    vi.fn(),
    'http://localhost:43123/',
  );
  const handler = handlers.get(SCREENPLAY_WORKSPACE_CHANNELS.exportDocument)!;
  const input = {
    projectId: crypto.randomUUID(),
    format: 'pdf',
    episodes: [{ episodeNumber: 1, versionId: crypto.randomUUID() }],
  };
  return {
    sender,
    input,
    handler,
    run: () => handler({ sender, senderFrame: sender.mainFrame }, input),
  };
}
describe('screenplay export IPC lifecycle', () => {
  it.each(['destroyed', 'did-start-navigation'] as const)(
    'cancels on %s, blocks concurrent exports and releases its listeners',
    async (event) => {
      const { sender, run } = setup();
      let signal: AbortSignal | undefined;
      exportDocument.mockImplementation((_kernel, _input, _owner, currentSignal: AbortSignal) => {
        signal = currentSignal;
        return new Promise((_resolve, reject) =>
          currentSignal.addEventListener('abort', () => reject(new Error('已取消')), {
            once: true,
          }),
        );
      });
      const pending = run();
      await expect(run()).rejects.toThrow('当前文档正在导出');
      sender.emit('did-start-navigation', { isMainFrame: false });
      expect(signal?.aborted).toBe(false);
      sender.emit(event, { isMainFrame: true });
      await expect(pending).resolves.toEqual({ status: 'cancelled' });
      expect(sender.listenerCount('destroyed')).toBe(0);
      expect(sender.listenerCount('did-start-navigation')).toBe(0);
      exportDocument.mockResolvedValue({ status: 'cancelled' });
      await expect(run()).resolves.toEqual({ status: 'cancelled' });
    },
  );
  it('rejects subframe requests before an export or native dialog can start', () => {
    const { sender, input, handler } = setup();
    expect(() => handler({ sender, senderFrame: { url: sender.mainFrame.url } }, input)).toThrow(
      '不可信的剧本操作请求',
    );
    expect(exportDocument).not.toHaveBeenCalled();
  });
});
