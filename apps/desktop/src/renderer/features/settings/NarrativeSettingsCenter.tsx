import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';

import { DshSettingsCenter } from '@narrativeos/dsh-webui/settings/DshSettingsCenter';
import {
  Button,
  IconAgentPresetOutline16,
  IconDataOutline16,
  IconPersonalizationOutline16,
  IconQuestionOutline14,
  Input,
} from '@narrativeos/dsh-webui/primitives';
import {
  createAiProviderCredentialRef,
  type AiProviderCatalog,
  type AiProviderConnectionTestResult,
  type AiProviderCredentialStatus,
  type AiProviderDiscoverModelsRequest,
  type AiProviderDiscoveredModels,
  type AiProviderProfile,
  type AiReasoningEffort,
  type SystemHealthResult,
  type TextModelConfiguration,
  type TextModelSettings,
} from '@narrativeos/contracts';
import type { RuntimeCommandDescriptor, RuntimeStatus } from '@narrativeos/runtime-contracts';

import type { ComposerSubmitShortcut } from './preferences';
import css from './NarrativeSettingsCenter.module.css';

export type SettingsSectionId = 'about' | 'agent-tools' | 'general' | 'models';

export interface SettingsBridge {
  readonly aiProviders: {
    deleteCredential(profileId: string): Promise<AiProviderCredentialStatus>;
    discoverModels(
      input: AiProviderDiscoverModelsRequest['payload'],
    ): Promise<AiProviderDiscoveredModels>;
    getCatalog(): Promise<AiProviderCatalog>;
    getTextModelSettings(): Promise<TextModelSettings>;
    saveCredential(profileId: string, apiKey: string): Promise<AiProviderCredentialStatus>;
    setTextModelSettings(input: {
      readonly configuration: TextModelConfiguration;
      readonly expectedRevision: number;
      readonly idempotencyKey: string;
    }): Promise<TextModelSettings>;
    testConnection(profileId: string): Promise<AiProviderConnectionTestResult>;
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

const BUILT_IN_CAPABILITIES = [
  { label: '子 Agent', detail: '可把独立创作任务委派给专门 Agent' },
  { label: '并行工作流', detail: '可并行生成和比较多个创作方案' },
  { label: '上下文压缩', detail: '长会话接近上限时自动保留关键上下文' },
  { label: '目标与待办', detail: '可持续推进多步骤创作任务' },
] as const;

const REASONING_LABELS: Readonly<Record<AiReasoningEffort, string>> = {
  off: '关闭',
  minimal: '最少',
  low: '低',
  medium: '中',
  high: '高',
  xhigh: '极高',
  max: '最大',
};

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

  const applyCatalog = useCallback(
    (nextCatalog: AiProviderCatalog) => {
      setCatalog(nextCatalog);
      onCredentialConfiguredChange(
        nextCatalog.profiles.find(({ profile }) => profile.id === nextCatalog.selection.providerId)
          ?.configured ?? false,
      );
    },
    [onCredentialConfiguredChange],
  );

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
      if (catalogResult.status === 'fulfilled') applyCatalog(catalogResult.value);
      if (modelResult.status === 'fulfilled') setTextModelSettings(modelResult.value);
      if (runtimeResult.status === 'fulfilled') setRuntimeStatus(runtimeResult.value);
      if (healthResult.status === 'fulfilled') setKernelHealth(healthResult.value);
      if (commandsResult.status === 'fulfilled') setCommands(commandsResult.value);
      else {
        setCommands([]);
        setCommandsError(commandErrorMessage(commandsResult.reason));
      }
      const coreFailure = [catalogResult, modelResult, runtimeResult, healthResult].find(
        (result) => result.status === 'rejected',
      );
      setLoadError(coreFailure?.status === 'rejected' ? errorMessage(coreFailure.reason) : null);
      setLoading(false);
    });
  }, [applyCatalog, bridge, open, sessionId]);

  useEffect(() => {
    const timeoutId = open ? window.setTimeout(loadSettings, 0) : undefined;
    return () => {
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
      loadSequence.current += 1;
    };
  }, [loadSettings, open]);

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
          bridge={bridge.aiProviders}
          catalog={catalog}
          loading={loading}
          loadError={loadError}
          onCatalogChange={applyCatalog}
          onRetry={loadSettings}
          onSettingsChange={setTextModelSettings}
          settings={textModelSettings}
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

