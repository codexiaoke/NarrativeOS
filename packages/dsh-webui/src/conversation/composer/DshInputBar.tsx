import { useEffect, useId, useRef, useState } from 'react';
import type { ClipboardEvent, CSSProperties, KeyboardEvent, MouseEvent, ReactNode } from 'react';
import clsx from 'clsx';
import {
  IconCheckOutline16,
  IconChevronDownOutline14,
  IconChevronRightOutline14,
  IconCodeOutline16,
  IconFolderOpenOutline16,
  IconGoalOutline16,
  IconLightOutline16,
  IconPaperclipOutline16,
  IconPlusOutline16,
  IconSendOutline16,
  IconStopFill16,
  Tooltip,
} from '../../primitives/index.ts';
import css from './InputBar.module.css';
import type {
  RuntimeCommandDescriptor,
  RuntimeModelDescriptor,
  RuntimeModelSelection,
  RuntimeReasoningEffort,
} from '@narrativeos/runtime-contracts';
import {
  DshComposerAttachments,
  type DshDraftImage,
} from '../attachment/DshComposerAttachments.tsx';
import { DshCommandMenu, filteredCommandCount } from './DshCommandMenu.tsx';
import { DshComposerAddMenu } from './DshComposerAddMenu.tsx';
import type { DshComposerAddMenuGroup } from './DshComposerAddMenu.tsx';
import { resolveModelSubmenuSide } from './model-menu-placement.ts';

export interface DshInputBarProps {
  value: string;
  placeholder: string;
  running: boolean;
  queueing?: boolean;
  disabled?: boolean;
  variant?: 'composer' | 'hero';
  ariaLabel?: string;
  rightItems?: ReactNode;
  footer?: ReactNode;
  workspacePickerOpen?: boolean;
  sessionId?: string | null;
  onChange(value: string): void;
  onSubmit(): void;
  onStop?(): void;
  onOpenCommands?(): void;
  commands?: readonly RuntimeCommandDescriptor[];
  commandsLoading?: boolean;
  commandsError?: string | null;
  attachments?: readonly DshDraftImage[];
  canAcceptImages?: boolean;
  onAddImages?(files: readonly File[]): void;
  onRemoveImage?(id: string): void;
  onRequestWorkspace?(): void;
  onChooseWorkspace?(): void;
  additionalAddMenuGroups?: readonly DshComposerAddMenuGroup[];
  onAdditionalAddAction?(id: string): void;
  submitShortcut?: 'enter' | 'mod-enter';
}

export interface DshModelSelectProps {
  ariaLabel: string;
  disabled?: boolean;
  models: readonly RuntimeModelDescriptor[];
  selection: RuntimeModelSelection;
  onChange(selection: RuntimeModelSelection): void;
}

const DEFAULT_GEOMETRY = {
  '--dsh-composer-card-max-width': '780px',
  '--dsh-composer-side-clearance': '16px',
  '--dsh-composer-text-max-height': '336px',
} as CSSProperties;

const HORIZONTAL_CLIPPING_OVERFLOWS = new Set(['auto', 'clip', 'hidden', 'scroll']);

function findHorizontalClippingAncestor(element: HTMLElement | null): HTMLElement | null {
  let ancestor = element?.parentElement ?? null;
  while (ancestor !== null && ancestor !== document.body) {
    if (HORIZONTAL_CLIPPING_OVERFLOWS.has(getComputedStyle(ancestor).overflowX)) return ancestor;
    ancestor = ancestor.parentElement;
  }
  return null;
}

/**
 * NarrativeOS event adapter for the copied DSH InputBar presentation.
 *
 * The DOM and class geometry follow DSH's resident composer. Input state and
 * commands stay behind plain callbacks so this fork does not pull the Cordis
 * input machine into the enterprise Renderer boundary.
 */
