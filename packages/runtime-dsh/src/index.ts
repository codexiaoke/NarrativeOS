import { randomUUID } from 'node:crypto';
import { access, mkdir } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';

import type {
  RuntimeCommandDescriptor,
  RuntimeEvent,
  RuntimeMessageAccepted,
  RuntimeStatus,
} from '@narrativeos/runtime-contracts';

import {
  asRecord,
  DshJsonRpcClient,
  type DshLaunchSpec,
  type DshNotification,
} from './json-rpc-client.ts';

const SESSION_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/u;
const DEFAULT_MODEL = 'deepseek-v4-flash';

export interface RuntimeCredentialResolver {
  resolve(credentialRef: string): Promise<string>;
}

export interface DshRuntimeOptions {
  readonly credentialRef: string;
  readonly credentialResolver: RuntimeCredentialResolver;
  readonly dataRoot: string;
  readonly deepSeekBaseUrl: string;
  readonly environment?: NodeJS.ProcessEnv;
  readonly resourceRoot: string;
  readonly sourceRoot: string;
  readonly workspaceRoot: string;
}

interface SessionSlot {
  readonly sessionId: string;
  client: DshJsonRpcClient | undefined;
  initialized: Promise<void> | undefined;
  active: { readonly runId: string; text: string; failed: boolean } | undefined;
}

/** Local-only DSH control plane. Secrets and child-process ownership stay in Electron Main. */
export class DshRuntimeAdapter {
  readonly #listeners = new Set<(event: RuntimeEvent) => void>();
  readonly #options: DshRuntimeOptions;
  readonly #sessions = new Map<string, SessionSlot>();

  public constructor(options: DshRuntimeOptions) {
    if (!isAbsolute(options.dataRoot) || !isAbsolute(options.resourceRoot)) {
      throw new Error('DSH runtime roots must be absolute.');
    }
    this.#options = options;
  }

