import { BusinessError, Value } from '@narrativeos/contracts/common';
import type { WorkflowRecord, ProductionWriteOutput, WorkflowCheckOutput } from '@narrativeos/contracts/production';
import { GlobalWorkflowReadInputSchema, GlobalWorkflowRegisterInputSchema, GlobalWorkflowPublishInputSchema, GlobalWorkflowDefaultInputSchema, GlobalWorkflowCheckInputSchema,
  type GlobalWorkflowState, type GlobalWorkflowReadOutput, type GlobalWorkflowRegisterInput, type GlobalWorkflowPublishInput, type GlobalWorkflowDefaultInput, type GlobalWorkflowCheckInput } from '@narrativeos/contracts/production/workflows';
import type { GenerationServerCatalog } from '@narrativeos/contracts/configuration';
import type { Persistence } from '../../ports/persistence.js';
import type { System } from '../../ports/system.js';
import type { ComfyClient } from '../../ports/production.js';
import type { ExecutionContext } from '../execution-context.js';
import { authorize } from '../access/authorize.js';
import { registerWorkflowRecord } from '../../domain/production/workflow-registration.js';
import type { RecommendedWorkflowCatalog } from '../../ports/recommended-workflows.js';
import { RecommendedWorkflowReadInputSchema, RecommendedWorkflowSelectInputSchema, RecommendedWorkflowFileInputSchema,
  type RecommendedWorkflowSelectInput, type RecommendedWorkflowFileInput, type RecommendedWorkflowReadOutput, type RecommendedWorkflowFileOutput } from '@narrativeos/contracts/production/recommended-workflows';
