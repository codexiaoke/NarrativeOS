import {
  ArrowLeft,
  CircleAlert,
  FilePenLine,
  RefreshCcw,
  Search,
  Send,
  Square,
  Stethoscope,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';

import type {
  StoryFinalizationWorkspace,
  ScreenplayAgentWorkspace,
  NarrativeOntologySnapshot,
  StoryEntityVersion,
  StructuredScriptDraft,
  StructuredScriptAnalysis,
  StructuredScriptCollection,
  StructuredScriptVersion,
  WorldStateSnapshot,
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

const interactionLabels = {
  chorus: '合说',
  interruption: '打断',
  neutral_overlap: '重叠',
} as const;

export function ScreenplayWorkspace({ cloudAllowed = false, projectId }: ScreenplayWorkspaceProps) {
  const [phase, setPhase] = useState<LoadPhase>('loading');
  const [collection, setCollection] = useState<StructuredScriptCollection | null>(null);
  const [selectedSceneId, setSelectedSceneId] = useState<string | null>(null);
  const [sceneSearch, setSceneSearch] = useState('');
  const [worldState, setWorldState] = useState<WorldStateSnapshot | null>(null);
  const [ontology, setOntology] = useState<NarrativeOntologySnapshot | null>(null);
  const [inspectedCharacterId, setInspectedCharacterId] = useState<string | null>(null);
  const [selectedDialogueLineId, setSelectedDialogueLineId] = useState<string | null>(null);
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
    setWorldState(null);
    setOntology(null);
    setInspectedCharacterId(null);
    setSelectedDialogueLineId(null);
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
        const [nextWorldState, nextOntology] = await Promise.all([
          window.narrativeOS.narrative
            .getWorldState({
              branchId: script.branchId,
              canonScopeId: script.canonScopeId,
              entityIds: [],
              projectId,
              realityFrameId: script.realityFrameId,
              reviewScope: 'accepted',
              storyBaselineId: script.storyBaseline.storyBaselineId,
              worldOrdinal: 0,
            })
            .catch(() => null),
          window.narrativeOS.narrative.getOntology(projectId).catch(() => null),
        ]);
        setWorldState(nextWorldState);
        setOntology(nextOntology);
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
  const speakerNames = useMemo(
    () =>
      new Map(
        worldState?.entities.map((entity) => [entity.storyEntityId, entity.displayName]) ?? [],
      ),
    [worldState],
  );
  const inspectedCharacter =
    worldState?.entities.find((entity) => entity.storyEntityId === inspectedCharacterId) ?? null;
  const selectedDialogueLine =
    script?.dialogueLines.find((line) => line.dialogueLineId === selectedDialogueLineId) ?? null;
  const agentContext = buildAgentContext(
    selectedScene,
    inspectedCharacter,
    selectedDialogueLine,
    speakerNames,
  );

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
    const userInstruction = agentInput.trim();
    if (userInstruction.length === 0 || agentBusy) return;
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
          instruction: compileScopedInstruction(userInstruction, agentContext),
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
            <Stethoscope aria-hidden="true" size={14} />
            {analysisPhase === 'working'
              ? '检查中'
              : analysis === null
                ? '检查剧本'
                : `${analysis.diagnostics.length} 个问题`}
          </button>
        </div>
      </header>

      <div className="screenplay-layout">
        <aside className="screenplay-outline" aria-label="剧本结构">
          {inspectedCharacter === null ? (
            <>
              <header>
                <div>
                  <strong>场景</strong>
                  <small>{scenes.length} 场</small>
                </div>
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
                  filteredScenes.map((scene) => {
                    const sceneIndex = scenes.indexOf(scene);
                    const isSelected = scene.scriptSceneId === selectedScene?.scriptSceneId;
                    return (
                      <button
                        aria-current={isSelected ? 'true' : undefined}
                        className={isSelected ? 'is-selected' : undefined}
                        key={scene.scriptSceneId}
                        onClick={() => {
                          setSelectedSceneId(scene.scriptSceneId);
                          setSelectedDialogueLineId(null);
                        }}
                        type="button"
                      >
                        <span>{String(sceneIndex + 1).padStart(2, '0')}</span>
                        <strong>{scene.heading}</strong>
                      </button>
                    );
                  })
                )}
              </div>
            </>
          ) : (
            <CharacterInspector
              character={inspectedCharacter}
              ontology={ontology}
              onBack={() => setInspectedCharacterId(null)}
              scene={selectedScene}
              script={script}
              worldState={worldState}
            />
          )}
        </aside>

        <main className="screenplay-canvas" aria-label="剧本编辑画布">
          {analysis !== null && analysis.diagnostics.length > 0 ? (
            <details className="screenplay-diagnostics">
              <summary>{analysis.diagnostics.length} 个剧本问题</summary>
              {analysis.diagnostics.map((finding) => (
                <p key={`${finding.code}:${finding.ownerId}`}>{finding.message}</p>
              ))}
            </details>
          ) : null}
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
              onInspectCharacter={setInspectedCharacterId}
              onReject={() => void reviewCandidate('reject')}
              speakerNames={speakerNames}
              worldState={worldState}
              workspace={agentWorkspace}
            />
          ) : script === null || selectedScene === null ? (
            <div className="screenplay-empty">
              <FilePenLine aria-hidden="true" size={28} />
              <h2>还没有结构化剧本</h2>
              <p>在右侧告诉 AI 从哪一场开始，生成的剧本候选会先交给你确认。</p>
            </div>
          ) : (
            <article className="screenplay-page" aria-labelledby="selected-scene-heading">
              <header className="screenplay-page__header">
                <small>场景 {scenes.indexOf(selectedScene) + 1}</small>
                <h2 id="selected-scene-heading">{selectedScene.heading}</h2>
              </header>
              <div className="screenplay-page__body">
                {selectedScene.entryText.length > 0 ? (
                  <p className="screenplay-transition">{selectedScene.entryText}</p>
                ) : null}
                {renderSceneBody({
                  inspectedCharacterId,
                  onInspectCharacter: setInspectedCharacterId,
                  onSelectDialogue: setSelectedDialogueLineId,
                  script,
                  selectedDialogueLineId,
                  sceneId: selectedScene.scriptSceneId,
                  speakerNames,
                  worldState,
                })}
                {selectedScene.exitText.length > 0 ? (
                  <p className="screenplay-transition screenplay-transition--exit">
                    {selectedScene.exitText}
                  </p>
                ) : null}
              </div>
            </article>
          )}
        </main>

        <aside className="screenplay-assistant" aria-label="剧本 AI 对话">
          <ScreenplayConversation
            busy={agentBusy}
            error={agentError ?? modelLoadError}
            finalization={finalization}
            input={agentInput}
            context={agentContext}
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
  context,
  error,
  finalization,
  input,
  onInputChange,
  onStop,
  onSubmit,
  workspace,
}: {
  readonly busy: boolean;
  readonly context: AgentContext;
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
        {context.labels.length > 0 ? (
          <div className="screenplay-composer__context" aria-label="AI 当前上下文">
            {context.labels.map((label) => (
              <span key={label}>{label}</span>
            ))}
          </div>
        ) : null}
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
  onInspectCharacter,
  onReject,
  speakerNames,
  worldState,
  workspace,
}: {
  readonly actionable: boolean;
  readonly busy: boolean;
  readonly onAdopt: () => void;
  readonly onInspectCharacter: (characterId: string) => void;
  readonly onReject: () => void;
  readonly speakerNames: ReadonlyMap<string, string>;
  readonly worldState: WorldStateSnapshot | null;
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
      <div className="screenplay-candidate__scenes">
        {[...candidate.content.script.scenes]
          .sort((left, right) => left.order - right.order)
          .map((scene, index) => (
            <section key={scene.scriptSceneId}>
              <header>
                <small>场景 {index + 1}</small>
                <strong>{scene.heading}</strong>
              </header>
              {renderSceneBody({
                inspectedCharacterId: null,
                onInspectCharacter,
                onSelectDialogue: () => undefined,
                sceneId: scene.scriptSceneId,
                script: candidate.content.script,
                selectedDialogueLineId: null,
                speakerNames,
                worldState,
              })}
            </section>
          ))}
      </div>
      <details className="screenplay-candidate__rationale">
        <summary>查看本轮取舍</summary>
        <p>{candidate.content.rationale}</p>
      </details>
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

interface SceneBodyOptions {
  readonly inspectedCharacterId: string | null;
  readonly onInspectCharacter: (characterId: string) => void;
  readonly onSelectDialogue: (dialogueLineId: string) => void;
  readonly sceneId: string;
  readonly script: StructuredScriptDraft | StructuredScriptVersion;
  readonly selectedDialogueLineId: string | null;
  readonly speakerNames: ReadonlyMap<string, string>;
  readonly worldState: WorldStateSnapshot | null;
}

interface AgentContext {
  readonly description: string;
  readonly labels: readonly string[];
}

function renderSceneBody({
  inspectedCharacterId,
  onInspectCharacter,
  onSelectDialogue,
  sceneId,
  script,
  selectedDialogueLineId,
  speakerNames,
  worldState,
}: SceneBodyOptions) {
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
                <span>{performanceLabels[element.value.kind]}</span>
                {element.value.note}
              </p>
            );
          }

          const speaker = worldState?.entities.find(
            (entity) => entity.storyEntityId === element.value.speakerCharacterId,
          );
          const interactionLabelsForLine: string[] = script.dialogueInteractions
            .filter((interaction) => interaction.entrantDialogueLineId === element.id)
            .map((interaction) =>
              interaction.timingRelation === 'same_start'
                ? interaction.interactionIntent === 'chorus'
                  ? '同声'
                  : '同时开始'
                : interactionLabels[interaction.interactionIntent],
            );
          if (element.value.continuationOfDialogueLineId !== null) {
            interactionLabelsForLine.unshift('续');
          }
          const presentationLabel =
            element.value.speechPresentationIntent === 'voice_over'
              ? '旁白'
              : element.value.speechPresentationIntent === 'off_screen'
                ? '画外'
                : null;
          return (
            <div
              className={`screenplay-dialogue${selectedDialogueLineId === element.id ? ' is-selected' : ''}`}
              key={element.id}
            >
              <button
                className={`screenplay-dialogue__speaker screenplay-character-tone--${characterTone(element.value.speakerCharacterId)}${inspectedCharacterId === element.value.speakerCharacterId ? ' is-active' : ''}`}
                onClick={() => {
                  onSelectDialogue(element.id);
                  onInspectCharacter(element.value.speakerCharacterId);
                }}
                title={speaker?.description || '查看人物档案'}
                type="button"
              >
                <span aria-hidden="true" />
                {speakerNames.get(element.value.speakerCharacterId) ?? '角色'}
              </button>
              <button
                aria-label={`选择台词：${element.value.text}`}
                className="screenplay-dialogue__content"
                onClick={() => onSelectDialogue(element.id)}
                type="button"
              >
                <span className="screenplay-dialogue__meta">
                  {[presentationLabel, ...interactionLabelsForLine]
                    .filter((label): label is string => label !== null)
                    .map((label) => (
                      <small key={label}>{label}</small>
                    ))}
                  {element.value.emotionalIntent.length > 0 ? (
                    <em>{element.value.emotionalIntent}</em>
                  ) : null}
                </span>
                <span className="screenplay-dialogue__text">{element.value.text}</span>
              </button>
            </div>
          );
        })}
      </section>
    );
  });
}

