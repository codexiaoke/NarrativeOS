import { request as httpsRequest } from 'node:https';
import { BusinessError } from '@narrativeos/contracts/common';
import type { AutoDLClient } from '@narrativeos/core/ports';
import type { AutoDLInstance } from '@narrativeos/contracts/configuration/autodl';

// Fixed origin; no redirects, caller-supplied URL, upstream diagnostics or credentials in results.
const origin = 'https://www.autodl.art';
const prefix = '/api/v1/adl_dev/dev/instance/pro/';
type Transport = (path: string, method: 'GET' | 'POST', token: string, body: Record<string, unknown>) => Promise<unknown>;
const unavailable = () => new BusinessError({ code: 'INTERNAL_ERROR', message: 'AutoDL 请求未能确认，请检查网络和 Token 后刷新实例状态；不要把未确认的操作当作成功。', retryable: true });
const object = (value: unknown): Record<string, unknown> | undefined => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
const text = (value: unknown) => typeof value === 'string' ? value.slice(0, 300) : '';
const request: Transport = async (path, method, token, body) => new Promise((resolve, reject) => {
  const bytes = method === 'POST' ? Buffer.from(JSON.stringify(body)) : undefined;
  const req = httpsRequest(new URL(prefix + path, origin), { method, headers: { Authorization: token, ...(bytes ? { 'Content-Type': 'application/json', 'Content-Length': bytes.length } : {}) }, timeout: 12000 }, res => {
    const chunks: Buffer[] = []; let length = 0;
    res.on('data', (chunk: Buffer) => { length += chunk.length; if (length > 1024 * 1024) { res.destroy(); reject(unavailable()); } else chunks.push(chunk); });
    res.on('error', () => reject(unavailable()));
    res.on('end', () => {
      if (res.statusCode === 401 || res.statusCode === 403) { reject(new BusinessError({ code: 'INVALID_INPUT', message: 'AutoDL Token 无效或没有实例访问权限，请在设置中更新。', retryable: false })); return; }
      if (res.statusCode !== 200) { reject(unavailable()); return; }
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { reject(unavailable()); }
    });
  });
  req.on('timeout', () => req.destroy()); req.on('error', () => reject(unavailable())); req.end(bytes);
});
export function createAutoDLClient(transport: Transport = request): AutoDLClient {
  async function call(path: string, method: 'GET' | 'POST', token: string, body: Record<string, unknown>) {
    if (!token || /[\r\n]/.test(token)) throw new BusinessError({ code: 'INVALID_INPUT', message: '请先在网页设置中填写 AutoDL Token。', retryable: false });
    const response = object(await transport(path, method, token, body));
    if (response?.code !== 'Success') throw unavailable();
    return response.data;
  }
  return {
    async list(token, page) {
      const data = object(await call('list', 'POST', token, { page_index: page, page_size: 20 }));
      if (!Array.isArray(data?.list) || typeof data.max_page !== 'number' || !Number.isInteger(data.max_page) || data.max_page < 0) throw unavailable();
      const instances: AutoDLInstance[] = data.list.map(value => {
        const row = object(value); if (!row || typeof row.uuid !== 'string' || !/^pro-[A-Za-z0-9-]+$/.test(row.uuid) || typeof row.status !== 'string') throw unavailable();
        const started = object(row.started_at);
        return { instanceUuid: row.uuid, name: text(row.name), status: text(row.status), region: text(row.region_name), gpu: text(row.gpu_spec_uuid),
          application: text(object(row.cg_application_info)?.application_name), chargeType: text(row.charge_type),
          ...(text(object(row.cg_application_info)?.application_uuid) ? { applicationUuid: text(object(row.cg_application_info)?.application_uuid) } : {}),
          ...(text(object(row.cg_application_info)?.current_version) ? { applicationVersion: text(object(row.cg_application_info)?.current_version) } : {}),
          startedAt: started?.Valid === true && typeof started.Time === 'string' ? started.Time : null };
      });
      return { instances, page, totalPages: data.max_page };
    },
    // The live API requires query parameters, despite its documentation showing a GET body.
    async status(token, instanceUuid) { const data = await call(`status?${new URLSearchParams({ instance_uuid: instanceUuid })}`, 'GET', token, {}); if (typeof data !== 'string' || !data) throw unavailable(); return data.slice(0, 100); },
    async power(token, instanceUuid, action) { await call(action === 'start' ? 'power_on' : 'power_off', 'POST', token, { instance_uuid: instanceUuid, ...(action === 'start' ? { payload: 'gpu' } : {}) }); },
    async details(token, instanceUuid) {
      const data = object(await call(`snapshot?${new URLSearchParams({ instance_uuid: instanceUuid })}`, 'GET', token, {}));
      if (!data) throw unavailable();
      const application = object(data.cg_application_info);
      return { instanceUuid, applicationUuid: text(application?.application_uuid) || null, applicationVersion: text(application?.current_version) || null };
    },
    async create(token, input) {
      const data = await call('create', 'POST', token, { req_gpu_amount: input.gpuAmount, expand_system_disk_by_gb: input.expandSystemDiskGb,
        // AutoDL's application UI adds "v" to image_version; the API uses the underlying version.
        gpu_spec_uuid: input.gpuSpec, application_uuid: input.applicationUuid, application_version: input.applicationVersion.replace(/^v/, ''),
        instance_name: input.providerName, ...(input.dataCenters.length ? { data_center_list: input.dataCenters } : {}) });
      if (typeof data !== 'string' || !/^pro-[A-Za-z0-9-]+$/.test(data)) throw unavailable();
      return data;
    },
  };
}