const invalid = (message: string): never => { throw new BusinessError({ code: 'INVALID_INPUT', message, retryable: false }); };
export const emptyGlobalWorkflows = (): GlobalWorkflowState => ({ revision: 'workflows:empty', workflows: [], defaultWorkflowRef: null });
export function createGlobalWorkflows(ports: { persistence: Persistence; system: System; comfy: ComfyClient; recommendedWorkflows?: RecommendedWorkflowCatalog; getComfyServers(): Promise<GenerationServerCatalog>; getComfyUrl(): Promise<string> }) {
  const { persistence, system } = ports;
  function access(ctx: ExecutionContext, permission: 'read' | 'write') {
    authorize(ctx, permission);
    if (permission === 'write' && ctx.allowedProjectRefs !== null)
      throw new BusinessError({ code: 'FORBIDDEN', message: '修改全局工作流需要本机全部作品的写入权限。', retryable: false });
  }
  function find(state: GlobalWorkflowState, ref: string): WorkflowRecord {
    return state.workflows.filter(row => row.workflowRef === ref).sort((a, b) => b.version - a.version)[0] ?? invalid('全局工作流不存在，请重新读取工作流库。');
  }
  function write<I extends { expectedLibraryRevision: string; idempotencyKey: string }>(action: string, input: I, ctx: ExecutionContext, change: (state: GlobalWorkflowState) => { ref: string; version?: number }): ProductionWriteOutput {
    access(ctx, 'write');
    const operation = { clientId: ctx.clientId, action, scopeRef: 'global-workflows', key: input.idempotencyKey }, fingerprint = system.fingerprint(input);
    return persistence.transaction(tx => {
      const prior = tx.operations.find(operation);
      if (prior) {
        if (prior.fingerprint !== fingerprint) throw new BusinessError({ code: 'IDEMPOTENCY_CONFLICT', message: '这次操作标识已用于另一项工作流操作。', retryable: false });
        if (!('ref' in prior.result)) throw new Error('Unexpected global workflow operation.');
        return { ...prior.result, replayed: true };
      }
      const state = structuredClone(tx.globalWorkflows.read() ?? emptyGlobalWorkflows());
      if (state.revision !== input.expectedLibraryRevision) throw new BusinessError({ code: 'REVISION_CONFLICT', message: '全局工作流库已更新，请重新读取再保存。', currentRevision: state.revision, retryable: false });
      const changed = change(state); state.revision = system.newRef('workflow_library_rev');
      tx.globalWorkflows.save(state, input.expectedLibraryRevision);
      const result = { ...changed, revision: state.revision, replayed: false };
      tx.operations.save({ ...operation, fingerprint, result }); return result;
    });
  }
  return {
    recommendedRead(input: {}, ctx: ExecutionContext): RecommendedWorkflowReadOutput {
      access(ctx, 'read'); if (!Value.Check(RecommendedWorkflowReadInputSchema, input)) invalid('推荐工作流读取参数无效。');
      return { presets: ports.recommendedWorkflows?.list() ?? [] };
    },
    recommendedFile(input: RecommendedWorkflowFileInput, ctx: ExecutionContext): RecommendedWorkflowFileOutput {
      access(ctx, 'read'); if (!Value.Check(RecommendedWorkflowFileInputSchema, input)) invalid('推荐文件读取参数无效。');
      const bundle = ports.recommendedWorkflows?.get(input.presetRef, input.version) ?? invalid('该推荐资源版本不可用，请重新读取推荐列表。');
      return { presetRef: input.presetRef, version: input.version, fileName: input.file === 'api' ? 'workflow-api.json' : 'input-mapping.json',
        sha256: input.file === 'api' ? bundle.manifest.apiSha256 : bundle.manifest.mappingSha256, content: input.file === 'api' ? bundle.apiJson : bundle.mappingJson };
    },
    recommendedSelect(input: RecommendedWorkflowSelectInput, ctx: ExecutionContext) {
      if (!Value.Check(RecommendedWorkflowSelectInputSchema, input)) invalid('推荐工作流选择参数无效。');
      access(ctx, 'write');
      const bundle = ports.recommendedWorkflows?.get(input.presetRef, input.expectedPresetVersion) ?? invalid('推荐资源版本不可用，请重新读取后选择。');
      return write('recommended_workflow_select', input, ctx, state => {
        const manifest = bundle.manifest;
        let record = state.workflows.find(row => row.presetSource?.presetRef === manifest.presetRef && row.presetSource.presetVersion === manifest.version &&
          row.presetSource.apiSha256 === manifest.apiSha256 && row.presetSource.mappingSha256 === manifest.mappingSha256 &&
          find(state, row.workflowRef).version === row.version);
        if (!record) {
          record = registerWorkflowRecord({ ...bundle.mapping, fileName: 'workflow-api.json', apiJson: bundle.apiJson,
            source: { kind: 'user', note: `用户明确选择团队发布资源 ${manifest.presetRef}@${manifest.version}，适配 ${manifest.application.uuid}:${manifest.application.version}；原图及映射取自该固定发行资源。` } }, system);
          if (record.graphHash !== manifest.graphHash) invalid('推荐资源原图指纹不一致，未登记。');
          record.presetSource = { presetRef: manifest.presetRef, presetVersion: manifest.version, applicationUuid: manifest.application.uuid,
            applicationVersion: manifest.application.version, apiSha256: manifest.apiSha256, mappingSha256: manifest.mappingSha256 };
          state.workflows.push(record);
        }
        if (input.setDefault) state.defaultWorkflowRef = record.workflowRef;
        return { ref: record.workflowRef, version: record.version };
      });
    },
    read(input: {}, ctx: ExecutionContext): GlobalWorkflowReadOutput {
      access(ctx, 'read'); if (!Value.Check(GlobalWorkflowReadInputSchema, input)) invalid('工作流库读取参数无效。');
      const state = persistence.read.globalWorkflows.read() ?? emptyGlobalWorkflows();
      return { revision: state.revision, defaultWorkflowRef: state.defaultWorkflowRef,
        workflows: [...new Set(state.workflows.map(row => row.workflowRef))].map(ref => {
          const { graph: _graph, sourceDefinition: _source, ...summary } = find(state, ref);
          return { ...summary, libraryScope: 'global' as const };
        }) };
    },
    register(input: GlobalWorkflowRegisterInput, ctx: ExecutionContext) {
      if (!Value.Check(GlobalWorkflowRegisterInputSchema, input)) invalid('全局工作流或映射参数无效。');
      return write('global_workflow_register', input, ctx, state => {
        const record = registerWorkflowRecord(input, system, input.workflowRef ? find(state, input.workflowRef) : undefined);
        state.workflows.push(record); if (input.setDefault) state.defaultWorkflowRef = record.workflowRef;
        return { ref: record.workflowRef, version: record.version };
      });
    },
    publish(input: GlobalWorkflowPublishInput, ctx: ExecutionContext) {
      if (!Value.Check(GlobalWorkflowPublishInputSchema, input)) invalid('共享工作流参数无效。');
      access(ctx, 'write');
      const project = persistence.read.projects.openScope(input.scopeRef) ?? invalid('作品不存在。');
      authorize(ctx, 'read', project.project.projectRef);
      return write('global_workflow_publish', input, ctx, state => {
        const original = persistence.read.production.read(input.scopeRef)?.workflows.filter(row => row.workflowRef === input.workflowRef).sort((a, b) => b.version - a.version)[0];
        if (!original || original.version !== input.expectedWorkflowVersion) invalid('作品工作流已变化，请重新读取。');
        const source = original!;
        if (!source.importedFileName || !source.sourceDefinition || source.graphHash !== system.fingerprint(source.graph) || source.graphHash !== system.fingerprint(source.sourceDefinition))
          invalid('请先导入用户原始 API 文件，历史或被修改的图不能共享。');
        if (state.workflows.some(row => row.workflowRef === source.workflowRef)) invalid('该工作流已经是全局项，请直接使用。');
        // Reuse the mapping validator, then retain the original graph and raw-file hash.
        const checked = registerWorkflowRecord({ ...source, fileName: source.importedFileName!, apiJson: JSON.stringify(source.sourceDefinition) }, system);
        state.workflows.push({ ...structuredClone(source), workflowRef: checked.workflowRef, version: 1, createdAt: system.now() });
        if (input.setDefault) state.defaultWorkflowRef = checked.workflowRef;
        return { ref: checked.workflowRef, version: 1 };
      });
    },
    setDefault(input: GlobalWorkflowDefaultInput, ctx: ExecutionContext) {
      if (!Value.Check(GlobalWorkflowDefaultInputSchema, input)) invalid('默认工作流参数无效。');
      return write('global_workflow_default_set', input, ctx, state => {
        if (input.workflowRef) find(state, input.workflowRef);
        state.defaultWorkflowRef = input.workflowRef;
        return { ref: input.workflowRef ?? 'workflows:default' };
      });
    },
    async check(input: GlobalWorkflowCheckInput, ctx: ExecutionContext): Promise<WorkflowCheckOutput> {
      access(ctx, 'read'); if (!Value.Check(GlobalWorkflowCheckInputSchema, input)) invalid('工作流检查参数无效。');
      const selected = find(persistence.read.globalWorkflows.read() ?? emptyGlobalWorkflows(), input.workflowRef);
      if (selected.version !== input.expectedWorkflowVersion) invalid('工作流映射已变化，请重新读取。');
      const catalog = await ports.getComfyServers();
      const server = catalog.servers.find(row => row.enabled && row.serverRef === (input.serverRef ?? catalog.defaultServerRef));
      if (input.serverRef && !server) invalid('所选服务器没有启用。');
      const baseUrl = server?.apiUrl ?? await ports.getComfyUrl();
      if (!baseUrl || !ports.comfy.checkWorkflow) invalid('请先配置可连接的 ComfyUI 服务器。');
      const result = await ports.comfy.checkWorkflow!({ baseUrl, graph: selected.graph });
      return { ...result, workflowRef: selected.workflowRef, checkedWorkflowVersion: selected.version, checkedAt: system.now(), ...(server ? { serverRef: server.serverRef, providerUrl: baseUrl } : {}) };
    },
  };
}
