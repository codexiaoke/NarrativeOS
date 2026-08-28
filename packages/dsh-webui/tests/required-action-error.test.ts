import assert from 'node:assert/strict';
import test from 'node:test';
import { requiredActionErrorMessage } from '../src/conversation/composer/required-action-error.ts';

test('keeps a concise Chinese business error visible', () => {
  assert.equal(
    requiredActionErrorMessage(new Error('该事项已被其他人处理，请刷新后重新确认。')),
    '该事项已被其他人处理，请刷新后重新确认。',
  );
});

test('hides technical-only action failures', () => {
  assert.equal(
    requiredActionErrorMessage(new Error('reasonCode is unsupported')),
    '操作未完成，请刷新当前事项后重试。',
  );
  assert.equal(
    requiredActionErrorMessage(new Error('当前 revision 409 已变更')),
    '操作未完成，请刷新当前事项后重试。',
  );
});