interface ModelSettingsBridge {
  deleteCredential(profileId: string): Promise<AiProviderCredentialStatus>;
  discoverModels(
    input: AiProviderDiscoverModelsRequest['payload'],
  ): Promise<AiProviderDiscoveredModels>;
  getCatalog(): Promise<AiProviderCatalog>;
  saveCredential(profileId: string, apiKey: string): Promise<AiProviderCredentialStatus>;
  setTextModelSettings(input: {
    readonly configuration: TextModelConfiguration;
    readonly expectedRevision: number;
    readonly idempotencyKey: string;
  }): Promise<TextModelSettings>;
  testConnection(profileId: string): Promise<AiProviderConnectionTestResult>;
}

function ModelSettings({
  bridge,
  catalog,
  loading,
  loadError,
  onCatalogChange,
  onRetry,
  onSettingsChange,
  settings,
}: {
  readonly bridge: ModelSettingsBridge;
  readonly catalog: AiProviderCatalog | null;
  readonly loading: boolean;
  readonly loadError: string | null;
  readonly onCatalogChange: (catalog: AiProviderCatalog) => void;
  readonly onRetry: () => void;
  readonly onSettingsChange: (settings: TextModelSettings) => void;
  readonly settings: TextModelSettings | null;
}) {
  const [selectedProfileId, setSelectedProfileId] = useState('');
  const [draftState, setDraftState] = useState<{
    readonly profile: AiProviderProfile;
    readonly revision: number;
  } | null>(null);
  const [selectedModelOverride, setSelectedModelId] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [presetId, setPresetId] = useState('');
  const [customOpen, setCustomOpen] = useState(false);
  const [customId, setCustomId] = useState('');
  const [customName, setCustomName] = useState('');
  const [customBaseUrl, setCustomBaseUrl] = useState('http://127.0.0.1:11434/v1');
  const [customProtocol, setCustomProtocol] =
    useState<AiProviderProfile['protocol']>('openai-completions');
  const [customModelId, setCustomModelId] = useState('');
  const [customRequiresKey, setCustomRequiresKey] = useState(false);
  const [manualModelId, setManualModelId] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmDeleteCredential, setConfirmDeleteCredential] = useState(false);
  const [confirmDeleteProfile, setConfirmDeleteProfile] = useState(false);

  if (loading && (catalog === null || settings === null)) return <LoadingState />;
  if (loadError !== null && (catalog === null || settings === null)) {
    return <ErrorState message={loadError} onRetry={onRetry} />;
  }
  if (catalog === null || settings === null) {
    return <ErrorState message="模型配置暂不可用。" onRetry={onRetry} />;
  }

  const resolvedProfileId = settings.profiles.some((profile) => profile.id === selectedProfileId)
    ? selectedProfileId
    : settings.selection.providerId;
  const persistedProfile = settings.profiles.find((profile) => profile.id === resolvedProfileId);
  if (persistedProfile === undefined) {
    return <ErrorState message="默认 Provider 配置无效。" onRetry={onRetry} />;
  }
  const draft =
    draftState?.revision === settings.revision && draftState.profile.id === resolvedProfileId
      ? draftState.profile
      : persistedProfile;
  const setDraft = (profile: AiProviderProfile): void => {
    setDraftState({ profile, revision: settings.revision });
  };
  const selectedModelId = draft.models.some((model) => model.id === selectedModelOverride)
    ? selectedModelOverride
    : settings.selection.providerId === draft.id &&
        draft.models.some((model) => model.id === settings.selection.modelId)
      ? settings.selection.modelId
      : (draft.models[0]?.id ?? '');

  const status = catalog.profiles.find(({ profile }) => profile.id === draft.id);
  const selectedModel =
    draft.models.find((model) => model.id === selectedModelId) ?? draft.models[0];
  const selectedDefaultProfile = settings.profiles.find(
    (profile) => profile.id === settings.selection.providerId,
  );
  const selectedDefaultModel = selectedDefaultProfile?.models.find(
    (model) => model.id === settings.selection.modelId,
  );
  const effectiveApi =
    draft.catalogProviderId === undefined
      ? draft.protocol
      : (catalog.presets.find((preset) => preset.catalogProviderId === draft.catalogProviderId)
          ?.api ?? draft.protocol);

  const clearFeedback = (): void => {
    setNotice(null);
    setError(null);
  };

  const refreshCatalog = async (): Promise<void> => {
    onCatalogChange(await bridge.getCatalog());
  };

  const persist = (
    configuration: TextModelConfiguration,
    successMessage: string,
    nextProfileId?: string,
  ): void => {
    if (busy !== null) return;
    clearFeedback();
    setBusy('configuration');
    void bridge
      .setTextModelSettings({
        configuration,
        expectedRevision: settings.revision,
        idempotencyKey: crypto.randomUUID(),
      })
      .then(async (nextSettings) => {
        if (nextProfileId !== undefined) {
          setSelectedProfileId(nextProfileId);
          setSelectedModelId('');
        }
        onSettingsChange(nextSettings);
        await refreshCatalog();
        setNotice(successMessage);
      })
      .catch((reason: unknown) => {
        setError(errorMessage(reason));
      })
      .finally(() => {
        setBusy(null);
      });
  };

  const saveProfile = (): void => {
    const profiles = settings.profiles.map((profile) =>
      profile.id === draft.id ? draft : profile,
    );
    const selection = validSelection(profiles, settings.selection);
    persist({ profiles, selection }, 'Provider 配置已保存。');
  };

  const setAsDefault = (): void => {
    if (selectedModel === undefined) return;
    const reasoningEffort = selectedModel.reasoningEfforts.includes(
      settings.selection.reasoningEffort,
    )
      ? settings.selection.reasoningEffort
      : (selectedModel.reasoningEfforts[0] ?? 'off');
    persist(
      {
        profiles: settings.profiles.map((profile) => (profile.id === draft.id ? draft : profile)),
        selection: { modelId: selectedModel.id, providerId: draft.id, reasoningEffort },
      },
      '默认模型已更新。',
    );
  };

  const setDefaultReasoning = (reasoningEffort: AiReasoningEffort): void => {
    persist(
      {
        profiles: settings.profiles,
        selection: { ...settings.selection, reasoningEffort },
      },
      '推理强度已更新。',
    );
  };

  const addPreset = (): void => {
    const preset = catalog.presets.find((candidate) => candidate.catalogProviderId === presetId);
    if (preset === undefined) return;
    const id = uniqueProfileId(preset.catalogProviderId, settings.profiles);
    const profile: AiProviderProfile = {
      authentication: preset.requiresApiKey
        ? { credentialRef: createAiProviderCredentialRef(id), kind: 'api-key' }
        : { kind: 'none' },
      baseUrl: preset.baseUrl,
      catalogProviderId: preset.catalogProviderId,
      displayName: preset.displayName,
      id,
      maxImageBytes: 20 * 1_024 * 1_024,
      models: preset.models,
      protocol: 'dsh-catalog',
      requestTimeoutMs: 120_000,
      source: 'dsh-catalog',
    };
    persist(
      { profiles: [...settings.profiles, profile], selection: settings.selection },
      `${preset.displayName} 已添加。`,
      id,
    );
  };

  const addCustom = (): void => {
    const id = customId.trim();
    const modelId = customModelId.trim();
    if (id === '' || customName.trim() === '' || modelId === '') return;
    const profile: AiProviderProfile = {
      authentication: customRequiresKey
        ? { credentialRef: createAiProviderCredentialRef(id), kind: 'api-key' }
        : { kind: 'none' },
      baseUrl: customBaseUrl.trim(),
      displayName: customName.trim(),
      id,
      maxImageBytes: 20 * 1_024 * 1_024,
      models: [manualModel(modelId)],
      protocol: customProtocol,
      requestTimeoutMs: 120_000,
      source: 'custom',
    };
    setCustomOpen(false);
    persist(
      { profiles: [...settings.profiles, profile], selection: settings.selection },
      `${profile.displayName} 已添加。`,
      id,
    );
  };

  const addManualModel = (): void => {
    const id = manualModelId.trim();
    if (id === '' || draft.models.some((model) => model.id === id)) return;
    setDraft({ ...draft, models: [...draft.models, manualModel(id)] });
    setSelectedModelId(id);
    setManualModelId('');
    clearFeedback();
  };

  const discoverModels = (): void => {
    if (busy !== null) return;
    clearFeedback();
    setBusy('discover');
    const input: AiProviderDiscoverModelsRequest['payload'] =
      apiKey.trim() === '' ? { profile: draft } : { apiKey: apiKey.trim(), profile: draft };
    void bridge
      .discoverModels(input)
      .then((result) => {
        const existing = new Set(draft.models.map((model) => model.id));
        const additions = result.models
          .filter((model) => !existing.has(model.id))
          .map((model) => manualModel(model.id, model.name));
        setDraft({ ...draft, models: [...draft.models, ...additions] });
        setNotice(
          `发现 ${String(result.models.length)} 个模型，新增 ${String(additions.length)} 个。`,
        );
      })
      .catch((reason: unknown) => {
        setError(errorMessage(reason));
      })
      .finally(() => {
        setBusy(null);
      });
  };

  const saveCredential = (): void => {
    if (apiKey.trim() === '' || busy !== null) return;
    clearFeedback();
    setBusy('credential');
    void bridge
      .saveCredential(draft.id, apiKey.trim())
      .then(async () => {
        setApiKey('');
        await refreshCatalog();
        setNotice(`${draft.displayName} 凭据已保存。`);
      })
      .catch((reason: unknown) => {
        setError(errorMessage(reason));
      })
      .finally(() => {
        setBusy(null);
      });
  };

  const testConnection = (): void => {
    if (busy !== null) return;
    clearFeedback();
    setBusy('test');
    void bridge
      .testConnection(draft.id)
      .then((result) => {
        setNotice(`连接正常 · ${formatTime(result.checkedAt)}`);
      })
      .catch((reason: unknown) => {
        setError(errorMessage(reason));
      })
      .finally(() => {
        setBusy(null);
      });
  };

  const deleteCredential = (): void => {
    if (!confirmDeleteCredential) {
      setConfirmDeleteCredential(true);
      clearFeedback();
      return;
    }
    if (busy !== null) return;
    setBusy('credential');
    void bridge
      .deleteCredential(draft.id)
      .then(async () => {
        setConfirmDeleteCredential(false);
        await refreshCatalog();
        setNotice(`${draft.displayName} 凭据已删除。`);
      })
      .catch((reason: unknown) => {
        setError(errorMessage(reason));
      })
      .finally(() => {
        setBusy(null);
      });
  };

  const deleteProfile = (): void => {
    if (settings.profiles.length <= 1) return;
    if (!confirmDeleteProfile) {
      setConfirmDeleteProfile(true);
      clearFeedback();
      return;
    }
    const profiles = settings.profiles.filter((profile) => profile.id !== draft.id);
    const selection = validSelection(profiles, settings.selection);
    setConfirmDeleteProfile(false);
    persist({ profiles, selection }, `${draft.displayName} 配置已删除。`, selection.providerId);
  };

  return (
    <SettingsPage eyebrow="MODELS" title="模型与 Provider">
      <SettingsGroup
        detail={`${String(catalog.presets.length)} 个 Provider · ${String(catalog.presets.reduce((sum, preset) => sum + preset.models.length, 0))} 个锁定版本模型`}
        title="Provider Profiles"
      >
        <div className={css.profileGrid}>
          {settings.profiles.map((profile) => {
            const profileStatus = catalog.profiles.find(
              (candidate) => candidate.profile.id === profile.id,
            );
            return (
              <button
                className={`${css.profileCard} ${profile.id === draft.id ? css.profileCardSelected : ''}`}
                key={profile.id}
                onClick={() => {
                  setSelectedProfileId(profile.id);
                  setSelectedModelId('');
                  setConfirmDeleteCredential(false);
                  setConfirmDeleteProfile(false);
                  clearFeedback();
                }}
                type="button"
              >
                <span>
                  <strong>{profile.displayName}</strong>
                  <small>{profile.id}</small>
                </span>
                <span
                  aria-label={profileStatus?.configured === true ? '已配置' : '未配置'}
                  className={`${css.profileDot} ${profileStatus?.configured === true ? css.profileDotReady : ''}`}
                />
              </button>
            );
          })}
        </div>
        <div className={css.fieldRow}>
          <label className={css.field} htmlFor="settings-provider-preset">
            <span>从 DSH 目录添加</span>
            <select
              className={css.select}
              id="settings-provider-preset"
              onChange={(event) => {
                setPresetId(event.target.value);
              }}
              value={presetId}
            >
              <option value="">选择 Provider…</option>
              {catalog.presets.map((preset) => (
                <option key={preset.catalogProviderId} value={preset.catalogProviderId}>
                  {preset.displayName} · {preset.models.length} 个模型
                </option>
              ))}
            </select>
          </label>
          <Button disabled={presetId === '' || busy !== null} onClick={addPreset} variant="outline">
            添加
          </Button>
          <Button
            onClick={() => {
              setCustomOpen((value) => !value);
              clearFeedback();
            }}
            variant="ghost"
          >
            自定义
          </Button>
        </div>
        {customOpen && (
          <div className={css.editorPanel}>
            <div className={css.twoColumns}>
              <TextField label="Provider ID" onChange={setCustomId} value={customId} />
              <TextField label="显示名称" onChange={setCustomName} value={customName} />
              <TextField label="Base URL" onChange={setCustomBaseUrl} value={customBaseUrl} />
              <label className={css.field} htmlFor="settings-custom-protocol">
                <span>API 协议</span>
                <select
                  className={css.select}
                  id="settings-custom-protocol"
                  onChange={(event) => {
                    setCustomProtocol(customProtocolValue(event.target.value));
                  }}
                  value={customProtocol}
                >
                  <option value="openai-completions">OpenAI Chat Completions</option>
                  <option value="openai-responses">OpenAI Responses</option>
                  <option value="anthropic-messages">Anthropic Messages</option>
                </select>
              </label>
              <TextField label="首个 Model ID" onChange={setCustomModelId} value={customModelId} />
              <label className={css.checkField}>
                <input
                  checked={customRequiresKey}
                  onChange={(event) => {
                    setCustomRequiresKey(event.target.checked);
                  }}
                  type="checkbox"
                />
                需要 API Key
              </label>
            </div>
            <Button
              disabled={
                customId.trim() === '' ||
                customName.trim() === '' ||
                customModelId.trim() === '' ||
                busy !== null
              }
              onClick={addCustom}
              variant="primary"
            >
              创建 Profile
            </Button>
          </div>
        )}
      </SettingsGroup>

      <SettingsGroup
        detail={
          draft.source === 'dsh-catalog'
            ? `DSH catalog · ${draft.catalogProviderId ?? ''}`
            : '自定义 Provider'
        }
        title={draft.displayName}
      >
        <div className={css.statusRow}>
          <StatusChip positive={status?.configured === true}>
            {status?.secureStorageAvailable === false
              ? '安全存储不可用'
              : status?.configured === true
                ? '可用'
                : '缺少凭据'}
          </StatusChip>
          <span className={css.mutedValue}>{draft.protocol}</span>
        </div>
        <div className={css.twoColumns}>
          <TextField
            label="显示名称"
            onChange={(value) => {
              setDraft({ ...draft, displayName: value });
            }}
            value={draft.displayName}
          />
          <TextField label="Provider ID" readOnly value={draft.id} />
          <TextField
            label="Base URL"
            onChange={(value) => {
              setDraft({ ...draft, baseUrl: value });
            }}
            value={draft.baseUrl}
          />
          <label className={css.field} htmlFor="settings-profile-protocol">
            <span>API 协议</span>
            <select
              className={css.select}
              disabled={draft.source === 'dsh-catalog'}
              id="settings-profile-protocol"
              onChange={(event) => {
                setDraft({ ...draft, protocol: customProtocolValue(event.target.value) });
              }}
              value={draft.protocol}
            >
              {draft.source === 'dsh-catalog' && <option value="dsh-catalog">DSH Catalog</option>}
              <option value="openai-completions">OpenAI Chat Completions</option>
              <option value="openai-responses">OpenAI Responses</option>
              <option value="anthropic-messages">Anthropic Messages</option>
            </select>
          </label>
        </div>

        {draft.authentication.kind === 'api-key' && (
          <div className={css.credentialPanel}>
            {status?.secureStorageAvailable === false && (
              <p className={css.error} role="alert">
                系统钥匙串当前不可用。请使用已正确签名的应用，并检查钥匙串授权后重试。
              </p>
            )}
            <div className={css.fieldRow}>
              <label className={css.field} htmlFor="settings-provider-api-key">
                <span>API Key（只写，不会回显）</span>
                <Input
                  autoComplete="off"
                  className={css.input ?? ''}
                  id="settings-provider-api-key"
                  onChange={(event) => {
                    setApiKey(event.target.value);
                    clearFeedback();
                  }}
                  placeholder="输入新的 API Key"
                  type="password"
                  value={apiKey}
                />
              </label>
              <Button
                disabled={apiKey.trim() === '' || busy !== null}
                onClick={saveCredential}
                variant="primary"
              >
                {busy === 'credential' ? '处理中…' : '保存凭据'}
              </Button>
            </div>
            <div className={css.actionsRow}>
              <Button
                disabled={status?.configured !== true || busy !== null}
                onClick={testConnection}
                size="sm"
                variant="outline"
              >
                {busy === 'test' ? '测试中…' : '测试连接'}
              </Button>
              {status?.configured === true && (
                <Button
                  className={confirmDeleteCredential ? css.dangerButton : undefined}
                  disabled={busy !== null}
                  onClick={deleteCredential}
                  size="sm"
                  variant="ghost"
                >
                  {confirmDeleteCredential ? '确认删除凭据' : '删除凭据'}
                </Button>
              )}
            </div>
          </div>
        )}

        <div className={css.modelToolbar}>
          <label className={css.field} htmlFor="settings-profile-model">
            <span>模型目录 · {draft.models.length}</span>
            <select
              className={css.select}
              id="settings-profile-model"
              onChange={(event) => {
                setSelectedModelId(event.target.value);
              }}
              value={selectedModel?.id ?? ''}
            >
              {draft.models.map((model) => (
                <option key={model.id} value={model.id}>
                  {model.name} · {model.id}
                </option>
              ))}
            </select>
          </label>
          {['openai-completions', 'openai-responses'].includes(effectiveApi) && (
            <Button disabled={busy !== null} onClick={discoverModels} variant="outline">
              {busy === 'discover' ? '发现中…' : '发现模型'}
            </Button>
          )}
        </div>
        <div className={css.fieldRow}>
          <TextField label="手工添加 Model ID" onChange={setManualModelId} value={manualModelId} />
          <Button
            disabled={manualModelId.trim() === '' || busy !== null}
            onClick={addManualModel}
            variant="ghost"
          >
            添加模型
          </Button>
        </div>

        {selectedModel !== undefined && (
          <div className={css.editorPanel}>
            <div className={css.twoColumns}>
              <TextField
                label="模型名称"
                onChange={(value) => {
                  setDraft({
                    ...draft,
                    models: replaceModel(draft, selectedModel.id, {
                      ...selectedModel,
                      name: value,
                    }),
                  });
                }}
                value={selectedModel.name}
              />
              <TextField label="Model ID" readOnly value={selectedModel.id} />
              <NumberField
                label="上下文窗口"
                min={1_024}
                onChange={(value) => {
                  setDraft({
                    ...draft,
                    models: replaceModel(draft, selectedModel.id, {
                      ...selectedModel,
                      contextWindow: value,
                    }),
                  });
                }}
                value={selectedModel.contextWindow}
              />
              <NumberField
                label="最大输出 Tokens"
                min={1}
                onChange={(value) => {
                  setDraft({
                    ...draft,
                    models: replaceModel(draft, selectedModel.id, {
                      ...selectedModel,
                      maxOutputTokens: value,
                    }),
                  });
                }}
                value={selectedModel.maxOutputTokens}
              />
            </div>
            <div className={css.inlineChecks}>
              <span>输入能力</span>
              <label className={css.checkField}>
                <input checked disabled type="checkbox" /> 文本
              </label>
              <label className={css.checkField}>
                <input
                  checked={selectedModel.input.includes('image')}
                  onChange={(event) => {
                    setDraft({
                      ...draft,
                      models: replaceModel(draft, selectedModel.id, {
                        ...selectedModel,
                        input: event.target.checked ? ['text', 'image'] : ['text'],
                      }),
                    });
                  }}
                  type="checkbox"
                />
                图片
              </label>
            </div>
            <div className={css.inlineChecks}>
              <span>支持的推理强度</span>
              {(Object.keys(REASONING_LABELS) as AiReasoningEffort[]).map((effort) => (
                <label className={css.checkField} key={effort}>
                  <input
                    checked={selectedModel.reasoningEfforts.includes(effort)}
                    onChange={(event) => {
                      const current = selectedModel.reasoningEfforts;
                      const efforts = event.target.checked
                        ? [...current, effort]
                        : current.filter((candidate) => candidate !== effort);
                      if (efforts.length === 0) return;
                      setDraft({
                        ...draft,
                        models: replaceModel(draft, selectedModel.id, {
                          ...selectedModel,
                          reasoningEfforts: efforts,
                        }),
                      });
                    }}
                    type="checkbox"
                  />
                  {REASONING_LABELS[effort]}
                </label>
              ))}
            </div>
            {draft.models.length > 1 && (
              <Button
                className={css.dangerButton}
                onClick={() => {
                  const models = draft.models.filter((model) => model.id !== selectedModel.id);
                  setDraft({ ...draft, models });
                  setSelectedModelId(models[0]?.id ?? '');
                }}
                size="sm"
                variant="ghost"
              >
                移除这个模型
              </Button>
            )}
          </div>
        )}

        <details className={css.advanced}>
          <summary>高级设置</summary>
          <div className={css.twoColumns}>
            <NumberField
              label="请求超时（毫秒）"
              min={1_000}
              onChange={(value) => {
                setDraft({ ...draft, requestTimeoutMs: value });
              }}
              value={draft.requestTimeoutMs}
            />
            <NumberField
              label="图片请求上限（MB）"
              min={1}
              onChange={(value) => {
                setDraft({ ...draft, maxImageBytes: value * 1_024 * 1_024 });
              }}
              value={Math.round(draft.maxImageBytes / 1_024 / 1_024)}
            />
          </div>
        </details>
        <div className={css.actionsRow}>
          <Button disabled={busy !== null} onClick={saveProfile} variant="primary">
            {busy === 'configuration' ? '保存中…' : '保存 Profile'}
          </Button>
          <Button
            disabled={selectedModel === undefined || busy !== null}
            onClick={setAsDefault}
            variant="outline"
          >
            设为默认模型
          </Button>
          {settings.profiles.length > 1 && (
            <Button
              className={confirmDeleteProfile ? css.dangerButton : undefined}
              disabled={busy !== null}
              onClick={deleteProfile}
              variant="ghost"
            >
              {confirmDeleteProfile ? '确认删除 Profile' : '删除 Profile'}
            </Button>
          )}
        </div>
        <Feedback error={error} notice={notice} />
      </SettingsGroup>

      <SettingsGroup
        detail="主对话与结构化子 Agent 共用这项 Workspace 默认值。"
        title="当前默认模型"
      >
        <ReadOnlyRow
          label="Provider"
          value={selectedDefaultProfile?.displayName ?? settings.selection.providerId}
        />
        <ReadOnlyRow
          label="模型"
          value={selectedDefaultModel?.name ?? settings.selection.modelId}
        />
        {selectedDefaultModel !== undefined && (
          <label className={css.field} htmlFor="settings-default-reasoning">
            <span>推理强度</span>
            <select
              className={css.select}
              disabled={busy !== null}
              id="settings-default-reasoning"
              onChange={(event) => {
                setDefaultReasoning(reasoningEffortValue(event.target.value));
              }}
              value={settings.selection.reasoningEffort}
            >
              {selectedDefaultModel.reasoningEfforts.map((effort) => (
                <option key={effort} value={effort}>
                  {REASONING_LABELS[effort]}
                </option>
              ))}
            </select>
          </label>
        )}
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
  readonly children: ReactNode;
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
  readonly children: ReactNode;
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

function TextField({
  label,
  onChange,
  readOnly = false,
  value,
}: {
  readonly label: string;
  readonly onChange?: (value: string) => void;
  readonly readOnly?: boolean;
  readonly value: string;
}) {
  const id = useId();
  return (
    <label className={css.field} htmlFor={id}>
      <span>{label}</span>
      <Input
        className={css.input ?? ''}
        id={id}
        onChange={(event) => {
          onChange?.(event.target.value);
        }}
        readOnly={readOnly}
        value={value}
      />
    </label>
  );
}

function NumberField({
  label,
  min,
  onChange,
  value,
}: {
  readonly label: string;
  readonly min: number;
  readonly onChange: (value: number) => void;
  readonly value: number;
}) {
  const id = useId();
  return (
    <label className={css.field} htmlFor={id}>
      <span>{label}</span>
      <input
        className={css.nativeInput}
        id={id}
        min={min}
        onChange={(event) => {
          const next = Number(event.target.value);
          if (Number.isSafeInteger(next) && next >= min) onChange(next);
        }}
        type="number"
        value={value}
      />
    </label>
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
  readonly children: ReactNode;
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

function manualModel(id: string, name = id): AiProviderProfile['models'][number] {
  return {
    contextWindow: 262_144,
    description: '手工配置的模型',
    id,
    input: ['text'],
    maxOutputTokens: 32_768,
    name,
    reasoningEfforts: ['off'],
  };
}

function replaceModel(
  profile: AiProviderProfile,
  modelId: string,
  replacement: AiProviderProfile['models'][number],
): AiProviderProfile['models'] {
  return profile.models.map((model) => (model.id === modelId ? replacement : model));
}

function uniqueProfileId(base: string, profiles: readonly AiProviderProfile[]): string {
  if (!profiles.some((profile) => profile.id === base)) return base;
  for (let index = 2; index <= 99; index += 1) {
    const candidate = `${base}-${String(index)}`;
    if (!profiles.some((profile) => profile.id === candidate)) return candidate;
  }
  return `${base}-${crypto.randomUUID().slice(0, 8)}`;
}

function validSelection(
  profiles: readonly AiProviderProfile[],
  current: TextModelSettings['selection'],
): TextModelSettings['selection'] {
  const currentProfile = profiles.find((profile) => profile.id === current.providerId);
  const currentModel = currentProfile?.models.find((model) => model.id === current.modelId);
  if (currentProfile !== undefined && currentModel !== undefined) {
    return {
      ...current,
      reasoningEffort: currentModel.reasoningEfforts.includes(current.reasoningEffort)
        ? current.reasoningEffort
        : (currentModel.reasoningEfforts[0] ?? 'off'),
    };
  }
  const profile = profiles[0];
  const model = profile?.models[0];
  if (profile === undefined || model === undefined) {
    throw new Error('At least one Provider Profile and model are required.');
  }
  return {
    modelId: model.id,
    providerId: profile.id,
    reasoningEffort: model.reasoningEfforts[0] ?? 'off',
  };
}

function customProtocolValue(value: string): AiProviderProfile['protocol'] {
  if (value === 'openai-responses' || value === 'anthropic-messages') return value;
  return 'openai-completions';
}

function reasoningEffortValue(value: string): AiReasoningEffort {
  return value in REASONING_LABELS ? (value as AiReasoningEffort) : 'off';
}

function isSettingsSectionId(value: string): value is SettingsSectionId {
  return value === 'general' || value === 'models' || value === 'agent-tools' || value === 'about';
}

function formatTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? value : date.toLocaleString('zh-CN', { hour12: false });
}

function errorMessage(error: unknown): string {
  if (!(error instanceof Error)) return '设置操作失败。';
  if (error.message.includes('Secure credential storage is unavailable.')) {
    return '系统钥匙串当前不可用。请使用已正确签名的应用，并检查钥匙串授权后重试。';
  }
  return error.message;
}

function commandErrorMessage(error: unknown): string {
  const message = errorMessage(error);
  return message.includes('session/commands/list')
    ? '当前 DSH Runtime 未开放会话命令列表。'
    : `命令列表暂不可用：${message}`;
}
