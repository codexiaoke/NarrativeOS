// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  ScreenplayWorkspaceBridge,
  SeriesCreativeDocumentContext,
} from '@narrativeos/contracts';
import { ScreenplayQualityWorkspace } from './ScreenplayQualityWorkspace';

afterEach(cleanup);
const projectId = crypto.randomUUID(),
  versionId = crypto.randomUUID();
const context = {
  project: { projectId },
  screenplays: [1, 2].map((episodeNumber) => ({
    current: {
      versionId: episodeNumber === 1 ? crypto.randomUUID() : versionId,
      content: {
        episodeNumber,
        status: 'formal',
        scenes: [
          {
            sceneKey: 'dock',
            heading: `渡口第${episodeNumber}场`,
            elements: [
              {
                kind: 'action',
                text: episodeNumber === 2 ? '她把船票揉成一团。' : '她坐在船舱里。',
              },
            ],
          },
        ],
      },
    },
  })),
  screenplayQuality: { findings: [] },
} as unknown as SeriesCreativeDocumentContext;
const review = {
  reviewId: 'a'.repeat(64),
  projectId,
  screenplayVersionId: versionId,
  episodeNumber: 2,
  createdAt: '2026-09-06T08:00:00.000Z',
  modelId: 'qwen3.7-plus',
  accepted: true,
  scores: { dramaticDrive: 4 },
  issues: [
    {
      severity: 'suggestion',
      message: '明确揉碎船票的后果。',
      locations: [{ sceneKey: 'dock', elementIndex: 0, quote: '她把船票揉成一团。' }],
    },
  ],
};
describe('review issue repair preview', () => {
  it('locates the right episode even when scene keys repeat, then waits for adoption', async () => {
    const editText = vi.fn().mockResolvedValue({ changed: true }),
      previewRewrite = vi
        .fn()
        .mockResolvedValue({ replacement: '她把揉碎的船票塞进口袋，转身离开渡口。' });
    const bridge = {
      getReviews: vi.fn().mockResolvedValue([review]),
      editText,
      previewRewrite,
      cancelRewrite: vi.fn(),
    } as unknown as ScreenplayWorkspaceBridge;
    const onSaved = vi.fn();
    render(
      <ScreenplayQualityWorkspace context={context} bridge={bridge} onSaved={onSaved}>
        <p>检查明细</p>
      </ScreenplayQualityWorkspace>,
    );
    fireEvent.click(await screen.findByRole('button', { name: '定位原文 1' }));
    expect((screen.getByLabelText('修复场景') as HTMLSelectElement).value).toBe('2:dock');
    expect((screen.getByLabelText('改写要求') as HTMLTextAreaElement).value).toContain('揉碎船票');
    fireEvent.click(screen.getByRole('button', { name: 'AI 改写原文' }));
    await screen.findByLabelText('改写预览');
    expect(previewRewrite).toHaveBeenCalledWith(
      expect.objectContaining({
        episodeNumber: 2,
        expectedCurrentVersionId: versionId,
        expectedText: '她把船票揉成一团。',
      }),
    );
    expect(editText).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '采用改写' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
  });
  it('keeps the original repair version when new content arrives and does not certify it with the old review', async () => {
    const bridge = {
      getReviews: vi.fn().mockResolvedValue([review]),
      cancelRewrite: vi.fn(),
    } as unknown as ScreenplayWorkspaceBridge;
    const view = render(
      <ScreenplayQualityWorkspace context={context} bridge={bridge} onSaved={vi.fn()}>
        <p>检查</p>
      </ScreenplayQualityWorkspace>,
    );
    fireEvent.click(await screen.findByRole('button', { name: '定位原文 1' }));
    fireEvent.click(screen.getByRole('button', { name: '手动编辑' }));
    expect((screen.getByLabelText('修改内容') as HTMLTextAreaElement).value).toBe(
      '她把船票揉成一团。',
    );
    fireEvent.change(screen.getByLabelText('修改内容'), { target: { value: '未保存的编辑' } });
    const newer = structuredClone(context);
    newer.screenplays[1]!.current.versionId = crypto.randomUUID();
    view.rerender(
      <ScreenplayQualityWorkspace context={newer} bridge={bridge} onSaved={vi.fn()}>
        <p>检查</p>
      </ScreenplayQualityWorkspace>,
    );
    expect((await screen.findByRole('alert')).textContent).toContain('已有新版本');
    expect((screen.getByLabelText('修改内容') as HTMLTextAreaElement).value).toBe('未保存的编辑');
    await waitFor(() => expect(screen.queryByText('第 2 集 · 审读通过')).toBeNull());
  });
});
