import { useEffect, useRef, useState } from 'react';
import type { ScreenplayTextTarget, ScreenplayWorkspaceBridge } from '@narrativeos/contracts';
import css from './ScreenplayWorkspace.module.css';

type Target = Omit<ScreenplayTextTarget, 'startOffset' | 'endOffset'>;

export function ScreenplayTextEditor({
  bridge,
  target,
  onSaved,
  maximum = 8_000,
  initialInstruction = '',
  initialSelection,
}: {
  readonly bridge: ScreenplayWorkspaceBridge;
  readonly target: Target;
  readonly onSaved: () => void;
  readonly maximum?: number;
  readonly initialInstruction?: string;
  readonly initialSelection?:
    { readonly startOffset: number; readonly endOffset: number } | undefined;
}) {
  const paragraph = useRef<HTMLParagraphElement>(null);
  const run = useRef<string | null>(null);
  const idempotency = useRef({ intent: '', key: '' });
  const [selection, setSelection] = useState<{ start: number; end: number } | null>(null);
  const [editing, setEditing] = useState<ScreenplayTextTarget | null>(
    initialSelection ? { ...target, ...initialSelection } : null,
  );
  const [text, setText] = useState(
    initialSelection
      ? target.expectedText.slice(initialSelection.startOffset, initialSelection.endOffset)
      : '',
  );
  const [instruction, setInstruction] = useState(initialInstruction);
  const [candidate, setCandidate] = useState<string | null>(null);
  const [busy, setBusy] = useState<'rewrite' | 'save' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<'manual' | 'ai'>(initialInstruction ? 'ai' : 'manual');

  useEffect(
    () => () => {
      if (run.current) void bridge.cancelRewrite(run.current).catch(() => undefined);
      run.current = null;
    },
    [bridge],
  );

  const selectText = () => {
    const selected = window.getSelection();
    const node = paragraph.current;
    if (!node || !selected?.rangeCount || selected.isCollapsed) {
      setSelection(null);
      return;
    }
    const range = selected.getRangeAt(0);
    if (!node.contains(range.startContainer) || !node.contains(range.endContainer)) {
      setSelection(null);
      return;
    }
    const prefix = range.cloneRange();
    prefix.selectNodeContents(node);
    prefix.setEnd(range.startContainer, range.startOffset);
    const start = prefix.toString().length;
    setSelection({ start, end: start + range.toString().length });
  };
  const open = () => {
    const range = selection ?? { start: 0, end: target.expectedText.length };
    setEditing({ ...target, startOffset: range.start, endOffset: range.end });
    setText(target.expectedText.slice(range.start, range.end));
    setCandidate(null);
    setError(null);
    setMode('manual');
  };
  const cancelRewrite = () => {
    const requestId = run.current;
    run.current = null;
    setBusy(null);
    if (requestId) void bridge.cancelRewrite(requestId).catch(() => undefined);
  };
  const rewrite = async () => {
    if (!editing || !instruction.trim() || busy) return;
    const requestId = crypto.randomUUID();
    run.current = requestId;
    setBusy('rewrite');
    setError(null);
    setCandidate(null);
    try {
      const result = await bridge.previewRewrite({ ...editing, requestId, instruction });
      if (run.current === requestId) setCandidate(result.replacement);
    } catch (failure) {
      if (run.current === requestId)
        setError(failure instanceof Error ? failure.message : '改写失败，请重试。');
    } finally {
      if (run.current === requestId) {
        run.current = null;
        setBusy(null);
      }
    }
  };
  const save = async (replacement: string) => {
    if (!editing || busy) return;
    setBusy('save');
    setError(null);
    // Reuse the same command after a response loss; a changed draft gets a new key.
    const intent = JSON.stringify({ ...editing, replacement });
    if (idempotency.current.intent !== intent)
      idempotency.current = { intent, key: crypto.randomUUID() };
    try {
      await bridge.editText({ ...editing, replacement, idempotencyKey: idempotency.current.key });
      setEditing(null);
      setSelection(null);
      onSaved();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '保存失败，已保留编辑内容。');
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className={css.textBlock}>
      <p ref={paragraph} onMouseUp={selectText} onKeyUp={selectText}>
        {target.expectedText}
      </p>
      {editing === null ? (
        <button
          className={css.editTrigger}
          type="button"
          onMouseDown={(event) => event.preventDefault()}
          onClick={open}
        >
          {selection ? '编辑选段 / AI 改写' : '编辑 / AI 改写'}
        </button>
      ) : (
        <section className={css.editor} aria-label="编辑剧本选段">
          <div className={css.toolbar}>
            <strong>
              编辑
              {editing.startOffset === 0 && editing.endOffset === editing.expectedText.length
                ? '本段'
                : '选段'}
            </strong>
            <small>采用后保存为新版本</small>
          </div>
          <div className={css.toolbar}>
            <button
              type="button"
              aria-pressed={mode === 'manual'}
              disabled={busy !== null}
              onClick={() => setMode('manual')}
            >
              手动编辑
            </button>
            <button
              type="button"
              aria-pressed={mode === 'ai'}
              disabled={busy !== null}
              onClick={() => setMode('ai')}
            >
              AI 改写
            </button>
          </div>
          {(editing.startOffset > 0 || editing.endOffset < editing.expectedText.length) && (
            <label>
              所选原文
              <blockquote>
                {editing.expectedText.slice(editing.startOffset, editing.endOffset)}
              </blockquote>
            </label>
          )}
          {mode === 'manual' ? (
            <>
              <label>
                修改内容
                <textarea
                  aria-label="修改内容"
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  rows={3}
                  maxLength={
                    maximum - editing.expectedText.length + editing.endOffset - editing.startOffset
                  }
                  disabled={busy === 'save'}
                />
              </label>
              <div className={css.toolbar}>
                <button
                  className={css.primary}
                  type="button"
                  disabled={
                    busy !== null ||
                    text === editing.expectedText.slice(editing.startOffset, editing.endOffset)
                  }
                  onClick={() => void save(text)}
                >
                  保存修改
                </button>
              </div>
            </>
          ) : (
            <div className={css.rewrite}>
              <label>
                改写要求
                <textarea
                  aria-label="改写要求"
                  value={instruction}
                  onChange={(event) => setInstruction(event.target.value)}
                  placeholder="例如：保留原意，让对白更含蓄，有潜台词"
                  rows={2}
                  maxLength={2_000}
                  disabled={busy !== null}
                />
              </label>
              <div className={css.toolbar}>
                {busy === 'rewrite' ? (
                  <>
                    <span role="status">正在改写选段…</span>
                    <button type="button" onClick={cancelRewrite}>
                      停止改写
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={busy !== null || !instruction.trim()}
                    onClick={() => void rewrite()}
                  >
                    AI 改写原文
                  </button>
                )}
              </div>
              {candidate !== null && (
                <>
                  <label>
                    改写预览
                    <textarea
                      aria-label="改写预览"
                      value={candidate}
                      onChange={(event) => setCandidate(event.target.value)}
                      rows={3}
                      maxLength={
                        maximum -
                        editing.expectedText.length +
                        editing.endOffset -
                        editing.startOffset
                      }
                      disabled={busy !== null}
                    />
                  </label>
                  <button
                    className={css.primary}
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void save(candidate)}
                  >
                    采用改写
                  </button>
                </>
              )}
            </div>
          )}
          <button
            type="button"
            disabled={busy === 'save'}
            onClick={() => {
              cancelRewrite();
              setEditing(null);
            }}
          >
            取消
          </button>
          {error && (
            <p className={css.error} role="alert">
              {error}
            </p>
          )}
        </section>
      )}
    </div>
  );
}
