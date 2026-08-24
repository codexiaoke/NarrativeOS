import { Bot, Check, LoaderCircle, Square, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';

import {
  DEEPSEEK_API_BASE_URL,
  DEEPSEEK_CREDENTIAL_REF,
  type AiProviderCatalog,
  type ExecutableStoryStageAgentStageId,
  type StoryStageAgentWorkspace,
} from '@narrativeos/contracts';

interface StoryStageAgentPanelProps {
  readonly onAdopted: () => Promise<void>;
  readonly projectId: string;
  readonly stageId: ExecutableStoryStageAgentStageId;
}

const stageCopy = {
  storyline: {
    instruction: '基于已确认的人物与世界，创建一组有明确因果、参与者和时序的故事事件。',
    label: 'Storyline Agent',
    submit: '生成故事线候选',
  },
  world_building: {
    instruction: '基于故事核心创建主要角色、地点和必要关系，只使用当前本体允许的类型与谓词。',
    label: 'World Architect',
    submit: '生成人物与世界候选',
  },
} as const;

export function StoryStageAgentPanel({ onAdopted, projectId, stageId }: StoryStageAgentPanelProps) {
  const [workspace, setWorkspace] = useState<StoryStageAgentWorkspace>({
    activeRun: null,
    latestCandidate: null,
    stageId,
  });
  const [endpoint, setEndpoint] = useState('http://127.0.0.1:11434/v1');
  const [localModelId, setLocalModelId] = useState('qwen2.5:14b');
  const [deepSeekModelId, setDeepSeekModelId] = useState('deepseek-v4-flash');
  const [providerId, setProviderId] = useState<'deepseek' | 'loopback_openai'>('loopback_openai');
  const [providerCatalog, setProviderCatalog] = useState<AiProviderCatalog | null>(null);
  const [dataOutboundApproved, setDataOutboundApproved] = useState(false);
  const [instruction, setInstruction] = useState<string>(stageCopy[stageId].instruction);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestSequence = useRef(0);

  const refresh = useCallback(async () => {
    const sequence = ++requestSequence.current;
    const next = await window.narrativeOS.narrative.getStoryStageAgentWorkspace(projectId, stageId);
    if (sequence === requestSequence.current) setWorkspace(next);
    return next;
  }, [projectId, stageId]);

  useEffect(() => {
    void refresh().catch(() => setError('无法读取当前阶段 Agent 状态。'));
  }, [refresh]);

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
      void refresh().catch(() => setError('阶段 Agent 状态刷新失败。'));
    }, 1_000);
    return () => window.clearInterval(timer);
  }, [refresh, workspace.activeRun?.status]);

  async function start(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (
      providerId === 'deepseek' &&
      (!providerCatalog?.providers[0].configured || !dataOutboundApproved)
    ) {
      setError('请先配置 DeepSeek，并确认本次数据出站。');
      return;
    }
    ++requestSequence.current;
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
      setWorkspace(
        await window.narrativeOS.narrative.startStoryStageAgentRun({
          idempotencyKey: crypto.randomUUID(),
          instruction,
          projectId,
          provider,
          stageId,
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
      setWorkspace(
        await window.narrativeOS.narrative.cancelStoryStageAgentRun({
          projectId,
          runId,
          stageId,
        }),
      );
    } catch {
      setError('取消运行失败，状态可能已经变化。');
    } finally {
      setBusy(false);
    }
  }

  async function review(action: 'adopt' | 'reject'): Promise<void> {
    const candidate = workspace.latestCandidate;
    if (candidate === null) return;
    setBusy(true);
    setError(null);
    try {
      if (action === 'adopt') {
        const result = await window.narrativeOS.narrative.adoptStoryStageAgentCandidate({
          candidateId: candidate.candidateId,
          idempotencyKey: crypto.randomUUID(),
          projectId,
          stageId,
        });
        setWorkspace(result.workspace);
        await onAdopted();
      } else {
        setWorkspace(
          await window.narrativeOS.narrative.rejectStoryStageAgentCandidate({
            candidateId: candidate.candidateId,
            idempotencyKey: crypto.randomUUID(),
            projectId,
            stageId,
          }),
        );
      }
    } catch {
      setError(action === 'adopt' ? '采用失败：故事基线可能已经变化。' : '拒绝候选失败。');
    } finally {
      setBusy(false);
    }
  }

  const running = ['prepared', 'running'].includes(workspace.activeRun?.status ?? '');
  const candidate = workspace.latestCandidate;
  const copy = stageCopy[stageId];
  return (
    <div className="story-agent-panel story-stage-agent-panel">
      <header>
        <span className="story-assistant-state__icon">
          <Bot aria-hidden="true" size={18} />
        </span>
        <div>
          <strong>{copy.label}</strong>
          <small>读取锁定基线和本体，只提交可审阅候选</small>
        </div>
      </header>

      {candidate?.status === 'pending' ? (
        <section className="story-agent-candidate">
          <small>待评审候选</small>
          <h3>{candidate.content.summary}</h3>
          <p>{candidate.content.rationale}</p>
          <StageCandidateItems workspace={workspace} />
          <div className="story-agent-panel__actions">
            <button disabled={busy} onClick={() => void review('adopt')} type="button">
              <Check size={14} />
              采用正式数据
            </button>
            <button disabled={busy} onClick={() => void review('reject')} type="button">
              <X size={14} />
              拒绝
            </button>
          </div>
          <small>采用后仍需你单独确认完成当前阶段。</small>
        </section>
      ) : (
        <form onSubmit={(event) => void start(event)}>
          <label>
            <span>当前步骤希望 Agent 完成什么</span>
            <textarea
              disabled={running || busy}
              onChange={(event) => setInstruction(event.target.value)}
              required
              rows={5}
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
                <span>
                  我确认将当前阶段必要的故事基线、本体和正式上下文发送到 DeepSeek
                  云端。本次确认不会自动沿用。
                </span>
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
              {copy.submit}
            </button>
          )}
        </form>
      )}
      {workspace.activeRun === null ? null : (
        <p className="story-agent-panel__status">
          Run · {statusLabel(workspace.activeRun.status)} · {workspace.activeRun.modelId}
        </p>
      )}
      {error === null ? null : <p className="story-agent-panel__error">{error}</p>}
    </div>
  );
}

function StageCandidateItems({ workspace }: { readonly workspace: StoryStageAgentWorkspace }) {
  const content = workspace.latestCandidate?.content;
  if (content === undefined) return null;
  const items =
    content.stageId === 'world_building'
      ? content.entities.map((entity) => ({
          label: entity.displayName,
          meta: entity.entityTypeId.replace('nos.core.', ''),
        }))
      : content.events.map((event) => ({ label: event.title, meta: event.eventType }));
  return (
    <ul className="story-stage-agent-candidate-list">
      {items.map((item) => (
        <li key={`${item.meta}:${item.label}`}>
          <strong>{item.label}</strong>
          <small>{item.meta}</small>
        </li>
      ))}
    </ul>
  );
}

function statusLabel(status: NonNullable<StoryStageAgentWorkspace['activeRun']>['status']): string {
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
