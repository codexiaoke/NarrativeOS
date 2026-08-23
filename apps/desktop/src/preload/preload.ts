import { contextBridge, ipcRenderer } from 'electron';

import {
  ARTIFACT_IMPORT_CHANNEL,
  ARTIFACT_LIST_CHANNEL,
  ARTIFACT_RESTORE_CHANNEL,
  ARTIFACT_SELECT_FILE_CHANNEL,
  ARTIFACT_TRASH_CHANNEL,
  artifactImportIpcPayloadSchema,
  artifactImportResponseSchema,
  artifactListRequestSchema,
  artifactListResponseSchema,
  artifactRestoreRequestSchema,
  artifactRestoreResponseSchema,
  artifactSelectFileResponseSchema,
  artifactTrashRequestSchema,
  artifactTrashResponseSchema,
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
  type ArtifactListState,
  type ArtifactRecord,
  type FileGrant,
  type ProjectCreateRequest,
  type ProjectDetails,
  type ProjectSummary,
  type SystemHealthResult,
} from '@narrativeos/contracts';

export interface NarrativeOSBridge {
  readonly artifacts: {
    import(projectId: string, fileGrantId: string, idempotencyKey: string): Promise<ArtifactRecord>;
    list(projectId: string, state?: ArtifactListState): Promise<readonly ArtifactRecord[]>;
    restore(projectId: string, artifactId: string, idempotencyKey: string): Promise<ArtifactRecord>;
    selectFile(): Promise<FileGrant | undefined>;
    trash(projectId: string, artifactId: string, idempotencyKey: string): Promise<ArtifactRecord>;
  };
  readonly projects: {
    create(input: ProjectCreateRequest['payload']): Promise<ProjectDetails>;
    list(): Promise<readonly ProjectSummary[]>;
    open(projectId: string): Promise<ProjectDetails>;
  };
  readonly system: {
    getHealth(): Promise<SystemHealthResult>;
  };
}

const bridge: NarrativeOSBridge = Object.freeze({
  artifacts: Object.freeze({
    import: async (
      projectId: string,
      fileGrantId: string,
      idempotencyKey: string,
    ): Promise<ArtifactRecord> => {
      const payload = artifactImportIpcPayloadSchema.parse({
        fileGrantId,
        idempotencyKey,
        projectId,
      });
      const rawResponse: unknown = await ipcRenderer.invoke(ARTIFACT_IMPORT_CHANNEL, payload);
      const response = artifactImportResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    list: async (
      projectId: string,
      state: ArtifactListState = 'all',
    ): Promise<readonly ArtifactRecord[]> => {
      const payload = artifactListRequestSchema.shape.payload.parse({
        limit: 100,
        projectId,
        state,
      });
      const rawResponse: unknown = await ipcRenderer.invoke(ARTIFACT_LIST_CHANNEL, payload);
      const response = artifactListResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result.items;
    },
    restore: async (
      projectId: string,
      artifactId: string,
      idempotencyKey: string,
    ): Promise<ArtifactRecord> => {
      const payload = artifactRestoreRequestSchema.shape.payload.parse({
        artifactId,
        idempotencyKey,
        projectId,
      });
      const rawResponse: unknown = await ipcRenderer.invoke(ARTIFACT_RESTORE_CHANNEL, payload);
      const response = artifactRestoreResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
    selectFile: async (): Promise<FileGrant | undefined> => {
      const rawResponse: unknown = await ipcRenderer.invoke(ARTIFACT_SELECT_FILE_CHANNEL);
      const response = artifactSelectFileResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result.grant ?? undefined;
    },
    trash: async (
      projectId: string,
      artifactId: string,
      idempotencyKey: string,
    ): Promise<ArtifactRecord> => {
      const payload = artifactTrashRequestSchema.shape.payload.parse({
        artifactId,
        idempotencyKey,
        projectId,
      });
      const rawResponse: unknown = await ipcRenderer.invoke(ARTIFACT_TRASH_CHANNEL, payload);
      const response = artifactTrashResponseSchema.parse(rawResponse);
      if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`);
      return response.result;
    },
  }),
  projects: Object.freeze({
    create: async (input: ProjectCreateRequest['payload']): Promise<ProjectDetails> => {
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
    open: async (projectId: string): Promise<ProjectDetails> => {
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
