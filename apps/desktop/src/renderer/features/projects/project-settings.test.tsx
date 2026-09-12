// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { ProjectDetails } from '@narrativeos/contracts';
import { ProjectSettingsCard, type ProjectSettingsBridge } from './ProjectSettingsCard';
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

test.each([false, true])(
  'streaming parent renders do not repeat settings reads (failure=%s)',
  async (failure) => {
    const getSettings = vi.fn<ProjectSettingsBridge['getSettings']>();
    if (failure) getSettings.mockRejectedValue(new Error('KERNEL_TIMEOUT'));
    else getSettings.mockResolvedValue({ project, revision: 0 });
    const updateSettings = vi.fn<ProjectSettingsBridge['updateSettings']>();
    const view = (contentRevision = 0) => (
      <ProjectSettingsCard
        bridge={{ getSettings, updateSettings }}
        projectId={project.projectId}
        contentRevision={contentRevision}
        onSaved={() => {}}
      />
    );
    const { rerender } = render(view());
    if (failure) await screen.findByRole('alert');
    else await screen.findByText(project.name);
    for (let i = 0; i < 50; i++) rerender(view());
    expect(getSettings).toHaveBeenCalledTimes(1);
    rerender(view(1));
    await waitFor(() => expect(getSettings).toHaveBeenCalledTimes(2));
  },
);

test('edits name and duration with a minimal patch and reuses the command after a lost response', async () => {
  let current = { project, revision: 0 };
  const getSettings = vi.fn(async () => current);
  const updateSettings = vi.fn<ProjectSettingsBridge['updateSettings']>();
  updateSettings.mockRejectedValueOnce(new Error('KERNEL_TIMEOUT: 响应未返回'));
  updateSettings.mockImplementationOnce(async (input) => {
    current = {
      revision: 1,
      project: {
        ...project,
        name: input.patch.name!,
        deliveryClassification: {
          ...project.deliveryClassification,
          structure: { kind: 'series', targetEpisodeCount: 24, targetEpisodeDurationSeconds: 120 },
        },
      },
    };
    return { ...current, notice: '项目资料已更新，已有内容保留。' };
  });
  const onSaved = vi.fn();
  render(
    <ProjectSettingsCard
      bridge={{ getSettings, updateSettings }}
      projectId={project.projectId}
      onSaved={onSaved}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: '编辑基础信息' }));
  await screen.findByRole('button', { name: '保存基础信息' });
  fireEvent.change(screen.getByLabelText('项目名称'), { target: { value: '新项目名' } });
  fireEvent.change(screen.getByLabelText('每集时长（秒）'), { target: { value: '120' } });
  fireEvent.click(screen.getByRole('button', { name: '保存基础信息' }));
  await screen.findByRole('alert');
  expect(updateSettings.mock.calls[0]?.[0].patch).toEqual({
    name: '新项目名',
    deliveryClassification: {
      structure: { kind: 'series', targetEpisodeCount: 24, targetEpisodeDurationSeconds: 120 },
    },
  });
  fireEvent.click(screen.getByRole('button', { name: '保存基础信息' }));
  await screen.findByRole('status');
  expect(updateSettings.mock.calls[0]?.[0]).toEqual(updateSettings.mock.calls[1]?.[0]);
  expect(onSaved).toHaveBeenCalledOnce();
  expect(screen.getByText('新项目名')).toBeTruthy();
});
test('background refresh does not overwrite an open draft, and conflict keeps the draft for inspection', async () => {
  const getSettings = vi.fn(async () => ({ project, revision: 0 }));
  const updateSettings = vi
    .fn<ProjectSettingsBridge['updateSettings']>()
    .mockRejectedValue(new Error('CONFLICT: 最新资料已变化'));
  const bridge = { getSettings, updateSettings };
  const { rerender } = render(
    <ProjectSettingsCard bridge={bridge} projectId={project.projectId} onSaved={() => {}} />,
  );
  fireEvent.click(screen.getByRole('button', { name: '编辑基础信息' }));
  await screen.findByRole('button', { name: '保存基础信息' });
  fireEvent.change(screen.getByLabelText('项目名称'), { target: { value: '我的草稿' } });
  rerender(
    <ProjectSettingsCard
      bridge={bridge}
      projectId={project.projectId}
      contentRevision={2}
      onSaved={() => {}}
    />,
  );
  expect((screen.getByLabelText('项目名称') as HTMLInputElement).value).toBe('我的草稿');
  fireEvent.click(screen.getByRole('button', { name: '保存基础信息' }));
  await screen.findByRole('alert');
  expect((screen.getByLabelText('项目名称') as HTMLInputElement).value).toBe('我的草稿');
  fireEvent.click(screen.getByRole('button', { name: '取消编辑' }));
  await waitFor(() => expect(screen.queryByRole('button', { name: '保存基础信息' })).toBeNull());
});