  public async status(): Promise<RuntimeStatus> {
    const descriptor = {
      displayName: 'DeepSeek Harness',
      id: 'dsh',
      transport: 'headless-json-rpc',
    } as const;
    try {
      await access(join(this.#options.resourceRoot, 'cordis.yml'));
      const launch = await this.#resolveLaunchSpec();
      if (launch !== undefined) {
        return {
          availability: 'ready',
          descriptor,
          detail: '本地 DSH Runtime 已就绪，模型请求直连 DeepSeek。',
        };
      }
      await access(join(this.#options.sourceRoot, 'package.json'));
      return {
        availability: 'needs-build',
        descriptor,
        detail: '已找到 DSH 源码，但本地 Runtime 尚未构建。',
      };
    } catch {
      return {
        availability: 'unavailable',
        descriptor,
        detail: '没有找到可用的本地 DSH Runtime。',
      };
    }
  }

  public startSession(sessionId = `story-${randomUUID().replaceAll('-', '')}`): string {
    const validated = validateSessionId(sessionId);
    if (!this.#sessions.has(validated)) {
      this.#sessions.set(validated, {
        active: undefined,
        client: undefined,
        initialized: undefined,
        sessionId: validated,
      });
    }
    return validated;
  }

  public async sendMessage(sessionId: string, textInput: string): Promise<RuntimeMessageAccepted> {
    const slot = this.#requiredSession(sessionId);
    const text = textInput.trim();
    if (text.length === 0) throw new Error('消息内容不能为空。');
    if (slot.active !== undefined) throw new Error('当前回答仍在生成，请稍后再发送。');
    const runId = randomUUID();
    slot.active = { failed: false, runId, text: '' };
    try {
      await this.#ensureClient(slot);
      const messageId = await requiredClient(slot).prompt(slot.sessionId, text);
      return { messageId, runId };
    } catch (error) {
      const message = presentableError(error);
      slot.active = undefined;
      this.#emit({ message, runId, sessionId: slot.sessionId, type: 'run.failed' });
      throw new Error(message, { cause: error });
    }
  }

  public async cancel(sessionId: string): Promise<void> {
    const slot = this.#requiredSession(sessionId);
    const active = slot.active;
    if (active === undefined) return;
    try {
      await slot.client?.cancel(slot.sessionId);
    } finally {
      slot.active = undefined;
      this.#emit({ runId: active.runId, sessionId: slot.sessionId, type: 'run.cancelled' });
    }
  }

  public async listCommands(sessionId: string): Promise<readonly RuntimeCommandDescriptor[]> {
    const slot = this.#requiredSession(sessionId);
    await this.#ensureClient(slot);
    return requiredClient(slot).listCommands(slot.sessionId);
  }

  public async executeCommand(sessionId: string, line: string): Promise<void> {
    const slot = this.#requiredSession(sessionId);
    await this.#ensureClient(slot);
    await requiredClient(slot).executeCommand(slot.sessionId, line);
  }

  public onEvent(listener: (event: RuntimeEvent) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  public async close(): Promise<void> {
    const clients = [...this.#sessions.values()].flatMap((slot) =>
      slot.client === undefined ? [] : [slot.client],
    );
    this.#sessions.clear();
    await Promise.allSettled(clients.map((client) => client.close()));
  }

  #requiredSession(sessionId: string): SessionSlot {
    const slot = this.#sessions.get(validateSessionId(sessionId));
    if (slot === undefined) throw new Error('请先创建 DSH 会话。');
    return slot;
  }

  async #ensureClient(slot: SessionSlot): Promise<void> {
    if (slot.initialized !== undefined) return slot.initialized;
    slot.initialized = (async () => {
      await mkdir(this.#options.dataRoot, { mode: 0o700, recursive: true });
      const apiKey = await this.#options.credentialResolver.resolve(this.#options.credentialRef);
      const launch = await this.#resolveLaunchSpec(apiKey);
      if (launch === undefined) throw new Error('DSH Runtime 尚未构建或不可用。');
      const client = new DshJsonRpcClient(launch, (notification) =>
        this.#handleNotification(slot, notification),
      );
      slot.client = client;
      await client.initialize({
        cwd: this.#options.workspaceRoot,
        model: this.#environment().NARRATIVEOS_DSH_MODEL ?? DEFAULT_MODEL,
        provider: 'deepseek-official',
      });
    })().catch(async (error: unknown) => {
      await slot.client?.close();
      slot.client = undefined;
      slot.initialized = undefined;
      throw error;
    });
    return slot.initialized;
  }

  #handleNotification(slot: SessionSlot, notification: DshNotification): void {
    if (notification.method === 'runtime.closed') {
      slot.client = undefined;
      slot.initialized = undefined;
      const message = presentableError(notification.params.message);
      const active = slot.active;
      slot.active = undefined;
      this.#emit({ message, type: 'runtime.closed' });
      if (active !== undefined) {
        this.#emit({ message, runId: active.runId, sessionId: slot.sessionId, type: 'run.failed' });
      }
      return;
    }
    if (notification.params.sessionId !== slot.sessionId) return;
    if (notification.method === 'session.status') {
      const status = notification.params.status;
      if (status !== 'idle' && status !== 'running') return;
      this.#emit({ sessionId: slot.sessionId, status, type: 'session.status' });
      if (status === 'idle' && slot.active !== undefined) {
        const active = slot.active;
        slot.active = undefined;
        if (!active.failed) {
          this.#emit({ runId: active.runId, sessionId: slot.sessionId, type: 'run.completed' });
        }
      }
      return;
    }
    if (notification.method !== 'session.event') return;
    const event = asRecord(notification.params.event);
    const data = asRecord(event?.data);
    const active = slot.active;
    if (typeof event?.type !== 'string' || data === undefined || active === undefined) return;

    if (event.type === 'assistant/chunk') {
      const chunk = asRecord(data.chunk);
      if (chunk?.type === 'text-delta' && typeof chunk.text === 'string' && chunk.text !== '') {
        active.text += chunk.text;
        this.#emit({
          runId: active.runId,
          sessionId: slot.sessionId,
          text: chunk.text,
          type: 'message.delta',
        });
      }
      if (
        chunk?.type === 'reasoning-delta' &&
        typeof chunk.text === 'string' &&
        chunk.text !== ''
      ) {
        this.#emit({
          runId: active.runId,
          sessionId: slot.sessionId,
          text: chunk.text,
          type: 'reasoning.delta',
        });
      }
      return;
    }
    if (event.type === 'assistant/message') {
      const text = messageText(data.message);
      if (text !== '') {
        active.text = text;
        this.#emit({
          runId: active.runId,
          sessionId: slot.sessionId,
          text,
          type: 'message.completed',
        });
      }
      return;
    }
    if (event.type === 'turn/end') {
      const reason = asRecord(data.reason);
      if (reason?.kind !== 'error') return;
      active.failed = true;
      const error = asRecord(reason.error);
      const message = presentableError(error?.message);
      this.#emit({ message, runId: active.runId, sessionId: slot.sessionId, type: 'run.failed' });
    }
  }

  async #resolveLaunchSpec(apiKey?: string): Promise<DshLaunchSpec | undefined> {
    const environment = this.#environment();
    const configPath = join(this.#options.resourceRoot, 'cordis.yml');
    const explicit =
      environment.NARRATIVEOS_DSH_RUNTIME_EXECUTABLE ?? environment.DSH_RUNTIME_EXECUTABLE;
    if (explicit !== undefined && (await exists(explicit))) {
      return {
        args: [configPath],
        command: explicit,
        cwd: this.#options.workspaceRoot,
        env: runtimeEnvironment(environment, this.#options, apiKey),
      };
    }
    const carrier = join(
      this.#options.sourceRoot,
      'python',
      'sdk-runtime',
      'src',
      'deepseek_harness_runtime',
      'runtime',
      'node',
      'node_modules',
      '@deepseek-ai',
      'dsh-sdk-jsonrpc-demo',
      'lib',
      'packaged-bin.js',
    );
    if (await exists(carrier)) {
      return {
        args: [carrier, configPath],
        command: environment.NARRATIVEOS_DSH_RUNTIME_NODE ?? 'node',
        cwd: this.#options.workspaceRoot,
        env: runtimeEnvironment(environment, this.#options, apiKey),
      };
    }
    const platform = process.platform === 'darwin' ? 'macos' : process.platform;
    const executable = join(
      this.#options.resourceRoot,
      'bin',
      `${process.platform}-${process.arch}`,
      `dsh-jsonrpc-agent-pkg-${platform}-${process.arch}`,
    );
    if (!(await exists(executable))) return undefined;
    return {
      args: [configPath],
      command: executable,
      cwd: this.#options.workspaceRoot,
      env: runtimeEnvironment(environment, this.#options, apiKey),
    };
  }

  #environment(): NodeJS.ProcessEnv {
    return this.#options.environment ?? process.env;
  }

  #emit(event: RuntimeEvent): void {
    for (const listener of this.#listeners) listener(event);
  }
}

function runtimeEnvironment(
  source: NodeJS.ProcessEnv,
  options: DshRuntimeOptions,
  apiKey?: string,
): NodeJS.ProcessEnv {
  const allowed = [
    'PATH',
    'LANG',
    'LC_ALL',
    'LC_CTYPE',
    'TMPDIR',
    'TMP',
    'TEMP',
    'HTTP_PROXY',
    'HTTPS_PROXY',
    'NO_PROXY',
    'SSL_CERT_FILE',
    'NODE_EXTRA_CA_CERTS',
  ] as const;
  const environment: NodeJS.ProcessEnv = {};
  for (const name of allowed) {
    if (source[name] !== undefined) environment[name] = source[name];
  }
  environment.DEEPSEEK_BASE_URL = options.deepSeekBaseUrl;
  environment.DSH_CWD = options.workspaceRoot;
  environment.DSH_DATA_ROOT = join(options.dataRoot, '..');
  environment.DSH_SESSION_ROOT = options.dataRoot;
  environment.DSH_SYSTEM_PROMPT =
    '你是 NarrativeOS 的主创作 Agent。用户可能只提供小说片段或一个场景想法。先理解素材与创作目标，再主动形成可执行的整体创作路径；一次只推进当前最关键的一步。复杂任务优先拆给子 Agent 或工作流执行，并向用户汇总清晰、短小的结果。不要输出冗长 rationale，不要把内部推理、工具协议或实现细节暴露给用户。';
  if (apiKey !== undefined) environment.DEEPSEEK_API_KEY = apiKey;
  return environment;
}

function validateSessionId(sessionId: string): string {
  if (!SESSION_ID_PATTERN.test(sessionId)) throw new Error('sessionId 格式不合法。');
  return sessionId;
}

function requiredClient(slot: SessionSlot): DshJsonRpcClient {
  if (slot.client === undefined) throw new Error('DSH Runtime 未初始化。');
  return slot.client;
}

function messageText(value: unknown): string {
  const content = asRecord(value)?.content;
  if (!Array.isArray(content)) return '';
  return content
    .map((block) => {
      const record = asRecord(block);
      return record?.type === 'text' && typeof record.text === 'string' ? record.text : '';
    })
    .join('');
}

function presentableError(error: unknown): string {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  if (/credential_not_configured|no api key|missing.credential/iu.test(raw)) {
    return '请先配置 DeepSeek API Key。';
  }
  if (/unauthorized|forbidden|invalid.credential|\bauth\b/iu.test(raw)) {
    return 'DeepSeek API Key 无效，请重新配置。';
  }
  const firstLine = raw.split('\n', 1)[0]?.trim();
  if (firstLine === undefined || firstLine === '') return 'DSH Runtime 执行失败。';
  return firstLine.length <= 240 ? firstLine : `${firstLine.slice(0, 237)}…`;
}

async function exists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}
