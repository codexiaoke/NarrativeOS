// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MediaGenerationJob, MediaGenerationWorkspace } from '@narrativeos/contracts';
import type { ProjectSpaceBridge } from '../project-space/project-space-model';
import {
  ConversationMediaPending,
  ConversationMediaPresentation,
  ConversationMediaProvider,
  ConversationMediaResults,
} from './ConversationMedia';
import {
  conversationMediaJobs,
  conversationMediaPending,
  conversationMediaPresentation,
  conversationMediaReference,
  conversationMediaCrops,
  hasConversationMedia,
  hasConversationMediaPresentation,
} from './conversation-media';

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
  name: 'mcp__narrativeos__media_generation_create_job_abcdef123456',
  status: 'complete',
  output: JSON.stringify({ job: { id } }),
});
const presentationReceipt = (candidateIds: readonly string[], title?: string) => ({
  kind: 'tool',
  name: 'mcp__narrativeos__media_generation_present_candidat_abcdef123456',
  status: 'complete',
  output: JSON.stringify({
    contractVersion: 1,
    presentation: { candidateIds, ...(title === undefined ? {} : { title }) },
  }),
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
  it('shows a media skeleton only while generation or a long job wait is running', () => {
    const character = {
      kind: 'tool',
      name: 'mcp__narrativeos__media_generation_generate_charact_bd96b2decb23',
      input: { character: '陈晓', role: '人物三视图合图' },
      status: 'running',
    };
    expect(conversationMediaPending(character)).toMatchObject({
      status: '正在准备生成任务',
      title: '正在生成陈晓的人物三视图合图',
    });
    const view = render(<ConversationMediaPending item={character} />);
    expect(screen.getByRole('status', { name: '正在生成陈晓的人物三视图合图' })).toBeTruthy();
    expect(
      screen.getByText('正在准备后台任务，提交后可继续聊天，进度和图片会自动更新。'),
    ).toBeTruthy();

    view.rerender(
      <ConversationMediaPending
        item={{
          kind: 'tool',
          name: 'mcp__narrativeos__media_generation_get_workspace_9e1fcd3527fe',
          input: { jobId: 'f6dbdba4-0c93-42e3-a94c-ac588238f258', waitSeconds: 45 },
          status: 'running',
        }}
      />,
    );
    expect(screen.getByRole('status', { name: '正在等待生成结果' })).toBeTruthy();

    view.rerender(
      <ConversationMediaPending
        item={{
          kind: 'tool',
          name: 'mcp__narrativeos__media_generation_get_workspace_9e1fcd3527fe',
          input: { jobId: 'f6dbdba4-0c93-42e3-a94c-ac588238f258', waitSeconds: 0 },
          status: 'running',
        }}
      />,
    );
    expect(screen.queryByRole('status')).toBeNull();
    expect(conversationMediaPending({ ...character, status: 'complete' })).toBeNull();
  });

  it('describes the requested shot frames from the truncated tool name', () => {
    expect(
      conversationMediaPending({
        kind: 'tool',
        name: 'mcp__narrativeos__media_generation_generate_shot_fr_123456abcdef',
        input: { episodeNumber: 1, sceneNumber: 2, shotCode: 'S03', frames: 'end' },
        status: 'running',
      }),
    ).toMatchObject({
      title: '正在生成第 1 集第 2 场 · 镜头 S03 的尾帧',
    });
  });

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

  it('resolves the durable job returned by character generation without a presentation call', () => {
    const jobs = workspace([job('portrait'), job('other')]);
    expect(
      conversationMediaJobs(
        [
          {
            kind: 'tool',
            name: 'media_generation.generate_character_image',
            status: 'complete',
            output: JSON.stringify({ job: { id: 'portrait', status: 'created', candidates: [] } }),
          },
        ],
        jobs,
      ).map((entry) => entry.id),
    ).toEqual(['portrait']);
  });

  it('resolves video and frame submissions from their distinct durable receipts', () => {
    const jobs = workspace([job('portrait'), job('video', 'video')]);
    expect(
      conversationMediaJobs(
        [
          {
            kind: 'tool',
            name: 'media_generation.generate_character_video',
            output: JSON.stringify({ job: { id: 'video' } }),
          },
          {
            kind: 'tool',
            name: 'media_generation.generate_shot_frames',
            output: JSON.stringify({ jobs: [{ frame: 'start', jobId: 'portrait' }] }),
          },
        ],
        jobs,
      ).map((entry) => entry.id),
    ).toEqual(['portrait', 'video']);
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
    const video = await screen.findByLabelText('镜头视频 · 候选 1');
    expect(video.tagName).toBe('VIDEO');
    expect(video.hasAttribute('controls')).toBe(true);
    expect(video.hasAttribute('autoplay')).toBe(false);
    expect(readMediaPreview).toHaveBeenCalledWith('project', '镜头视频-artifact');
    const showModal = vi.fn();
    HTMLDialogElement.prototype.showModal = showModal;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    fireEvent.click(screen.getByRole('button', { name: '放大查看人物图 · 候选 1' }));
    expect(showModal).toHaveBeenCalledOnce();
    fireEvent.error(video);
    expect(screen.getByText('媒体已归档，当前设备无法播放此格式。')).toBeTruthy();
    view.unmount();
    expect(revokeObjectURL).toHaveBeenCalledTimes(2);
  });

  it('renders only the candidates explicitly presented by the Agent and keeps their order', async () => {
    const first = job('第一张');
    const second = job('第二张');
    const ws = workspace([first, second, job('不展示')]);
    const item = presentationReceipt(
      [second.candidates[0]!.id, first.candidates[0]!.id],
      '这两张按动作顺序查看',
    );
    const readImagePreview = vi.fn(async () => ({
      bytes: new Uint8Array([1]),
      mediaType: 'image/png' as const,
      sha256: 'a'.repeat(64),
    }));
    const bridge = {
      mediaGeneration: { getWorkspace: async () => ws },
      artifacts: { readImagePreview },
    } as unknown as ProjectSpaceBridge;

    expect(hasConversationMediaPresentation([item])).toBe(true);
    expect(conversationMediaPresentation(item, ws)?.entries.map((entry) => entry.job.id)).toEqual([
      '第二张',
      '第一张',
    ]);
    render(
      <ConversationMediaProvider bridge={bridge} projectId="project" enabled>
        <ConversationMediaPresentation item={item} />
      </ConversationMediaProvider>,
    );
    expect(await screen.findByText('这两张按动作顺序查看')).toBeTruthy();
    const images = await screen.findAllByRole('img');
    expect(images.map((image) => image.getAttribute('alt'))).toEqual([
      '第二张 · 候选 1',
      '第一张 · 候选 1',
    ]);
    expect(screen.queryByRole('img', { name: '不展示 · 候选 1' })).toBeNull();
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
    expect(screen.getByText('正在生成')).toBeTruthy();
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

it('compares the persisted cropped input and refuses unbound or foreign references', async () => {
  const id = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const source = job(id(1));
  source.candidates[0] = { ...source.candidates[0]!, id: id(2), artifactId: id(3) };
  const result = { ...job(id(4)), targetType: 'character' as const, targetId: 'xiaolin' };
  const crop = {
    x: 0,
    y: 0,
    width: 30,
    height: 30,
    sourceWidth: 100,
    sourceHeight: 100,
    purpose: 'face',
    artifactId: id(5),
    sha256: 'b'.repeat(64),
  };
  const ref = {
    candidateId: id(2),
    sourceJobId: id(1),
    artifactId: id(3),
    sha256: 'a'.repeat(64),
    targetId: 'xiaolin',
    lookId: 'workwear',
    visualVersionId: id(6),
    crop,
  };
  result.contextSnapshot = {
    characterReference: ref,
    lookId: ref.lookId,
    visualVersionId: ref.visualVersionId,
    workflowInputArtifacts: [
      { nodeId: '4', inputName: 'image', artifactId: id(3), expectedSha256: ref.sha256, crop },
    ],
  };
  const ws = workspace([source, result]);
  expect(conversationMediaReference(result, ws)).toMatchObject({
    artifactId: id(5),
    sha256: crop.sha256,
  });
  expect(conversationMediaReference(result, { ...ws, projectId: 'foreign' })).toBeNull();
  expect(
    conversationMediaReference(
      { ...result, contextSnapshot: { ...result.contextSnapshot, workflowInputArtifacts: [] } },
      ws,
    ),
  ).toBeNull();
  expect(conversationMediaReference(result, workspace([result]))).toBeNull();
  const readImagePreview = vi.fn(async (_project: string, artifactId: string) => ({
    bytes: new Uint8Array([1]),
    mediaType: 'image/png',
    sha256: artifactId === crop.artifactId ? crop.sha256 : 'a'.repeat(64),
  }));
  const bridge = {
    mediaGeneration: { getWorkspace: async () => ws },
    artifacts: { readImagePreview },
  } as unknown as ProjectSpaceBridge;
  render(
    <ConversationMediaProvider bridge={bridge} projectId="project" enabled>
      <ConversationMediaResults items={[receipt(result.id)]} />
    </ConversationMediaProvider>,
  );
  await waitFor(() =>
    expect(screen.getByRole('img', { name: '实际使用的裁切参考图' })).toBeTruthy(),
  );
  expect(screen.getByText('生成候选')).toBeTruthy();
  expect(readImagePreview).toHaveBeenCalledWith('project', crop.artifactId);
  expect(readImagePreview).not.toHaveBeenCalledWith('project', ref.artifactId);
});

it('recognizes persisted crop-only tool receipts using the truncated public name', () => {
  const crop = {
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    sourceWidth: 20,
    sourceHeight: 20,
    purpose: 'face',
    artifactId: '10000000-0000-4000-8000-000000000001',
    sha256: 'a'.repeat(64),
  };
  const item = {
    kind: 'tool',
    name: 'mcp__narrativeos__media_generation_crop_reference_i_d33a7e634810',
    input: { artifactId: 'original', expectedSha256: 'source-hash' },
    output: JSON.stringify({ sourceArtifactId: 'original', sourceSha256: 'source-hash', crop }),
  };
  expect(hasConversationMedia([item])).toBe(true);
  expect(conversationMediaCrops([item, item])).toEqual([
    { artifactId: crop.artifactId, sha256: crop.sha256 },
  ]);
  expect(conversationMediaCrops([{ ...item, status: 'error' }])).toEqual([]);
  expect(
    conversationMediaCrops([{ ...item, input: { ...item.input, artifactId: 'other' } }]),
  ).toEqual([]);
});
