// @vitest-environment jsdom

import { fireEvent, render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  AppFrame,
  type AppFrameLayoutActions,
  type AppFrameLayoutState,
  type AppFrameSessionState,
} from './AppFrame';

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

function frame(props: { readonly detailsExpanded: boolean; readonly sidebar: number }) {
  const panels: AppFrameLayoutState = {
    details: 360,
    narrow: false,
    narrowExpanded: false,
    sidebar: props.sidebar,
  };

  return (
    <AppFrame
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
  beforeEach(() => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1400 });
    vi.stubGlobal('ResizeObserver', ResizeObserverStub);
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

    view.rerender(frame({ detailsExpanded: true, sidebar: 420 }));
    expect(root.style.gridTemplateColumns).toBe('420px minmax(0, 1fr) 980px');

    const button = view.getByRole('button', { name: '右侧操作' });
    button.addEventListener('click', clicked);
    fireEvent.click(button);
    expect(clicked).toHaveBeenCalledOnce();
  });
});
