import { BusinessError, Value } from '@narrativeos/contracts/common';
import { ConfigurationUpdateInputSchema, type ApplicationConfig, type ConfigurationOutput, type ConfigurationUpdateInput } from '@narrativeos/contracts/configuration';
import type { ConfigurationStore } from '../../ports/configuration.js';
import type { ExecutionContext } from '../execution-context.js';
import { authorize } from '../access/authorize.js';
import { serverCatalog } from '../../domain/production/server-catalog.js';
export function createConfiguration(ports: { configuration: ConfigurationStore }) {
  function publicSnapshot(config: ApplicationConfig, revision: string): ConfigurationOutput {
    return { revision, effectiveSource: 'application_config_file', configuration: { schemaVersion: 2, server: config.server, comfyui: config.comfyui ?? { apiUrl: '' }, videoApi: { autodl: { configured: !!config.videoApi?.autodl.token, enabled: config.videoApi?.autodl.enabled ?? false, maxConcurrent: config.videoApi?.autodl.maxConcurrent ?? 1 } } } };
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
      if (prior.config.autodl?.serverRef) {
        const ref = prior.config.autodl.serverRef;
        const before = serverCatalog(prior.config.comfyui, prior.revision).servers.find(row => row.serverRef === ref);
        const after = serverCatalog(comfyui as ApplicationConfig['comfyui'], prior.revision).servers.find(row => row.serverRef === ref);
        if (!after || before?.apiUrl !== after.apiUrl) throw new BusinessError({ code: 'INVALID_INPUT', message: '请先解除 AutoDL 实例绑定，再移除服务器或更换地址。', retryable: false });
      }
      const videoApi = structuredClone(prior.config.videoApi ?? { autodl: { enabled: false, maxConcurrent: 1 } });
      const apiChanges = input.changes.videoApi?.autodl;
      if (apiChanges) {
        if (apiChanges.token === null) delete videoApi.autodl.token;
        else if (apiChanges.token !== undefined) {
          if (!apiChanges.token.trim() || /[\r\n]/.test(apiChanges.token)) throw new BusinessError({ code: 'INVALID_INPUT', message: '请输入有效的 AutoDL 视频 API Token。', retryable: false });
          videoApi.autodl.token = apiChanges.token.trim();
        }
        if (apiChanges.enabled !== undefined) videoApi.autodl.enabled = apiChanges.enabled;
        if (apiChanges.maxConcurrent !== undefined) videoApi.autodl.maxConcurrent = apiChanges.maxConcurrent;
      }
      if (videoApi.autodl.enabled && !videoApi.autodl.token) throw new BusinessError({ code: 'INVALID_INPUT', message: '请先填写 AutoDL 视频 API Token，再启用生成。', retryable: false });
      const saved = await ports.configuration.replace(input.expectedRevision, { ...prior.config,
        videoApi, comfyui: comfyui as NonNullable<ApplicationConfig['comfyui']> });
      return publicSnapshot(saved.config, saved.revision);
    },
  };
}
