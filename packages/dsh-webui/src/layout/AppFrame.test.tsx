// @vitest-environment jsdom

import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  AppFrame,
  type AppFrameLayoutActions,
  type AppFrameLayoutState,
  type AppFrameSessionState,
} from './AppFrame';
import { computeWorkbenchColumns } from './columns';

class ResizeObserverStub implements ResizeObserver {
  disconnect(): void {}
  observe(): void {}
  unobserve(): void {}
}

const actions: AppFrameLayoutActions = {
  closeDetails: vi.fn(),
  setDetails: vi.fn(),
  setNarrow: vi.fn(),
  setSidebar: vi.fn(),
};

const sessions: AppFrameSessionState = {
  byId: { project: { blank: false } },
  current: 'project',
};

function frame(props: {
  readonly detailsExpanded: boolean;
  readonly sidebar: number;
  readonly layout?: 'workbench';
}) {
  const panels: AppFrameLayoutState = {
    details: 360,
    narrow: false,
    narrowExpanded: false,
    sidebar: props.sidebar,
  };

  return (
    <AppFrame
      layout={props.layout}
      actions={actions}
      detailsExpanded={props.detailsExpanded}
      renderSlot={(key) =>
        key === 'details' ? <button type="button">右侧操作</button> : <span>{key}</span>
      }
      useSessions={(selector) => selector(sessions)}
      useStore={(selector) => selector(panels)}
    />
  );
}

describe('AppFrame expanded details layout', () => {
  afterEach(cleanup);
  beforeEach(() => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1400 });
    vi.stubGlobal('ResizeObserver', ResizeObserverStub);
  });

  it('keeps creative work beside chat on laptop widths and makes room for chat on narrow windows', () => {
    expect(computeWorkbenchColumns(1280, 280, 480)).toEqual({
      sidebar: 280,
      center: 520,
      details: 480,
    });
    expect(computeWorkbenchColumns(1100, 280, 480)).toEqual({
      sidebar: 280,
      center: 360,
      details: 460,
    });
    expect(computeWorkbenchColumns(960, 280, 480)).toEqual({
      sidebar: 280,
      center: 320,
      details: 360,
    });
    expect(computeWorkbenchColumns(700, 0, 480)).toEqual({
      sidebar: 56,
      center: 284,
      details: 360,
    });
  });

  it('keeps the workbench project sidebar expanded even on narrow windows', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 700 });
    const view = render(frame({ detailsExpanded: false, sidebar: 0, layout: 'workbench' }));
    const root = view.container.firstElementChild as HTMLElement;
    expect(root.hasAttribute('data-sidebar-collapsed')).toBe(false);
    expect(root.style.gridTemplateColumns).toBe('280px minmax(0, 1fr) 360px');
  });

  it('uses the live sidebar edge and leaves the details content interactive', () => {
    const clicked = vi.fn();
    const view = render(frame({ detailsExpanded: false, sidebar: 280 }));
    const root = view.container.firstElementChild as HTMLElement;

    expect(root.style.gridTemplateColumns).toBe('280px minmax(0, 1fr) 360px');
    expect(root.querySelector('[data-side="details"]')).not.toBeNull();

    view.rerender(frame({ detailsExpanded: true, sidebar: 280 }));
    expect(root.style.gridTemplateColumns).toBe('280px minmax(0, 1fr) 1120px');
    expect(root.querySelector('[data-side="details"]')).toBeNull();
    expect(root.querySelector('[inert]')).not.toBeNull();

    view.rerender(frame({ detailsExpanded: true, sidebar: 420 }));
    expect(root.style.gridTemplateColumns).toBe('420px minmax(0, 1fr) 980px');

    const button = view.getByRole('button', { name: '右侧操作' });
    button.addEventListener('click', clicked);
    fireEvent.click(button);
    expect(clicked).toHaveBeenCalledOnce();
  });
});
