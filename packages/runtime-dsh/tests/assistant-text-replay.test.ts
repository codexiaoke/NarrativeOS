import { afterEach, expect, it, vi } from 'vitest';
import { removeInlineThinkingFromReplay } from '../../../resources/dsh/plugins/assistant-text.mjs';

afterEach(() => vi.unstubAllEnvs());

it('projects only leading assistant reasoning and preserves durable input, tool calls and replay metadata', () => {
  vi.stubEnv('NARRATIVEOS_DSH_INLINE_REASONING', 'strip-leading-think');
  const tool = { type: 'tool-call', id: 'call', name: 'create', arguments: '{"scene":1}' };
  const user = {
    role: 'user',
    content: [{ type: 'text', text: '<think>用户原话不可删除</think>' }],
  };
  const source = [
    user,
    {
      role: 'assistant',
      id: 'response',
      replayState: { blocks: ['text', 'text', 'tool-call'] },
      content: [
        { type: 'text', text: '<thi' },
        { type: 'text', text: 'nk>不重复发送分析</think>已开始设计。' },
        tool,
      ],
    },
  ];
  const original = JSON.stringify(source);
  const options = { messages: source, purpose: 'agent', provider: 'minimaxi', model: 'MiniMax-M3' };
  expect(removeInlineThinkingFromReplay(options)).toBe(true);
  expect(JSON.stringify(source)).toBe(original);
  expect(options.messages[0]).toBe(user);
  const projected = options.messages[1]!;
  expect(projected).toMatchObject({
    id: 'response',
    replayState: { blocks: ['text', 'text', 'tool-call'] },
    content: [{ type: 'text', text: '' }, { type: 'text', text: '已开始设计。' }, tool],
  });
  expect(projected.content[2]).toBe(tool);
  expect(options).toMatchObject({ purpose: 'agent', provider: 'minimaxi', model: 'MiniMax-M3' });
});

it('leaves unknown provider replay requirements and native reasoning blocks untouched', () => {
  const message = {
    role: 'assistant',
    content: [{ type: 'text', text: '<think>keep</think>result' }],
  };
  const options = { messages: [message] };
  expect(removeInlineThinkingFromReplay(options)).toBe(false);
  expect(options.messages[0]).toBe(message);
  vi.stubEnv('NARRATIVEOS_DSH_INLINE_REASONING', 'strip-leading-think');
  const signed = {
    role: 'assistant',
    content: [
      { type: 'reasoning', text: 'native', signature: 'keep' },
      { type: 'text', text: 'result' },
    ],
  };
  const nativeOptions = { messages: [signed] };
  expect(removeInlineThinkingFromReplay(nativeOptions)).toBe(false);
  expect(nativeOptions.messages[0]).toBe(signed);
});
