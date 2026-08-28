import { useCallback, useEffect, useRef, useState } from 'react';

import { DshSettingsCenter } from '@narrativeos/dsh-webui/settings/DshSettingsCenter';
import {
  Button,
  IconAgentPresetOutline16,
  IconDataOutline16,
  IconPersonalizationOutline16,
  IconQuestionOutline14,
  Input,
} from '@narrativeos/dsh-webui/primitives';
import type {
  AiProviderCatalog,
  DeepSeekConnectionTestResult,
  SystemHealthResult,
  TextModelSelection,
  TextModelSettings,
} from '@narrativeos/contracts';
import type { RuntimeCommandDescriptor, RuntimeStatus } from '@narrativeos/runtime-contracts';

import type { ComposerSubmitShortcut } from './preferences';
import css from './NarrativeSettingsCenter.module.css';

export type SettingsSectionId = 'about' | 'agent-tools' | 'general' | 'models';

export interface SettingsBridge {
  readonly aiProviders: {
    deleteDeepSeekCredential(): Promise<AiProviderCatalog>;
    getCatalog(): Promise<AiProviderCatalog>;
    getTextModelSettings(): Promise<TextModelSettings>;
    saveDeepSeekCredential(apiKey: string): Promise<AiProviderCatalog>;
    setTextModelSettings(input: {
      readonly expectedRevision: number;
      readonly idempotencyKey: string;
      readonly selection: TextModelSelection;
    }): Promise<TextModelSettings>;
    testDeepSeekConnection(): Promise<DeepSeekConnectionTestResult>;
  };
  readonly dsh: {
    listCommands(input: {
      readonly sessionId: string;
    }): Promise<readonly RuntimeCommandDescriptor[]>;
    status(): Promise<RuntimeStatus>;
  };
  readonly system: {
    getHealth(): Promise<SystemHealthResult>;
  };
}

interface NarrativeSettingsCenterProps {
  readonly activeSection: SettingsSectionId;
  readonly bridge: SettingsBridge;
  onChangeSection(section: SettingsSectionId): void;
  onClose(): void;
  onCredentialConfiguredChange(configured: boolean): void;
  onSubmitShortcutChange(shortcut: ComposerSubmitShortcut): void;
  readonly open: boolean;
  readonly sessionId: string | null;
  readonly submitShortcut: ComposerSubmitShortcut;
}

type CredentialAction = 'delete' | 'save' | 'test';

const BUILT_IN_CAPABILITIES = [
  { label: '子 Agent', detail: '可把独立创作任务委派给专门 Agent' },
  { label: '并行工作流', detail: '可并行生成和比较多个创作方案' },
  { label: '上下文压缩', detail: '长会话接近上限时自动保留关键上下文' },
  { label: '目标与待办', detail: '可持续推进多步骤创作任务' },
] as const;

