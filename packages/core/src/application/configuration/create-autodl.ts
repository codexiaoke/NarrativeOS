import { BusinessError, Value } from '@narrativeos/contracts/common';
import { AutoDLSettingsInputSchema, AutoDLPowerInputSchema, type AutoDLSettingsInput, type AutoDLPowerInput, type AutoDLSettingsOutput } from '@narrativeos/contracts/configuration/autodl';
import type { ConfigurationStore } from '../../ports/configuration.js';
import type { AutoDLClient } from '../../ports/autodl.js';
import type { ComfyClient } from '../../ports/production.js';
import type { ExecutionContext } from '../execution-context.js';
import { authorize } from '../access/authorize.js';
import { serverCatalog } from '../../domain/production/server-catalog.js';
import { createAutoDLInstances } from './create-autodl-instances.js';
import type { Persistence } from '../../ports/persistence.js';
import type { System } from '../../ports/system.js';
import type { RecommendedWorkflowCatalog } from '../../ports/recommended-workflows.js';
const invalid = (message: string): never => { throw new BusinessError({ code: 'INVALID_INPUT', message, retryable: false }); };
const key = (url: string) => new URL(url).href.replace(/\/$/, '');
const stopped = (status: string) => status === 'stopped' || status === 'shutdown';
export function createAutoDL(ports: { configuration: ConfigurationStore; provider: AutoDLClient; comfy: ComfyClient;
  persistence: Persistence; system: System; recommendedWorkflows?: RecommendedWorkflowCatalog;
  pendingJobs(): { providerUrl: string }[]; now(): string }) {
  let monitor: AutoDLSettingsOutput['monitor'] = { checkedAt: null, status: 'unchecked', message: '尚未检查实例。', idleSince: null, pendingJobs: 0 };
  let fingerprint = '';
  let pendingPower: { instanceUuid: string; action: 'start' | 'stop' } | undefined;
  // Power operations and actual Comfy submissions share this gate. A job may be enqueued
  // during a stop request, but cannot submit while the instance is stopping or stopped.
  let tail: Promise<unknown> = Promise.resolve();
  function exclusive<T>(operation: () => Promise<T>): Promise<T> { const result = tail.then(operation, operation); tail = result.catch(() => {}); return result; }
  const instances = createAutoDLInstances({ ...ports, exclusive });
  function globalAccess(ctx: ExecutionContext, permission: 'read' | 'write' | 'admin') {
    authorize(ctx, permission); if (ctx.allowedProjectRefs !== null) throw new BusinessError({ code: 'FORBIDDEN', message: '算力实例管理需要整个本机实例的访问权限。', retryable: false });
  }
  async function snapshot() {
    const saved = await ports.configuration.read(), config = saved.config.autodl;
    const server = config?.serverRef ? serverCatalog(saved.config.comfyui, saved.revision).servers.find(row => row.serverRef === config.serverRef) : undefined;
    pendingPower = config?.powerRequest;
    const next = JSON.stringify([config ? { ...config, powerRequest: undefined } : null, server?.apiUrl]);
    if (next !== fingerprint) { fingerprint = next; monitor = { checkedAt: null, status: 'unchecked', message: '配置已更新，请检查连接。', idleSince: null, pendingJobs: 0 }; }
    if (pendingPower && monitor.status === 'unchecked') monitor.message = '上次开关机尚未确认，请检查实例状态。';
    return { ...saved, settings: config, server };
  }
  function jobs(apiUrl: string) { return ports.pendingJobs().filter(row => key(row.providerUrl) === key(apiUrl)).length; }
  function binding(s: Awaited<ReturnType<typeof snapshot>>) {
    if (!s.settings?.token) return invalid('请先在网页设置中保存 AutoDL Token。');
    if (!s.settings.instanceUuid || !s.server) return invalid('请先绑定 AutoDL 实例和 ComfyUI 服务器。');
    return { token: s.settings.token, instanceUuid: s.settings.instanceUuid, server: s.server };
  }
  async function status(s: Awaited<ReturnType<typeof snapshot>>) {
    const b = binding(s), value = await ports.provider.status(b.token, b.instanceUuid);
    if (pendingPower?.instanceUuid === b.instanceUuid && ((pendingPower.action === 'start' && value === 'running') || (pendingPower.action === 'stop' && stopped(value)))) {
      const settings = { ...s.settings! }; delete settings.powerRequest;
      const saved = await ports.configuration.replace(s.revision, { ...s.config, autodl: settings });
      Object.assign(s, saved, { settings }); pendingPower = undefined;
    }
    monitor = { ...monitor, checkedAt: ports.now(), status: value, pendingJobs: jobs(b.server.apiUrl) };
    return value;
  }
  async function queueEmpty(apiUrl: string) {
    if (!ports.comfy.queueEmpty || !await ports.comfy.queueEmpty({ baseUrl: apiUrl })) return invalid('ComfyUI 仍有任务或队列无法确认，已保留开机状态。');
  }
  async function requestPower(s: Awaited<ReturnType<typeof snapshot>>, action: 'start' | 'stop') {
    const b = binding(s);
    const request = { instanceUuid: b.instanceUuid, action, requestedAt: ports.now() };
    await ports.configuration.replace(s.revision, { ...s.config, autodl: { ...s.settings!, powerRequest: request } });
    pendingPower = request;
    monitor.idleSince = null; monitor.status = 'confirmation_pending';
    monitor.message = action === 'start' ? '开机请求已发送，等待实例状态确认。' : '关机请求已发送，等待停机状态确认。';
    try { await ports.provider.power(b.token, b.instanceUuid, action); }
    catch (error) { monitor.message = '开关机响应未能确认，请刷新状态核对；不会自动重发。'; throw error; }
  }
  async function publicRead() {
    const s = await snapshot();
    return { revision: s.revision, tokenConfigured: !!s.settings?.token,
      binding: s.settings?.instanceUuid && s.server ? { instanceUuid: s.settings.instanceUuid, serverRef: s.server.serverRef, serverName: s.server.name, apiUrl: s.server.apiUrl,
        ...(s.settings.recommendedPreset ? { recommendedPreset: s.settings.recommendedPreset } : {}) } : null,
      idleShutdownMinutes: s.settings?.idleShutdownMinutes ?? null, monitor: { ...monitor, pendingJobs: s.server ? jobs(s.server.apiUrl) : 0 } };
  }
  return {
    ...instances,
    async settingsRead(ctx: ExecutionContext) { globalAccess(ctx, 'read'); return publicRead(); },
    async settingsSave(input: AutoDLSettingsInput, ctx: ExecutionContext) {
      globalAccess(ctx, 'admin'); if (!Value.Check(AutoDLSettingsInputSchema, input)) invalid('AutoDL 设置字段不正确。');
      return exclusive(async () => {
        const s = await snapshot();
        if (s.revision !== input.expectedRevision) throw new BusinessError({ code: 'REVISION_CONFLICT', message: '配置已变化，请重新读取后保存。', currentRevision: s.revision, retryable: false });
        if (input.token && input.clearToken) invalid('不能同时替换和清除 Token。');
        if (input.token && (!input.token.trim() || /\s/.test(input.token.trim()))) invalid('Token 不能为空或包含空白字符。');
        const keepsConnection = !input.token && !input.clearToken && (input.binding === undefined || (input.binding !== null &&
          input.binding.instanceUuid === s.settings?.instanceUuid && input.binding.serverRef === s.settings?.serverRef &&
          input.binding.recommendedPreset?.presetRef === s.settings?.recommendedPreset?.presetRef &&
          input.binding.recommendedPreset?.presetVersion === s.settings?.recommendedPreset?.presetVersion));
        if (!keepsConnection && s.server && jobs(s.server.apiUrl)) invalid('该服务器还有排队、生成、对账或下载任务，完成后再修改连接设置。');
        if (!keepsConnection && pendingPower && (!input.token || input.binding !== undefined || input.clearToken)) invalid('开关机状态尚未确认，请先检查实例状态。');
        const settings = { ...(s.settings ?? { token: '', idleShutdownMinutes: null }),
          ...(input.token ? { token: input.token.trim() } : {}), ...(input.clearToken ? { token: '', idleShutdownMinutes: null } : {}),
          ...(input.idleShutdownMinutes !== undefined ? { idleShutdownMinutes: input.idleShutdownMinutes } : {}) };
        if (input.clearToken) { delete settings.instanceUuid; delete settings.serverRef; delete settings.recommendedPreset; settings.idleShutdownMinutes = null; }
        if (input.binding === null) { delete settings.instanceUuid; delete settings.serverRef; delete settings.recommendedPreset; settings.idleShutdownMinutes = null; }
        else if (input.binding && !keepsConnection) {
          const server = serverCatalog(s.config.comfyui, s.revision).servers.find(row => row.serverRef === input.binding!.serverRef);
          if (!server?.enabled) invalid('请选择已保存并启用的 ComfyUI 服务器。');
          if (jobs(server!.apiUrl)) invalid('待绑定的服务器还有未完成任务。');
          if (!settings.token) invalid('请先保存 Token。');
          await ports.provider.status(settings.token, input.binding.instanceUuid);
          if (input.binding.recommendedPreset) {
            const selected = input.binding.recommendedPreset;
            const checked = await instances.applicationCheck({ instanceUuid: input.binding.instanceUuid, presetRef: selected.presetRef, expectedPresetVersion: selected.presetVersion }, ctx);
            if (checked.status !== 'matched') invalid(checked.message);
            settings.recommendedPreset = selected;
          } else delete settings.recommendedPreset;
          settings.instanceUuid = input.binding.instanceUuid; settings.serverRef = input.binding.serverRef;
        }
        if (settings.idleShutdownMinutes !== null && (!settings.token || !settings.instanceUuid || !settings.serverRef)) invalid('启用自动关机前，请先完成 Token 和实例绑定。');
        await ports.configuration.replace(input.expectedRevision, { ...s.config, autodl: settings });
        return publicRead();
      });
    },
    async instancesRead(page: number, ctx: ExecutionContext) {
      globalAccess(ctx, 'admin'); const s = await snapshot(); if (!s.settings?.token) invalid('请先保存 AutoDL Token。');
      if (!Number.isInteger(page) || page < 1 || page > 10000) invalid('页码不正确。');
      const listed = await ports.provider.list(s.settings!.token, page), requests = ports.persistence.read.autodlCreations.list();
      return { ...listed, instances: listed.instances.map(row => {
        const owned = requests.find(request => request.providerName === row.name);
        return owned ? { ...row, name: owned.input.name } : row;
      }) };
    },
    async refresh(ctx: ExecutionContext) {
      globalAccess(ctx, 'read'); return exclusive(async () => { const s = await snapshot(); const current = await status(s);
        monitor.message = pendingPower ? '开关机状态尚未确认，请稍后刷新。' : stopped(current) ? '实例已停止。' : current === 'running' ? '实例运行中；ComfyUI 就绪和生成质量需分别检查。' : `实例状态：${current}`;
        return publicRead(); });
    },
    async power(input: AutoDLPowerInput, ctx: ExecutionContext) {
      globalAccess(ctx, 'write'); if (!Value.Check(AutoDLPowerInputSchema, input)) invalid('开关机参数不正确。');
      return exclusive(async () => {
        const s = await snapshot(), b = binding(s);
        if (input.expectedRevision !== s.revision || input.instanceUuid !== b.instanceUuid) throw new BusinessError({ code: 'REVISION_CONFLICT', message: '实例绑定已变化，请重新读取后操作。', currentRevision: s.revision, retryable: false });
        const current = await status(s);
        if ((input.action === 'start' && current === 'running') || (input.action === 'stop' && stopped(current))) return { action: input.action, requested: false, status: current, message: '实例已处于目标状态，没有重复发送请求。' };
        if (pendingPower) invalid('上次开关机仍待确认，请稍后检查状态。');
        if (input.action === 'start' && !stopped(current)) invalid('仅在实例确认已停机后开机，当前状态尚不可操作。');
        if (input.action === 'stop') {
          if (current !== 'running') invalid('实例正在切换状态，请稍后检查。');
          if (jobs(b.server.apiUrl)) invalid('还有排队、生成、对账或下载任务，不能关机。');
          await queueEmpty(b.server.apiUrl);
          if (jobs(b.server.apiUrl)) invalid('检查期间出现了新任务，已取消关机。');
        }
        await requestPower(s, input.action);
        return { action: input.action, requested: true, status: 'confirmation_pending', message: monitor.message };
      });
    },
    async withSubmissionGate(apiUrl: string, submit: () => Promise<void>) {
      const before = await snapshot();
      if (!before.settings?.instanceUuid || !before.server || key(before.server.apiUrl) !== key(apiUrl)) { await submit(); return; }
      return exclusive(async () => {
        const s = await snapshot();
        if (s.settings?.instanceUuid && s.server && key(s.server.apiUrl) === key(apiUrl)) {
          try { if (await status(s) !== 'running' || pendingPower?.action === 'stop') { monitor.message = '生成任务已保留，等待实例开机；不会自动开机计费。'; return { paused: monitor.message }; } }
          catch { monitor.message = '无法确认 AutoDL 状态，生成任务继续等待。'; return { paused: monitor.message }; }
          try { if (ports.comfy.queueEmpty) await ports.comfy.queueEmpty({ baseUrl: apiUrl }); }
          catch { monitor.message = '实例已运行，等待 ComfyUI 服务就绪；任务仍保留在队列。'; return { paused: monitor.message }; }
          monitor.idleSince = null;
        }
        await submit();
      });
    },
    async tick() {
      return exclusive(async () => {
        const s = await snapshot();
        if (!s.settings?.token || !s.settings.instanceUuid || !s.server || s.settings.idleShutdownMinutes === null) return;
        try {
          const current = await status(s);
          if (current !== 'running' || pendingPower || jobs(s.server.apiUrl)) { monitor.idleSince = null; monitor.message = pendingPower ? '等待开关机确认。' : current === 'running' ? '任务尚未完成，继续保留算力。' : '实例未运行。'; return; }
          await queueEmpty(s.server.apiUrl);
          if (jobs(s.server.apiUrl)) { monitor.idleSince = null; return; }
          const now = ports.now(); monitor.idleSince ??= now;
          monitor.message = '本机任务已结束、远端队列为空，正在等待空闲关机。';
          if (Date.parse(now) - Date.parse(monitor.idleSince) < s.settings.idleShutdownMinutes * 60000) return;
          await requestPower(s, 'stop');
        } catch { monitor.idleSince = null; monitor.message = pendingPower ? '开关机尚未确认，不会自动重发，请检查实例。' : '状态或队列检查失败，暂不自动关机，请检查连接。'; }
      });
    },
  };
}
