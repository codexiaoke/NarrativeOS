import { BusinessError, Value } from '@narrativeos/contracts/common';
import { ConfigurationUpdateInputSchema, type ApplicationConfig, type ConfigurationOutput, type ConfigurationUpdateInput } from '@narrativeos/contracts/configuration';
import type { ConfigurationStore } from '../../ports/configuration.js';
import type { ExecutionContext } from '../execution-context.js';
import { authorize } from '../access/authorize.js';
import { serverCatalog } from '../../domain/production/server-catalog.js';
export function createConfiguration(ports: { configuration: ConfigurationStore }) {
  function publicSnapshot(config: ApplicationConfig, revision: string): ConfigurationOutput {
    return { revision, effectiveSource: 'application_config_file', configuration: { schemaVersion: 2, server: config.server, comfyui: config.comfyui ?? { apiUrl: '' } } };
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
      const comfyui = { ...(prior.config.comfyui ?? { apiUrl: '' }), ...input.changes.comfyui };
      if (comfyui.defaultServerRef === null) delete comfyui.defaultServerRef;
      serverCatalog(comfyui as ApplicationConfig['comfyui'], prior.revision);
      const saved = await ports.configuration.replace(input.expectedRevision, { ...prior.config,
        comfyui: comfyui as NonNullable<ApplicationConfig['comfyui']> });
      return publicSnapshot(saved.config, saved.revision);
    },
  };
}
