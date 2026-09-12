import { randomUUID } from 'node:crypto';
import { ipcMain } from 'electron';
import type { KernelClient } from '@narrativeos/kernel-client';
import {
  PROTOCOL_VERSION,
  DIRECTOR_GET_WORKSPACE_CHANNEL,
  DIRECTOR_CONFIRM_SHOT_CHANNEL,
  directorGetWorkspaceRequestSchema,
  directorGetWorkspaceResponseSchema,
  directorConfirmShotRequestSchema,
  directorConfirmShotResponseSchema,
} from '@narrativeos/contracts';

const DIRECTOR_WORKSPACE_KERNEL_TIMEOUT_MILLISECONDS = 30_000;

export function registerDirectorWorkbenchIpc(kernel: KernelClient) {
  ipcMain.handle(DIRECTOR_GET_WORKSPACE_CHANNEL, async (_event, payload: unknown) => {
    return directorGetWorkspaceResponseSchema.parse(
      await kernel.request(
        directorGetWorkspaceRequestSchema.parse({
          requestId: randomUUID(),
          protocolVersion: PROTOCOL_VERSION,
          operation: 'director.getWorkspace',
          payload,
        }),
        { timeoutMilliseconds: DIRECTOR_WORKSPACE_KERNEL_TIMEOUT_MILLISECONDS },
      ),
    );
  });
  ipcMain.handle(DIRECTOR_CONFIRM_SHOT_CHANNEL, async (_event, payload: unknown) => {
    // Origin is supplied by the host, never by the renderer or an Agent argument.
    const input = directorConfirmShotRequestSchema.shape.payload
      .omit({ source: true, evidence: true })
      .parse(payload);
    return directorConfirmShotResponseSchema.parse(
      await kernel.request(
        directorConfirmShotRequestSchema.parse({
          requestId: randomUUID(),
          protocolVersion: PROTOCOL_VERSION,
          operation: 'director.confirmShot',
          payload: {
            ...input,
            source: 'user_click',
            evidence: `用户点击确认所展示的镜头方案 ${input.expectedSchemeHash}`,
          },
        }),
      ),
    );
  });
  return () => {
    ipcMain.removeHandler(DIRECTOR_GET_WORKSPACE_CHANNEL);
    ipcMain.removeHandler(DIRECTOR_CONFIRM_SHOT_CHANNEL);
  };
}
