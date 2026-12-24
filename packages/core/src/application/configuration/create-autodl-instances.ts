import { BusinessError, Value } from '@narrativeos/contracts/common';
import { AutoDLApplicationCheckInputSchema, AutoDLCreateInputSchema, AutoDLCreateStatusInputSchema, AutoDLCreateReadInputSchema,
  type AutoDLApplicationCheckInput, type AutoDLApplicationCheckOutput, type AutoDLCreateInput, type AutoDLCreateOutput, type AutoDLCreateRecord, type AutoDLCreateStatusInput } from '@narrativeos/contracts/configuration/autodl';
import type { ConfigurationStore } from '../../ports/configuration.js';
import type { Persistence } from '../../ports/persistence.js';
import type { System } from '../../ports/system.js';
import type { AutoDLClient } from '../../ports/autodl.js';
import type { RecommendedWorkflowCatalog } from '../../ports/recommended-workflows.js';
import type { ExecutionContext } from '../execution-context.js';
import { authorize } from '../access/authorize.js';
const invalid = (message: string): never => { throw new BusinessError({ code: 'INVALID_INPUT', message, retryable: false }); };
const versionKey = (value: string) => value.replace(/^v/, '');
export function createAutoDLInstances(ports: { configuration: ConfigurationStore; provider: AutoDLClient; persistence: Persistence; system: System;
  recommendedWorkflows?: RecommendedWorkflowCatalog; exclusive<T>(operation: () => Promise<T>): Promise<T> }) {
  const { persistence, system } = ports;
  function access(ctx: ExecutionContext, permission: 'read' | 'write') {
    authorize(ctx, permission);
    if (ctx.allowedProjectRefs !== null) throw new BusinessError({ code: 'FORBIDDEN', message: '算力创建和应用核对需要全局访问权限。', retryable: false });
  }
  function preset(ref: string, version: string) {
    return ports.recommendedWorkflows?.get(ref, version)?.manifest ?? invalid('推荐资源版本不可用，请重新读取后选择。');
  }
  function output(record: AutoDLCreateRecord, replayed: boolean, message?: string): AutoDLCreateOutput {
    return { requestRef: record.requestRef, status: record.status, instanceUuid: record.instanceUuid ?? null, replayed,
      message: message ?? (record.status === 'created' ? '实例创建已确认，请读取实例列表并绑定对应的 ComfyUI 服务器。' : '创建结果尚未确认，请核对实例；不会自动重发创建请求。') };
  }
  return {
    creationRequestsRead(input: {}, ctx: ExecutionContext) {
      access(ctx, 'read');
      if (!Value.Check(AutoDLCreateReadInputSchema, input)) invalid('创建记录读取参数无效。');
      const records = persistence.read.autodlCreations.list();
      return { requests: records.slice(0, 20).map(({ clientId: _client, idempotencyKey: _key, fingerprint: _fingerprint, input, providerName: _providerName, ...row }) => ({ ...row, name: input.name })), total: records.length };
    },
    async applicationCheck(input: AutoDLApplicationCheckInput, ctx: ExecutionContext): Promise<AutoDLApplicationCheckOutput> {
      access(ctx, 'read'); if (!Value.Check(AutoDLApplicationCheckInputSchema, input)) invalid('应用核对参数无效。');
      const expected = preset(input.presetRef, input.expectedPresetVersion).application;
      const token = (await ports.configuration.read()).config.autodl?.token;
      if (!token || !ports.provider.details) invalid('请先配置 AutoDL Token，并使用支持应用详情核对的接入。');
      const actual = await ports.provider.details!(token!, input.instanceUuid);
      const status = !actual.applicationUuid || !actual.applicationVersion ? 'unknown' :
        actual.applicationUuid === expected.uuid && versionKey(actual.applicationVersion) === versionKey(expected.version) ? 'matched' : 'different';
      return { ...actual, expectedApplicationUuid: expected.uuid, expectedApplicationVersion: expected.version, status,
        message: status === 'matched' ? '实际应用版本与推荐资源一致；请继续检查真实节点、模型和工作流，声画质量另行验收。' :
          status === 'different' ? '实际应用与推荐版本不同，请选择对应实例或按自定义工作流方式绑定。' : '未取得准确应用版本，不能将该实例标记为推荐应用适配。' };
    },
    async instanceCreate(input: AutoDLCreateInput, ctx: ExecutionContext): Promise<AutoDLCreateOutput> {
      access(ctx, 'write'); if (!Value.Check(AutoDLCreateInputSchema, input) || !input.name.trim()) invalid('请明确实例名称、算力、地区及按量计费方式。');
      return ports.exclusive(async () => {
        const fingerprint = system.fingerprint(input), previous = persistence.read.autodlCreations.find(ctx.clientId, input.idempotencyKey);
        if (previous) {
          if (previous.fingerprint !== fingerprint) throw new BusinessError({ code: 'IDEMPOTENCY_CONFLICT', message: '该创建标识已经用于另一项实例配置，请读取原创建记录。', retryable: false });
          return output(previous, true);
        }
        const saved = await ports.configuration.read();
        if (saved.revision !== input.expectedRevision) throw new BusinessError({ code: 'REVISION_CONFLICT', message: 'AutoDL 配置已变化，请重新读取后创建。', currentRevision: saved.revision, retryable: false });
        const token = saved.config.autodl?.token;
        if (!token || !ports.provider.create) invalid('请先保存 AutoDL Token，并使用支持实例创建的接入。');
        const application = preset(input.presetRef, input.expectedPresetVersion).application;
        const requestRef = system.newRef('autodl_create');
        const record: AutoDLCreateRecord = { requestRef, clientId: ctx.clientId, idempotencyKey: input.idempotencyKey, fingerprint, input: structuredClone(input),
          providerName: `${input.name.trim()} [NOS:${requestRef}]`, applicationUuid: application.uuid, applicationVersion: application.version,
          requestedAt: system.now(), status: 'confirmation_pending' };
        persistence.transaction(tx => {
          if (tx.autodlCreations.list().some(row => row.status === 'confirmation_pending')) invalid('上一项实例创建结果尚未确认，请先对账，避免重复创建计费。');
          tx.autodlCreations.save(record);
        });
        // Persist before any external side effect. An unknown response remains pending across restart.
        try {
          const instanceUuid = await ports.provider.create!(token!, { gpuSpec: input.gpuSpec, gpuAmount: input.gpuAmount, expandSystemDiskGb: input.expandSystemDiskGb,
            dataCenters: input.dataCenters, applicationUuid: application.uuid, applicationVersion: application.version, providerName: record.providerName });
          if (!/^pro-[A-Za-z0-9-]+$/.test(instanceUuid)) return output(record, false);
          const confirmed = { ...record, status: 'created' as const, instanceUuid };
          persistence.transaction(tx => tx.autodlCreations.save(confirmed));
          return output(confirmed, false);
        } catch { return output(record, false); }
      });
    },
    async creationStatus(input: AutoDLCreateStatusInput, ctx: ExecutionContext): Promise<AutoDLCreateOutput> {
      access(ctx, 'read'); if (!Value.Check(AutoDLCreateStatusInputSchema, input)) invalid('创建状态参数无效。');
      return ports.exclusive(async () => {
        const record = persistence.read.autodlCreations.read(input.requestRef) ?? invalid('没有找到该创建请求。');
        if (record.status === 'created') return output(record, true);
        const token = (await ports.configuration.read()).config.autodl?.token;
        if (!token) invalid('请先更新 AutoDL Token，再核对已有创建请求。');
        const matches: string[] = [];
        let complete = false;
        try {
          // Bounded pagination; absence never authorizes retry, even after a complete search.
          for (let page = 1; page <= 10; page++) {
            const listed = await ports.provider.list(token!, page);
            matches.push(...listed.instances.filter(row => row.name === record.providerName && row.applicationUuid === record.applicationUuid && row.applicationVersion && versionKey(row.applicationVersion) === versionKey(record.applicationVersion)).map(row => row.instanceUuid));
            if (page >= listed.totalPages) { complete = true; break; }
          }
        } catch { return output(record, true, '实例列表尚不可确认，创建请求已保留；不会自动重发。'); }
        const unique = [...new Set(matches)];
        if (!complete || unique.length !== 1) return output(record, true, '尚未找到唯一对应的准确应用实例，请核对 AutoDL 控制台；不会自动重发创建请求。');
        const confirmed = { ...record, status: 'created' as const, instanceUuid: unique[0]! };
        persistence.transaction(tx => tx.autodlCreations.save(confirmed));
        return output(confirmed, true);
      });
    },
  };
}
