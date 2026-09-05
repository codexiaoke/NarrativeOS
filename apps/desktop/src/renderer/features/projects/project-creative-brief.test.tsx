// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  projectCreativeBriefSchema,
  type ProjectCreativeBriefVersion,
  type ProjectDetails,
} from '@narrativeos/contracts';
import { CreateProjectDialog } from './CreateProjectDialog';
import {
  ProjectCreativeBriefCard,
  type ProjectCreativeBriefBridge,
} from './ProjectCreativeBriefCard';

afterEach(cleanup);
const project: ProjectDetails = {
  createdAt: '2026-09-05T00:00:00.000Z',
  creationSource: 'blank',
  formatVersion: 1,
  name: '雾城来信',
  projectId: 'b899d28e-e9e5-4cb8-b45e-458944fa12f2',
  status: 'active',
  deliveryClassification: {
    aspectRatio: '9:16',
    contentFormTermId: 'nos.delivery.form.dynamic_comic',
    language: 'zh-CN',
    primaryPlatform: 'douyin',
    privacy: 'cloud-allowed',
    quality: 'standard',
    rights: 'original',
    structure: { kind: 'series', targetEpisodeCount: 24, targetEpisodeDurationSeconds: 90 },
    createdAt: '2026-09-05T00:00:00.000Z',
    createdBy: 'user',
    deliveryClassificationVersionId: 'b899d28e-e9e5-4cb8-b45e-458944fa12f2',
    projectId: 'b899d28e-e9e5-4cb8-b45e-458944fa12f2',
    provenance: 'user-confirmed',
    reason: '用户创建',
    reviewStatus: 'accepted',
    version: 1,
    vocabularyReleaseId: 'nos.core.creative:v1',
  },
};

