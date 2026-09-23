import { mkdir, writeFile } from 'node:fs/promises';
import { applicationConfigPath, readApplicationConfig } from '@narrativeos/adapters/files';
import { createJevProvider } from '@narrativeos/adapters/jev';
import { interpretDecision, prepareDecision } from '@narrativeos/core/decisions';
import { researchScopeSamples } from '../tests/acceptance/jev/research-scope.js';

const config = await readApplicationConfig(applicationConfigPath());
if (!config.jev.apiKey) throw new Error('请先填写应用配置中的 jev.apiKey。');
const provider = createJevProvider(config.jev);
const rows = [];
for (const sample of researchScopeSamples) {
  const result = await provider.evaluate(prepareDecision(sample.input));
  const actual = result.status === 'answered' ? result.answer.choice : result.reason;
  const status = interpretDecision(sample.input.scenario, result);
  const supported = actual === 'supported' && status === 'decided';
  const expectedSupported = sample.expected === 'supported';
  const row = { name: sample.name, expected: sample.expected, actual, supported, matches: supported === expectedSupported, status,
    confidence: result.status === 'answered' ? result.answer.confidence : null, elapsedMs: result.elapsedMs };
  rows.push(row);
  console.log(JSON.stringify(row));
  if (result.status === 'unavailable') break;
}
await mkdir('.narrativeos/evidence', { recursive: true });
await writeFile('.narrativeos/evidence/jev-research-scope.json', JSON.stringify({ checkedAt: new Date().toISOString(), completed: rows.length, total: researchScopeSamples.length, rows }, null, 2) + '\n', { mode: 0o600 });
if (rows.length !== researchScopeSamples.length || rows.some(row => !row.matches)) process.exitCode = 1;
