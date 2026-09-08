// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MediaGenerationJob, MediaGenerationWorkspace } from '@narrativeos/contracts';
import type { ProjectSpaceBridge } from '../project-space/project-space-model';
import { ConversationMediaProvider, ConversationMediaResults } from './ConversationMedia';
import { conversationMediaJobs } from './conversation-media';

const now = '2026-09-08T03:00:00.000Z';
function job(id: string, mediaKind: 'image' | 'video' = 'image'): MediaGenerationJob {
  return {
    id,
    projectId: 'project',
    attempts: [],
    candidates: [
      {
        id: `${id}-candidate`,
        jobId: id,
        artifactId: `${id}-artifact`,
        mediaKind,
        mediaType: mediaKind === 'image' ? 'image/png' : 'video/mp4',
        ordinal: 0,
        sha256: 'a'.repeat(64),
        status: 'pending',
        width: 768,
        height: 1152,
        createdAt: now,
      },
    ],
    contextSnapshot: {},
    connectorType: 'comfyui',
    effectivePositivePrompt: 'A scene',
    effectiveNegativePrompt: '',
    parametersSnapshot: {},
    createdAt: now,
    updatedAt: now,
    finishedAt: now,
    status: 'completed',
    targetType: 'scene',
    targetId: 'scene',
    role: id,
    presetVersionId: 'preset',
    workflowProfileVersionId: 'workflow',
  };
}
const workspace = (jobs: MediaGenerationJob[]): MediaGenerationWorkspace => ({
  projectId: 'project',
  jobs,
  assets: [],
  bindings: [],
  connections: [],
  presets: [],
  promptTemplates: [],
});
const receipt = (id: string) => ({
  kind: 'tool',
  name: 'mcp__narrativeos__media_generation_create_job_abc123',
  status: 'complete',
  output: JSON.stringify({ job: { id } }),
});
const createObjectURL = vi.fn(() => 'blob:chat-media');
const revokeObjectURL = vi.fn();
beforeEach(() => {
  class TestUrl extends URL {}
  Object.assign(TestUrl, { createObjectURL, revokeObjectURL });
  vi.stubGlobal('URL', TestUrl);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('conversation media', () => {
  it('uses only this turn’s jobs, deduplicates inspection and ignores broad workspace history', () => {
    const jobs = workspace([job('portrait'), job('other')]);
    expect(
      conversationMediaJobs(
        [
          {
            kind: 'tool',
            name: 'media_generation.get_workspace',
            output: JSON.stringify({ jobs: jobs.jobs }),
          },
          receipt('portrait'),
          {
            kind: 'tool',
            name: 'media_generation.inspect_image',
            input: { artifactId: 'portrait-artifact' },
          },
        ],
        jobs,
      ).map((entry) => entry.id),
    ).toEqual(['portrait']);
    expect(
      conversationMediaJobs([{ kind: 'content', output: receipt('other').output }], jobs),
    ).toEqual([]);
    expect(conversationMediaJobs([{ ...receipt('other'), status: 'error' }], jobs)).toEqual([]);
    expect(
      conversationMediaJobs(
        [receipt('other')],
        workspace([{ ...job('other'), projectId: 'foreign' }]),
      ),
    ).toEqual([]);
  });

  it('shows images and playable video from persisted receipts with verified artifact reads', async () => {
    const readImagePreview = vi.fn(async () => ({
      bytes: new Uint8Array([1]),
      mediaType: 'image/png',
      sha256: 'a'.repeat(64),
    }));
    const readMediaPreview = vi.fn(async () => ({
      bytes: new Uint8Array([2]),
      mediaType: 'video/mp4',
      sha256: 'a'.repeat(64),
    }));
    const bridge = {
      mediaGeneration: {
        getWorkspace: async () => workspace([job('人物图'), job('镜头视频', 'video')]),
      },
      artifacts: { readImagePreview, readMediaPreview },
    } as unknown as ProjectSpaceBridge;
    const view = render(
      <ConversationMediaProvider bridge={bridge} projectId="project" enabled>
        <ConversationMediaResults items={[receipt('人物图'), receipt('镜头视频')]} />
      </ConversationMediaProvider>,
    );
    expect(await screen.findByRole('img', { name: '人物图 · 候选 1' })).toBeTruthy();
    const video = await screen.findByLabelText('镜头视频 · 候选 2');
    expect(video.tagName).toBe('VIDEO');
    expect(video.hasAttribute('controls')).toBe(true);
    expect(video.hasAttribute('autoplay')).toBe(false);
    expect(readMediaPreview).toHaveBeenCalledWith('project', '镜头视频-artifact');
    const showModal = vi.fn();
    const dialog = view.container.querySelector('dialog')!;
    dialog.showModal = showModal;
    fireEvent.click(screen.getByRole('button', { name: '放大查看人物图 · 候选 1' }));
    expect(showModal).toHaveBeenCalledOnce();
    fireEvent.error(video);
    expect(screen.getByText('媒体已归档，当前设备无法播放此格式。')).toBeTruthy();
    view.unmount();
    expect(revokeObjectURL).toHaveBeenCalledTimes(2);
  });

  it('updates a submitted job after the Agent turn has ended', async () => {
    vi.useFakeTimers();
    let current = workspace([{ ...job('后台图片'), status: 'running', candidates: [] }]);
    const bridge = {
      mediaGeneration: { getWorkspace: async () => current },
      artifacts: {
        readImagePreview: async () => ({
          bytes: new Uint8Array([1]),
          mediaType: 'image/png',
          sha256: 'a'.repeat(64),
        }),
      },
    } as unknown as ProjectSpaceBridge;
    render(
      <ConversationMediaProvider bridge={bridge} projectId="project" enabled>
        <ConversationMediaResults items={[receipt('后台图片')]} />
      </ConversationMediaProvider>,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText('正在生成，完成后会显示在这里…')).toBeTruthy();
    current = workspace([job('后台图片')]);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(screen.getByRole('img', { name: '后台图片 · 候选 1' })).toBeTruthy();
  });

  it('refuses a preview whose digest does not match the candidate', async () => {
    const readMediaPreview = vi.fn(async () => ({
      bytes: new Uint8Array([2]),
      mediaType: 'video/mp4',
      sha256: 'b'.repeat(64),
    }));
    const bridge = {
      mediaGeneration: { getWorkspace: async () => workspace([job('视频', 'video')]) },
      artifacts: { readMediaPreview },
    } as unknown as ProjectSpaceBridge;
    render(
      <ConversationMediaProvider bridge={bridge} projectId="project" enabled>
        <ConversationMediaResults items={[receipt('视频')]} />
      </ConversationMediaProvider>,
    );
    await waitFor(() =>
      expect(screen.getByText('媒体已安全归档，但文件过大或暂时无法预览。')).toBeTruthy(),
    );
    expect(createObjectURL).not.toHaveBeenCalled();
  });
});
