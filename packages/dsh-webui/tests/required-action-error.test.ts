import { expect, test } from 'vitest';

import { requiredActionErrorMessage } from '../src/conversation/composer/required-action-error.ts';

test('keeps a concise Chinese business error visible', () => {
  expect(requiredActionErrorMessage(new Error('该事项已被其他人处理，请刷新后重新确认。'))).toBe(
    '该事项已被其他人处理，请刷新后重新确认。',
  );
});

test('hides technical-only action failures', () => {
  expect(requiredActionErrorMessage(new Error('reasonCode is unsupported'))).toBe(
    '操作未完成，请刷新当前事项后重试。',
  );
  expect(requiredActionErrorMessage(new Error('当前 revision 409 已变更'))).toBe(
    '操作未完成，请刷新当前事项后重试。',
  );
});