function CharacterInspector({
  character,
  ontology,
  onBack,
  scene,
  script,
  worldState,
}: {
  readonly character: StoryEntityVersion;
  readonly ontology: NarrativeOntologySnapshot | null;
  readonly onBack: () => void;
  readonly scene: StructuredScriptVersion['scenes'][number] | null;
  readonly script: StructuredScriptVersion | null;
  readonly worldState: WorldStateSnapshot | null;
}) {
  const sceneBeatIds = new Set(
    script?.scriptBeats
      .filter((beat) => beat.scriptSceneId === scene?.scriptSceneId)
      .map((beat) => beat.scriptBeatId) ?? [],
  );
  const currentLines =
    script?.dialogueLines.filter(
      (line) =>
        line.speakerCharacterId === character.storyEntityId && sceneBeatIds.has(line.scriptBeatId),
    ) ?? [];
  const appearances =
    script?.scenes
      .map((appearanceScene) => {
        const beatIds = new Set(
          script.scriptBeats
            .filter((beat) => beat.scriptSceneId === appearanceScene.scriptSceneId)
            .map((beat) => beat.scriptBeatId),
        );
        const lineCount = script.dialogueLines.filter(
          (line) =>
            line.speakerCharacterId === character.storyEntityId && beatIds.has(line.scriptBeatId),
        ).length;
        return { lineCount, scene: appearanceScene };
      })
      .filter((appearance) => appearance.lineCount > 0) ?? [];
  const relations = characterRelations(character.storyEntityId, worldState, ontology);
  const profile =
    character.narrativeProfile?.profileKind === 'character' ? character.narrativeProfile : null;

  return (
    <div className="screenplay-character-inspector">
      <header>
        <button aria-label="返回场景" onClick={onBack} type="button">
          <ArrowLeft aria-hidden="true" size={14} />
        </button>
        <div>
          <strong>{character.displayName}</strong>
          <small>人物档案</small>
        </div>
      </header>
      <div className="screenplay-character-inspector__body">
        <p>{character.description}</p>
        {profile === null ? null : (
          <dl>
            <CharacterFact label="故事作用" value={profile.storyFunction} />
            <CharacterFact label="外在目标" value={profile.externalGoal} />
            <CharacterFact label="内在需要" value={profile.internalNeed} />
            <CharacterFact label="核心矛盾" value={profile.centralConflict} />
            <CharacterFact label="人物弧" value={profile.arcDirection} />
            <CharacterFact label="说话方式" value={profile.speechStyle} />
          </dl>
        )}
        <section>
          <strong>当前场景</strong>
          <p>{currentLines.length > 0 ? `${currentLines.length} 行对白` : '没有对白'}</p>
        </section>
        {relations.length > 0 ? (
          <section>
            <strong>人物关系</strong>
            <ul>
              {relations.map((relation) => (
                <li key={relation.key}>
                  <span>{relation.label}</span>
                  {relation.name}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {appearances.length > 0 ? (
          <section>
            <strong>剧本出场</strong>
            <ul>
              {appearances.map((appearance) => (
                <li key={appearance.scene.scriptSceneId}>
                  <span>{appearance.lineCount} 行</span>
                  {appearance.scene.heading}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </div>
  );
}

function CharacterFact({ label, value }: { readonly label: string; readonly value: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function characterRelations(
  characterId: string,
  worldState: WorldStateSnapshot | null,
  ontology: NarrativeOntologySnapshot | null,
) {
  if (worldState === null || ontology?.state !== 'ready') return [];
  const names = new Map(
    worldState.entities.map((entity) => [entity.storyEntityId, entity.displayName]),
  );
  const relationLabels = new Map(
    ontology.release.relations.map((relation) => [relation.relationId, relation.label]),
  );
  return worldState.assertions.flatMap((assertion) => {
    if (assertion.predicateKind !== 'relation') return [];
    const subjectId = assertion.subject.kind === 'entity' ? assertion.subject.storyEntityId : null;
    const objectId = assertion.object.kind === 'entity' ? assertion.object.storyEntityId : null;
    if (subjectId !== characterId && objectId !== characterId) return [];
    const otherId = subjectId === characterId ? objectId : subjectId;
    const label = relationLabels.get(assertion.predicateDefinitionId);
    const name = otherId === null ? null : names.get(otherId);
    if (label === undefined || name === undefined) return [];
    return [{ key: assertion.assertionId, label, name }];
  });
}

function buildAgentContext(
  scene: StructuredScriptVersion['scenes'][number] | null,
  character: StoryEntityVersion | null,
  line: StructuredScriptVersion['dialogueLines'][number] | null,
  speakerNames: ReadonlyMap<string, string>,
): AgentContext {
  const labels: string[] = [];
  const details: string[] = [];
  if (scene !== null) {
    labels.push(scene.heading);
    details.push(`场景「${scene.heading}」`);
  }
  if (character !== null) {
    labels.push(character.displayName);
    details.push(`人物「${character.displayName}」`);
  }
  if (line !== null) {
    const speakerName = speakerNames.get(line.speakerCharacterId) ?? '角色';
    const compactText = line.text.length > 28 ? `${line.text.slice(0, 28)}…` : line.text;
    const scopedText = line.text.length > 320 ? `${line.text.slice(0, 320)}…` : line.text;
    labels.push(`台词 · ${compactText}`);
    details.push(`${speakerName}的台词「${scopedText}」`);
  }
  return { description: details.join('、'), labels };
}

function compileScopedInstruction(instruction: string, context: AgentContext): string {
  if (context.description.length === 0) return instruction;
  const scopedInstruction = `我当前正在查看${context.description}。我的要求是：${instruction}`;
  return scopedInstruction.length <= 4_000 ? scopedInstruction : instruction;
}

function characterTone(characterId: string): number {
  let hash = 0;
  for (const character of characterId) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return hash % 6;
}

function firstScene(script: StructuredScriptVersion | null) {
  if (script === null) return null;
  return [...script.scenes].sort((left, right) => left.order - right.order)[0] ?? null;
}
