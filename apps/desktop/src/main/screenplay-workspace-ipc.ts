import { randomUUID } from 'node:crypto';
import { BrowserWindow, ipcMain, webContents } from 'electron';
import {
  SCREENPLAY_WORKSPACE_CHANNELS,
  createCreativeDocumentGetSeriesContextRequest,
  createScreenplayEditTextRequest,
  creativeDocumentGetSeriesContextResponseSchema,
  screenplayEditTextPayloadSchema,
  screenplayEditTextResponseSchema,
  screenplayRewriteInputSchema,
  screenplayCancelRewriteInputSchema,
  screenplayReadVersionPayloadSchema,
  screenplayReadVersionResponseSchema,
  screenplayRestoreVersionPayloadSchema,
  screenplayRestoreVersionResponseSchema,
  createScreenplayReadVersionRequest,
  createScreenplayRestoreVersionRequest,
  screenplayGetReviewsInputSchema,
  screenplayExportInputSchema,
  type TextModelSettings,
} from '@narrativeos/contracts';
import type { KernelClient } from '@narrativeos/kernel-client';
import type { DshRuntimeAdapter } from '@narrativeos/runtime-dsh';
import { isTrustedRendererNavigation } from './renderer-navigation-policy';
import { previewScreenplayRewrite } from './screenplay-rewrite';
import type { ScreenplayReviewStore } from './screenplay-review-store';
import { exportSavedScreenplay } from './screenplay-export';

export function registerScreenplayWorkspaceIpc(
  kernel: KernelClient,
  runtime: Pick<DshRuntimeAdapter, 'handleAgentRuntimeRequest'>,
  getSettings: () => Promise<TextModelSettings>,
  rendererEntry: string,
  reviews?: ScreenplayReviewStore,
) {
  const pending = new Map<string, AbortController>();
  const exporting = new Map<number, AbortController>();
  const actions = {
    [SCREENPLAY_WORKSPACE_CHANNELS.exportDocument]: async (input: unknown, senderId: number) => {
      const payload = screenplayExportInputSchema.parse(input);
      const sender = webContents.fromId(senderId);
      if (!sender) throw new Error('导出窗口已关闭。');
      if (exporting.has(senderId)) throw new Error('当前文档正在导出，请稍候。');
      const controller = new AbortController();
      const abort = () => controller.abort();
      const onNavigation = (
        event: Electron.Event<Electron.WebContentsDidStartNavigationEventParams>,
      ) => {
        if (event.isMainFrame) abort();
      };
      exporting.set(senderId, controller);
      sender.once('destroyed', abort);
      sender.on('did-start-navigation', onNavigation);
      try {
        return await exportSavedScreenplay(
          kernel,
          payload,
          BrowserWindow.fromWebContents(sender),
          controller.signal,
        );
      } catch (error) {
        if (controller.signal.aborted) return { status: 'cancelled' as const };
        throw error;
      } finally {
        exporting.delete(senderId);
        sender.removeListener('destroyed', abort);
        sender.removeListener('did-start-navigation', onNavigation);
      }
    },
    [SCREENPLAY_WORKSPACE_CHANNELS.getReviews]: async (input: unknown) => {
      const payload = screenplayGetReviewsInputSchema.parse(input);
      const context = creativeDocumentGetSeriesContextResponseSchema.parse(
        await kernel.request(createCreativeDocumentGetSeriesContextRequest(randomUUID(), payload)),
      );
      if (!context.ok) throw new Error(context.error.message);
      return reviews ? reviews.current(context.result) : [];
    },
    [SCREENPLAY_WORKSPACE_CHANNELS.readVersion]: async (input: unknown) => {
      const payload = screenplayReadVersionPayloadSchema.parse(input);
      const response = screenplayReadVersionResponseSchema.parse(
        await kernel.request(createScreenplayReadVersionRequest(randomUUID(), payload)),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    [SCREENPLAY_WORKSPACE_CHANNELS.restoreVersion]: async (input: unknown) => {
      const payload = screenplayRestoreVersionPayloadSchema.parse(input);
      const response = screenplayRestoreVersionResponseSchema.parse(
        await kernel.request(createScreenplayRestoreVersionRequest(randomUUID(), payload)),
      );
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    [SCREENPLAY_WORKSPACE_CHANNELS.editText]: async (input: unknown) => {
      const payload = screenplayEditTextPayloadSchema.parse(input);
      const result = screenplayEditTextResponseSchema.parse(
        await kernel.request(createScreenplayEditTextRequest(randomUUID(), payload)),
      );
      if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
      return result.result;
    },
    [SCREENPLAY_WORKSPACE_CHANNELS.previewRewrite]: async (input: unknown, senderId: number) => {
      const payload = screenplayRewriteInputSchema.parse(input);
      const key = `${senderId}:${payload.requestId}`;
      if (pending.has(key)) throw new Error('这次改写正在进行。');
      if ([...pending.keys()].some((item) => item.startsWith(`${senderId}:`)))
        throw new Error('请等待当前改写完成或先取消。');
      const controller = new AbortController();
      pending.set(key, controller);
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(180_000)]);
      try {
        const context = creativeDocumentGetSeriesContextResponseSchema.parse(
          await kernel.request(
            createCreativeDocumentGetSeriesContextRequest(randomUUID(), {
              projectId: payload.projectId,
            }),
          ),
        );
        if (!context.ok) throw new Error(context.error.message);
        signal.throwIfAborted();
        return await previewScreenplayRewrite(
          runtime,
          await getSettings(),
          context.result,
          payload,
          signal,
        );
      } finally {
        pending.delete(key);
      }
    },
    [SCREENPLAY_WORKSPACE_CHANNELS.cancelRewrite]: (input: unknown, senderId: number) => {
      const payload = screenplayCancelRewriteInputSchema.parse(input);
      pending.get(`${senderId}:${payload.requestId}`)?.abort();
    },
  };
  for (const [channel, action] of Object.entries(actions)) {
    ipcMain.handle(channel, (event, input: unknown) => {
      if (
        !event.senderFrame ||
        event.senderFrame !== event.sender.mainFrame ||
        !isTrustedRendererNavigation(event.senderFrame.url, rendererEntry)
      ) {
        throw new Error('不可信的剧本操作请求。');
      }
      return action(input, event.sender.id);
    });
  }
  return () => {
    for (const controller of pending.values()) controller.abort();
    for (const controller of exporting.values()) controller.abort();
    for (const channel of Object.values(SCREENPLAY_WORKSPACE_CHANNELS))
      ipcMain.removeHandler(channel);
  };
}
