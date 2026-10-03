import { BusinessError } from '@narrativeos/contracts/common';
import type { ApplicationConfig, GenerationServerCatalog } from '@narrativeos/contracts/configuration';
const invalid = (): never => { throw new BusinessError({ code: 'INVALID_INPUT', message: '服务器引用须唯一，默认服务器须已启用且存在；服务器名称与地址不能为空。', retryable: false }); };
export function serverCatalog(config: ApplicationConfig['comfyui'], revision: string): GenerationServerCatalog {
  const servers = [...(config?.servers ?? [])];
  const refs = new Set<string>();
  for (const server of servers) {
    if (!server.serverRef.trim() || server.serverRef === 'comfy:legacy' || refs.has(server.serverRef) || !server.name.trim() || !server.apiUrl.trim()) invalid();
    refs.add(server.serverRef);
  }
  if (config?.apiUrl.trim()) servers.unshift({ serverRef: 'comfy:legacy', name: '原 ComfyUI 地址', apiUrl: config.apiUrl.trim(), enabled: true, maxConcurrent: 1 });
  if (config?.defaultServerRef && !servers.some(row => row.serverRef === config.defaultServerRef && row.enabled)) invalid();
  const enabled = servers.filter(row => row.enabled);
  return { revision, servers, defaultServerRef: config?.defaultServerRef ?? (servers.some(row => row.serverRef === 'comfy:legacy') ? 'comfy:legacy' : enabled.length === 1 ? enabled[0]!.serverRef : null) };
}
export function selectGenerationServer(catalog: GenerationServerCatalog, serverRef?: string) {
  const selected = catalog.servers.find(row => row.serverRef === (serverRef ?? catalog.defaultServerRef));
  if (!selected || !selected.enabled) throw new BusinessError({ code: 'INVALID_INPUT', message: '请选择已启用的算力服务器；多台服务器尚无默认选择时，请明确选择。', retryable: false });
  return selected;
}
