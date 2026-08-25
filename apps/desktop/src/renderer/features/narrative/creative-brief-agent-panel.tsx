import { Bot, LoaderCircle, Square } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';

import {
  DEEPSEEK_API_BASE_URL,
  DEEPSEEK_CREDENTIAL_REF,
  type AiProviderCatalog,
  type CreativeBriefAgentWorkspace,
} from '@narrativeos/contracts';

interface CreativeBriefAgentPanelProps {
  readonly onWorkspaceChange: (workspace: CreativeBriefAgentWorkspace) => void;
  readonly projectId: string;
  readonly workspace: CreativeBriefAgentWorkspace;
}

export function CreativeBriefAgentPanel({
  onWorkspaceChange,
  projectId,
  workspace,
}: CreativeBriefAgentPanelProps) {
  const [endpoint, setEndpoint] = useState('http://127.0.0.1:11434/v1');
  const [localModelId, setLocalModelId] = useState('qwen2.5:14b');
  const [deepSeekModelId, setDeepSeekModelId] = useState('deepseek-chat');
  const [providerId, setProviderId] = useState<'deepseek' | 'loopback_openai'>('loopback_openai');
  const [providerCatalog, setProviderCatalog] = useState<AiProviderCatalog | null>(null);
  const [dataOutboundApproved, setDataOutboundApproved] = useState(false);
  const [instruction, setInstruction] = useState(
    '根据我的故事构想，提出时代、世界类型、主题材、辅助题材、叙事场域和基调候选；不确定的地方请列为问题。',
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void window.narrativeOS.aiProviders
      .getCatalog()
      .then((catalog) => {
        if (cancelled) return;
        setProviderCatalog(catalog);
        if (catalog.providers[0].configured) setProviderId('deepseek');
      })
      .catch(() => {
        if (!cancelled) setError('无法读取 AI Provider 配置，将继续使用本机模型。');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!['prepared', 'running'].includes(workspace.activeRun?.status ?? '')) return;
    const timer = window.setInterval(() => {
      void window.narrativeOS.narrative
        .getCreativeBriefAgentWorkspace(projectId)
        .then(onWorkspaceChange)
        .catch(() => setError('创作设定 Agent 状态刷新失败。'));
    }, 1_000);
    return () => window.clearInterval(timer);
  }, [onWorkspaceChange, projectId, workspace.activeRun?.status]);

  async function start(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (
      providerId === 'deepseek' &&
      (!providerCatalog?.providers[0].configured || !dataOutboundApproved)
    ) {
      setError('请先配置 DeepSeek，并确认本次数据出站。');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const provider =
        providerId === 'deepseek'
          ? {
              baseUrl: DEEPSEEK_API_BASE_URL,
              credentialRef: DEEPSEEK_CREDENTIAL_REF,
              dataOutboundApproved: true as const,
              modelId: deepSeekModelId,
              providerId: 'deepseek' as const,
            }
          : {
              baseUrl: endpoint,
              modelId: localModelId,
              providerId: 'loopback_openai' as const,
            };
      onWorkspaceChange(
        await window.narrativeOS.narrative.startCreativeBriefAgentRun({
          idempotencyKey: crypto.randomUUID(),
          instruction,
          projectId,
          provider,
        }),
      );
    } catch {
      setError(
        providerId === 'deepseek'
          ? '启动失败。请检查 DeepSeek 凭据、项目隐私设置和网络。'
          : '启动失败。请确认本机模型服务、Endpoint 和 Model ID。',
      );
    } finally {
      setBusy(false);
    }
  }

  async function cancel(): Promise<void> {
    const runId = workspace.activeRun?.runId;
    if (runId === undefined) return;
    setBusy(true);
    try {
      onWorkspaceChange(
        await window.narrativeOS.narrative.cancelCreativeBriefAgentRun({ projectId, runId }),
      );
    } catch {
      setError('取消运行失败，状态可能已经变化。');
    } finally {
      setBusy(false);
    }
  }

  const running = ['prepared', 'running'].includes(workspace.activeRun?.status ?? '');
  const pending = workspace.latestCandidate?.status === 'pending';
  return (
    <div className="story-agent-panel creative-brief-agent-panel">
      <header>
        <span className="story-assistant-state__icon">
          <Bot aria-hidden="true" size={18} />
        </span>
        <div>
          <strong>Brief Analyst</strong>
          <small>理解自然语言，提出目标故事分类候选</small>
        </div>
      </header>

      {pending ? (
        <section className="creative-brief-agent-ready">
          <small>候选已生成</small>
          <strong>请在主画布核对分类差异</strong>
          <p>采用后才会创建正式分类版本；Agent 不会自动进入下一阶段。</p>
        </section>
      ) : (
        <form onSubmit={(event) => void start(event)}>
          <label>
            <span>描述你的故事方向</span>
            <textarea
              disabled={running || busy}
              onChange={(event) => setInstruction(event.target.value)}
              required
              rows={6}
              value={instruction}
            />
          </label>
          <label>
            <span>AI Provider</span>
            <select
              disabled={running || busy}
              onChange={(event) => {
                setProviderId(event.target.value as 'deepseek' | 'loopback_openai');
                setDataOutboundApproved(false);
              }}
              value={providerId}
            >
              <option value="loopback_openai">本机 OpenAI 兼容服务</option>
              <option disabled={!providerCatalog?.providers[0].configured} value="deepseek">
                DeepSeek 云端
                {providerCatalog?.providers[0].configured ? '' : '（请先在设置中配置）'}
              </option>
            </select>
          </label>
          {providerId === 'loopback_openai' ? (
            <>
              <label>
                <span>本机 Endpoint</span>
                <input
                  disabled={running || busy}
                  onChange={(event) => setEndpoint(event.target.value)}
                  required
                  type="url"
                  value={endpoint}
                />
              </label>
              <label>
                <span>Model ID</span>
                <input
                  disabled={running || busy}
                  onChange={(event) => setLocalModelId(event.target.value)}
                  required
                  value={localModelId}
                />
              </label>
            </>
          ) : (
            <>
              <label>
                <span>DeepSeek Model ID</span>
                <input
                  disabled={running || busy}
                  onChange={(event) => setDeepSeekModelId(event.target.value)}
                  required
                  value={deepSeekModelId}
                />
              </label>
              <label className="story-agent-panel__consent">
                <input
                  checked={dataOutboundApproved}
                  disabled={running || busy}
                  onChange={(event) => setDataOutboundApproved(event.target.checked)}
                  required
                  type="checkbox"
                />
                <span>我确认将当前项目交付摘要、正典边界、分类词汇和本次描述发送到 DeepSeek。</span>
              </label>
            </>
          )}
          {running ? (
            <button
              className="story-agent-panel__cancel"
              disabled={busy}
              onClick={() => void cancel()}
              type="button"
            >
              <Square size={12} />
              停止运行
            </button>
          ) : (
            <button
              disabled={
                busy ||
                (providerId === 'deepseek' &&
                  (!providerCatalog?.providers[0].configured || !dataOutboundApproved))
              }
              type="submit"
            >
              {busy ? (
                <LoaderCircle className="story-agent-panel__spinner" size={14} />
              ) : (
                <Bot size={14} />
              )}
              生成创作设定候选
            </button>
          )}
        </form>
      )}
      {workspace.activeRun === null ? null : (
        <p className="story-agent-panel__status">
          Run · {workspaceStatusLabel(workspace)} · {workspace.activeRun.modelId}
        </p>
      )}
      {error === null ? null : <p className="story-agent-panel__error">{error}</p>}
    </div>
  );
}

function workspaceStatusLabel(workspace: CreativeBriefAgentWorkspace): string {
  if (workspace.latestCandidate?.status === 'adopted') return '候选已采用';
  if (workspace.latestCandidate?.status === 'rejected') return '候选已拒绝';
  return statusLabel(workspace.activeRun?.status ?? 'interrupted');
}

function statusLabel(
  status: NonNullable<CreativeBriefAgentWorkspace['activeRun']>['status'],
): string {
  const labels = {
    cancelled: '已取消',
    failed: '运行失败',
    interrupted: '上次运行已中断',
    prepared: '正在准备',
    reviewable: '等待评审',
    running: '正在生成',
  } as const;
  return labels[status];
}
