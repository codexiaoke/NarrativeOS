// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { ProjectConversationList } from '@narrativeos/dsh-webui/workspace/ProjectConversationList';

const conversations = Array.from({ length: 12 }, (_, index) => ({
  blank: false,
  projectId: 'p1',
  sessionId: `s${index}`,
  title: `会话 ${index + 1}`,
  updatedAt: 100 - index,
}));
const props = {
  conversations,
  projects: [
    { projectId: 'p1', name: '项目一' },
    { projectId: 'p2', name: '项目二' },
  ],
  projectStatus: 'ready' as const,
  projectError: null,
  selectedProjectId: 'p1',
  selectedSessionId: null,
  runningSessions: {},
  wide: true,
  expandSidebar: vi.fn(),
  onOpenProject: vi.fn(),
  onOpenSession: vi.fn(),
  onRequestCreate: vi.fn(),
  onRetryProjects: vi.fn(),
};
afterEach(cleanup);

test('starts collapsed, reveals five recent conversations per click and can collapse again', () => {
  render(<ProjectConversationList {...props} />);
  const project = screen.getByRole('button', { name: '打开项目：项目一' });
  expect(project.getAttribute('aria-expanded')).toBe('false');
  expect(screen.queryByRole('button', { name: '打开对话：会话 1' })).toBeNull();
  fireEvent.click(project);
  const group = screen.getByLabelText('项目一的对话');
  expect(within(group).getAllByRole('button', { name: /打开对话/u })).toHaveLength(5);
  fireEvent.click(screen.getByRole('button', { name: '显示项目一的更多会话，还剩 7 条' }));
  expect(within(group).getAllByRole('button', { name: /打开对话/u })).toHaveLength(10);
  fireEvent.click(screen.getByRole('button', { name: '显示项目一的更多会话，还剩 2 条' }));
  expect(within(group).getAllByRole('button', { name: /打开对话/u })).toHaveLength(12);
  expect(screen.queryByRole('button', { name: /显示项目一的更多会话/u })).toBeNull();
  fireEvent.click(project);
  expect(screen.queryByLabelText('项目一的对话')).toBeNull();
  expect(
    screen.getByRole('button', { name: '打开项目：项目二' }).getAttribute('aria-expanded'),
  ).toBe('false');
});

test('finds conversations beyond the first page and reveals an externally selected older session', () => {
  const { rerender } = render(<ProjectConversationList {...props} />);
  fireEvent.click(screen.getByRole('button', { name: '搜索对话' }));
  fireEvent.change(screen.getByRole('textbox', { name: '搜索对话' }), {
    target: { value: '会话 12' },
  });
  fireEvent.click(screen.getByRole('button', { name: '打开对话：会话 12' }));
  expect(props.onOpenSession).toHaveBeenCalledWith('s11', 'p1');
  fireEvent.click(screen.getByRole('button', { name: '清除搜索' }));
  expect(screen.queryByRole('button', { name: '打开对话：会话 12' })).toBeNull();
  rerender(<ProjectConversationList {...props} selectedSessionId="s11" />);
  expect(
    screen.getByRole('button', { name: '打开对话：会话 12' }).getAttribute('aria-current'),
  ).toBe('page');
});
