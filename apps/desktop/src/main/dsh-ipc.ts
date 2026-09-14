import { randomUUID } from 'node:crypto';

import { BrowserWindow, ipcMain } from 'electron';

import { createProjectOpenRequest, projectOpenResponseSchema } from '@narrativeos/contracts';
import type { KernelClient } from '@narrativeos/kernel-client';
import type { DshRuntimeAdapter } from '@narrativeos/runtime-dsh';
import {
  DSH_RUNTIME_CANCEL_CHANNEL,
  DSH_RUNTIME_ANSWER_QUESTION_CHANNEL,
  DSH_RUNTIME_EVENT_CHANNEL,
  DSH_RUNTIME_EXECUTE_COMMAND_CHANNEL,
  DSH_RUNTIME_LIST_COMMANDS_CHANNEL,
  DSH_RUNTIME_LIST_MODELS_CHANNEL,
  DSH_RUNTIME_LIST_STORED_SESSIONS_CHANNEL,
  DSH_RUNTIME_LOAD_STORED_SESSION_CHANNEL,
  DSH_RUNTIME_SELECT_MODEL_CHANNEL,
  DSH_RUNTIME_SEND_MESSAGE_CHANNEL,
  DSH_RUNTIME_START_SESSION_CHANNEL,
  DSH_RUNTIME_STATUS_CHANNEL,
  runtimeExecuteCommandInputSchema,
  runtimeAnswerQuestionInputSchema,
  runtimeSelectModelInputSchema,
  runtimeSendMessageInputSchema,
  runtimeSessionInputSchema,
  runtimeStartSessionInputSchema,
} from '@narrativeos/runtime-contracts';

/** Registers the narrow Renderer-to-DSH bridge; no generic IPC or child-process access is exposed. */
export function registerDshIpc(runtime: DshRuntimeAdapter, kernel: KernelClient): () => void {
  ipcMain.handle(DSH_RUNTIME_STATUS_CHANNEL, async () => runtime.status());
  ipcMain.handle(DSH_RUNTIME_START_SESSION_CHANNEL, async (_event, input: unknown) => {
    const parsed = runtimeStartSessionInputSchema.parse(input);
    if (parsed.projectId !== undefined && parsed.projectId !== null) {
      const response = projectOpenResponseSchema.parse(
        await kernel.request(createProjectOpenRequest(randomUUID(), parsed.projectId)),
      );
      if (!response.ok) throw new Error('选择的项目不存在或当前不可用。');
    }
    return { sessionId: runtime.startSession(parsed.sessionId, parsed.projectId) };
  });
  ipcMain.handle(DSH_RUNTIME_LIST_STORED_SESSIONS_CHANNEL, async () => {
    return runtime.listStoredSessions();
  });
  ipcMain.handle(DSH_RUNTIME_LOAD_STORED_SESSION_CHANNEL, async (_event, input: unknown) => {
    const parsed = runtimeSessionInputSchema.parse(input);
    return runtime.loadStoredSession(parsed.sessionId);
  });
  ipcMain.handle(DSH_RUNTIME_SEND_MESSAGE_CHANNEL, async (_event, input: unknown) => {
    const parsed = runtimeSendMessageInputSchema.parse(input);
    return runtime.sendMessage(parsed.sessionId, parsed.text);
  });
  ipcMain.handle(DSH_RUNTIME_CANCEL_CHANNEL, async (_event, input: unknown) => {
    const parsed = runtimeSessionInputSchema.parse(input);
    await runtime.cancel(parsed.sessionId);
  });
  ipcMain.handle(DSH_RUNTIME_ANSWER_QUESTION_CHANNEL, async (_event, input: unknown) => {
    const parsed = runtimeAnswerQuestionInputSchema.parse(input);
    await runtime.answerQuestion(parsed.sessionId, parsed.requestId, parsed.answer);
  });
  ipcMain.handle(DSH_RUNTIME_LIST_COMMANDS_CHANNEL, async (_event, input: unknown) => {
    const parsed = runtimeSessionInputSchema.parse(input);
    return runtime.listCommands(parsed.sessionId);
  });
  ipcMain.handle(DSH_RUNTIME_EXECUTE_COMMAND_CHANNEL, async (_event, input: unknown) => {
    const parsed = runtimeExecuteCommandInputSchema.parse(input);
    await runtime.executeCommand(parsed.sessionId, parsed.line);
  });
  ipcMain.handle(DSH_RUNTIME_LIST_MODELS_CHANNEL, (_event, input: unknown) => {
    const parsed = runtimeSessionInputSchema.parse(input);
    return runtime.listModels(parsed.sessionId);
  });
  ipcMain.handle(DSH_RUNTIME_SELECT_MODEL_CHANNEL, async (_event, input: unknown) => {
    const parsed = runtimeSelectModelInputSchema.parse(input);
    return runtime.selectModel(parsed.sessionId, {
      modelId: parsed.modelId,
      provider: parsed.provider,
      reasoningEffort: parsed.reasoningEffort,
    });
  });
  const removeRuntimeListener = runtime.onEvent((event) => {
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed()) window.webContents.send(DSH_RUNTIME_EVENT_CHANNEL, event);
    }
  });

  return () => {
    removeRuntimeListener();
    ipcMain.removeHandler(DSH_RUNTIME_STATUS_CHANNEL);
    ipcMain.removeHandler(DSH_RUNTIME_START_SESSION_CHANNEL);
    ipcMain.removeHandler(DSH_RUNTIME_SEND_MESSAGE_CHANNEL);
    ipcMain.removeHandler(DSH_RUNTIME_CANCEL_CHANNEL);
    ipcMain.removeHandler(DSH_RUNTIME_ANSWER_QUESTION_CHANNEL);
    ipcMain.removeHandler(DSH_RUNTIME_LIST_COMMANDS_CHANNEL);
    ipcMain.removeHandler(DSH_RUNTIME_EXECUTE_COMMAND_CHANNEL);
    ipcMain.removeHandler(DSH_RUNTIME_LIST_MODELS_CHANNEL);
    ipcMain.removeHandler(DSH_RUNTIME_LIST_STORED_SESSIONS_CHANNEL);
    ipcMain.removeHandler(DSH_RUNTIME_LOAD_STORED_SESSION_CHANNEL);
    ipcMain.removeHandler(DSH_RUNTIME_SELECT_MODEL_CHANNEL);
  };
}
