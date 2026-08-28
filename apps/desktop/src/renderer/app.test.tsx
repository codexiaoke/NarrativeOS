// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { App } from './app';

afterEach(cleanup);

describe('App', () => {
  it('renders only the empty home page', () => {
    const { container } = render(<App />);

    expect(screen.getByRole('main', { name: '空白首页' })).toBeTruthy();
    expect(container.childElementCount).toBe(1);
    expect(container.textContent).toBe('');
  });
});
