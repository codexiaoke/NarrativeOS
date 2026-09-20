import { expect, test } from 'vitest';
import { productionReasoningEffort } from './production-model-policy';

test('uses supported non-thinking production after high and medium exhaust output', () => {
  for (const effort of ['high', 'medium', 'off']) {
    expect(productionReasoningEffort('deepseek-v4-flash', effort, ['off', 'medium', 'high'])).toBe(
      'off',
    );
  }
  expect(productionReasoningEffort('deepseek-v4-flash', 'high', ['medium', 'high'])).toBe('high');
  expect(productionReasoningEffort('MiniMax-M3', 'high', ['off', 'high'])).toBe('off');
  expect(productionReasoningEffort('MiniMax-M3', 'off', ['off', 'high'])).toBe('off');
  expect(productionReasoningEffort('another-model', 'high', ['off', 'high'])).toBe('high');
});
