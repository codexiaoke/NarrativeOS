import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'vitest';

import {
  runtimeStoredConversationSchema,
  runtimeStoredSessionCatalogSchema,
} from '@narrativeos/runtime-contracts';

import { DshSessionCatalogReader } from '../src/session-catalog.ts';

test('lists and restores official DSH JSONL while excluding delegated sessions', async () => {
  const root = await mkdtemp(join(tmpdir(), 'narrativeos-dsh-catalog-'));
  try {
    const workspace = join(root, 'workspace');
    await writeSession(workspace, 'story-old', [
      { createdAt: 100, cwd: '/workspace', id: 'story-old', type: 'session' },
      { data: { title: '旧会话' }, time: 101, type: 'session/title' },
    ]);
    await writeSession(workspace, 'child-session', [
      {
        createdAt: 150,
        cwd: '/workspace',
        id: 'child-session',
        origin: 'subagent',
        parentSession: 'story-main',
        type: 'session',
      },
    ]);
    await writeSession(workspace, 'story-main', [
      { createdAt: 200, cwd: '/workspace', id: 'story-main', type: 'session' },
      '{malformed',
      { data: { title: '雨夜重逢' }, time: 201, type: 'session/title' },
      { data: { turn: 1 }, time: 202, type: 'turn/start' },
      {
        data: {
          content: [{ text: '写一个雨夜重逢场景', type: 'text' }],
          source: { kind: 'user' },
        },
        time: 203,
        type: 'user/message',
      },
      {
        data: {
          content: [{ text: '<system-reminder>加载动态技能</system-reminder>', type: 'text' }],
          source: { kind: 'skill-catalog' },
        },
        time: 203,
        type: 'user/message',
      },
      {
        data: {
          message: { content: [{ text: '先确定冲突', type: 'reasoning' }] },
          turn: 1,
        },
        time: 204,
        type: 'assistant/message',
      },
      {
        data: { arguments: '{"tone":"悬疑"}', callId: 'call-1', name: 'subagent', turn: 1 },
        time: 205,
        type: 'tool/call',
      },
      {
        data: {
          message: {
            content: [
              {
                content: [{ text: '核心冲突完成', type: 'text' }],
                isError: false,
                toolCallId: 'call-1',
                type: 'tool-result',
              },
            ],
            source: { callId: 'call-1', kind: 'tool' },
          },
          turn: 1,
        },
        time: 206,
        type: 'tool/result',
      },
      {
        data: { name: '双线冲突', runId: 'workflow-1' },
        time: 207,
        type: 'tool-workflow/run-start',
      },
      {
        data: {
          childId: 'child-session',
          label: '悬疑版',
          runId: 'workflow-1',
          seq: 1,
        },
        time: 208,
        type: 'tool-workflow/agent-start',
      },
      {
        data: { outcome: 'completed', runId: 'workflow-1', seq: 1 },
        time: 209,
        type: 'tool-workflow/agent-end',
      },
      {
        data: { runId: 'workflow-1', stopReason: 'completed' },
        time: 210,
        type: 'tool-workflow/run-end',
      },
      {
        data: {
          message: {
            content: [
              {
                text: '<think>历史分析不要进入正文</think>episodeContractId=`1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f`\n现在调用 plan_episode_scene。\n两人在站台错身而过。',
                type: 'text',
              },
            ],
          },
          turn: 1,
        },
        time: 211,
        type: 'assistant/message',
      },
      { data: { reason: { kind: 'completed' }, turn: 1 }, time: 212, type: 'turn/end' },
      { data: { turn: 2 }, time: 213, type: 'turn/start' },
      {
        data: { content: [{ text: '继续生成下一场', type: 'text' }] },
        time: 214,
        type: 'user/message',
      },
      {
        data: {
          reason: {
            error: {
              message: '402: {"message":"Insufficient Balance","code":"invalid_request_error"}',
            },
            kind: 'error',
          },
          turn: 2,
        },
        time: 215,
        type: 'turn/end',
      },
    ]);

    const reader = new DshSessionCatalogReader(root);
    const catalog = runtimeStoredSessionCatalogSchema.parse(await reader.list());
    assert.deepEqual(
      catalog.sessions.map(({ sessionId }) => sessionId),
      ['story-main', 'story-old'],
    );
    assert.equal(catalog.sessions[0]?.title, '雨夜重逢');
    assert.equal(catalog.sessions[0]?.blank, false);

    const conversation = runtimeStoredConversationSchema.parse(await reader.load('story-main'));
    assert.equal(conversation.turns[0]?.prompt, '写一个雨夜重逢场景');
    assert.doesNotMatch(conversation.turns[0]?.prompt ?? '', /system-reminder/u);
    assert.deepEqual(
      conversation.turns[0]?.events.map(({ type }) => type),
      [
        'reasoning.delta',
        'tool.started',
        'tool.completed',
        'workflow.started',
        'workflow.agent.started',
        'workflow.agent.completed',
        'workflow.completed',
        'message.delta',
        'message.completed',
        'run.completed',
      ],
    );
    assert.match(conversation.turns[0]?.runId ?? '', /^[0-9a-f-]{36}$/u);
    const restoredMessage = conversation.turns[0]?.events.find(
      (event) => event.type === 'message.delta',
    );
    assert.equal(
      restoredMessage?.type === 'message.delta' ? restoredMessage.text : undefined,
      '两人在站台错身而过。',
    );
    const restoredFailure = conversation.turns[1]?.events.find(
      (event) => event.type === 'run.failed',
    );
    assert.equal(
      restoredFailure?.type === 'run.failed' ? restoredFailure.message : undefined,
      '当前模型服务余额不足，请充值或切换模型后重试。',
    );
    assert.doesNotMatch(
      JSON.stringify(conversation),
      /Insufficient Balance|invalid_request_error/u,
    );
    await assert.rejects(() => reader.load('../escape'), /sessionId/u);
    await assert.rejects(() => reader.load('child-session'), /未找到/u);
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});

async function writeSession(
  workspace: string,
  sessionId: string,
  records: readonly (Readonly<Record<string, unknown>> | string)[],
): Promise<void> {
  const directory = join(workspace, sessionId);
  await mkdir(directory, { recursive: true });
  const lines = records.map((record) =>
    typeof record === 'string' ? record : JSON.stringify(record),
  );
  await writeFile(join(directory, 'session.jsonl'), `${lines.join('\n')}\n`);
}
