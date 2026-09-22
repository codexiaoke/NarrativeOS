import { mkdir, writeFile } from 'node:fs/promises';
import { applicationConfigPath, readApplicationConfig } from '@narrativeos/adapters/files';
import { createJevProvider } from '@narrativeos/adapters/jev';
import { prepareDecision, interpretDecision } from '@narrativeos/core/decisions';
import { samples } from '../tests/acceptance/jev/samples.js';
const config = await readApplicationConfig(applicationConfigPath());
if (!config.jev.apiKey) throw new Error('请先填写应用配置中的 jev.apiKey。');
const provider = createJevProvider(config.jev);
const rows = [];
for (const sample of samples) {
  const prepared = prepareDecision(sample.input);
  const result = await provider.evaluate(prepared);
  const actual = result.status === 'answered' ? result.answer.choice : result.reason;
  const row = { name: sample.name, input: sample.input, expected: sample.expected, actual, matches: actual === sample.expected, status: interpretDecision(sample.input.scenario, result), profileVersion: prepared.profileVersion, result };
  rows.push(row);
  console.log(JSON.stringify({ name: row.name, actual, matches: row.matches, status: row.status, elapsedMs: result.elapsedMs }));
  if (result.status === 'unavailable') break;
}
await mkdir('.narrativeos/evidence', { recursive: true });
await writeFile('.narrativeos/evidence/jev.json', JSON.stringify({ checkedAt: new Date().toISOString(), sampleCount: samples.length, completed: rows.length, rows }, null, 2) + '\n', { mode: 0o600 });
if (rows.length !== samples.length || rows.some(row => !row.matches)) process.exitCode = 1;
