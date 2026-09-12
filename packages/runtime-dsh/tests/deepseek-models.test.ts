import { expect, test } from 'vitest';
import type { AiProviderProfile } from '@narrativeos/contracts';
import { prepareDeepSeekProfile } from '../src/deepseek-models';

const profile = {
  id: 'deepseek',
  protocol: 'openai-completions',
  baseUrl: 'https://api.deepseek.com',
  models: [{ id: 'deepseek-v4-flash', reasoningEfforts: ['off', 'high', 'max', 'medium'] }],
} as AiProviderProfile;

test.each(['openai-completions', 'dsh-catalog'] as const)(
  'official Flash %s adds low without changing stored preferences',
  (protocol) => {
    const original = {
      ...profile,
      protocol,
      source: 'dsh-catalog' as const,
      catalogProviderId: 'deepseek',
    };
    const prepared = prepareDeepSeekProfile(original);
    expect(prepared.models[0]!.reasoningEfforts).toEqual(['off', 'high', 'max', 'medium', 'low']);
    expect(original.models[0]!.reasoningEfforts).not.toContain('low');
    expect(prepareDeepSeekProfile(prepared)).toBe(prepared);
  },
);

test.each([
  { baseUrl: 'https://proxy.example.test/v1' },
  { baseUrl: 'http://api.deepseek.com' },
  { protocol: 'openai-responses' },
  { models: [{ id: 'deepseek-v4-pro', reasoningEfforts: ['high', 'max'] }] },
])('does not infer capabilities for another endpoint or model: %j', (changes) => {
  const other = { ...profile, ...changes } as AiProviderProfile;
  expect(prepareDeepSeekProfile(other)).toBe(other);
});
