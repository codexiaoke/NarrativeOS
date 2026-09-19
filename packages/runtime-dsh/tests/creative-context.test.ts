import { randomUUID } from 'node:crypto';
import { expect, test } from 'vitest';
import {
  runtimeCreativeContextSchema,
  type RuntimeStoredConversation,
} from '@narrativeos/runtime-contracts';
import { appendCreativeResearch, projectCreativeContext } from '../src/creative-context';

const runId = randomUUID();
const sessionId = 'creative-context';
const stored: RuntimeStoredConversation = {
  createdAt: 1,
  updatedAt: 2,
  title: '共创',
  sessionId,
  turns: [
    {
      runId,
      startedAt: 1,
      completedAt: 2,
      prompt: '不和解，她只来还钥匙。',
      events: [
        { type: 'message.completed', runId, sessionId, text: '可以试试父亲不收钥匙，暂时不定。' },
        {
          type: 'tool.started',
          runId,
          sessionId,
          callId: 'search',
          toolName: 'web_search',
          input: { query: '渡口封航' },
        },
        {
          type: 'tool.completed',
          runId,
          sessionId,
          callId: 'search',
          failed: false,
          output: '封航条件需要核读。',
          web: {
            kind: 'search',
            sources: [{ url: 'https://example.org/ferry', snippet: '气象条件' }],
            truncated: false,
          },
        },
        {
          type: 'tool.started',
          runId,
          sessionId,
          callId: 'fetch',
          toolName: 'web_fetch',
          input: { url: 'https://example.org/ferry' },
        },
        {
          type: 'tool.completed',
          runId,
          sessionId,
          callId: 'fetch',
          failed: true,
          output: 'timeout',
        },
      ],
    },
  ],
};

test('preserves provenance and failed research without turning suggestions into user choices', () => {
  const context = runtimeCreativeContextSchema.parse(projectCreativeContext(stored));
  expect(context.conversation.map(({ role, text }) => [role, text])).toEqual([
    ['user', '不和解，她只来还钥匙。'],
    ['assistant', '可以试试父亲不收钥匙，暂时不定。'],
  ]);
  expect(context.research[0]!.result).toContain('https://example.org/ferry');
  expect(context.research[1]).toMatchObject({ tool: 'web_fetch', failed: true });
  expect(context.research[1]!.result).toContain('timeout');
  expect(projectCreativeContext().research).toEqual([]);
});

test('bounds excerpts with explicit loss markers and accepts only actual web tool results', () => {
  let context = projectCreativeContext({
    ...stored,
    turns: Array.from({ length: 30 }, () => ({ ...stored.turns[0]!, prompt: '长'.repeat(8000) })),
  });
  expect(context.omittedConversationItems).toBeGreaterThan(0);
  expect(context.conversation.some((item) => item.truncated)).toBe(true);
  expect(context.omittedResearchItems).toBeGreaterThan(0);
  const before = context;
  context = appendCreativeResearch(context, {
    toolName: 'story.develop',
    runId,
    input: {},
    output: '我已经联网核实',
    failed: false,
  });
  expect(context).toBe(before);
  context = appendCreativeResearch(context, {
    toolName: 'web_fetch',
    runId,
    input: {},
    output: '文'.repeat(10000),
    failed: false,
  });
  expect(context.research.at(-1)?.truncated).toBe(true);
  expect(
    context.research.reduce((n, item) => n + item.input.length + item.result.length, 0),
  ).toBeLessThanOrEqual(12000);
  expect(runtimeCreativeContextSchema.safeParse(context).success).toBe(true);
});
