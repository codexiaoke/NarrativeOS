import {
  PROTOCOL_VERSION,
  PROJECT_CREATE_CHANNEL,
  PROJECT_LIST_CHANNEL,
  PROJECT_OPEN_CHANNEL,
  type ProjectBaseline,
  type ProjectDetails,
  type ProjectSummary,
} from '@narrativeos/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { NarrativeOSBridge } from './preload';

const electron = vi.hoisted(() => ({
  exposeInMainWorld: vi.fn(),
  invoke: vi.fn(),
}));

vi.mock('electron', () => ({
  contextBridge: { exposeInMainWorld: electron.exposeInMainWorld },
  ipcRenderer: { invoke: electron.invoke },
}));

const requestId = '870dc547-1cd8-42ae-87d2-08a6ed3c4257';
const idempotencyKey = 'b8f5fdcb-df04-44fc-b550-c80a8b5f13ef';
const baseline: ProjectBaseline = {
  aspectRatio: '9:16',
  contentType: 'dynamic-comic',
  language: 'zh-CN',
  primaryPlatform: 'douyin',
  privacy: 'local-only',
  quality: 'standard',
  rights: 'original',
  structure: {
    kind: 'series',
    targetEpisodeCount: 24,
    targetEpisodeDurationSeconds: 90,
  },
};
const project: ProjectSummary = {
  createdAt: '2026-08-23T10:00:00.000Z',
  formatVersion: 1,
  name: '星海计划',
  projectId: '9b3cb9a1-bac2-4508-950a-e17868aa5543',
  status: 'active',
};
const projectDetails: ProjectDetails = {
  ...project,
  baseline,
  creationSource: 'blank',
  settingsVersion: 1,
};

let bridge: NarrativeOSBridge;

beforeEach(async () => {
  vi.resetModules();
  electron.exposeInMainWorld.mockReset();
  electron.invoke.mockReset();
  await import('./preload');
  const exposed = electron.exposeInMainWorld.mock.calls[0]?.[1] as NarrativeOSBridge | undefined;

  if (exposed === undefined) {
    throw new Error('Preload bridge was not exposed.');
  }

  bridge = exposed;
});

describe('NarrativeOS preload project bridge', () => {
  it('exposes only fixed project capabilities and validates their responses', async () => {
    electron.invoke.mockImplementation(async (channel: string) => {
      if (channel === PROJECT_CREATE_CHANNEL) {
        return successResponse('project.create', projectDetails);
      }

      if (channel === PROJECT_LIST_CHANNEL) {
        return successResponse('project.list', { items: [project] });
      }

      if (channel === PROJECT_OPEN_CHANNEL) {
        return successResponse('project.open', projectDetails);
      }

      throw new Error('Unexpected channel');
    });

    await expect(
      bridge.projects.create({
        baseline,
        creationSource: 'blank',
        idempotencyKey,
        name: project.name,
      }),
    ).resolves.toEqual(projectDetails);
    await expect(bridge.projects.list()).resolves.toEqual([project]);
    await expect(bridge.projects.open(project.projectId)).resolves.toEqual(projectDetails);
    expect(electron.invoke.mock.calls.map(([channel]) => channel)).toEqual([
      PROJECT_CREATE_CHANNEL,
      PROJECT_LIST_CHANNEL,
      PROJECT_OPEN_CHANNEL,
    ]);
    expect('invoke' in bridge).toBe(false);
  });

  it('rejects invalid renderer input before it reaches IPC', async () => {
    await expect(
      bridge.projects.create({
        baseline,
        creationSource: 'blank',
        idempotencyKey,
        name: '   ',
      }),
    ).rejects.toBeDefined();
    await expect(bridge.projects.open('../../escape')).rejects.toBeDefined();
    expect(electron.invoke).not.toHaveBeenCalled();
  });

  it('maps a safe protocol failure to a renderer error', async () => {
    electron.invoke.mockResolvedValue({
      error: {
        code: 'NOT_FOUND',
        message: 'Project was not found.',
        retryable: false,
        traceId: requestId,
      },
      ok: false,
      operation: 'project.open',
      protocolVersion: PROTOCOL_VERSION,
      requestId,
    });

    await expect(bridge.projects.open(project.projectId)).rejects.toThrow(
      'NOT_FOUND: Project was not found.',
    );
  });
});

function successResponse(operation: string, result: unknown): unknown {
  return {
    ok: true,
    operation,
    protocolVersion: PROTOCOL_VERSION,
    requestId,
    result,
  };
}
