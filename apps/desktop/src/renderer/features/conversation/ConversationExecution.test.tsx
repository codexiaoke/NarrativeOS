// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { ConversationExecution } from './ConversationExecution';
import { splitExecutionItems } from './conversation-execution';

afterEach(cleanup);

it('collapses retries and intermediate narration while keeping the final answer outside', () => {
  const items = [
    { kind: 'content', text: '内部参数与尝试' },
    { kind: 'tool', status: 'error' as const, text: '第一次失败' },
    { kind: 'content', text: '重试参数' },
    { kind: 'tool', status: 'complete' as const, text: '已读到图片' },
    { kind: 'content', text: '人物看向画面左侧。' },
  ];
  const { container } = render(
    <ConversationExecution
      items={items}
      running={false}
      renderItem={(item, index) => <p key={index}>{item.text}</p>}
      operationLabel={() => '读取图片'}
    />,
  );
  const details = container.querySelector('details');
  expect(details?.open).toBe(false);
  expect(details?.querySelector('summary')?.textContent).toContain('1 次操作失败');
  expect(screen.getByText('重试参数').closest('details')).toBe(details);
  expect(screen.getByText('人物看向画面左侧。').closest('details')).toBeNull();
});

it('keeps answers without tools unchanged and does not invent success after a final failure', () => {
  const answer = [{ kind: 'content', text: '你好' }];
  expect(splitExecutionItems(answer)).toMatchObject({ process: [], answer });
  expect(splitExecutionItems([...answer, { kind: 'tool', status: 'error' }]).answer).toEqual([]);
});

it('shows the current operation while its detailed history stays collapsed', () => {
  const { container } = render(
    <ConversationExecution
      items={[{ kind: 'tool', status: 'running' }]}
      running
      renderItem={() => <p key="tool">操作参数</p>}
      operationLabel={() => '正在查看图片'}
    />,
  );
  expect(container.querySelector('summary')?.textContent).toContain('正在查看图片');
  expect(container.querySelector('details')?.open).toBe(false);
});