export function DshInputBar({
  value,
  placeholder,
  running,
  queueing = false,
  disabled = false,
  variant = 'composer',
  ariaLabel = '发送消息',
  rightItems,
  footer,
  workspacePickerOpen = false,
  sessionId = null,
  onChange,
  onSubmit,
  onStop,
  onOpenCommands,
  commands = [],
  commandsLoading = false,
  commandsError = null,
  attachments = [],
  canAcceptImages = false,
  onAddImages,
  onRemoveImage,
  onRequestWorkspace,
  onChooseWorkspace,
  additionalAddMenuGroups = [],
  onAdditionalAddAction,
  submitShortcut = 'enter',
}: DshInputBarProps) {
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const mirrorRef = useRef<HTMLDivElement>(null);
  const composingRef = useRef(false);
  const imagePickerRef = useRef<HTMLInputElement>(null);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [commandsOpen, setCommandsOpen] = useState(false);
  const [activeCommand, setActiveCommand] = useState(0);
  const empty = value.trim() === '' && attachments.length === 0;
  const workspaceTrigger = disabled && onRequestWorkspace !== undefined;
  const textareaDisabled = disabled && !workspaceTrigger;
  const canSubmit = !disabled && !empty;
  const hasDraft = value !== '';

  const keepFocus = (event: MouseEvent<HTMLButtonElement>): void => {
    event.preventDefault();
    inputRef.current?.focus({ preventScroll: true });
  };

  const commandQuery = value.startsWith('/') && !value.slice(1).includes(' ') ? value.slice(1) : '';
  const commandCount = filteredCommandCount(commands, commandQuery);

  useEffect(() => {
    if (!commandsOpen && !addMenuOpen) return;
    const close = (event: PointerEvent): void => {
      const card = inputRef.current?.closest('[data-composer-card]');
      if (event.target instanceof Node && card?.contains(event.target) === true) return;
      setCommandsOpen(false);
      setAddMenuOpen(false);
    };
    document.addEventListener('pointerdown', close, true);
    return () => {
      document.removeEventListener('pointerdown', close, true);
    };
  }, [addMenuOpen, commandsOpen]);

  useEffect(() => {
    const input = inputRef.current;
    if (disabled || input === null) return;
    input.focus({ preventScroll: true });
    revealSelection(input, scrollRef.current, mirrorRef.current);
  }, [disabled, sessionId]);

  useEffect(() => {
    const input = inputRef.current;
    if (disabled || !hasDraft || input === null) return;
    revealSelection(input, scrollRef.current, mirrorRef.current);
  }, [disabled, hasDraft]);

  useEffect(() => {
    const scroll = scrollRef.current;
    if (scroll === null) return;
    const handleWheel = (event: WheelEvent): void => {
      const conversation = scroll.closest('[data-conversation-scroll]');
      if (!(conversation instanceof HTMLElement) || event.deltaY === 0) return;
      const atStart = scroll.scrollTop <= 0;
      const atEnd = scroll.scrollTop + scroll.clientHeight >= scroll.scrollHeight - 1;
      if ((event.deltaY < 0 && !atStart) || (event.deltaY > 0 && !atEnd)) return;
      event.preventDefault();
      conversation.scrollTop += event.deltaY;
    };
    scroll.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      scroll.removeEventListener('wheel', handleWheel);
    };
  }, []);

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (workspaceTrigger) {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        onRequestWorkspace?.();
      }
      return;
    }
    if (addMenuOpen && event.key === 'Escape') {
      event.preventDefault();
      setAddMenuOpen(false);
      return;
    }
    if (commandsOpen) {
      if (event.key === 'Escape') {
        event.preventDefault();
        setCommandsOpen(false);
        return;
      }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        if (commandCount > 0) {
          const delta = event.key === 'ArrowDown' ? 1 : -1;
          setActiveCommand((current) => (current + delta + commandCount) % commandCount);
        }
        return;
      }
      if (event.key === 'Enter' && commandCount > 0 && !event.shiftKey) {
        event.preventDefault();
        const normalized = commandQuery.trim().toLowerCase();
        const filtered = commands.filter(
          (command) =>
            normalized.length === 0 ||
            command.name.toLowerCase().includes(normalized) ||
            command.description.toLowerCase().includes(normalized),
        );
        const selected = filtered[activeCommand];
        if (selected !== undefined) selectCommand(selected);
        return;
      }
    }
    if (event.key !== 'Enter' || event.shiftKey) return;
    const submitKey = submitShortcut === 'mod-enter' ? event.metaKey || event.ctrlKey : true;
    if (!submitKey) return;
    // keyCode 229 is the legacy IME signal emitted by some Chromium input methods.
    if (composingRef.current || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)
      return;
    event.preventDefault();
    if (!event.repeat && canSubmit) onSubmit();
  };

  const selectCommand = (command: RuntimeCommandDescriptor): void => {
    onChange(`/${command.name}${command.input === undefined ? '' : ' '}`);
    setCommandsOpen(false);
    window.requestAnimationFrame(() => {
      inputRef.current?.focus({ preventScroll: true });
    });
  };

  const handleValueChange = (next: string): void => {
    onChange(next);
    setAddMenuOpen(false);
    if (/^\/[\p{L}\p{N}_-]*$/u.test(next)) {
      if (!commandsOpen) onOpenCommands?.();
      setActiveCommand(0);
      setCommandsOpen(true);
    } else if (commandsOpen) {
      setCommandsOpen(false);
    }
  };

  const handleCompositionEnd = (): void => {
    window.setTimeout(() => {
      composingRef.current = false;
    }, 10);
  };

  const handlePaste = (event: ClipboardEvent<HTMLTextAreaElement>): void => {
    if (textareaDisabled) return;
    const files = [...event.clipboardData.items]
      .filter((item) => item.kind === 'file')
      .map((item) => item.getAsFile())
      .filter((file): file is File => file !== null);
    if (files.length > 0) onAddImages?.(files);
    const text = event.clipboardData.getData('text/plain');
    if (text === '') {
      if (files.length > 0) event.preventDefault();
      return;
    }
    event.preventDefault();
    const input = event.currentTarget;
    const start = input.selectionStart ?? 0;
    const end = input.selectionEnd ?? start;
    const next = value.slice(0, start) + text + value.slice(end);
    const caret = start + text.length;
    handleValueChange(next);
    window.requestAnimationFrame(() => {
      input.setSelectionRange(caret, caret);
      revealCaret(scrollRef.current, mirrorRef.current, caret);
    });
  };

  const primaryStops = running && (empty || disabled);
  const primaryLabel = primaryStops ? '停止回答' : running || queueing ? '加入队列' : '发送';
  const builtInAddMenuGroups: readonly DshComposerAddMenuGroup[] = [
    {
      id: 'add',
      label: '添加',
      items: [
        {
          id: 'images',
          label: '图片',
          description: canAcceptImages ? '从本地选择图片附件' : '当前模型不支持图片',
          icon: <IconPaperclipOutline16 />,
          disabled: !canAcceptImages || onAddImages === undefined,
        },
        ...(onChooseWorkspace === undefined
          ? []
          : [
              {
                id: 'workspace',
                label: '工作区',
                description: '选择或添加本地目录',
                icon: <IconFolderOpenOutline16 />,
                disabled: running,
              },
            ]),
      ],
    },
    {
      id: 'session',
      label: '会话',
      items: [
        {
          id: 'goal',
          label: '目标',
          description: '设置长时间任务的持续目标',
          icon: <IconGoalOutline16 />,
          disabled: running,
        },
        {
          id: 'plan',
          label: '计划模式',
          description: '进入或退出计划模式',
          icon: <IconLightOutline16 />,
          disabled: running,
        },
        {
          id: 'commands',
          label: '全部命令',
          description: '也可直接输入 / 打开',
          icon: <IconCodeOutline16 />,
          disabled: running || onOpenCommands === undefined,
        },
      ],
    },
  ];
  const addMenuGroups = [...builtInAddMenuGroups, ...additionalAddMenuGroups];

  const selectAddAction = (id: string): void => {
    setAddMenuOpen(false);
    if (id === 'images') imagePickerRef.current?.click();
    else if (id === 'workspace') onChooseWorkspace?.();
    else if (id === 'goal') handleValueChange('/goal ');
    else if (id === 'plan') handleValueChange('/plan ');
    else if (id === 'commands') handleValueChange('/');
    else onAdditionalAddAction?.(id);
  };

  return (
    <div
      className={clsx(css.root, variant === 'hero' && css.hero)}
      data-dsh-input-adapter=""
      style={DEFAULT_GEOMETRY}
    >
      <div
        className={clsx(css.card, workspaceTrigger && css.cardWorkspaceTrigger)}
        data-composer-card
        onClick={workspaceTrigger ? onRequestWorkspace : undefined}
        onPointerDown={
          workspaceTrigger
            ? (event) => {
                event.stopPropagation();
              }
            : undefined
        }
      >
        <div className={css.overlayAnchor}>
          <DshComposerAddMenu
            groups={addMenuGroups}
            onSelect={selectAddAction}
            open={addMenuOpen}
          />
          <DshCommandMenu
            activeIndex={activeCommand}
            commands={commands}
            error={commandsError}
            loading={commandsLoading}
            {...(onOpenCommands === undefined ? {} : { onRetry: onOpenCommands })}
            onHighlight={setActiveCommand}
            onSelect={selectCommand}
            open={commandsOpen}
            query={commandQuery}
          />
        </div>
        <DshComposerAttachments
          attachments={attachments}
          canAcceptDrop={canAcceptImages}
          onAddImages={(files) => {
            onAddImages?.(files);
          }}
          onRemoveImage={(id) => {
            onRemoveImage?.(id);
          }}
        />
        <input
          accept="image/png,image/jpeg,image/webp,image/gif"
          className={css.nativePicker}
          multiple
          onChange={(event) => {
            const files = [...(event.currentTarget.files ?? [])];
            event.currentTarget.value = '';
            if (files.length > 0) onAddImages?.(files);
          }}
          ref={imagePickerRef}
          tabIndex={-1}
          type="file"
        />
        <div ref={scrollRef} className={css.scroll} data-input-scroll>
          <div className={css.grow}>
            <div
              aria-hidden
              className={clsx(css.backdrop, textareaDisabled && css.backdropDisabled)}
              data-input-backdrop
              data-disabled={textareaDisabled || undefined}
            >
              {value}
            </div>
            <textarea
              ref={inputRef}
              aria-label={workspaceTrigger ? '选择工作区' : ariaLabel}
              aria-haspopup={workspaceTrigger ? 'menu' : undefined}
              aria-expanded={workspaceTrigger ? workspacePickerOpen : undefined}
              className={css.input}
              data-phase={running ? 'submitting' : 'editing'}
              disabled={textareaDisabled}
              onChange={(event) => {
                handleValueChange(event.target.value);
              }}
              onCompositionEnd={handleCompositionEnd}
              onCompositionStart={() => {
                composingRef.current = true;
              }}
              onKeyDown={handleKeyDown}
              onPaste={handlePaste}
              placeholder={placeholder}
              readOnly={workspaceTrigger}
              rows={2}
              value={value}
            />
            <div
              ref={mirrorRef}
              aria-hidden
              className={css.mirror}
              data-input-mirror
            >{`${value}\n`}</div>
          </div>
        </div>
        <div className={css.row}>
          <div className={css.tools}>
            <Tooltip label="添加" side="top" delayMs={500}>
              <button
                aria-expanded={addMenuOpen}
                aria-haspopup="menu"
                aria-label="添加"
                className={css.add}
                disabled={disabled && !workspaceTrigger}
                onClick={(event) => {
                  event.stopPropagation();
                  setCommandsOpen(false);
                  setAddMenuOpen((open) => !open);
                }}
                onMouseDown={keepFocus}
                type="button"
              >
                <IconPlusOutline16 size={14} />
              </button>
            </Tooltip>
          </div>
          <div className={css.trailing}>
            {rightItems}
            {running && !primaryStops && onStop !== undefined && (
              <Tooltip label="停止回答" side="top" delayMs={500}>
                <button
                  aria-label="停止回答"
                  className={css.add}
                  onClick={onStop}
                  onMouseDown={keepFocus}
                  type="button"
                >
                  <IconStopFill16 />
                </button>
              </Tooltip>
            )}
            <Tooltip label={primaryLabel} side="top" delayMs={500}>
              <button
                aria-label={primaryLabel}
                className={css.primary}
                disabled={primaryStops ? onStop === undefined : !canSubmit}
                onClick={primaryStops ? onStop : onSubmit}
                onMouseDown={keepFocus}
                type="button"
              >
                {primaryStops ? <IconStopFill16 /> : <IconSendOutline16 />}
              </button>
            </Tooltip>
          </div>
        </div>
      </div>
      {footer}
    </div>
  );
}

