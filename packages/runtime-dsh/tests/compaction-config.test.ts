import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test } from 'vitest';
import { contextBudget } from '../src/context-budget.ts';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

test('meters tokens and prunes oversized tool results in both DSH profiles', async () => {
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
    expect(profile).toContain(
      "JSON.parse(process.env.NARRATIVEOS_DSH_CONTEXT_BUDGET_JSON ?? '{}').summaryMaxTokens",
    );
  }
});

test('isolated creation preserves its formal snapshot without automatic summary calls', async () => {
  const profile = await readFile(resolve(projectRoot, 'resources/dsh/agent-runtime.yml'), 'utf8');
  expect(profile).toContain('auto: false');
  expect(profile).toContain('compactionRetries: 0');
  expect(profile).not.toContain("name: './plugins/context-control.mjs'");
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
  expect(contextBudget(32_768)).toEqual({
    thresholdRatio: 0.8,
    retainRatio: 0.16,
    summaryMaxTokens: 8192,
  });
  expect(() => contextBudget(0)).toThrow();
});

test.each([32_768, 262_144, 1_048_576])(
  'orchestration on a %i-token model compacts history before it dominates repeated calls',
  (window) => {
    const budget = contextBudget(window, 'orchestration');
    expect(window * budget.thresholdRatio).toBe(24_576);
    expect(window * budget.retainRatio).toBe(4_096);
    expect(budget.summaryMaxTokens).toBe(4096);
    expect(contextBudget(window, 'creation').summaryMaxTokens).toBe(8192);
  },
);

test('small orchestration models retain capacity safety margins', () => {
  const budget = contextBudget(8192, 'orchestration');
  expect(budget.thresholdRatio).toBe(0.8);
  expect(budget.retainRatio).toBe(0.16);
});

test('the visible profile uses optional methods and bounded automatic compaction', async () => {
  const profile = await readFile(resolve(projectRoot, 'resources/dsh/cordis.yml'), 'utf8');
  expect(profile).toContain("name: '@deepseek-ai/dsh-user-questions'");
  expect(profile).toContain("name: './plugins/user-questions.mjs'");
  expect(profile).toContain("name: '@deepseek-ai/dsh-tool-ask-user'");
  expect(profile).toContain("name: './plugins/optional-skills.mjs'");
  expect(profile).not.toContain("name: '@deepseek-ai/dsh-tool-skill'");
  expect(profile).toContain("name: './plugins/context-control.mjs'");
  expect(profile).toContain('auto: false');
  expect(profile).toContain('compactionRetries: 0');
});
