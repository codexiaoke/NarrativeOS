import { BusinessError, Value } from '@narrativeos/contracts/common';
import { ConfigurationUpdateInputSchema, type ApplicationConfig, type ConfigurationOutput, type ConfigurationUpdateInput } from '@narrativeos/contracts/configuration';
import type { ConfigurationStore } from '../../ports/configuration.js';
import type { DecisionProvider } from '../../ports/decision-provider.js';
import type { ExecutionContext } from '../execution-context.js';
import { authorize } from '../access/authorize.js';
export function createConfiguration(ports: { configuration: ConfigurationStore; getDecisionProvider: (configuration: ApplicationConfig['jev']) => Promise<DecisionProvider> }) {
  function publicSnapshot(config: ApplicationConfig, revision: string): ConfigurationOutput {
    return { revision, effectiveSource: 'application_config_file', configuration: { schemaVersion: 1, server: config.server, comfyui: { apiUrl: config.comfyui?.apiUrl ?? '' }, jev: {
      apiKeyConfigured: !!config.jev.apiKey, apiUrl: config.jev.apiUrl, model: config.jev.model, timeoutMs: config.jev.timeoutMs ?? 15000, maxRetries: config.jev.maxRetries ?? 1,
    } } };
  }
  return {
    async configurationRead(ctx: ExecutionContext) {
      authorize(ctx, 'admin');
      const snapshot = await ports.configuration.read();
      return publicSnapshot(snapshot.config, snapshot.revision);
    },
    async configurationUpdate(input: ConfigurationUpdateInput, ctx: ExecutionContext) {
      authorize(ctx, 'admin');
      if (!Value.Check(ConfigurationUpdateInputSchema, input)) throw new BusinessError({ code: 'INVALID_INPUT', message: '配置字段不符合要求。', retryable: false });
      const prior = await ports.configuration.read();
      const changes = input.changes.jev ?? {};
      const jev = { ...prior.config.jev, ...changes, apiKey: changes.apiKey === null ? '' : changes.apiKey ?? prior.config.jev.apiKey };
      const saved = await ports.configuration.replace(input.expectedRevision, { ...prior.config, jev,
        comfyui: input.changes.comfyui ?? prior.config.comfyui ?? { apiUrl: '' } });
      return publicSnapshot(saved.config, saved.revision);
    },
    async configurationCheck(ctx: ExecutionContext) {
      authorize(ctx, 'admin');
      const snapshot = await ports.configuration.read();
      const provider = await ports.getDecisionProvider(snapshot.config.jev);
      const result = await provider.evaluate({ state: 'NarrativeOS connection check: the literal number is 2.', question: { instructions: 'Select the literal number explicitly shown in the state.', options: { two: 'The number is 2.', other: 'Any other number or no number.' } } });
      const current = await ports.configuration.read();
      return { checkedRevision: snapshot.revision, isCurrent: snapshot.revision === current.revision, result };
    },
  };
}
