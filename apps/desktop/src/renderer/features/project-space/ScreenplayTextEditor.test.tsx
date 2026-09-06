// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ScreenplayWorkspaceBridge } from '@narrativeos/contracts';
import { ScreenplayTextEditor } from './ScreenplayTextEditor';

afterEach(cleanup);
const target = {
  projectId: crypto.randomUUID(),
  episodeNumber: 1,
  expectedCurrentVersionId: crypto.randomUUID(),
  sceneKey: 'dock',
  elementIndex: 0,
  expectedText: '她握住船票，望向父亲。',
};
function setup() {
  const editText = vi.fn().mockResolvedValue({ changed: true });
  const previewRewrite = vi.fn().mockResolvedValue({ replacement: '抬眼看他' });
  const cancelRewrite = vi.fn().mockResolvedValue(undefined);
  const onSaved = vi.fn();
  const bridge = {
    editText,
    previewRewrite,
    cancelRewrite,
  } as unknown as ScreenplayWorkspaceBridge;
  const view = render(<ScreenplayTextEditor bridge={bridge} target={target} onSaved={onSaved} />);
  return { editText, previewRewrite, cancelRewrite, onSaved, ...view };
}
describe('screenplay selection editing', () => {
  it('captures the exact selection and previews AI output before any save', async () => {
    const { editText, previewRewrite, onSaved } = setup();
    const paragraph = screen.getByText(target.expectedText);
    const range = document.createRange();
    range.setStart(paragraph.firstChild!, 6);
    range.setEnd(paragraph.firstChild!, 10);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    fireEvent.mouseUp(paragraph);
    fireEvent.click(screen.getByRole('button', { name: '编辑选段 / AI 改写' }));
    expect((screen.getByLabelText('修改内容') as HTMLTextAreaElement).value).toBe('望向父亲');
    fireEvent.click(screen.getByRole('button', { name: 'AI 改写', exact: true }));
    fireEvent.change(screen.getByLabelText('改写要求'), { target: { value: '写得克制一点' } });
    fireEvent.click(screen.getByRole('button', { name: 'AI 改写原文' }));
    await screen.findByLabelText('改写预览');
    expect(previewRewrite).toHaveBeenCalledWith(
      expect.objectContaining({
        ...target,
        startOffset: 6,
        endOffset: 10,
        instruction: '写得克制一点',
      }),
    );
    expect(editText).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '采用改写' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(editText).toHaveBeenCalledWith(
      expect.objectContaining({
        ...target,
        startOffset: 6,
        endOffset: 10,
        replacement: '抬眼看他',
      }),
    );
  });
  it('keeps failed manual edits and the same idempotency key when retrying', async () => {
    const { editText } = setup();
    editText.mockRejectedValueOnce(new Error('保存响应丢失'));
    fireEvent.click(screen.getByRole('button', { name: '编辑 / AI 改写' }));
    fireEvent.change(screen.getByLabelText('修改内容'), {
      target: { value: '她把船票递给父亲。' },
    });
    fireEvent.click(screen.getByRole('button', { name: '保存修改' }));
    await screen.findByRole('alert');
    expect((screen.getByLabelText('修改内容') as HTMLTextAreaElement).value).toBe(
      '她把船票递给父亲。',
    );
    fireEvent.click(screen.getByRole('button', { name: '保存修改' }));
    await waitFor(() => expect(editText).toHaveBeenCalledTimes(2));
    expect(editText.mock.calls[0]).toEqual(editText.mock.calls[1]);
  });
  it('cancels pending generation and ignores a late result', async () => {
    const { previewRewrite, cancelRewrite, editText } = setup();
    let finish!: (value: { replacement: string }) => void;
    previewRewrite.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    fireEvent.click(screen.getByRole('button', { name: '编辑 / AI 改写' }));
    fireEvent.click(screen.getByRole('button', { name: 'AI 改写', exact: true }));
    fireEvent.change(screen.getByLabelText('改写要求'), { target: { value: '更含蓄' } });
    fireEvent.click(screen.getByRole('button', { name: 'AI 改写原文' }));
    fireEvent.click(screen.getByRole('button', { name: '停止改写' }));
    await act(async () => {
      finish({ replacement: '过期候选' });
    });
    expect(cancelRewrite).toHaveBeenCalledOnce();
    expect(screen.queryByLabelText('改写预览')).toBeNull();
    expect(editText).not.toHaveBeenCalled();
  });
});
