// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  ScreenplayWorkspaceBridge,
  SeriesCreativeDocumentContext,
} from '@narrativeos/contracts';
import { ScreenplayVersions } from './ScreenplayVersions';

afterEach(cleanup);
const oldId = crypto.randomUUID(),
  currentId = crypto.randomUUID(),
  projectId = crypto.randomUUID();
const content = { title: '渡口', episodeNumber: 1, scenes: [], episodeObjective: '向父亲告别' };
const previous = {
  versionId: oldId,
  versionNumber: 1,
  content,
  dependencies: [],
  changeSummary: '底稿',
};
const context = {
  project: { projectId },
  characters: null,
  screenplays: [
    {
      documentId: crypto.randomUUID(),
      current: {
        ...previous,
        versionId: currentId,
        versionNumber: 2,
        content: { ...content, episodeObjective: '挽留父亲' },
      },
    },
  ],
  screenplayVersions: [previous, { ...previous, versionId: currentId, versionNumber: 2 }].map(
    (item) => ({ ...item, createdAt: '2026-09-06T08:00:00.000Z', episodeNumber: 1 }),
  ),
} as unknown as SeriesCreativeDocumentContext;

describe('screenplay version workspace', () => {
  it('loads and compares the old text before restoring with the current version guard', async () => {
    const readVersion = vi.fn().mockResolvedValue(previous),
      restoreVersion = vi
        .fn()
        .mockResolvedValue({ changed: true, document: { current: { versionNumber: 3 } } });
    const onSaved = vi.fn();
    render(
      <ScreenplayVersions
        context={context}
        bridge={{ readVersion, restoreVersion } as unknown as ScreenplayWorkspaceBridge}
        onSaved={onSaved}
      />,
    );
    await screen.findByText('本集目标：向父亲告别');
    expect(screen.getByText('本集目标：挽留父亲')).toBeDefined();
    expect(restoreVersion).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '恢复到 v1 的内容' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(restoreVersion).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId,
        episodeNumber: 1,
        versionId: oldId,
        expectedCurrentVersionId: currentId,
      }),
    );
    expect(screen.getByRole('status').textContent).toContain('新版本 v3');
  });
  it('shows a conflict and retains the selected comparison when restore fails', async () => {
    const restoreVersion = vi.fn().mockRejectedValue(new Error('CONFLICT: 已有新版本'));
    render(
      <ScreenplayVersions
        context={context}
        bridge={
          {
            readVersion: vi.fn().mockResolvedValue(previous),
            restoreVersion,
          } as unknown as ScreenplayWorkspaceBridge
        }
        onSaved={vi.fn()}
      />,
    );
    fireEvent.click(await screen.findByRole('button', { name: '恢复到 v1 的内容' }));
    expect((await screen.findByRole('alert')).textContent).toContain('已有新版本');
    expect(screen.getByText('本集目标：向父亲告别')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: '恢复到 v1 的内容' }));
    await waitFor(() => expect(restoreVersion).toHaveBeenCalledTimes(2));
    expect(restoreVersion.mock.calls[1]).toEqual(restoreVersion.mock.calls[0]);
  });
});