describe('project creative brief', () => {
  it('submits every optional field and preserves the draft across wizard steps', () => {
    const onCreate = vi.fn();
    render(
      <CreateProjectDialog creating={false} error={null} onCancel={vi.fn()} onCreate={onCreate} />,
    );
    fireEvent.change(screen.getByLabelText('项目名称'), { target: { value: '雾城来信' } });
    fireEvent.click(screen.getByRole('button', { name: '下一步' }));
    fireEvent.click(screen.getByRole('button', { name: '下一步' }));
    const values = {
      项目简介: '  一封不可能抵达的信  ',
      创作目标: '让观众重新相信亲情',
      题材: '家庭悬疑',
      基调: '温暖克制',
      目标受众: '成年观众',
      '来源说明 / 已有素材摘要': '原作第一章：信在午夜抵达',
      内容要求: '保留祖母的视角',
      内容禁区: '不用失忆反转',
      视觉风格: '水墨与留白',
    };
    for (const [label, value] of Object.entries(values))
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    fireEvent.change(screen.getByLabelText('来源类型'), { target: { value: 'novel' } });
    fireEvent.change(screen.getByLabelText('表现形式'), { target: { value: '2d' } });
    fireEvent.click(screen.getByRole('button', { name: '上一步' }));
    fireEvent.click(screen.getByRole('button', { name: '下一步' }));
    expect((screen.getByLabelText('项目简介') as HTMLTextAreaElement).value).toBe(
      values['项目简介'],
    );
    const body = screen
      .getByRole('dialog')
      .querySelector<HTMLDivElement>('.create-project-dialog__body');
    if (body === null) throw new Error('Missing wizard body');
    body.scrollTop = 500;
    fireEvent.click(screen.getByRole('button', { name: '下一步' }));
    expect(body.scrollTop).toBe(0);
    expect(screen.getByText('不用失忆反转')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '创建项目' }));
    expect(onCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        creativeBrief: {
          synopsis: '一封不可能抵达的信',
          creativeGoal: '让观众重新相信亲情',
          genre: '家庭悬疑',
          tone: '温暖克制',
          targetAudience: '成年观众',
          sourceKind: 'novel',
          sourceNotes: '原作第一章：信在午夜抵达',
          requirements: '保留祖母的视角',
          exclusions: '不用失忆反转',
          presentation: '2d',
          visualStyle: '水墨与留白',
        },
      }),
    );
  });

  it('loads latest content before editing and reuses the same command after an uncertain save', async () => {
    let current: ProjectCreativeBriefVersion = {
      content: projectCreativeBriefSchema.parse({ synopsis: '旧简介' }),
      revision: 1,
      updatedAt: project.createdAt,
    };
    const open = vi.fn(async () => ({ ...project, creativeBrief: current }));
    const setCreativeBrief = vi.fn<ProjectCreativeBriefBridge['setCreativeBrief']>();
    const onSaved = vi.fn();
    render(
      <ProjectCreativeBriefCard
        bridge={{ open, setCreativeBrief }}
        projectId={project.projectId}
        onSaved={onSaved}
      />,
    );
    await screen.findByText('旧简介');
    current = {
      ...current,
      content: { ...current.content, synopsis: '其他窗口的最新简介' },
      revision: 2,
    };
    fireEvent.click(screen.getByRole('button', { name: '编辑创作简报' }));
    await screen.findByDisplayValue('其他窗口的最新简介');
    fireEvent.change(screen.getByLabelText('内容禁区'), { target: { value: '不用失忆反转' } });
    setCreativeBrief.mockRejectedValueOnce(new Error('KERNEL_TIMEOUT: 保存结果尚未返回'));
    setCreativeBrief.mockImplementationOnce(async (input) => {
      current = { content: input.content, revision: 3, updatedAt: project.createdAt };
      return current;
    });
    fireEvent.click(screen.getByRole('button', { name: '保存创作简报' }));
    await screen.findByRole('alert');
    expect((screen.getByLabelText('内容禁区') as HTMLTextAreaElement).value).toBe('不用失忆反转');
    fireEvent.click(screen.getByRole('button', { name: '保存创作简报' }));
    await screen.findByText('已保存，后续创作将读取最新简报。');
    expect(setCreativeBrief.mock.calls[0]?.[0]).toEqual(setCreativeBrief.mock.calls[1]?.[0]);
    expect(setCreativeBrief.mock.calls[0]?.[0].expectedRevision).toBe(2);
    expect(onSaved).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: '保存创作简报' })).toBeNull();
    await waitFor(() => expect(screen.getByText('不用失忆反转')).toBeTruthy());
  });

  it('merges concurrent changes without discarding the draft and saves against the latest revision', async () => {
    let current: ProjectCreativeBriefVersion = {
      content: projectCreativeBriefSchema.parse({ synopsis: '共同起点', genre: '悬疑' }),
      revision: 1,
      updatedAt: project.createdAt,
    };
    const open = vi.fn(async () => ({ ...project, creativeBrief: current }));
    const setCreativeBrief = vi
      .fn<ProjectCreativeBriefBridge['setCreativeBrief']>()
      .mockRejectedValueOnce(new Error('CONFLICT: 简报已修改'));
    setCreativeBrief.mockImplementationOnce(async (input) => {
      current = { content: input.content, revision: 3, updatedAt: project.createdAt };
      return current;
    });
    render(
      <ProjectCreativeBriefCard
        bridge={{ open, setCreativeBrief }}
        projectId={project.projectId}
        onSaved={vi.fn()}
      />,
    );
    await screen.findByText('共同起点');
    fireEvent.click(screen.getByRole('button', { name: '编辑创作简报' }));
    fireEvent.change(await screen.findByLabelText('项目简介'), { target: { value: '我的新简介' } });
    current = {
      ...current,
      content: { ...current.content, synopsis: '另一份简介', genre: '家庭悬疑' },
      revision: 2,
    };
    fireEvent.click(screen.getByRole('button', { name: '保存创作简报' }));
    fireEvent.click(await screen.findByRole('button', { name: '合并最新简报，保留我的修改' }));
    await screen.findByText('已合并最新简报，请核对内容后再次保存。');
    expect((screen.getByLabelText('项目简介') as HTMLTextAreaElement).value).toBe('我的新简介');
    expect((screen.getByLabelText('题材') as HTMLInputElement).value).toBe('家庭悬疑');
    fireEvent.click(screen.getByRole('button', { name: '保存创作简报' }));
    await screen.findByText('已保存，后续创作将读取最新简报。');
    expect(setCreativeBrief.mock.calls[1]?.[0]).toMatchObject({
      expectedRevision: 2,
      content: { synopsis: '我的新简介', genre: '家庭悬疑' },
    });
    expect(setCreativeBrief.mock.calls[1]?.[0].idempotencyKey).not.toBe(
      setCreativeBrief.mock.calls[0]?.[0].idempotencyKey,
    );
  });

  it('ignores an older background read that arrives while the editor is opening', async () => {
    const old: ProjectCreativeBriefVersion = {
      content: projectCreativeBriefSchema.parse({ synopsis: '旧简介' }),
      revision: 1,
      updatedAt: project.createdAt,
    };
    let resolveBackground!: (value: ProjectDetails) => void;
    let resolveEditor!: (value: ProjectDetails) => void;
    const open = vi
      .fn<ProjectCreativeBriefBridge['open']>()
      .mockResolvedValueOnce({ ...project, creativeBrief: old })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveBackground = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveEditor = resolve;
          }),
      );
    const setCreativeBrief = vi
      .fn<ProjectCreativeBriefBridge['setCreativeBrief']>()
      .mockRejectedValue(new Error('test save'));
    render(
      <ProjectCreativeBriefCard
        bridge={{ open, setCreativeBrief }}
        projectId={project.projectId}
        onSaved={vi.fn()}
      />,
    );
    await screen.findByText('旧简介');
    fireEvent(window, new Event('focus'));
    fireEvent.click(screen.getByRole('button', { name: '编辑创作简报' }));
    await act(async () => {
      resolveEditor({
        ...project,
        creativeBrief: { ...old, revision: 2, content: { ...old.content, synopsis: '最新简介' } },
      });
      resolveBackground({ ...project, creativeBrief: old });
    });
    await screen.findByDisplayValue('最新简介');
    fireEvent.click(screen.getByRole('button', { name: '保存创作简报' }));
    await screen.findByRole('alert');
    expect(setCreativeBrief.mock.calls[0]?.[0].expectedRevision).toBe(2);
  });

  it('keeps unsaved fields after a conflict and permits cancelling without writing', async () => {
    const setCreativeBrief = vi
      .fn<ProjectCreativeBriefBridge['setCreativeBrief']>()
      .mockRejectedValue(new Error('CONFLICT: 简报已修改，请重新打开'));
    const bridge = { open: vi.fn(async () => project), setCreativeBrief };
    render(
      <ProjectCreativeBriefCard bridge={bridge} projectId={project.projectId} onSaved={vi.fn()} />,
    );
    await waitFor(() =>
      expect(
        (screen.getByRole('button', { name: '补充创作简报' }) as HTMLButtonElement).disabled,
      ).toBe(false),
    );
    fireEvent.click(screen.getByRole('button', { name: '补充创作简报' }));
    fireEvent.change(await screen.findByLabelText('项目简介'), { target: { value: '我的草稿' } });
    fireEvent.click(screen.getByRole('button', { name: '保存创作简报' }));
    await screen.findByRole('alert');
    fireEvent(window, new Event('focus'));
    expect((screen.getByLabelText('项目简介') as HTMLTextAreaElement).value).toBe('我的草稿');
    fireEvent.click(screen.getByRole('button', { name: '取消编辑' }));
    expect(setCreativeBrief).toHaveBeenCalledOnce();
    expect(screen.queryByLabelText('项目简介')).toBeNull();
  });
});
