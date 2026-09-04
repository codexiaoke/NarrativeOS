import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test } from 'vitest';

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
    expect(profile).toContain('thresholdRatio: 0.05');
    expect(profile).toContain('retainTokens: 8000');
    expect(profile).toContain('maxTokens: 4000');
  }
});
