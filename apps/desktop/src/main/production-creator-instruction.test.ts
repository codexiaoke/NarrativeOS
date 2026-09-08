import { expect, it } from 'vitest';
import type { RuntimeTaskRecord } from '@narrativeos/runtime-contracts';

import { productionCreatorInstruction } from './production-creator-instruction';

function task(userMessage: string, authorizationSource = userMessage): RuntimeTaskRecord {
  return {
    version: 1,
    runId: 'run',
    sessionId: 'session',
    projectId: null,
    userMessage,
    authorizationSource,
    intent: {
      objective: '修订镜头',
      mode: 'edit',
      deliverable: 'production',
      writeDomains: ['production'],
      authorizationQuote: authorizationSource,
      continuesPrevious: userMessage !== authorizationSource,
      constraints: [],
    },
    status: 'running',
    updatedAt: '2026-09-07T00:00:00Z',
    detail: '',
  };
}

function content(value: string) {
  return JSON.parse(value.slice(value.indexOf('\n') + 1));
}

it('keeps original wording and distinguishes an incorrect agent suggestion', () => {
  const original = '从窗边走到门口；不固定总秒数。\n保留全部正式锚点。';
  const suggestion = '从课桌走到门口，固定7秒，窗边=0。';
  expect(content(productionCreatorInstruction(task(original), suggestion))).toEqual({
    creatorRequest: original,
    agentSuggestion: suggestion,
  });
});

it('retains the preceding authorized request together with the latest continuation', () => {
  expect(
    content(
      productionCreatorInstruction(task('继续，首镜机位保持低位。', '修正十个镜头。'), '开始修订'),
    ),
  ).toEqual({
    creatorRequest: '修正十个镜头。',
    latestUserMessage: '继续，首镜机位保持低位。',
    agentSuggestion: '开始修订',
  });
});

it('omits only optional advice when it does not fit and rejects oversized original text', () => {
  const original = '保留正文。'.repeat(550) + '结尾也不得改动。';
  const result = productionCreatorInstruction(task(original), '建议。'.repeat(1_000));
  expect(result.length).toBeLessThanOrEqual(4_000);
  expect(content(result)).toEqual({ creatorRequest: original });
  expect(() => productionCreatorInstruction(task('原文。'.repeat(2_000)), '简化原话')).toThrow(
    '未截断要求',
  );
});

it('retains existing callers without a host task', () => {
  expect(productionCreatorInstruction(undefined, '完成当前场。')).toBe('完成当前场。');
  expect(() => productionCreatorInstruction(undefined, '')).toThrow('缺少本次用户制作要求');
});

it('forwards a host-owned request without requiring agent-authored delegation text', () => {
  expect(
    content(productionCreatorInstruction(task('继续，保留对白。', '完成第一场文字制作。'), '')),
  ).toEqual({ creatorRequest: '完成第一场文字制作。', latestUserMessage: '继续，保留对白。' });
});