export function NarrativeSettingsCenter({
  activeSection,
  bridge,
  onChangeSection,
  onClose,
  onCredentialConfiguredChange,
  onSubmitShortcutChange,
  open,
  sessionId,
  submitShortcut,
}: NarrativeSettingsCenterProps) {
  const loadSequence = useRef(0);
  const [catalog, setCatalog] = useState<AiProviderCatalog | null>(null);
  const [textModelSettings, setTextModelSettings] = useState<TextModelSettings | null>(null);
  const [runtimeStatus, setRuntimeStatus] = useState<RuntimeStatus | null>(null);
  const [kernelHealth, setKernelHealth] = useState<SystemHealthResult | null>(null);
  const [commands, setCommands] = useState<readonly RuntimeCommandDescriptor[]>([]);
  const [commandsError, setCommandsError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [apiKey, setApiKey] = useState('');
  const [credentialAction, setCredentialAction] = useState<CredentialAction | null>(null);
  const [credentialNotice, setCredentialNotice] = useState<string | null>(null);
  const [credentialError, setCredentialError] = useState<string | null>(null);
  const [deleteConfirmation, setDeleteConfirmation] = useState(false);
  const [modelProvider, setModelProvider] = useState<'deepseek' | 'loopback_openai'>('deepseek');
  const [modelId, setModelId] = useState('');
  const [baseUrl, setBaseUrl] = useState('http://127.0.0.1:11434/v1');
  const [savingModel, setSavingModel] = useState(false);
  const [modelNotice, setModelNotice] = useState<string | null>(null);
  const [modelError, setModelError] = useState<string | null>(null);

  const loadSettings = useCallback(() => {
    if (!open) return;
    const sequence = ++loadSequence.current;
    setLoading(true);
    setLoadError(null);
    setCommandsError(null);
    const commandsRequest =
      sessionId === null ? Promise.resolve([]) : bridge.dsh.listCommands({ sessionId });
    void Promise.allSettled([
      bridge.aiProviders.getCatalog(),
      bridge.aiProviders.getTextModelSettings(),
      bridge.dsh.status(),
      bridge.system.getHealth(),
      commandsRequest,
    ]).then(([catalogResult, modelResult, runtimeResult, healthResult, commandsResult]) => {
      if (sequence !== loadSequence.current) return;
      if (catalogResult.status === 'fulfilled') setCatalog(catalogResult.value);
      if (modelResult.status === 'fulfilled') {
        const nextModelSettings = modelResult.value;
        setTextModelSettings(nextModelSettings);
        setModelProvider(nextModelSettings.providerId);
        setModelId(nextModelSettings.modelId);
        if (nextModelSettings.providerId === 'loopback_openai') {
          setBaseUrl(nextModelSettings.baseUrl);
        }
      }
      if (runtimeResult.status === 'fulfilled') setRuntimeStatus(runtimeResult.value);
      if (healthResult.status === 'fulfilled') setKernelHealth(healthResult.value);
      if (commandsResult.status === 'fulfilled') {
        setCommands(commandsResult.value);
      } else {
        setCommands([]);
        setCommandsError(commandErrorMessage(commandsResult.reason));
      }
      const coreFailure = [catalogResult, modelResult, runtimeResult, healthResult].find(
        (result) => result.status === 'rejected',
      );
      setLoadError(coreFailure?.status === 'rejected' ? errorMessage(coreFailure.reason) : null);
      setLoading(false);
    });
  }, [bridge, open, sessionId]);

  useEffect(() => {
    const timeoutId = open ? window.setTimeout(loadSettings, 0) : undefined;
    return () => {
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
      loadSequence.current += 1;
    };
  }, [loadSettings, open]);

  const provider = catalog?.providers[0] ?? null;

  const saveCredential = (): void => {
    const secret = apiKey.trim();
    if (secret === '' || credentialAction !== null) return;
    setCredentialAction('save');
    resetCredentialFeedback();
    void bridge.aiProviders
      .saveDeepSeekCredential(secret)
      .then((nextCatalog) => {
        setCatalog(nextCatalog);
        setApiKey('');
        setCredentialNotice('DeepSeek 凭据已保存。');
        onCredentialConfiguredChange(nextCatalog.providers[0].configured);
      })
      .catch((error: unknown) => {
        setCredentialError(errorMessage(error));
      })
      .finally(() => {
        setCredentialAction(null);
      });
  };

  const testConnection = (): void => {
    if (credentialAction !== null || provider?.configured !== true) return;
    setCredentialAction('test');
    resetCredentialFeedback();
    void bridge.aiProviders
      .testDeepSeekConnection()
      .then((result) => {
        setCredentialNotice(`连接正常 · ${formatTime(result.checkedAt)}`);
      })
      .catch((error: unknown) => {
        setCredentialError(errorMessage(error));
      })
      .finally(() => {
        setCredentialAction(null);
      });
  };

  const deleteCredential = (): void => {
    if (!deleteConfirmation) {
      setDeleteConfirmation(true);
      resetCredentialFeedback();
      return;
    }
    if (credentialAction !== null) return;
    setCredentialAction('delete');
    resetCredentialFeedback();
    void bridge.aiProviders
      .deleteDeepSeekCredential()
      .then((nextCatalog) => {
        setCatalog(nextCatalog);
        setDeleteConfirmation(false);
        setCredentialNotice('DeepSeek 凭据已删除。');
        onCredentialConfiguredChange(nextCatalog.providers[0].configured);
      })
      .catch((error: unknown) => {
        setCredentialError(errorMessage(error));
      })
      .finally(() => {
        setCredentialAction(null);
      });
  };

  const resetCredentialFeedback = (): void => {
    setCredentialNotice(null);
    setCredentialError(null);
  };

  const saveDefaultModel = (): void => {
    if (textModelSettings === null || modelId.trim() === '' || savingModel) return;
    const selection: TextModelSelection =
      modelProvider === 'deepseek'
        ? { modelId: modelId.trim(), providerId: 'deepseek' }
        : {
            baseUrl: baseUrl.trim(),
            modelId: modelId.trim(),
            providerId: 'loopback_openai',
          };
    setSavingModel(true);
    setModelNotice(null);
    setModelError(null);
    void bridge.aiProviders
      .setTextModelSettings({
        expectedRevision: textModelSettings.revision,
        idempotencyKey: crypto.randomUUID(),
        selection,
      })
      .then((nextSettings) => {
        setTextModelSettings(nextSettings);
        setModelNotice('默认生成模型已更新。');
      })
      .catch((error: unknown) => {
        setModelError(errorMessage(error));
      })
      .finally(() => {
        setSavingModel(false);
      });
  };

  const sections = [
    {
      content: (
        <GeneralSettings
          onSubmitShortcutChange={onSubmitShortcutChange}
          submitShortcut={submitShortcut}
        />
      ),
      icon: <IconPersonalizationOutline16 size={16} />,
      id: 'general',
      label: '通用',
    },
    {
      content: (
        <ModelSettings
          apiKey={apiKey}
          baseUrl={baseUrl}
          catalog={catalog}
          credentialAction={credentialAction}
          credentialError={credentialError}
          credentialNotice={credentialNotice}
          deleteConfirmation={deleteConfirmation}
          loading={loading}
          loadError={loadError}
          modelError={modelError}
          modelId={modelId}
          modelNotice={modelNotice}
          modelProvider={modelProvider}
          onApiKeyChange={(value) => {
            setApiKey(value);
            resetCredentialFeedback();
          }}
          onBaseUrlChange={setBaseUrl}
          onDeleteCredential={deleteCredential}
          onModelIdChange={setModelId}
          onModelProviderChange={setModelProvider}
          onRetry={loadSettings}
          onSaveCredential={saveCredential}
          onSaveModel={saveDefaultModel}
          onTestConnection={testConnection}
          savingModel={savingModel}
          textModelSettings={textModelSettings}
        />
      ),
      icon: <IconDataOutline16 size={16} />,
      id: 'models',
      label: '模型',
    },
    {
      content: (
        <AgentToolsSettings
          commands={commands}
          commandsError={commandsError}
          loading={loading}
          loadError={loadError}
          onRetry={loadSettings}
          runtimeStatus={runtimeStatus}
          sessionId={sessionId}
        />
      ),
      icon: <IconAgentPresetOutline16 size={16} />,
      id: 'agent-tools',
      label: 'Agent 与工具',
    },
    {
      content: (
        <AboutSettings
          kernelHealth={kernelHealth}
          loading={loading}
          loadError={loadError}
          onRetry={loadSettings}
          runtimeStatus={runtimeStatus}
        />
      ),
      icon: <IconQuestionOutline14 size={16} />,
      id: 'about',
      label: '关于',
    },
  ];

  return (
    <DshSettingsCenter
      activeSectionId={activeSection}
      onChangeSection={(sectionId) => {
        if (isSettingsSectionId(sectionId)) onChangeSection(sectionId);
      }}
      onClose={onClose}
      open={open}
      sections={sections}
      title="设置"
    />
  );
}

function GeneralSettings({
  onSubmitShortcutChange,
  submitShortcut,
}: {
  readonly onSubmitShortcutChange: (shortcut: ComposerSubmitShortcut) => void;
  readonly submitShortcut: ComposerSubmitShortcut;
}) {
  return (
    <SettingsPage eyebrow="GENERAL" title="通用">
      <SettingsGroup title="输入与发送">
        <fieldset className={css.choiceGroup}>
          <legend className={css.visuallyHidden}>发送快捷键</legend>
          <ShortcutChoice
            checked={submitShortcut === 'enter'}
            detail="Shift + Enter 换行"
            label="Enter 发送"
            onChange={() => {
              onSubmitShortcutChange('enter');
            }}
          />
          <ShortcutChoice
            checked={submitShortcut === 'mod-enter'}
            detail="Enter 换行"
            label="⌘ / Ctrl + Enter 发送"
            onChange={() => {
              onSubmitShortcutChange('mod-enter');
            }}
          />
        </fieldset>
      </SettingsGroup>
      <SettingsGroup title="界面">
        <ReadOnlyRow label="界面语言" value="简体中文" />
        <ReadOnlyRow label="外观" value="夜航手稿（深色）" />
      </SettingsGroup>
    </SettingsPage>
  );
}

function ModelSettings(props: {
  readonly apiKey: string;
  readonly baseUrl: string;
  readonly catalog: AiProviderCatalog | null;
  readonly credentialAction: CredentialAction | null;
  readonly credentialError: string | null;
  readonly credentialNotice: string | null;
  readonly deleteConfirmation: boolean;
  readonly loading: boolean;
  readonly loadError: string | null;
  readonly modelError: string | null;
  readonly modelId: string;
  readonly modelNotice: string | null;
  readonly modelProvider: 'deepseek' | 'loopback_openai';
  readonly onApiKeyChange: (value: string) => void;
  readonly onBaseUrlChange: (value: string) => void;
  readonly onDeleteCredential: () => void;
  readonly onModelIdChange: (value: string) => void;
  readonly onModelProviderChange: (provider: 'deepseek' | 'loopback_openai') => void;
  readonly onRetry: () => void;
  readonly onSaveCredential: () => void;
  readonly onSaveModel: () => void;
  readonly onTestConnection: () => void;
  readonly savingModel: boolean;
  readonly textModelSettings: TextModelSettings | null;
}) {
  const provider = props.catalog?.providers[0] ?? null;
  if (props.loading && provider === null) return <LoadingState />;
  if (props.loadError !== null && provider === null) {
    return <ErrorState message={props.loadError} onRetry={props.onRetry} />;
  }
  return (
    <SettingsPage eyebrow="MODELS" title="模型">
      <SettingsGroup title="DeepSeek 凭据">
        <div className={css.statusRow}>
          <StatusChip positive={provider?.configured === true}>
            {provider?.configured === true ? '已配置' : '未配置'}
          </StatusChip>
          <span className={css.mutedValue}>
            {provider?.secureStorageAvailable === true ? '系统安全存储可用' : '系统安全存储不可用'}
          </span>
        </div>
        <div className={css.fieldRow}>
          <label className={css.field} htmlFor="settings-deepseek-key">
            <span>API Key</span>
            <Input
              autoComplete="off"
              className={css.input ?? ''}
              id="settings-deepseek-key"
              onChange={(event) => {
                props.onApiKeyChange(event.target.value);
              }}
              placeholder="sk-…"
              type="password"
              value={props.apiKey}
            />
          </label>
          <Button
            disabled={props.apiKey.trim() === '' || props.credentialAction !== null}
            onClick={props.onSaveCredential}
            variant="primary"
          >
            {props.credentialAction === 'save' ? '保存中…' : '保存'}
          </Button>
        </div>
        <div className={css.actionsRow}>
          <Button
            disabled={provider?.configured !== true || props.credentialAction !== null}
            onClick={props.onTestConnection}
            size="sm"
            variant="outline"
          >
            {props.credentialAction === 'test' ? '测试中…' : '测试连接'}
          </Button>
          {provider?.configured === true && (
            <Button
              className={props.deleteConfirmation ? css.dangerButton : undefined}
              disabled={props.credentialAction !== null}
              onClick={props.onDeleteCredential}
              size="sm"
              variant="ghost"
            >
              {props.credentialAction === 'delete'
                ? '删除中…'
                : props.deleteConfirmation
                  ? '确认删除凭据'
                  : '删除凭据'}
            </Button>
          )}
        </div>
        <Feedback error={props.credentialError} notice={props.credentialNotice} />
      </SettingsGroup>
      <SettingsGroup
        detail="用于结构化剧情生成；当前对话模型仍在输入框中选择。"
        title="默认生成模型"
      >
        <label className={css.field} htmlFor="settings-model-provider">
          <span>服务</span>
          <select
            className={css.select}
            id="settings-model-provider"
            onChange={(event) => {
              props.onModelProviderChange(
                event.target.value === 'loopback_openai' ? 'loopback_openai' : 'deepseek',
              );
            }}
            value={props.modelProvider}
          >
            <option value="deepseek">DeepSeek</option>
            <option value="loopback_openai">本地 OpenAI 兼容服务</option>
          </select>
        </label>
        <label className={css.field} htmlFor="settings-model-id">
          <span>Model ID</span>
          <Input
            className={css.input ?? ''}
            id="settings-model-id"
            onChange={(event) => {
              props.onModelIdChange(event.target.value);
            }}
            value={props.modelId}
          />
        </label>
        {props.modelProvider === 'loopback_openai' && (
          <label className={css.field} htmlFor="settings-model-base-url">
            <span>Base URL</span>
            <Input
              className={css.input ?? ''}
              id="settings-model-base-url"
              onChange={(event) => {
                props.onBaseUrlChange(event.target.value);
              }}
              placeholder="http://127.0.0.1:11434/v1"
              value={props.baseUrl}
            />
          </label>
        )}
        <div className={css.actionsRow}>
          <Button
            disabled={
              props.textModelSettings === null ||
              props.modelId.trim() === '' ||
              (props.modelProvider === 'loopback_openai' && props.baseUrl.trim() === '') ||
              props.savingModel
            }
            onClick={props.onSaveModel}
            variant="primary"
          >
            {props.savingModel ? '保存中…' : '保存默认模型'}
          </Button>
        </div>
        <Feedback error={props.modelError} notice={props.modelNotice} />
      </SettingsGroup>
    </SettingsPage>
  );
}

function AgentToolsSettings({
  commands,
  commandsError,
  loading,
  loadError,
  onRetry,
  runtimeStatus,
  sessionId,
}: {
  readonly commands: readonly RuntimeCommandDescriptor[];
  readonly commandsError: string | null;
  readonly loading: boolean;
  readonly loadError: string | null;
  readonly onRetry: () => void;
  readonly runtimeStatus: RuntimeStatus | null;
  readonly sessionId: string | null;
}) {
  if (loading && runtimeStatus === null) return <LoadingState />;
  if (loadError !== null && runtimeStatus === null) {
    return <ErrorState message={loadError} onRetry={onRetry} />;
  }
  return (
    <SettingsPage eyebrow="AGENT & TOOLS" title="Agent 与工具">
      <SettingsGroup title="运行状态">
        <div className={css.statusRow}>
          <StatusChip positive={runtimeStatus?.availability === 'ready'}>
            {runtimeStatus?.availability === 'ready' ? '运行正常' : '不可用'}
          </StatusChip>
          {runtimeStatus?.availability !== 'ready' && (
            <span className={css.mutedValue}>{runtimeStatus?.detail ?? '正在读取…'}</span>
          )}
        </div>
      </SettingsGroup>
      <SettingsGroup detail="随当前应用版本固定启用。" title="内置能力">
        <div className={css.capabilityGrid}>
          {BUILT_IN_CAPABILITIES.map((capability) => (
            <div className={css.capabilityCard} key={capability.label}>
              <div className={css.capabilityTitle}>
                <span>{capability.label}</span>
                <StatusChip positive>已启用</StatusChip>
              </div>
              <p>{capability.detail}</p>
            </div>
          ))}
        </div>
      </SettingsGroup>
      <SettingsGroup title="当前会话命令">
        {commandsError !== null ? (
          <div className={css.inlineWarning} role="status">
            {commandsError}
          </div>
        ) : sessionId === null ? (
          <p className={css.emptyState}>创建对话后可读取命令。</p>
        ) : commands.length === 0 ? (
          <p className={css.emptyState}>当前会话没有公开命令。</p>
        ) : (
          <div className={css.commandList}>
            {commands.map((command) => (
              <div className={css.commandRow} key={command.name}>
                <code>/{command.name}</code>
                <span>{command.description}</span>
              </div>
            ))}
          </div>
        )}
      </SettingsGroup>
    </SettingsPage>
  );
}

function AboutSettings({
  kernelHealth,
  loading,
  loadError,
  onRetry,
  runtimeStatus,
}: {
  readonly kernelHealth: SystemHealthResult | null;
  readonly loading: boolean;
  readonly loadError: string | null;
  readonly onRetry: () => void;
  readonly runtimeStatus: RuntimeStatus | null;
}) {
  if (loading && kernelHealth === null) return <LoadingState />;
  if (loadError !== null && kernelHealth === null) {
    return <ErrorState message={loadError} onRetry={onRetry} />;
  }
  return (
    <SettingsPage eyebrow="ABOUT" title="关于 NarrativeOS">
      <div className={css.aboutMark} aria-hidden="true">
        N
      </div>
      <SettingsGroup title="系统组件">
        <ReadOnlyRow
          label="Production Kernel"
          value={kernelHealth?.status === 'ready' ? '正常' : '未知'}
        />
        <ReadOnlyRow
          label="Kernel 协议"
          value={kernelHealth === null ? '—' : `v${String(kernelHealth.protocolVersion)}`}
        />
        <ReadOnlyRow
          label="Kernel 启动时间"
          value={kernelHealth === null ? '—' : formatTime(kernelHealth.startedAt)}
        />
        <ReadOnlyRow label="Agent Runtime" value={runtimeStatus?.descriptor.displayName ?? '—'} />
        <ReadOnlyRow
          label="Runtime 状态"
          value={runtimeStatus?.availability === 'ready' ? '正常' : '不可用'}
        />
      </SettingsGroup>
    </SettingsPage>
  );
}

function SettingsPage({
  children,
  eyebrow,
  title,
}: {
  readonly children: React.ReactNode;
  readonly eyebrow: string;
  readonly title: string;
}) {
  return (
    <div className={css.page}>
      <div className={css.pageHeading}>
        <span>{eyebrow}</span>
        <h1>{title}</h1>
      </div>
      {children}
    </div>
  );
}

function SettingsGroup({
  children,
  detail,
  title,
}: {
  readonly children: React.ReactNode;
  readonly detail?: string;
  readonly title: string;
}) {
  return (
    <section className={css.group}>
      <div className={css.groupHeading}>
        <h2>{title}</h2>
        {detail !== undefined && <p>{detail}</p>}
      </div>
      <div className={css.groupBody}>{children}</div>
    </section>
  );
}

function ShortcutChoice({
  checked,
  detail,
  label,
  onChange,
}: {
  readonly checked: boolean;
  readonly detail: string;
  readonly label: string;
  readonly onChange: () => void;
}) {
  return (
    <label className={`${css.choice} ${checked ? css.choiceSelected : ''}`}>
      <input checked={checked} name="submit-shortcut" onChange={onChange} type="radio" />
      <span>
        <strong>{label}</strong>
        <small>{detail}</small>
      </span>
    </label>
  );
}

function ReadOnlyRow({ label, value }: { readonly label: string; readonly value: string }) {
  return (
    <div className={css.readOnlyRow}>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function StatusChip({
  children,
  positive,
}: {
  readonly children: React.ReactNode;
  readonly positive: boolean;
}) {
  return (
    <span className={`${css.statusChip} ${positive ? css.statusPositive : css.statusWarning}`}>
      <span aria-hidden="true" />
      {children}
    </span>
  );
}

function Feedback({
  error,
  notice,
}: {
  readonly error: string | null;
  readonly notice: string | null;
}) {
  if (error !== null)
    return (
      <p className={css.error} role="alert">
        {error}
      </p>
    );
  if (notice !== null)
    return (
      <p className={css.notice} role="status">
        {notice}
      </p>
    );
  return null;
}

function LoadingState() {
  return (
    <p className={css.loading} role="status">
      正在读取设置…
    </p>
  );
}

function ErrorState({
  message,
  onRetry,
}: {
  readonly message: string;
  readonly onRetry: () => void;
}) {
  return (
    <div className={css.errorState} role="alert">
      <p>{message}</p>
      <Button onClick={onRetry} size="sm" variant="outline">
        重试
      </Button>
    </div>
  );
}

function isSettingsSectionId(value: string): value is SettingsSectionId {
  return value === 'general' || value === 'models' || value === 'agent-tools' || value === 'about';
}

function formatTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? value : date.toLocaleString('zh-CN', { hour12: false });
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : '设置操作失败。';
}

function commandErrorMessage(error: unknown): string {
  const message = errorMessage(error);
  return message.includes('session/commands/list')
    ? '当前 DSH Runtime 未开放会话命令列表。'
    : `命令列表暂不可用：${message}`;
}