function revealSelection(
  input: HTMLTextAreaElement,
  scroll: HTMLDivElement | null,
  mirror: HTMLDivElement | null,
): void {
  const caret = input.selectionDirection === 'backward' ? input.selectionStart : input.selectionEnd;
  revealCaret(scroll, mirror, caret ?? input.value.length);
}

function revealCaret(
  scroll: HTMLDivElement | null,
  mirror: HTMLDivElement | null,
  caret: number,
): void {
  const text = mirror?.firstChild;
  if (scroll === null || mirror === null || !(text instanceof Text)) return;
  if (scroll.scrollHeight <= scroll.clientHeight) return;
  const at = Math.min(caret, text.data.length);
  const afterNewline = at > 0 && text.data[at - 1] === '\n';
  const range = document.createRange();
  range.setStart(text, afterNewline ? at - 1 : at);
  if (afterNewline) range.setEnd(text, at);
  else range.collapse(true);
  const lineHeight = afterNewline ? Number.parseFloat(getComputedStyle(mirror).lineHeight) : 0;
  const caretRect = range.getBoundingClientRect();
  const scrollRect = scroll.getBoundingClientRect();
  if (caretRect.bottom + lineHeight > scrollRect.bottom) {
    scroll.scrollTop += caretRect.bottom + lineHeight - scrollRect.bottom;
  } else if (caretRect.top + lineHeight < scrollRect.top) {
    scroll.scrollTop -= scrollRect.top - caretRect.top - lineHeight;
  }
}

