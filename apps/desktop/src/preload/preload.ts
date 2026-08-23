import { contextBridge, ipcRenderer } from 'electron';

import {
  PROJECT_CREATE_CHANNEL,
  PROJECT_LIST_CHANNEL,
  PROJECT_OPEN_CHANNEL,
  SYSTEM_GET_HEALTH_CHANNEL,
  projectCreateRequestSchema,
  projectCreateResponseSchema,
  projectListRequestSchema,
  projectListResponseSchema,
  projectOpenRequestSchema,
  projectOpenResponseSchema,
  systemHealthResponseSchema,
  type ProjectSummary,
  type SystemHealthResult,
} from '@narrativeos/contracts';

export interface NarrativeOSBridge {
  readonly projects: {
    create(input: {
      readonly idempotencyKey: string;
      readonly name: string;
    }): Promise<ProjectSummary>;
    list(): Promise<readonly ProjectSummary[]>;
    open(projectId: string): Promise<ProjectSummary>;
  };
  readonly system: {
    getHealth(): Promise<SystemHealthResult>;
  };
}

const bridge: NarrativeOSBridge = Object.freeze({
  projects: Object.freeze({
    create: async (input: {
      readonly idempotencyKey: string;
      readonly name: string;
    }): Promise<ProjectSummary> => {
      const payload = projectCreateRequestSchema.shape.payload.parse(input);
      const rawResponse: unknown = await ipcRenderer.invoke(PROJECT_CREATE_CHANNEL, payload);
      const response = projectCreateResponseSchema.parse(rawResponse);

      if (!response.ok) {
        throw new Error(`${response.error.code}: ${response.error.message}`);
      }

      return response.result;
    },
    list: async (): Promise<readonly ProjectSummary[]> => {
      const payload = projectListRequestSchema.shape.payload.parse({ limit: 50 });
      const rawResponse: unknown = await ipcRenderer.invoke(PROJECT_LIST_CHANNEL, payload);
      const response = projectListResponseSchema.parse(rawResponse);

      if (!response.ok) {
        throw new Error(`${response.error.code}: ${response.error.message}`);
      }

      return response.result.items;
    },
    open: async (projectId: string): Promise<ProjectSummary> => {
      const payload = projectOpenRequestSchema.shape.payload.parse({ projectId });
      const rawResponse: unknown = await ipcRenderer.invoke(PROJECT_OPEN_CHANNEL, payload);
      const response = projectOpenResponseSchema.parse(rawResponse);

      if (!response.ok) {
        throw new Error(`${response.error.code}: ${response.error.message}`);
      }

      return response.result;
    },
  }),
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
