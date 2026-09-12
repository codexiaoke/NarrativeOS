import { expect, test } from 'vitest';
import { productionReasoningEffort } from './production-model-policy';
test('bounds the observed failing authoring configuration without inventing model capabilities', () => {
  expect(productionReasoningEffort('deepseek-v4-flash', 'high', ['medium', 'high'])).toBe('medium');
  expect(productionReasoningEffort('deepseek-v4-flash', 'high', ['high'])).toBe('high');
  expect(productionReasoningEffort('another-model', 'high', ['medium', 'high'])).toBe('high');
  expect(productionReasoningEffort('deepseek-v4-flash', 'medium', ['medium', 'medium'])).toBe(
    'medium',
  );
});
