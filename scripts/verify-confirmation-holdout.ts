// Explicit opt-in network evaluation. It does not write projects or alter decision policy.
import { mkdir, writeFile } from 'node:fs/promises';
import { applicationConfigPath, readApplicationConfig } from '@narrativeos/adapters/files';
import { createJevProvider } from '@narrativeos/adapters/jev';
import { prepareDecision, interpretDecision } from '@narrativeos/core/decisions';
import { DecisionRequestSchema, type DecisionRequest, type ProviderEvaluation } from '@narrativeos/contracts/decisions';
import { Value } from '@narrativeos/contracts/common';
import { confirmationHoldout, confirmationStress } from '../tests/acceptance/jev/confirmation-holdout.js';

const stress = process.argv.includes('--stress');
const samples = stress ? confirmationStress : confirmationHoldout;
const config = await readApplicationConfig(applicationConfigPath());
if (!config.jev.apiKey) throw new Error('请先填写应用配置中的 jev.apiKey。');
if (new Set(samples.map(p => p.name)).size !== samples.length) throw new Error('样例名称重复');
for (const pair of samples) for (const input of [pair.positive, pair.negative]) {
  if (!Value.Check(DecisionRequestSchema, input)) throw new Error('样例不符合判断契约');
}
const provider = createJevProvider(config.jev);
type Row = {
  name: string; partition: 'calibration' | 'validation'; variant: 'positive' | 'negative'; expectedConfirmed: boolean; confirmed: boolean; matches: boolean;
  request: DecisionRequest; prepared: ReturnType<typeof prepareDecision>; result: ProviderEvaluation; status: ReturnType<typeof interpretDecision>;
  offlineThresholdComparison: { minConfidence: number; accepted: boolean }[];
};
const rows: Row[] = [];
try {
  for (const pair of samples) for (const [variant, input] of [['positive', pair.positive], ['negative', pair.negative]] as const) {
    const prepared = prepareDecision(input);
    const result = await provider.evaluate(prepared);
    const expectedConfirmed = variant === 'positive';
    const status = interpretDecision(input.scenario, result);
    const confirmed = status === 'decided' && result.status === 'answered' && result.answer.choice === 'confirmed';
    const thresholds = [0.8, 0.7, 0.6].map(minConfidence => {
      const ranked = result.status === 'answered' ? Object.values(result.answer.probabilities).sort((a, b) => b - a) : [];
      const accepted = result.status === 'answered' && result.answer.choice === 'confirmed'
        && result.answer.confidence >= minConfidence && (ranked[0] ?? 0) >= 0.7 && (ranked[0] ?? 0) - (ranked[1] ?? 0) >= 0.25;
      return { minConfidence, accepted };
    });
    rows.push({ name: pair.name, partition: pair.partition, variant, expectedConfirmed, confirmed, matches: confirmed === expectedConfirmed,
      request: input, prepared, result, status, offlineThresholdComparison: thresholds });
    console.log(JSON.stringify({ name: pair.name, variant, expectedConfirmed, confirmed, status }));
    if (result.status === 'unavailable') throw new Error('供应商不可用，保留部分结果；本轮不算完整验收。');
  }
} finally {
  const summary = [...new Set(samples.map(sample => sample.partition))].map(partition => ({ partition, completed: rows.filter(r => r.partition === partition).length,
    thresholds: [0.8, 0.7, 0.6].map(minConfidence => {
      const subset = rows.filter(r => r.partition === partition);
      const accepted = (r: typeof rows[number]) => r.offlineThresholdComparison.find(t => t.minConfidence === minConfidence)!.accepted;
      return { minConfidence, falseAccepts: subset.filter(r => !r.expectedConfirmed && accepted(r)).length,
        falseRejects: subset.filter(r => r.expectedConfirmed && !accepted(r)).length };
    }),
  }));
  await mkdir('.narrativeos/evidence', { recursive: true });
  await writeFile('.narrativeos/evidence/confirmation-holdout.json', JSON.stringify({ checkedAt: new Date().toISOString(), syntheticData: true,
    cohort: stress ? 'complex_validation' : 'independent', actualClientAppsTested: false, sharedWritesTested: false, policyChanged: false, expectedCount: samples.length * 2, completed: rows.length, summary, rows }, null, 2) + '\n');
  console.log(JSON.stringify({ summary }));
}
if (rows.length !== samples.length * 2 || rows.some(r => !r.matches)) process.exitCode = 1;
