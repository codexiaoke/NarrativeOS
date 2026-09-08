import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test } from 'vitest';
import { contextBudget } from '../src/context-budget.ts';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

test('enables the same context protection for visible and isolated DSH agents', async () => {
  const profiles = await Promise.all(
    ['cordis.yml', 'agent-runtime.yml'].map((name) =>
      readFile(resolve(projectRoot, 'resources/dsh', name), 'utf8'),
    ),
  );

  for (const profile of profiles) {
    expect(profile).toContain("name: '@deepseek-ai/dsh-token-meter'");
    expect(profile).toContain("name: '@deepseek-ai/dsh-compaction-tool-result-pruner'");
    expect(profile).toContain('thresholdChars: 8192');
    expect(profile).toContain("name: '@deepseek-ai/dsh-compaction-basic'");
    expect(profile).toContain(
      "JSON.parse(process.env.NARRATIVEOS_DSH_CONTEXT_BUDGET_JSON ?? '{}').thresholdRatio",
    );
    expect(profile).toContain(
      "JSON.parse(process.env.NARRATIVEOS_DSH_CONTEXT_BUDGET_JSON ?? '{}').retainRatio",
    );
    expect(profile).toContain('maxTokens: 8192');
  }
});

test.each([262_144, 1_048_576])(
  'bounds working history independently of a %i-token model window',
  (window) => {
    const budget = contextBudget(window);
    expect(window * budget.thresholdRatio).toBe(65_536);
    expect(window * budget.retainRatio).toBe(12_288);
  },
);

test('preserves smaller models safety margins and rejects unavailable capacity', () => {
  expect(contextBudget(32_768)).toEqual({ thresholdRatio: 0.8, retainRatio: 0.16 });
  expect(() => contextBudget(0)).toThrow();
});
