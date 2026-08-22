import { contextBridge, ipcRenderer } from 'electron';

import {
  SYSTEM_GET_HEALTH_CHANNEL,
  systemHealthResponseSchema,
  type SystemHealthResult,
} from '@narrativeos/contracts';

export interface NarrativeOSBridge {
  readonly system: {
    getHealth(): Promise<SystemHealthResult>;
  };
}

const bridge: NarrativeOSBridge = Object.freeze({
  system: Object.freeze({
    getHealth: async (): Promise<SystemHealthResult> => {
      const rawResponse: unknown = await ipcRenderer.invoke(SYSTEM_GET_HEALTH_CHANNEL);
      const response = systemHealthResponseSchema.parse(rawResponse);

      if (!response.ok) {
        throw new Error(`${response.error.code}: ${response.error.message}`);
      }

      return response.result;
    },
  }),
});

contextBridge.exposeInMainWorld('narrativeOS', bridge);