/** DSH composer model menu adapted to the enterprise-authorized model list. */
export function DshModelSelect({
  ariaLabel,
  disabled = false,
  models,
  selection,
  onChange,
}: DshModelSelectProps) {
  const [open, setOpen] = useState(false);
  const [submenu, setSubmenu] = useState<'models' | 'reasoning' | null>(null);
  const [submenuSide, setSubmenuSide] = useState<'left' | 'right'>('left');
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const primaryRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const modelRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const effortRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const id = useId();
  const selected = models.find(
    (model) => model.id === selection.modelId && model.provider === selection.provider,
  );
  const efforts = selected?.reasoningEfforts ?? [];

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: globalThis.MouseEvent): void => {
      if (event.target instanceof Node && rootRef.current?.contains(event.target) === true) return;
      setOpen(false);
      setSubmenu(null);
    };
    document.addEventListener('mousedown', closeOutside);
    return () => {
      document.removeEventListener('mousedown', closeOutside);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const placeSubmenu = (): void => {
      const menuRect = menuRef.current?.getBoundingClientRect();
      if (menuRect === undefined) return;
      const clippingRect = findHorizontalClippingAncestor(rootRef.current)?.getBoundingClientRect();
      setSubmenuSide(
        resolveModelSubmenuSide({
          boundaryLeft: Math.max(0, clippingRect?.left ?? 0),
          boundaryRight: Math.min(window.innerWidth, clippingRect?.right ?? window.innerWidth),
          gap: 6,
          menuLeft: menuRect.left,
          menuRight: menuRect.right,
          submenuWidth: 224,
        }),
      );
    };
    placeSubmenu();
    const clippingAncestor = findHorizontalClippingAncestor(rootRef.current);
    const observer = clippingAncestor === null ? undefined : new ResizeObserver(placeSubmenu);
    if (clippingAncestor !== null) observer?.observe(clippingAncestor);
    window.addEventListener('resize', placeSubmenu);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', placeSubmenu);
    };
  }, [open]);

  const close = (restoreFocus = false): void => {
    setOpen(false);
    setSubmenu(null);
    if (restoreFocus)
      window.queueMicrotask(() => {
        triggerRef.current?.focus();
      });
  };

  const moveFocus = (offset: number): void => {
    const refs =
      submenu === 'models'
        ? modelRefs.current
        : submenu === 'reasoning'
          ? effortRefs.current
          : primaryRefs.current;
    const items = refs.filter((item) => item !== null);
    if (items.length === 0) return;
    const current = items.findIndex((item) => item === document.activeElement);
    const next =
      current === -1
        ? offset > 0
          ? 0
          : items.length - 1
        : (current + offset + items.length) % items.length;
    items[next]?.focus();
  };

  const openSubmenu = (next: 'models' | 'reasoning', focusFirst = false): void => {
    setSubmenu(next);
    if (focusFirst) {
      window.queueMicrotask(() => {
        (next === 'models' ? modelRefs.current[0] : effortRefs.current[0])?.focus();
      });
    }
  };

  return (
    <div
      className={css.modelRoot}
      onBlur={(event) => {
        if (
          event.relatedTarget instanceof Node &&
          rootRef.current?.contains(event.relatedTarget) === true
        )
          return;
        close();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) {
          event.preventDefault();
          if (submenu === null) close(true);
          else {
            const primaryIndex = submenu === 'models' ? 0 : 1;
            setSubmenu(null);
            window.queueMicrotask(() => {
              primaryRefs.current[primaryIndex]?.focus();
            });
          }
        } else if (open && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
          event.preventDefault();
          moveFocus(event.key === 'ArrowDown' ? 1 : -1);
        } else if (open && event.key === 'ArrowRight' && submenu === null) {
          const primaryIndex = primaryRefs.current.findIndex(
            (item) => item === document.activeElement,
          );
          if (primaryIndex >= 0) {
            event.preventDefault();
            openSubmenu(primaryIndex === 0 ? 'models' : 'reasoning', true);
          }
        } else if (open && event.key === 'ArrowLeft' && submenu !== null) {
          event.preventDefault();
          const primaryIndex = submenu === 'models' ? 0 : 1;
          setSubmenu(null);
          window.queueMicrotask(() => {
            primaryRefs.current[primaryIndex]?.focus();
          });
        }
      }}
      ref={rootRef}
    >
      <button
        aria-controls={open ? `${id}-menu` : undefined}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={ariaLabel}
        className={css.modelTrigger}
        disabled={disabled}
        onClick={() => {
          setOpen((current) => {
            if (current) setSubmenu(null);
            return !current;
          });
        }}
        ref={triggerRef}
        title={`${selected?.name ?? '选择模型'} · ${effortLabel(selection.reasoningEffort)}`}
        type="button"
      >
        <span className={css.modelTriggerLabel}>
          {selected?.name ?? '选择模型'} · {effortLabel(selection.reasoningEffort)}
        </span>
        <IconChevronDownOutline14
          className={clsx(css.modelChevron, open && css.modelChevronOpen)}
        />
      </button>
      {open && (
        <div
          aria-label={ariaLabel}
          className={css.modelMenu}
          id={`${id}-menu`}
          ref={menuRef}
          role="menu"
        >
          <button
            aria-label={`模型：${selected?.name ?? '选择模型'}`}
            aria-controls={`${id}-models`}
            aria-expanded={submenu === 'models'}
            aria-haspopup="menu"
            className={css.modelMenuRow}
            data-active={submenu === 'models' || undefined}
            onClick={() => {
              openSubmenu('models');
            }}
            onMouseEnter={() => {
              openSubmenu('models');
            }}
            ref={(node) => {
              primaryRefs.current[0] = node;
            }}
            role="menuitem"
            type="button"
          >
            <span>模型</span>
            <span className={css.modelMenuValue}>{selected?.name ?? '选择模型'}</span>
            <IconChevronRightOutline14 className={css.modelMenuArrow} />
          </button>
          <button
            aria-label={`推理强度：${effortLabel(selection.reasoningEffort)}`}
            aria-controls={`${id}-reasoning`}
            aria-expanded={submenu === 'reasoning'}
            aria-haspopup="menu"
            className={css.modelMenuRow}
            data-active={submenu === 'reasoning' || undefined}
            onClick={() => {
              openSubmenu('reasoning');
            }}
            onMouseEnter={() => {
              openSubmenu('reasoning');
            }}
            ref={(node) => {
              primaryRefs.current[1] = node;
            }}
            role="menuitem"
            type="button"
          >
            <span>推理强度</span>
            <span className={css.modelMenuValue}>{effortLabel(selection.reasoningEffort)}</span>
            <IconChevronRightOutline14 className={css.modelMenuArrow} />
          </button>
          {submenu === 'models' && (
            <div
              aria-label="选择模型"
              className={css.modelSubmenu}
              data-side={submenuSide}
              id={`${id}-models`}
              role="menu"
            >
              <div className={css.modelOptions}>
                {models.map((model, index) => {
                  const checked =
                    model.id === selection.modelId && model.provider === selection.provider;
                  return (
                    <button
                      aria-checked={checked}
                      className={css.modelOption}
                      key={`${model.provider}:${model.id}`}
                      onClick={() => {
                        if (!checked) {
                          onChange({
                            modelId: model.id,
                            provider: model.provider,
                            reasoningEffort: model.reasoningEfforts.includes(
                              selection.reasoningEffort,
                            )
                              ? selection.reasoningEffort
                              : (model.reasoningEfforts[0] ?? 'off'),
                          });
                        }
                        close(true);
                      }}
                      ref={(node) => {
                        modelRefs.current[index] = node;
                      }}
                      role="menuitemradio"
                      type="button"
                    >
                      <span className={css.modelIdentity}>
                        <span className={css.modelName}>{model.name}</span>
                        <span className={css.modelProvider}>{model.providerName}</span>
                      </span>
                      <span className={css.modelCheck}>{checked && <IconCheckOutline16 />}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {submenu === 'reasoning' && (
            <div
              aria-label="选择推理强度"
              className={css.modelSubmenu}
              data-side={submenuSide}
              id={`${id}-reasoning`}
              role="menu"
            >
              <div className={css.effortOptions}>
                {efforts.map((effort, effortIndex) => {
                  const checked = effort === selection.reasoningEffort;
                  return (
                    <button
                      aria-checked={checked}
                      className={css.effortOption}
                      key={effort}
                      onClick={() => {
                        if (!checked) onChange({ ...selection, reasoningEffort: effort });
                        close(true);
                      }}
                      ref={(node) => {
                        effortRefs.current[effortIndex] = node;
                      }}
                      role="menuitemradio"
                      type="button"
                    >
                      <span>{effortLabel(effort)}</span>
                      <span className={css.modelCheck}>{checked && <IconCheckOutline16 />}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function effortLabel(effort: RuntimeReasoningEffort): string {
  return {
    high: '深度思考',
    low: '快速思考',
    max: '最强思考',
    medium: '中等思考',
    minimal: '最少思考',
    off: '关闭思考',
    xhigh: '极深思考',
  }[effort];
}
