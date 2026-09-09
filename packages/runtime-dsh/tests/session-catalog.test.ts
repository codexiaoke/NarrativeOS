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
import { narrativeCallableToolName } from '../src/tool-names.ts';

test.each(['direct', 'awaited', 'history', 'cancelled'] as const)(
  'restores a %s candidate outcome after the transport was disposed',
  async (kind) => {
    const root = await mkdtemp(join(tmpdir(), 'narrativeos-candidate-history-'));
    try {
      const records: Record<string, unknown>[] = [
        { type: 'session', id: 'story-candidate', createdAt: 100 },
        { type: 'turn/start', time: 101, data: { turn: 1 } },
        {
          type: 'user/message',
          time: 102,
          data: {
            source: { kind: 'user' },
            content: [{ type: 'text', text: '查看本场文字分镜。' }],
          },
        },
      ];
      const receipt = (name: string, callId: string, output: unknown) =>
        records.push(
          {
            type: 'tool/call',
            time: 103,
            data: { callId, name: narrativeCallableToolName(name), arguments: '{}' },
          },
          {
            type: 'tool/result',
            time: 104,
            data: {
              message: {
                source: { kind: 'tool', callId },
                content: [
                  {
                    type: 'tool-result',
                    isError: false,
                    content: [{ type: 'text', text: JSON.stringify(output) }],
                  },
                ],
              },
            },
          },
        );
      if (kind === 'awaited' || kind === 'cancelled')
        receipt('storyboard.start_scene_shots', 'dispatch', {
          status: 'running',
          candidate: null,
          waitExpired: true,
          scene: { episodeNumber: 1, sceneNumber: 1 },
        });
      const failure = '第2镜动作与正式调度冲突，本次未交付新候选。';
      if (kind !== 'cancelled')
        receipt(
          kind === 'direct' ? 'storyboard.start_scene_shots' : 'storyboard.get_shot_candidate',
          'result',
          {
            status: 'failed',
            candidate: null,
            scene: { episodeNumber: 1, sceneNumber: 1 },
            issueCode: 'SHOT_SEMANTIC_REVIEW_FAILED',
            candidateGenerationFailure: { code: 'SHOT_SEMANTIC_REVIEW_FAILED', message: failure },
          },
        );
      records.push({
        type: 'turn/end',
        time: 105,
        data: { turn: 1, reason: { kind: 'aborted', cause: 'disposed' } },
      });
      await writeSession(join(root, 'workspace'), 'story-candidate', records);
      const conversation = runtimeStoredConversationSchema.parse(
        await new DshSessionCatalogReader(root).load('story-candidate'),
      );
      const events = conversation.turns[0]!.events;
      const failed = events.filter((event) => event.type === 'run.failed');
      assert.equal(failed.length, kind === 'direct' || kind === 'awaited' ? 1 : 0);
      if (failed[0]?.type === 'run.failed') assert.equal(failed[0].message, failure);
      else assert.ok(events.some((event) => event.type === 'run.cancelled'));
      assert.ok(!events.some((event) => event.type === 'run.completed'));
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
);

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
