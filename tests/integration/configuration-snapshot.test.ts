import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultApplicationConfig, type ApplicationConfig } from '@narrativeos/contracts/configuration';
import type { ConfigurationStore } from '@narrativeos/core/ports';
import { createApplication } from '@narrativeos/core/application';
import { createSqlitePersistence } from '@narrativeos/adapters/sqlite';
import { system } from '@narrativeos/adapters/system';
import { resolve } from 'node:path';

for (const restoreOriginal of [false, true]) {
  test(`连接检测使用所标记版本的配置；并发修改${restoreOriginal ? '后改回原值' : '后保留新值'}`, async t => {
    const persistence = createSqlitePersistence({ databasePath: ':memory:', migrationsDirectory: resolve('packages/adapters/src/sqlite/migrations') });
    t.after(() => persistence.close());
    const first = { config: defaultApplicationConfig(), revision: 'revision-a' };
    const second = { config: { ...first.config, jev: { ...first.config.jev, model: 'another-model' } }, revision: 'revision-b' };
    let current = first;
    const store: ConfigurationStore = {
      async read() { return structuredClone(current); },
      async replace() { throw new Error('The check must not write configuration.'); },
    };
    const application = createApplication({
      persistence, system, configuration: store,
      async getDecisionProvider(configuration?: ApplicationConfig['jev']) {
        // Another admin saves after the initial snapshot, before provider creation.
        current = second;
        const used = configuration ?? (await store.read()).config.jev;
        return {
          identity: used.model,
          async evaluate() {
            if (restoreOriginal) current = first;
            return { status: 'answered' as const, model: used.model, answer: { choice: 'two', probabilities: { two: 1, other: 0 }, confidence: 1 }, usage: { inputTokens: 0, outputTokens: 0 }, elapsedMs: 0, attempts: 1 };
          },
        };
      },
    });
    const result = await application.configuration!.configurationCheck({ clientId: 'admin', permissions: ['admin'], allowedProjectRefs: null });
    assert.equal(result.checkedRevision, first.revision);
    assert.equal(result.result.status, 'answered');
    if (result.result.status === 'answered') assert.equal(result.result.model, first.config.jev.model);
    assert.equal(result.isCurrent, restoreOriginal);
  });
}
