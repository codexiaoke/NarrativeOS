import { FilePenLine, Search } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';

import type {
  PlotPlanVersion,
  StoryEntityVersion,
  StoryGraphBaseline,
  StructuredScriptAnalysis,
  StructuredScriptDraft,
  StructuredScriptVersion,
} from '@narrativeos/contracts';

interface StructuredScriptPanelProps {
  readonly baseline: StoryGraphBaseline;
  readonly entities: readonly StoryEntityVersion[];
  readonly projectId: string;
}

interface ScriptIds {
  readonly action: string;
  readonly beat: string;
  readonly dialogue: string;
  readonly dialogueReply: string;
  readonly interaction: string;
  readonly performanceBeat: string;
  readonly scene: string;
}

function createScriptIds(): ScriptIds {
  return {
    action: crypto.randomUUID(),
    beat: crypto.randomUUID(),
    dialogue: crypto.randomUUID(),
    dialogueReply: crypto.randomUUID(),
    interaction: crypto.randomUUID(),
    performanceBeat: crypto.randomUUID(),
    scene: crypto.randomUUID(),
  };
}

export function StructuredScriptPanel({
  baseline,
  entities,
  projectId,
}: StructuredScriptPanelProps) {
  const [plotPlan, setPlotPlan] = useState<PlotPlanVersion | null>(null);
  const [current, setCurrent] = useState<StructuredScriptVersion | null>(null);
  const [analysis, setAnalysis] = useState<StructuredScriptAnalysis | null>(null);
  const [status, setStatus] = useState<'error' | 'idle' | 'working'>('idle');
  const [title, setTitle] = useState('未命名剧本');
  const [heading, setHeading] = useState('内景 未定地点 日');
  const [summary, setSummary] = useState('主角推进剧情契约。');
  const [actionText, setActionText] = useState('主角观察环境并开始行动。');
  const [dialogueText, setDialogueText] = useState('我们需要面对真相。');
  const [emotionalIntent, setEmotionalIntent] = useState('克制但坚定。');
  const [deliveryIntent, setDeliveryIntent] = useState('清晰、稳定。');
  const [speechPresentationIntent, setSpeechPresentationIntent] = useState<
    StructuredScriptDraft['dialogueLines'][number]['speechPresentationIntent']
  >('unspecified');
  const [replyText, setReplyText] = useState('');
  const [interactionMode, setInteractionMode] = useState<
    'interruption' | 'none' | 'same_start'
  >('none');
  const [continuationEnabled, setContinuationEnabled] = useState(false);
  const [performanceKind, setPerformanceKind] = useState<
    'breath' | 'none' | 'pause' | 'silence'
  >('none');
  const [performanceNote, setPerformanceNote] = useState('给表演和镜头的明确节拍。');
  const [newIds] = useState(createScriptIds);

  const characters = useMemo(
    () => entities.filter((entity) => entity.entityTypeId === 'nos.core.character'),
    [entities],
  );
  const protagonistId =
    plotPlan?.climaxContract.protagonistCharacterId ?? characters[0]?.storyEntityId ?? null;

  useEffect(() => {
    void Promise.all([
      window.narrativeOS.narrative.getPlotPlan({ plotPlanVersionId: null, projectId }),
      window.narrativeOS.narrative.getStructuredScript({
        narrativeRealizationId: null,
        projectId,
        structuredScriptVersionId: null,
      }),
    ])
      .then(([plotSnapshot, scripts]) => {
        const script = scripts.items[0] ?? null;
        setPlotPlan(plotSnapshot.currentVersion);
        setCurrent(script);
        if (script !== null) {
          setTitle(script.title);
          setHeading(script.scenes[0]?.heading ?? '内景 未定地点 日');
          setSummary(script.scenes[0]?.summary ?? '实现场景契约。');
          setActionText(script.actionBlocks[0]?.text ?? '主角开始行动。');
          setDialogueText(script.dialogueLines[0]?.text ?? '我们需要面对真相。');
          setEmotionalIntent(script.dialogueLines[0]?.emotionalIntent ?? '克制但坚定。');
          setDeliveryIntent(script.dialogueLines[0]?.deliveryIntent ?? '清晰、稳定。');
          setSpeechPresentationIntent(
            script.dialogueLines[0]?.speechPresentationIntent ?? 'unspecified',
          );
          setReplyText(script.dialogueLines[1]?.text ?? '');
          setContinuationEnabled(
            script.dialogueLines[1]?.continuationOfDialogueLineId ===
              script.dialogueLines[0]?.dialogueLineId,
          );
          const interaction = script.dialogueInteractions[0];
          setInteractionMode(
            interaction?.interactionIntent === 'interruption'
              ? 'interruption'
              : interaction?.timingRelation === 'same_start'
                ? 'same_start'
                : 'none',
          );
          const performance = script.performanceBeats[0];
          setPerformanceKind(
            performance?.kind === 'breath' ||
              performance?.kind === 'pause' ||
              performance?.kind === 'silence'
              ? performance.kind
              : 'none',
          );
          setPerformanceNote(performance?.note ?? '给表演和镜头的明确节拍。');
        }
        setStatus('idle');
      })
      .catch(() => setStatus('error'));
  }, [projectId]);

  async function save(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (plotPlan === null || protagonistId === null) return;
    const sceneContract = plotPlan.sceneContracts[0];
    const beatContract = plotPlan.beatContracts.find(
      (item) => item.sceneContractId === sceneContract?.sceneContractId,
    );
    if (sceneContract === undefined || beatContract === undefined) return;
    setStatus('working');
    try {
      const version = await window.narrativeOS.narrative.saveStructuredScript({
        branchId: plotPlan.branchId,
        canonScopeId: plotPlan.canonScopeId,
        expectedCurrentStructuredScriptVersionId: current?.structuredScriptVersionId ?? null,
        idempotencyKey: crypto.randomUUID(),
        narrativeRealizationId: current?.narrativeRealizationId ?? null,
        plotPlanVersionId: plotPlan.plotPlanVersionId,
        projectId,
        realityFrameId: plotPlan.realityFrameId,
        reason: current === null ? '保存首个结构化剧本版本。' : '修订结构化剧本。',
        script: buildScript({
          actionText,
          beatContractId: beatContract.beatContractId,
          current,
          deliveryIntent,
          dialogueText,
          emotionalIntent,
          ids: newIds,
          interactionMode,
          continuationEnabled,
          performanceKind,
          performanceNote,
          propositionId: sceneContract.disclosureContract.allowedReveals[0]?.propositionId ?? null,
          protagonistId,
          replyText,
          sceneContractId: sceneContract.sceneContractId,
          heading,
          summary,
          speechPresentationIntent,
          title,
        }),
        storyBaselineId: plotPlan.storyBaseline.storyBaselineId,
      });
      setCurrent(version);
      setAnalysis(null);
      setStatus('idle');
    } catch {
      setStatus('error');
    }
  }

  async function inspect(): Promise<void> {
    if (current === null) return;
    setStatus('working');
    try {
      setAnalysis(
        await window.narrativeOS.narrative.analyzeStructuredScript({
          projectId,
          structuredScriptVersionId: current.structuredScriptVersionId,
        }),
      );
      setStatus('idle');
    } catch {
      setStatus('error');
    }
  }

  return (
    <section className="story-bible structured-script" aria-labelledby="structured-script-title">
      <div className="section-heading story-bible__heading">
        <div>
          <h3 id="structured-script-title">结构化剧本工作台</h3>
          <p>
            剧本文本实现锁定 Plot Contract；保存草稿版本不会创建 StoryEvent、改写世界事实或执行
            StateDelta。
          </p>
        </div>
        <span>{current === null ? '未保存' : `draft v${current.version}`}</span>
      </div>

      {status === 'error' ? (
        <p className="story-bible__error" role="alert">
          剧本保存失败；请先发布 PlotPlan，并确认说话者、Contract 和披露授权仍属于锁定基线。
        </p>
      ) : null}

      <div className="story-bible__editors structured-script__editors">
        <form className="story-bible__form" onSubmit={(event) => void save(event)}>
          <div className="section-heading">
            <h4>Scene · Beat · Action · Dialogue</h4>
            <FilePenLine aria-hidden="true" size={16} />
          </div>
          <TextControl label="剧本标题" maxLength={120} onChange={setTitle} value={title} />
          <TextControl label="场景标题" maxLength={200} onChange={setHeading} value={heading} />
          <TextControl label="场景摘要" maxLength={2_000} onChange={setSummary} value={summary} />
          <TextControl
            label="Action Block"
            maxLength={8_000}
            onChange={setActionText}
            value={actionText}
          />
          <TextControl
            label="Dialogue Line"
            maxLength={2_000}
            onChange={setDialogueText}
            value={dialogueText}
          />
          <TextControl
            label="情绪意图"
            maxLength={500}
            onChange={setEmotionalIntent}
            value={emotionalIntent}
          />
          <TextControl
            label="台词表达"
            maxLength={500}
            onChange={setDeliveryIntent}
            value={deliveryIntent}
          />
          <label className="create-control">
            <span>发声呈现</span>
            <select
              onChange={(event) =>
                setSpeechPresentationIntent(
                  event.target.value as StructuredScriptDraft['dialogueLines'][number]['speechPresentationIntent'],
                )
              }
              value={speechPresentationIntent}
            >
              <option value="unspecified">未指定</option>
              <option value="on_screen">画内</option>
              <option value="off_screen">画外</option>
              <option value="voice_over">旁白 / Voice-over</option>
            </select>
          </label>
          <TextControl
            label="接续对白（可选）"
            maxLength={2_000}
            onChange={setReplyText}
            required={false}
            value={replyText}
          />
          <label className="create-control">
            <span>非默认对白关系</span>
            <select
              onChange={(event) =>
                setInteractionMode(event.target.value as typeof interactionMode)
              }
              value={interactionMode}
            >
              <option value="none">普通接话（按元素顺序）</option>
              <option value="interruption">打断 / overlap</option>
              <option value="same_start">同时开口 / same-start</option>
            </select>
          </label>
          <label className="create-control">
            <span>打断后继续</span>
            <input
              checked={continuationEnabled}
              disabled={interactionMode !== 'interruption' || replyText.trim().length === 0}
              onChange={(event) => setContinuationEnabled(event.target.checked)}
              type="checkbox"
            />
          </label>
          <label className="create-control">
            <span>Script Performance Beat</span>
            <select
              onChange={(event) => setPerformanceKind(event.target.value as typeof performanceKind)}
              value={performanceKind}
            >
              <option value="none">无</option>
              <option value="pause">停顿</option>
              <option value="breath">呼吸</option>
              <option value="silence">静默</option>
            </select>
          </label>
          {performanceKind === 'none' ? null : (
            <TextControl
              label="表演节拍说明"
              maxLength={1_000}
              onChange={setPerformanceNote}
              value={performanceNote}
            />
          )}
          <button
            className="primary-button"
            disabled={status === 'working' || plotPlan === null || protagonistId === null}
            type="submit"
          >
            {current === null ? '保存 Script v1' : '保存新草稿版本'}
          </button>
        </form>

        <div className="story-bible__form">
          <div className="section-heading">
            <h4>契约实现诊断</h4>
            <Search aria-hidden="true" size={16} />
          </div>
          <p>
            {plotPlan === null
              ? '需要先发布 PlotPlanVersion。'
              : `锁定 PlotPlan v${plotPlan.version} · StoryBaseline ${plotPlan.storyBaseline.version} · 当前基线 ${baseline.version}`}
          </p>
          <button
            className="secondary-button"
            disabled={status === 'working' || current === null}
            onClick={() => void inspect()}
            type="button"
          >
            诊断当前草稿
          </button>
          <div className="story-bible__state structured-script__state">
            {analysis === null ? (
              <p>保存后可检查未实现 Scene/Beat/披露；诊断不会自动修改剧本。</p>
            ) : analysis.diagnostics.length === 0 ? (
              <p>当前草稿已实现所有锁定 Contract。</p>
            ) : (
              analysis.diagnostics.map((diagnostic) => (
                <article key={`${diagnostic.code}:${diagnostic.ownerId}`}>
                  <small>{diagnostic.code}</small>
                  <strong>{diagnostic.severity}</strong>
                  <span>{diagnostic.message}</span>
                </article>
              ))
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

function TextControl({
  label,
  maxLength,
  onChange,
  required = true,
  value,
}: {
  readonly label: string;
  readonly maxLength: number;
  readonly onChange: (value: string) => void;
  readonly required?: boolean;
  readonly value: string;
}) {
  return (
    <label className="create-control">
      <span>{label}</span>
      <textarea
        maxLength={maxLength}
        onChange={(event) => onChange(event.target.value)}
        required={required}
        rows={label === 'Action Block' ? 4 : 2}
        value={value}
      />
    </label>
  );
}

function buildScript(input: {
  readonly actionText: string;
  readonly beatContractId: string;
  readonly current: StructuredScriptVersion | null;
  readonly deliveryIntent: string;
  readonly dialogueText: string;
  readonly emotionalIntent: string;
  readonly heading: string;
  readonly ids: ScriptIds;
  readonly interactionMode: 'interruption' | 'none' | 'same_start';
  readonly continuationEnabled: boolean;
  readonly performanceKind: 'breath' | 'none' | 'pause' | 'silence';
  readonly performanceNote: string;
  readonly propositionId: string | null;
  readonly protagonistId: string;
  readonly replyText: string;
  readonly sceneContractId: string;
  readonly summary: string;
  readonly speechPresentationIntent: StructuredScriptDraft['dialogueLines'][number]['speechPresentationIntent'];
  readonly title: string;
}): StructuredScriptDraft {
  const ids: ScriptIds = {
    action: input.current?.actionBlocks[0]?.scriptActionBlockId ?? input.ids.action,
    beat: input.current?.scriptBeats[0]?.scriptBeatId ?? input.ids.beat,
    dialogue: input.current?.dialogueLines[0]?.dialogueLineId ?? input.ids.dialogue,
    dialogueReply: input.current?.dialogueLines[1]?.dialogueLineId ?? input.ids.dialogueReply,
    interaction:
      input.current?.dialogueInteractions[0]?.dialogueInteractionId ?? input.ids.interaction,
    performanceBeat:
      input.current?.performanceBeats[0]?.scriptPerformanceBeatId ?? input.ids.performanceBeat,
    scene: input.current?.scenes[0]?.scriptSceneId ?? input.ids.scene,
  };
  const hasReply = input.replyText.trim().length > 0;
  const hasInteraction = hasReply && input.interactionMode !== 'none';
  return {
    actionBlocks: [
      {
        order: 0,
        referencedStoryEventIds: [],
        scriptActionBlockId: ids.action,
        scriptBeatId: ids.beat,
        text: input.actionText,
      },
    ],
    dialogueLines: [
      {
        communicatedPropositionIds: input.propositionId === null ? [] : [input.propositionId],
        continuationOfDialogueLineId: null,
        deliveryIntent: input.deliveryIntent,
        dialogueLineId: ids.dialogue,
        emotionalIntent: input.emotionalIntent,
        isVoiceOver: input.speechPresentationIntent === 'voice_over',
        language: 'zh-CN',
        order: 1,
        referencedStoryEventIds: [],
        scriptBeatId: ids.beat,
        speakerCharacterId: input.protagonistId,
        speechPresentationIntent: input.speechPresentationIntent,
        targetDurationMilliseconds: null,
        text: input.dialogueText,
      },
      ...(hasReply
        ? [
            {
              communicatedPropositionIds: [],
              continuationOfDialogueLineId:
                input.continuationEnabled && input.interactionMode === 'interruption'
                  ? ids.dialogue
                  : null,
              deliveryIntent: '依据前句关系接续。',
              dialogueLineId: ids.dialogueReply,
              emotionalIntent: input.emotionalIntent,
              isVoiceOver: false,
              language: 'zh-CN',
              order: 2,
              referencedStoryEventIds: [],
              scriptBeatId: ids.beat,
              speakerCharacterId: input.protagonistId,
              speechPresentationIntent: 'on_screen' as const,
              targetDurationMilliseconds: null,
              text: input.replyText,
            },
          ]
        : []),
    ],
    dialogueInteractions: hasInteraction
      ? [
          {
            anchorDialogueLineId: ids.dialogue,
            dialogueInteractionId: ids.interaction,
            entrantDialogueLineId: ids.dialogueReply,
            interactionIntent:
              input.interactionMode === 'interruption' ? 'interruption' : 'chorus',
            overlapIntent: { kind: 'qualitative', value: 'brief' },
            reason:
              input.interactionMode === 'interruption'
                ? '用户明确设计为打断关系。'
                : '用户明确设计为同时开口。',
            timingRelation: input.interactionMode === 'interruption' ? 'overlap' : 'same_start',
          },
        ]
      : [],
    language: 'zh-CN',
    performanceBeats:
      input.performanceKind === 'none'
        ? []
        : [
            {
              actionBlockId: ids.action,
              audibility: input.performanceKind === 'silence' ? 'inaudible' : 'audible',
              characterIds: [input.protagonistId],
              durationIntent: { kind: 'qualitative', value: 'short' },
              kind: input.performanceKind,
              note: input.performanceNote,
              order: hasReply ? 3 : 2,
              scriptBeatId: ids.beat,
              scriptPerformanceBeatId: ids.performanceBeat,
            },
          ],
    scenes: [
      {
        entryText: '',
        exitText: '',
        heading: input.heading,
        order: 0,
        productionNotes: '',
        sceneContractId: input.sceneContractId,
        scriptSceneId: ids.scene,
        summary: input.summary,
      },
    ],
    scriptBeats: [
      {
        beatContractId: input.beatContractId,
        order: 0,
        realizationSummary: input.summary,
        scriptBeatId: ids.beat,
        scriptSceneId: ids.scene,
      },
    ],
    title: input.title,
  };
}
