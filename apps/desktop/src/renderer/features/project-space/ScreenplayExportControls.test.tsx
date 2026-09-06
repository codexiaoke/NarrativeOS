// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  ScreenplayWorkspaceBridge,
  SeriesCreativeDocumentContext,
} from '@narrativeos/contracts';
import { ScreenplayExportControls } from './ScreenplayExportControls';
afterEach(cleanup);
describe('screenplay export controls', () => {
  it('exports only the selected episode and treats cancellation as a neutral result', async () => {
    const context = {
      project: { projectId: crypto.randomUUID() },
      screenplays: [1, 2].map((episodeNumber) => ({
        documentId: crypto.randomUUID(),
        current: { versionId: crypto.randomUUID(), versionNumber: 3, content: { episodeNumber } },
      })),
    } as unknown as SeriesCreativeDocumentContext;
    const exportDocument = vi.fn().mockResolvedValue({ status: 'cancelled' });
    render(
      <ScreenplayExportControls
        context={context}
        bridge={{ exportDocument } as unknown as ScreenplayWorkspaceBridge}
      />,
    );
    fireEvent.change(screen.getByLabelText('导出范围'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: '导出 Word' }));
    await waitFor(() =>
      expect(
        (screen.getByRole('button', { name: '导出 Word' }) as HTMLButtonElement).disabled,
      ).toBe(false),
    );
    expect(exportDocument).toHaveBeenCalledWith({
      projectId: context.project.projectId,
      format: 'docx',
      episodes: [{ episodeNumber: 2, versionId: context.screenplays[1]!.current.versionId }],
    });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });
});
