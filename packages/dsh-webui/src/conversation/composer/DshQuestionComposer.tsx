import { useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import clsx from 'clsx';
import type { RuntimeQuestionAnswer, RuntimeQuestionItem } from '@narrativeos/runtime-contracts';
import {
  Button,
  IconCheckOutline14,
  IconChevronDownOutline14,
  IconChevronLeftOutline14,
  IconChevronRightOutline14,
  IconChevronUpOutline14,
  IconCloseOutline16,
  IconEditOutline16,
  MarkdownText,
} from '../../primitives/index.ts';
import css from './QuestionComposer.module.css';

interface DraftAnswer {
  selected: string[];
  custom: string;
  skipped: boolean;
}

export interface DshQuestionComposerProps {
  requestId: string;
  questions: readonly RuntimeQuestionItem[];
  onAnswer(requestId: string, answer: RuntimeQuestionAnswer): Promise<void>;
  onCancel(requestId: string): Promise<void>;
}

/** Callback adapter over DSH's official user-question composer takeover. */
export function DshQuestionComposer(props: DshQuestionComposerProps) {
  const review = planReviewOf(props.questions);
  return review === undefined ? (
    <QuestionFlow key={props.requestId} {...props} />
  ) : (
    <PlanReviewFlow key={props.requestId} {...props} review={review} />
  );
}

function QuestionFlow(props: DshQuestionComposerProps) {
  const [index, setIndex] = useState(0);
  const [drafts, setDrafts] = useState<DraftAnswer[]>(() =>
    props.questions.map(() => ({
      selected: [],
      custom: '',
      skipped: false,
    })),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [minimized, setMinimized] = useState(false);
  const focusedQuestions = useRef(new Set<number>());
  const question = props.questions[index] as RuntimeQuestionItem;
  const draft = drafts[index] as DraftAnswer;
  const hasOptions = (question.options?.length ?? 0) > 0;
  const answered = (item: DraftAnswer): boolean =>
    item.selected.length > 0 || item.custom.trim() !== '';
  const completed = (item: DraftAnswer): boolean => answered(item) || item.skipped;

  const cancel = (): void => {
    setBusy(true);
    setError(null);
    void props.onCancel(props.requestId).catch((cause: unknown) => {
      setBusy(false);
      setError(errorText(cause));
    });
  };
  const updateDraft = (update: (current: DraftAnswer) => DraftAnswer): void => {
    setDrafts((current) =>
      current.map((item, itemIndex) => (itemIndex === index ? update(item) : item)),
    );
    setError(null);
  };
  const choose = (label: string): void => {
    updateDraft((current) =>
      question.multiSelect === true
        ? {
            ...current,
            selected: current.selected.includes(label)
              ? current.selected.filter((item) => item !== label)
              : [...current.selected, label],
            skipped: false,
          }
        : { selected: [label], custom: '', skipped: false },
    );
    if (question.multiSelect !== true && index < props.questions.length - 1)
      setIndex((current) => current + 1);
  };
  const submit = (values: DraftAnswer[]): void => {
    const missing = values.findIndex((item) => !completed(item));
    if (missing >= 0) {
      setIndex(missing);
      setError('请完成或跳过每个问题。');
      return;
    }
    const answer: RuntimeQuestionAnswer = {
      answers: props.questions.map((item, itemIndex) => {
        const value = values[itemIndex] as DraftAnswer;
        if (value.skipped) return { id: item.id, selected: [] };
        const custom = value.custom.trim();
        return {
          id: item.id,
          selected: custom === '' || item.multiSelect === true ? value.selected : [],
          ...(custom === '' ? {} : { custom }),
        };
      }),
    };
    setBusy(true);
    setError(null);
    void props.onAnswer(props.requestId, answer).catch((cause: unknown) => {
      setBusy(false);
      setError(errorText(cause));
    });
  };
  const continueFlow = (): void => {
    if (!answered(draft)) {
      setError('请选择或填写答案。');
      return;
    }
    if (index < props.questions.length - 1) {
      setIndex((current) => current + 1);
      setError(null);
      return;
    }
    submit(drafts);
  };
  const draftCustom = (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>): void => {
    const value = event.target.value;
    updateDraft((current) => ({
      ...current,
      selected: question.multiSelect === true ? current.selected : [],
      custom: value,
      skipped: false,
    }));
  };
  const continueFromCustom = (
    event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>,
  ): void => {
    if (event.key !== 'Enter' || event.shiftKey || isComposing(event)) return;
    event.preventDefault();
    continueFlow();
  };
  const skip = (): void => {
    const next = drafts.map((item, itemIndex) =>
      itemIndex === index ? { selected: [], custom: '', skipped: true } : item,
    );
    setDrafts(next);
    setError(null);
    if (index < props.questions.length - 1) setIndex((current) => current + 1);
    else submit(next);
  };

  return (
    <div className={css.frame} data-question-key={props.requestId}>
      <section
        className={clsx(css.card, minimized && css.cardMinimized)}
        aria-labelledby={`question-${props.requestId}-${String(index)}`}
      >
        <header className={css.header}>
          <div className={css.headingBlock}>
            {question.header !== undefined && <div className={css.eyebrow}>{question.header}</div>}
            <h2 className={css.title} id={`question-${props.requestId}-${String(index)}`}>
              {question.question}
            </h2>
          </div>
          <div className={css.headerActions}>
            <button
              type="button"
              className={css.iconButton}
              aria-label={minimized ? '展开' : '收起'}
              aria-expanded={!minimized}
              disabled={busy}
              onClick={() => {
                setMinimized((current) => !current);
              }}
            >
              {minimized ? <IconChevronUpOutline14 /> : <IconChevronDownOutline14 />}
            </button>
            <button
              type="button"
              className={css.iconButton}
              aria-label="取消"
              disabled={busy}
              onClick={cancel}
            >
              <IconCloseOutline16 />
            </button>
          </div>
        </header>
        {!minimized && (
          <>
            <div className={css.body} data-question-scroll>
              {question.detail !== undefined && (
                <div className={css.detail}>
                  <MarkdownText text={question.detail} />
                </div>
              )}
              <div
                className={css.options}
                role={question.multiSelect === true ? 'group' : 'radiogroup'}
              >
                {(question.options ?? []).map((option, optionIndex) => {
                  const selected = draft.selected.includes(option.label);
                  const display = parseRecommendedLabel(option.label);
                  return (
                    <button
                      type="button"
                      key={`${option.label}-${String(optionIndex)}`}
                      className={clsx(
                        css.option,
                        selected && question.multiSelect !== true && css.optionSelected,
                      )}
                      role={question.multiSelect === true ? 'checkbox' : 'radio'}
                      aria-checked={selected}
                      disabled={busy}
                      onClick={() => {
                        choose(option.label);
                      }}
                    >
                      {question.multiSelect === true ? (
                        <span
                          className={clsx(css.checkbox, selected && css.checkboxChecked)}
                          aria-hidden="true"
                        >
                          {selected && <IconCheckOutline14 size={12} />}
                        </span>
                      ) : (
                        <span className={css.number}>{optionIndex + 1}</span>
                      )}
                      <span className={css.optionCopy}>
                        <span className={css.optionLine}>
                          <span className={css.optionLabel}>{display.label}</span>
                          {display.recommended && <span className={css.badge}>推荐</span>}
                          {option.description !== undefined && (
                            <span className={css.description}>{option.description}</span>
                          )}
                        </span>
                      </span>
                    </button>
                  );
                })}
                {hasOptions ? (
                  <div className={clsx(css.customRow, draft.custom !== '' && css.customRowActive)}>
                    {question.multiSelect === true ? (
                      <span
                        className={clsx(css.checkbox, draft.custom !== '' && css.checkboxChecked)}
                        aria-hidden="true"
                      >
                        {draft.custom !== '' && <IconCheckOutline14 size={12} />}
                      </span>
                    ) : (
                      <span className={css.number} aria-hidden="true">
                        <IconEditOutline16 size={12} />
                      </span>
                    )}
                    <input
                      className={css.customInput}
                      value={draft.custom}
                      disabled={busy}
                      placeholder="输入其他答案"
                      onChange={draftCustom}
                      onKeyDown={continueFromCustom}
                    />
                  </div>
                ) : (
                  <textarea
                    autoFocus={!focusedQuestions.current.has(index)}
                    className={css.customTextarea}
                    value={draft.custom}
                    disabled={busy}
                    rows={2}
                    placeholder="输入你的答案"
                    onFocus={() => {
                      focusedQuestions.current.add(index);
                    }}
                    onChange={draftCustom}
                    onKeyDown={continueFromCustom}
                  />
                )}
              </div>
            </div>
            <footer className={css.footer}>
              <div className={css.pager}>
                <button
                  type="button"
                  className={css.iconButton}
                  aria-label="上一个"
                  disabled={index === 0 || busy}
                  onClick={() => {
                    setIndex(index - 1);
                    setError(null);
                  }}
                >
                  <IconChevronLeftOutline14 />
                </button>
                <span className={css.progress}>
                  {index + 1} / {props.questions.length}
                </span>
                <button
                  type="button"
                  className={css.iconButton}
                  aria-label="下一个"
                  disabled={index === props.questions.length - 1 || busy}
                  onClick={() => {
                    setIndex(index + 1);
                    setError(null);
                  }}
                >
                  <IconChevronRightOutline14 />
                </button>
              </div>
              <div className={css.feedback} role="status">
                {error}
              </div>
              <div className={css.footerActions}>
                <Button variant="outline" disabled={busy} onClick={skip}>
                  跳过
                </Button>
                <Button
                  variant="primary"
                  disabled={busy || !answered(draft)}
                  onClick={continueFlow}
                >
                  {busy ? '正在提交' : index === props.questions.length - 1 ? '提交' : '下一个'}
                </Button>
              </div>
            </footer>
          </>
        )}
      </section>
    </div>
  );
}

interface PlanReview {
  item: RuntimeQuestionItem;
  approve: string;
  decline?: string;
}

function PlanReviewFlow(props: DshQuestionComposerProps & { review: PlanReview }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const settle = (operation: Promise<void>): void => {
    setBusy(true);
    setError(null);
    void operation.catch((cause: unknown) => {
      setBusy(false);
      setError(errorText(cause));
    });
  };
  const answer = (label: string): void => {
    settle(
      props.onAnswer(props.requestId, {
        answers: [{ id: props.review.item.id, selected: [label] }],
      }),
    );
  };
  return (
    <div className={css.frame} data-plan-review-key={props.requestId}>
      <section className={clsx(css.card, css.planCard)} aria-label={props.review.item.question}>
        <div className={css.planStrip}>
          <span className={css.planDot} />
          等待审阅计划
        </div>
        <div className={css.planBody}>
          <MarkdownText text={props.review.item.detail ?? ''} />
        </div>
        <div className={css.planFooter}>
          <div className={css.feedback} role="status">
            {error}
          </div>
          <div className={css.footerActions}>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => {
                settle(props.onCancel(props.requestId));
              }}
            >
              继续讨论
            </Button>
            {props.review.decline !== undefined && (
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => {
                  answer(props.review.decline as string);
                }}
              >
                拒绝
              </Button>
            )}
            <Button
              variant="primary"
              disabled={busy}
              onClick={() => {
                answer(props.review.approve);
              }}
            >
              批准计划
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}

function planReviewOf(questions: readonly RuntimeQuestionItem[]): PlanReview | undefined {
  if (questions.length !== 1) return undefined;
  const item = questions[0];
  if (
    item?.intent?.kind !== 'plan-review' ||
    item.detail === undefined ||
    item.multiSelect === true
  )
    return undefined;
  const options = item.options ?? [];
  const approve = options.find((option) => option.label === item.intent?.approve)?.label;
  if (approve === undefined) return undefined;
  const decline = options.find((option) => option.label !== approve)?.label;
  return { item, approve, ...(decline === undefined ? {} : { decline }) };
}

export function parseRecommendedLabel(label: string): { label: string; recommended: boolean } {
  const suffix = /\s*(?:\((?:recommended|推荐)\)|（(?:recommended|推荐)）)\s*$/i;
  return suffix.test(label)
    ? { label: label.replace(suffix, ''), recommended: true }
    : { label, recommended: false };
}

function isComposing(event: KeyboardEvent<HTMLTextAreaElement | HTMLInputElement>): boolean {
  // keyCode 229 is the legacy IME-composition signal.
  return event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229;
}

function errorText(value: unknown): string {
  return value instanceof Error ? value.message : String(value);
}
