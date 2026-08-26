import { CircleAlert, FilePenLine, RefreshCcw, Search, Send, Square } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';

import type {
  StoryFinalizationWorkspace,
  ScreenplayAgentWorkspace,
  StructuredScriptAnalysis,
  StructuredScriptCollection,
  StructuredScriptVersion,
} from '@narrativeos/contracts';

import {
  resolveGlobalTextModel,
  storyAgentRunFailureMessage,
  useGlobalTextModel,
} from './global-text-model';

interface ScreenplayWorkspaceProps {
  readonly cloudAllowed?: boolean;
  readonly projectId: string;
}

type LoadPhase = 'error' | 'loading' | 'ready';

const performanceLabels = {
  breath: '呼吸',
  hesitation: '迟疑',
  nonverbal_vocalization: '非语言发声',
  pause: '停顿',
  reaction: '反应',
  silence: '静默',
} as const;

export function ScreenplayWorkspace({ cloudAllowed = false, projectId }: ScreenplayWorkspaceProps) {
  const [phase, setPhase] = useState<LoadPhase>('loading');
  const [collection, setCollection] = useState<StructuredScriptCollection | null>(null);
  const [selectedSceneId, setSelectedSceneId] = useState<string | null>(null);
  const [sceneSearch, setSceneSearch] = useState('');
  const [speakerNames, setSpeakerNames] = useState<ReadonlyMap<string, string>>(new Map());
  const [analysis, setAnalysis] = useState<StructuredScriptAnalysis | null>(null);
  const [analysisPhase, setAnalysisPhase] = useState<'error' | 'idle' | 'working'>('idle');
  const [finalization, setFinalization] = useState<StoryFinalizationWorkspace | null>(null);
  const [agentWorkspace, setAgentWorkspace] = useState<ScreenplayAgentWorkspace | null>(null);
  const [agentInput, setAgentInput] = useState('');
  const [agentError, setAgentError] = useState<string | null>(null);
  const [agentBusy, setAgentBusy] = useState(false);
  const { configuration, loadError: modelLoadError } = useGlobalTextModel();

  const load = useCallback(async (): Promise<void> => {
    setPhase('loading');
    setAnalysis(null);
    setAnalysisPhase('idle');
    setSpeakerNames(new Map());
    setFinalization(null);
    setAgentWorkspace(null);

    try {
      const overview = await window.narrativeOS.narrative.getOverview(projectId);
      if (overview === null) {
        setCollection({ items: [], projectId, state: 'empty' });
        setSelectedSceneId(null);
        setPhase('ready');
        return;
      }

      const [nextFinalization, nextAgentWorkspace] = await Promise.all([
        window.narrativeOS.narrative.getStoryFinalizationWorkspace(projectId),
        window.narrativeOS.narrative.getScreenplayAgentWorkspace(projectId),
      ]);
      setFinalization(nextFinalization);
      setAgentWorkspace(nextAgentWorkspace);

      const nextCollection = await window.narrativeOS.narrative.getStructuredScript({
        narrativeRealizationId: null,
        projectId,
        structuredScriptVersionId: null,
      });
      const script = nextCollection.items[0] ?? null;
      setCollection(nextCollection);
      setSelectedSceneId(firstScene(script)?.scriptSceneId ?? null);

      if (script !== null) {
        const characterIds = [
          ...new Set(script.dialogueLines.map((line) => line.speakerCharacterId)),
        ];
        if (characterIds.length > 0) {
          const worldState = await window.narrativeOS.narrative
            .getWorldState({
              branchId: script.branchId,
              canonScopeId: script.canonScopeId,
              entityIds: characterIds,
              projectId,
              realityFrameId: script.realityFrameId,
              reviewScope: 'accepted',
              storyBaselineId: script.storyBaseline.storyBaselineId,
              worldOrdinal: 0,
            })
            .catch(() => null);
          setSpeakerNames(
            new Map(
              worldState?.entities.map((entity) => [entity.storyEntityId, entity.displayName]) ??
                [],
            ),
          );
        }
      }

      setPhase('ready');
    } catch {
      setCollection(null);
      setSelectedSceneId(null);
      setPhase('error');
    }
  }, [projectId]);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  useEffect(() => {
    const run = agentWorkspace?.activeRun;
    if (run?.status !== 'prepared' && run?.status !== 'running') return;
    const timer = window.setInterval(() => {
      void window.narrativeOS.narrative
        .getScreenplayAgentWorkspace(projectId)
        .then(setAgentWorkspace)
        .catch(() => setAgentError('无法刷新 AI 运行状态，请稍后重试。'));
    }, 800);
    return () => window.clearInterval(timer);
  }, [agentWorkspace?.activeRun, projectId]);

  const script = collection?.items[0] ?? null;
  const scenes = useMemo(
    () =>
      script === null ? [] : [...script.scenes].sort((left, right) => left.order - right.order),
    [script],
  );
  const filteredScenes = useMemo(() => {
    const query = sceneSearch.trim().toLocaleLowerCase('zh-CN');
    if (query.length === 0) return scenes;
    return scenes.filter(
      (scene) =>
        scene.heading.toLocaleLowerCase('zh-CN').includes(query) ||
        scene.summary.toLocaleLowerCase('zh-CN').includes(query),
    );
  }, [sceneSearch, scenes]);
  const selectedScene =
    scenes.find((scene) => scene.scriptSceneId === selectedSceneId) ?? scenes[0] ?? null;

  async function runDiagnostics(): Promise<void> {
    if (script === null) return;
    setAnalysisPhase('working');
    try {
      setAnalysis(
        await window.narrativeOS.narrative.analyzeStructuredScript({
          projectId,
          structuredScriptVersionId: script.structuredScriptVersionId,
        }),
      );
      setAnalysisPhase('idle');
    } catch {
      setAnalysisPhase('error');
    }
  }

  async function sendToAgent(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const instruction = agentInput.trim();
    if (instruction.length === 0 || agentBusy) return;
    const resolution = resolveGlobalTextModel(configuration, cloudAllowed);
    if (!resolution.ok) {
      setAgentError(resolution.message);
      return;
    }
    setAgentBusy(true);
    setAgentError(null);
    try {
      setAgentWorkspace(
        await window.narrativeOS.narrative.startScreenplayAgentRun({
          idempotencyKey: crypto.randomUUID(),
          instruction,
          projectId,
          provider: resolution.provider,
        }),
      );
      setAgentInput('');
    } catch (error) {
      setAgentError(storyAgentRunFailureMessage(error, configuration?.settings));
    } finally {
      setAgentBusy(false);
    }
  }

  async function stopAgent(): Promise<void> {
    const run = agentWorkspace?.activeRun;
    if (run === null || run === undefined) return;
    setAgentWorkspace(
      await window.narrativeOS.narrative.cancelScreenplayAgentRun({ projectId, runId: run.runId }),
    );
  }

  async function reviewCandidate(operation: 'adopt' | 'reject'): Promise<void> {
    const candidate = agentWorkspace?.latestCandidate;
    if (candidate === null || candidate === undefined) return;
    setAgentBusy(true);
    setAgentError(null);
    try {
      if (operation === 'adopt') {
        const result = await window.narrativeOS.narrative.adoptScreenplayAgentCandidate({
          candidateId: candidate.candidateId,
          idempotencyKey: crypto.randomUUID(),
          projectId,
        });
        setAgentWorkspace(result.workspace);
        await load();
      } else {
        setAgentWorkspace(
          await window.narrativeOS.narrative.rejectScreenplayAgentCandidate({
            candidateId: candidate.candidateId,
            idempotencyKey: crypto.randomUUID(),
            projectId,
          }),
        );
      }
    } catch (error) {
      setAgentError(storyAgentRunFailureMessage(error, configuration?.settings));
    } finally {
      setAgentBusy(false);
    }
  }

  if (phase === 'loading') {
    return (
      <section className="screenplay-workspace screenplay-workspace--state" aria-live="polite">
        <span className="project-state-panel__spinner" aria-hidden="true" />
        <strong>正在打开剧本工作台</strong>
        <p>读取当前剧本、场景结构和角色信息。</p>
      </section>
    );
  }

  return (
    <section className="screenplay-workspace" aria-labelledby="screenplay-workspace-title">
      <header className="screenplay-toolbar">
        <div className="screenplay-toolbar__title">
          <span>剧本</span>
          <strong id="screenplay-workspace-title">
            {phase === 'error' ? '读取失败' : (script?.title ?? '尚未建立')}
          </strong>
          <small>
            {phase === 'error'
              ? '可以重新加载'
              : script === null
                ? finalization?.handoffIsCurrent
                  ? `交接 v${finalization.currentHandoff?.version ?? '—'} 已锁定 · 等待生成剧本`
                  : '等待故事工作台完成剧本交接'
                : `草稿 v${script.version} · 已保存`}
          </small>
        </div>
        <div className="screenplay-toolbar__actions">
          <button
            className="secondary-button"
            disabled={script === null || analysisPhase === 'working'}
            onClick={() => void runDiagnostics()}
            type="button"
          >
            {analysisPhase === 'working' ? '诊断中' : '诊断'}
          </button>
          <button
            className="primary-button"
            disabled
            title="基础布局阶段尚未接入发布操作"
            type="button"
          >
            发布剧本
          </button>
        </div>
      </header>

      <div className="screenplay-layout">
        <aside className="screenplay-outline" aria-label="剧本结构">
          <header>
            <div>
              <strong>剧本结构</strong>
              <small>{scenes.length} 个场景</small>
            </div>
            <button disabled title="基础布局阶段尚未接入场景创建" type="button">
              ＋
            </button>
          </header>
          <label className="screenplay-search">
            <Search aria-hidden="true" size={14} />
            <span className="visually-hidden">搜索场景</span>
            <input
              onChange={(event) => setSceneSearch(event.target.value)}
              placeholder="搜索场景"
              type="search"
              value={sceneSearch}
            />
          </label>

          <div className="screenplay-scene-list">
            {filteredScenes.length === 0 ? (
              <p>
                {phase === 'error'
                  ? '暂时无法读取场景'
                  : scenes.length === 0
                    ? '尚无场景'
                    : '没有匹配的场景'}
              </p>
            ) : (
              filteredScenes.map((scene, index) => {
                const isSelected = scene.scriptSceneId === selectedScene?.scriptSceneId;
                return (
                  <button
                    aria-current={isSelected ? 'true' : undefined}
                    className={isSelected ? 'is-selected' : undefined}
                    key={scene.scriptSceneId}
                    onClick={() => setSelectedSceneId(scene.scriptSceneId)}
                    type="button"
                  >
                    <span>{String(index + 1).padStart(2, '0')}</span>
                    <span>
                      <strong>{scene.heading}</strong>
                      <small>{scene.summary}</small>
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        <main className="screenplay-canvas" aria-label="剧本编辑画布">
          {analysis?.diagnostics.map((finding) => (
            <p className="screenplay-diagnostic-banner" key={`${finding.code}:${finding.ownerId}`}>
              {finding.message}
            </p>
          ))}
          {phase === 'error' ? (
            <div className="screenplay-empty" role="alert">
              <CircleAlert aria-hidden="true" size={28} />
              <h2>剧本工作台暂时不可用</h2>
              <p>没有读取到项目剧本。工作台布局仍可浏览，重新加载不会修改项目内容。</p>
              <button className="secondary-button" onClick={() => void load()} type="button">
                <RefreshCcw aria-hidden="true" size={14} />
                重新加载
              </button>
            </div>
          ) : agentWorkspace?.latestCandidate?.status === 'pending' ? (
            <ScreenplayCandidatePreview
              actionable={agentWorkspace.reviewReadiness.state === 'actionable'}
              busy={agentBusy}
              onAdopt={() => void reviewCandidate('adopt')}
              onReject={() => void reviewCandidate('reject')}
              workspace={agentWorkspace}
            />
          ) : script === null || selectedScene === null ? (
            <div className="screenplay-empty">
              <FilePenLine aria-hidden="true" size={28} />
              <h2>还没有结构化剧本</h2>
              <p>先在故事工作台完成剧情计划并建立剧本草稿，这里将成为正式的场景编辑画布。</p>
              <span>本轮先确认工作台布局；写入编辑器将在下一阶段接入。</span>
            </div>
          ) : (
            <article className="screenplay-page" aria-labelledby="selected-scene-heading">
              <header className="screenplay-page__header">
                <small>场景 {scenes.indexOf(selectedScene) + 1}</small>
                <h2 id="selected-scene-heading">{selectedScene.heading}</h2>
                <p>{selectedScene.summary}</p>
              </header>
              <div className="screenplay-page__body">
                {selectedScene.entryText.length > 0 ? (
                  <p className="screenplay-transition">{selectedScene.entryText}</p>
                ) : null}
                {renderSceneBody(script, selectedScene.scriptSceneId, speakerNames)}
                {selectedScene.exitText.length > 0 ? (
                  <p className="screenplay-transition screenplay-transition--exit">
                    {selectedScene.exitText}
                  </p>
                ) : null}
              </div>
              <footer>
                <span>只读布局预览</span>
                <span>{selectedScene.productionNotes || '暂无制作备注'}</span>
              </footer>
            </article>
          )}
        </main>

        <aside className="screenplay-assistant" aria-label="剧本 AI 对话">
          <ScreenplayConversation
            busy={agentBusy}
            error={agentError ?? modelLoadError}
            finalization={finalization}
            input={agentInput}
            onInputChange={setAgentInput}
            onStop={() => void stopAgent()}
            onSubmit={(event) => void sendToAgent(event)}
            workspace={agentWorkspace}
          />
        </aside>
      </div>

      <footer className="screenplay-statusbar">
        <span>{scenes.length} 个场景</span>
        <span>{script?.dialogueLines.length ?? 0} 行对白</span>
        <span>{analysis?.diagnostics.length ?? 0} 个诊断</span>
        <span>
          {script === null ? '尚未建立 ScriptRelease' : `StructuredScript v${script.version}`}
        </span>
      </footer>
    </section>
  );
}

function ScreenplayConversation({
  busy,
  error,
  finalization,
  input,
  onInputChange,
  onStop,
  onSubmit,
  workspace,
}: {
  readonly busy: boolean;
  readonly error: string | null;
  readonly finalization: StoryFinalizationWorkspace | null;
  readonly input: string;
  readonly onInputChange: (value: string) => void;
  readonly onStop: () => void;
  readonly onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  readonly workspace: ScreenplayAgentWorkspace | null;
}) {
  const run = workspace?.activeRun;
  const running = run?.status === 'prepared' || run?.status === 'running';
  const handoffReady =
    finalization?.handoffIsCurrent === true && finalization.currentHandoff !== null;
  const persistedFailure =
    run?.status === 'failed' || run?.status === 'interrupted'
      ? screenplayRunFailureMessage(run.errorCode)
      : null;
  return (
    <div className="screenplay-conversation">
      <div className="screenplay-conversation__messages" aria-live="polite">
        {(workspace?.messages.length ?? 0) === 0 ? (
          <p className="screenplay-conversation__empty">
            {handoffReady
              ? '告诉我你希望第一批场景如何呈现。我会依据当前作品资料、人物关系和剧情计划先写成候选。'
              : '请先在故事工作台完成验证与剧本交接。'}
          </p>
        ) : (
          workspace?.messages.map((message) => (
            <article
              className={`screenplay-message screenplay-message--${message.role}`}
              key={message.messageId}
            >
              <span>{message.role === 'user' ? '你' : 'AI'}</span>
              <p>{message.content}</p>
            </article>
          ))
        )}
        {running ? (
          <p className="screenplay-conversation__working">AI 正在编写并检查候选…</p>
        ) : null}
        {error === null && persistedFailure === null ? null : (
          <p className="screenplay-conversation__error" role="alert">
            {error ?? persistedFailure}
          </p>
        )}
      </div>
      <form className="screenplay-composer" onSubmit={onSubmit}>
        <textarea
          aria-label="给剧本 AI 的消息"
          disabled={!handoffReady || running}
          maxLength={4_000}
          onChange={(event) => onInputChange(event.target.value)}
          placeholder={handoffReady ? '例如：先写第一场，动作克制，对白简短…' : '等待故事交接'}
          rows={3}
          value={input}
        />
        {running ? (
          <button aria-label="停止生成" onClick={onStop} type="button">
            <Square size={14} />
          </button>
        ) : (
          <button
            aria-label="发送消息"
            disabled={busy || input.trim().length === 0 || !handoffReady}
            type="submit"
          >
            <Send size={15} />
          </button>
        )}
      </form>
    </div>
  );
}

function screenplayRunFailureMessage(code: string | null): string {
  if (code === 'MODEL_OUTPUT_SCHEMA_INVALID' || code === 'MODEL_OUTPUT_GROUNDING_INVALID') {
    return 'AI 已返回内容，但没有通过本地故事与剧本规则检查。请调整要求后重试。';
  }
  if (code === 'KERNEL_RESTARTED') return '上一次生成因应用重启而中断，请重新发送。';
  return '这次没有生成可用的剧本候选，请重新发送。';
}

function ScreenplayCandidatePreview({
  actionable,
  busy,
  onAdopt,
  onReject,
  workspace,
}: {
  readonly actionable: boolean;
  readonly busy: boolean;
  readonly onAdopt: () => void;
  readonly onReject: () => void;
  readonly workspace: ScreenplayAgentWorkspace;
}) {
  const candidate = workspace.latestCandidate;
  if (candidate === null) return null;
  return (
    <article className="screenplay-candidate">
      <header>
        <div>
          <small>待你确认的剧本候选</small>
          <h2>{candidate.content.script.title}</h2>
          <p>{candidate.content.summary}</p>
        </div>
        <span>{candidate.content.script.scenes.length} 个场景</span>
      </header>
      <p className="screenplay-candidate__grounding">
        已按当前作品资料、人物关系与剧情计划完成引用检查。
      </p>
      <div className="screenplay-candidate__scenes">
        {candidate.content.script.scenes.map((scene, index) => (
          <section key={scene.scriptSceneId}>
            <small>场景 {index + 1}</small>
            <strong>{scene.heading}</strong>
            <p>{scene.summary}</p>
          </section>
        ))}
      </div>
      <p className="screenplay-candidate__rationale">{candidate.content.rationale}</p>
      {actionable ? (
        <footer>
          <button className="secondary-button" disabled={busy} onClick={onReject} type="button">
            放弃这版
          </button>
          <button className="primary-button" disabled={busy} onClick={onAdopt} type="button">
            采用为剧本草稿
          </button>
        </footer>
      ) : (
        <p className="screenplay-candidate__stale">上游故事或剧本已经变化，请在右侧重新生成。</p>
      )}
    </article>
  );
}

function renderSceneBody(
  script: StructuredScriptVersion,
  sceneId: string,
  speakerNames: ReadonlyMap<string, string>,
) {
  const beats = script.scriptBeats
    .filter((beat) => beat.scriptSceneId === sceneId)
    .sort((left, right) => left.order - right.order);

  if (beats.length === 0) {
    return <p className="screenplay-page__empty">这个场景还没有剧本元素。</p>;
  }

  return beats.map((beat) => {
    const elements = [
      ...script.actionBlocks
        .filter((action) => action.scriptBeatId === beat.scriptBeatId)
        .map((action) => ({
          id: action.scriptActionBlockId,
          kind: 'action' as const,
          value: action,
        })),
      ...script.dialogueLines
        .filter((line) => line.scriptBeatId === beat.scriptBeatId)
        .map((line) => ({ id: line.dialogueLineId, kind: 'dialogue' as const, value: line })),
      ...script.performanceBeats
        .filter((performance) => performance.scriptBeatId === beat.scriptBeatId)
        .map((performance) => ({
          id: performance.scriptPerformanceBeatId,
          kind: 'performance' as const,
          value: performance,
        })),
    ].sort((left, right) => left.value.order - right.value.order);

    return (
      <section className="screenplay-beat" key={beat.scriptBeatId}>
        <p className="screenplay-beat__summary">{beat.realizationSummary}</p>
        {elements.map((element) => {
          if (element.kind === 'action') {
            return (
              <p className="screenplay-action" key={element.id}>
                {element.value.text}
              </p>
            );
          }

          if (element.kind === 'performance') {
            return (
              <p className="screenplay-performance" key={element.id}>
                （{performanceLabels[element.value.kind]} · {element.value.note}）
              </p>
            );
          }

          const presentationLabel =
            element.value.speechPresentationIntent === 'voice_over'
              ? '旁白'
              : element.value.speechPresentationIntent === 'off_screen'
                ? '画外'
                : null;
          return (
            <div className="screenplay-dialogue" key={element.id}>
              <strong>
                {speakerNames.get(element.value.speakerCharacterId) ?? '角色'}
                {presentationLabel === null ? null : <small>（{presentationLabel}）</small>}
              </strong>
              {element.value.emotionalIntent.length > 0 ? (
                <span>（{element.value.emotionalIntent}）</span>
              ) : null}
              <p>{element.value.text}</p>
            </div>
          );
        })}
      </section>
    );
  });
}

function firstScene(script: StructuredScriptVersion | null) {
  if (script === null) return null;
  return [...script.scenes].sort((left, right) => left.order - right.order)[0] ?? null;
}
