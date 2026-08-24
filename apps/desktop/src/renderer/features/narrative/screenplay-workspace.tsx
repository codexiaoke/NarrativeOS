import {
  Bot,
  CircleAlert,
  FileClock,
  FilePenLine,
  RefreshCcw,
  Search,
  Sparkles,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';

import type {
  StoryFinalizationWorkspace,
  StructuredScriptAnalysis,
  StructuredScriptCollection,
  StructuredScriptVersion,
} from '@narrativeos/contracts';

interface ScreenplayWorkspaceProps {
  readonly projectId: string;
}

type AssistantTab = 'ai' | 'context' | 'diagnostics' | 'versions';
type LoadPhase = 'error' | 'loading' | 'ready';

const assistantTabs: readonly { readonly id: AssistantTab; readonly label: string }[] = [
  { id: 'ai', label: 'AI 助手' },
  { id: 'diagnostics', label: '诊断' },
  { id: 'context', label: '场景资料' },
  { id: 'versions', label: '版本' },
];

const performanceLabels = {
  breath: '呼吸',
  hesitation: '迟疑',
  nonverbal_vocalization: '非语言发声',
  pause: '停顿',
  reaction: '反应',
  silence: '静默',
} as const;

export function ScreenplayWorkspace({ projectId }: ScreenplayWorkspaceProps) {
  const [phase, setPhase] = useState<LoadPhase>('loading');
  const [collection, setCollection] = useState<StructuredScriptCollection | null>(null);
  const [selectedSceneId, setSelectedSceneId] = useState<string | null>(null);
  const [sceneSearch, setSceneSearch] = useState('');
  const [speakerNames, setSpeakerNames] = useState<ReadonlyMap<string, string>>(new Map());
  const [assistantTab, setAssistantTab] = useState<AssistantTab>('ai');
  const [analysis, setAnalysis] = useState<StructuredScriptAnalysis | null>(null);
  const [analysisPhase, setAnalysisPhase] = useState<'error' | 'idle' | 'working'>('idle');
  const [finalization, setFinalization] = useState<StoryFinalizationWorkspace | null>(null);

  const load = useCallback(async (): Promise<void> => {
    setPhase('loading');
    setAnalysis(null);
    setAnalysisPhase('idle');
    setSpeakerNames(new Map());
    setFinalization(null);

    try {
      const overview = await window.narrativeOS.narrative.getOverview(projectId);
      if (overview === null) {
        setCollection({ items: [], projectId, state: 'empty' });
        setSelectedSceneId(null);
        setPhase('ready');
        return;
      }

      const nextFinalization =
        await window.narrativeOS.narrative.getStoryFinalizationWorkspace(projectId);
      setFinalization(nextFinalization);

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
    setAssistantTab('diagnostics');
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
            className="secondary-button"
            disabled={script === null}
            onClick={() => setAssistantTab('versions')}
            type="button"
          >
            历史版本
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

        <aside className="screenplay-assistant" aria-label="剧本创作辅助">
          <div className="screenplay-assistant__tabs" role="tablist" aria-label="创作辅助面板">
            {assistantTabs.map((tab) => (
              <button
                aria-selected={assistantTab === tab.id}
                key={tab.id}
                onClick={() => setAssistantTab(tab.id)}
                role="tab"
                type="button"
              >
                {tab.label}
              </button>
            ))}
          </div>
          <div className="screenplay-assistant__content">
            {assistantTab === 'ai' ? <AiAssistantState finalization={finalization} /> : null}
            {assistantTab === 'diagnostics' ? (
              <DiagnosticsState
                analysis={analysis}
                analysisPhase={analysisPhase}
                canAnalyze={script !== null}
                onAnalyze={() => void runDiagnostics()}
              />
            ) : null}
            {assistantTab === 'context' ? (
              <SceneContext scene={selectedScene} script={script} />
            ) : null}
            {assistantTab === 'versions' ? <VersionState collection={collection} /> : null}
          </div>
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

function AiAssistantState({
  finalization,
}: {
  readonly finalization: StoryFinalizationWorkspace | null;
}) {
  if (finalization?.handoffIsCurrent !== true || finalization.currentHandoff === null) {
    return (
      <div className="screenplay-assistant-state">
        <span className="screenplay-assistant-state__icon">
          <Bot aria-hidden="true" size={20} />
        </span>
        <strong>等待明确的 Script Handoff</strong>
        <p>请先在故事工作台完成验证锁定和剧本交接；剧本 Agent 不会自行读取未锁定的“当前故事”。</p>
      </div>
    );
  }
  return (
    <div className="screenplay-assistant-state">
      <span className="screenplay-assistant-state__icon">
        <Bot aria-hidden="true" size={20} />
      </span>
      <strong>Script Handoff v{finalization.currentHandoff.version} 已锁定</strong>
      <p>
        剧本 Agent 将只读取该交接绑定的 StoryBaseline、PlotPlan 和验证报告；当前尚未接入生成执行。
      </p>
      <div className="screenplay-ai-actions" aria-label="规划中的 AI 能力">
        {['续写当前场景', '优化选中对白', '检查人物认知', '压缩场景时长'].map((label) => (
          <button disabled key={label} type="button">
            <Sparkles aria-hidden="true" size={13} />
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

function DiagnosticsState({
  analysis,
  analysisPhase,
  canAnalyze,
  onAnalyze,
}: {
  readonly analysis: StructuredScriptAnalysis | null;
  readonly analysisPhase: 'error' | 'idle' | 'working';
  readonly canAnalyze: boolean;
  readonly onAnalyze: () => void;
}) {
  if (analysisPhase === 'error') {
    return (
      <div className="screenplay-assistant-state" role="alert">
        <CircleAlert aria-hidden="true" size={20} />
        <strong>诊断暂时不可用</strong>
        <p>没有修改剧本内容，可以稍后重新运行。</p>
        <button className="secondary-button" onClick={onAnalyze} type="button">
          重新诊断
        </button>
      </div>
    );
  }

  if (analysis === null) {
    return (
      <div className="screenplay-assistant-state">
        <CircleAlert aria-hidden="true" size={20} />
        <strong>检查剧情契约与连续性</strong>
        <p>诊断使用本地确定性规则，不会调用 AI，也不会修改当前剧本。</p>
        <button
          className="secondary-button"
          disabled={!canAnalyze || analysisPhase === 'working'}
          onClick={onAnalyze}
          type="button"
        >
          {analysisPhase === 'working' ? '诊断中' : '运行诊断'}
        </button>
      </div>
    );
  }

  if (analysis.diagnostics.length === 0) {
    return (
      <div className="screenplay-assistant-state">
        <FilePenLine aria-hidden="true" size={20} />
        <strong>当前规则检查通过</strong>
        <p>锁定的 Scene、Beat 和披露契约均已在当前草稿中实现。</p>
      </div>
    );
  }

  return (
    <div className="screenplay-findings">
      {analysis.diagnostics.map((finding) => (
        <article key={`${finding.code}:${finding.ownerId}`}>
          <small>{finding.severity === 'warning' ? '需要复核' : '提示'}</small>
          <strong>{finding.message}</strong>
          <span>{finding.code}</span>
        </article>
      ))}
    </div>
  );
}

function SceneContext({
  scene,
  script,
}: {
  readonly scene: StructuredScriptVersion['scenes'][number] | null;
  readonly script: StructuredScriptVersion | null;
}) {
  if (scene === null || script === null) {
    return (
      <div className="screenplay-assistant-state">
        <FilePenLine aria-hidden="true" size={20} />
        <strong>尚未选择场景</strong>
        <p>选择场景后，这里会显示场景目标、人物、元素统计和制作备注。</p>
      </div>
    );
  }

  const beatIds = new Set(
    script.scriptBeats
      .filter((beat) => beat.scriptSceneId === scene.scriptSceneId)
      .map((beat) => beat.scriptBeatId),
  );
  const dialogue = script.dialogueLines.filter((line) => beatIds.has(line.scriptBeatId));
  const characters = new Set(dialogue.map((line) => line.speakerCharacterId));

  return (
    <dl className="screenplay-context-list">
      <div>
        <dt>场景目标</dt>
        <dd>{scene.summary}</dd>
      </div>
      <div>
        <dt>戏剧节拍</dt>
        <dd>{beatIds.size} 个</dd>
      </div>
      <div>
        <dt>出场角色</dt>
        <dd>{characters.size} 人</dd>
      </div>
      <div>
        <dt>对白</dt>
        <dd>{dialogue.length} 行</dd>
      </div>
      <div>
        <dt>制作备注</dt>
        <dd>{scene.productionNotes || '暂无'}</dd>
      </div>
    </dl>
  );
}

function VersionState({ collection }: { readonly collection: StructuredScriptCollection | null }) {
  const versions = collection?.items ?? [];
  if (versions.length === 0) {
    return (
      <div className="screenplay-assistant-state">
        <FileClock aria-hidden="true" size={20} />
        <strong>尚无剧本版本</strong>
        <p>完成首个结构化剧本草稿后，版本记录会显示在这里。</p>
      </div>
    );
  }

  return (
    <div className="screenplay-version-list">
      {versions.map((version, index) => (
        <article key={version.structuredScriptVersionId}>
          <FileClock aria-hidden="true" size={16} />
          <span>
            <strong>草稿 v{version.version}</strong>
            <small>{index === 0 ? '当前版本' : '历史版本'}</small>
          </span>
        </article>
      ))}
    </div>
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
