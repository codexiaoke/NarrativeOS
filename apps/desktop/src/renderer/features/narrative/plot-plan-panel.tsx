import { GitBranch, Search } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';

import type {
  PlotPlanAnalysis,
  PlotPlanDraft,
  PlotPlanVersion,
  StoryEntityVersion,
  StoryGraphBaseline,
} from '@narrativeos/contracts';

interface PlotPlanPanelProps {
  readonly baseline: StoryGraphBaseline;
  readonly entities: readonly StoryEntityVersion[];
  readonly projectId: string;
}

interface PlotIds {
  readonly arc: string;
  readonly beat: string;
  readonly climax: string;
  readonly episode: string;
  readonly obligation: string;
  readonly scene: string;
  readonly thread: string;
}

function createPlotIds(): PlotIds {
  return {
    arc: crypto.randomUUID(),
    beat: crypto.randomUUID(),
    climax: crypto.randomUUID(),
    episode: crypto.randomUUID(),
    obligation: crypto.randomUUID(),
    scene: crypto.randomUUID(),
    thread: crypto.randomUUID(),
  };
}

export function PlotPlanPanel({ baseline, entities, projectId }: PlotPlanPanelProps) {
  const [current, setCurrent] = useState<PlotPlanVersion | null>(null);
  const [analysis, setAnalysis] = useState<PlotPlanAnalysis | null>(null);
  const [status, setStatus] = useState<'error' | 'idle' | 'working'>('idle');
  const [theme, setTheme] = useState('真相要求人物主动承担代价。');
  const [threadTitle, setThreadTitle] = useState('主线');
  const [threadGoal, setThreadGoal] = useState('追索真相并完成改变。');
  const [obligationTitle, setObligationTitle] = useState('必须兑现的线索');
  const [sceneTitle, setSceneTitle] = useState('关键转折');
  const [climaxChoice, setClimaxChoice] = useState('主角主动公开真相。');
  const [discourseOrdinal, setDiscourseOrdinal] = useState(0);
  const [newIds] = useState(createPlotIds);

  const characters = useMemo(
    () => entities.filter((entity) => entity.entityTypeId === 'nos.core.character'),
    [entities],
  );
  const locations = useMemo(
    () => entities.filter((entity) => entity.entityTypeId === 'nos.core.location'),
    [entities],
  );
  const protagonist = characters[0] ?? null;
  const location = locations[0] ?? null;

  useEffect(() => {
    void window.narrativeOS.narrative
      .getPlotPlan({
        plotPlanVersionId: null,
        projectId,
      })
      .then((snapshot) => {
        setCurrent(snapshot.currentVersion);
        if (snapshot.currentVersion !== null) {
          setTheme(snapshot.currentVersion.themeStatement);
          setThreadTitle(snapshot.currentVersion.plotThreads[0]?.title ?? '主线');
          setThreadGoal(snapshot.currentVersion.plotThreads[0]?.goal ?? '推进主线。');
          setObligationTitle(
            snapshot.currentVersion.dramaticObligations[0]?.title ?? '必须兑现的线索',
          );
          setSceneTitle(snapshot.currentVersion.sceneContracts[0]?.title ?? '关键转折');
          setClimaxChoice(snapshot.currentVersion.climaxContract.activeChoice);
        }
        setStatus('idle');
      })
      .catch(() => setStatus('error'));
  }, [projectId]);

  async function publish(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (protagonist === null) return;
    setStatus('working');
    try {
      const plan = buildPlan({
        climaxChoice,
        current,
        ids: newIds,
        locationId: location?.storyEntityId ?? null,
        obligationTitle,
        protagonistId: protagonist.storyEntityId,
        sceneTitle,
        theme,
        threadGoal,
        threadTitle,
      });
      const version = await window.narrativeOS.narrative.publishPlotPlan({
        branchId: baseline.mainBranchId,
        canonScopeId: baseline.canonScopeId,
        expectedCurrentPlotPlanVersionId: current?.plotPlanVersionId ?? null,
        idempotencyKey: crypto.randomUUID(),
        plan,
        projectId,
        realityFrameId: baseline.mainRealityFrameId,
        reason: current === null ? '发布首个剧情契约版本。' : '修订剧情契约版本。',
        storyBaselineId: baseline.storyBaselineId,
      });
      setCurrent(version);
      setAnalysis(null);
      setStatus('idle');
    } catch {
      setStatus('error');
    }
  }

  async function inspect(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (current === null) return;
    setStatus('working');
    try {
      setAnalysis(
        await window.narrativeOS.narrative.analyzePlotPlan({
          discourseOrdinal,
          plotPlanVersionId: current.plotPlanVersionId,
          projectId,
        }),
      );
      setStatus('idle');
    } catch {
      setStatus('error');
    }
  }

  return (
    <section className="story-bible plot-plan-panel" aria-labelledby="plot-plan-title">
      <div className="section-heading story-bible__heading">
        <div>
          <h3 id="plot-plan-title">剧情计划 · 戏剧义务</h3>
          <p>这是作者计划，不是 World Truth；发布不会自动执行状态变更或改写 Story Baseline。</p>
        </div>
        <span>{current === null ? '未发布' : `v${current.version} 已接受`}</span>
      </div>

      {status === 'error' ? (
        <p className="story-bible__error" role="alert">
          剧情契约操作失败；请先创建角色，并检查当前 Story Baseline 与剧情版本是否一致。
        </p>
      ) : null}

      <div className="story-bible__editors plot-plan-panel__editors">
        <form className="story-bible__form" onSubmit={(event) => void publish(event)}>
          <div className="section-heading">
            <h4>发布结构契约</h4>
            <GitBranch aria-hidden="true" size={16} />
          </div>
          <TextControl label="主题命题" onChange={setTheme} value={theme} />
          <TextControl label="主线名称" onChange={setThreadTitle} value={threadTitle} />
          <TextControl label="主线目标" onChange={setThreadGoal} value={threadGoal} />
          <TextControl label="戏剧义务" onChange={setObligationTitle} value={obligationTitle} />
          <TextControl label="Scene 契约" onChange={setSceneTitle} value={sceneTitle} />
          <TextControl label="高潮主动选择" onChange={setClimaxChoice} value={climaxChoice} />
          <button
            className="primary-button"
            disabled={status === 'working' || protagonist === null}
            type="submit"
          >
            {current === null ? '发布 PlotPlan v1' : '发布新版本'}
          </button>
        </form>

        <form className="story-bible__form" onSubmit={(event) => void inspect(event)}>
          <div className="section-heading">
            <h4>义务到期诊断</h4>
            <Search aria-hidden="true" size={16} />
          </div>
          <label className="create-control">
            <span>话语序位</span>
            <input
              min={0}
              onChange={(event) => setDiscourseOrdinal(Number(event.target.value))}
              type="number"
              value={discourseOrdinal}
            />
          </label>
          <button
            className="secondary-button"
            disabled={status === 'working' || current === null}
            type="submit"
          >
            诊断当前版本
          </button>
          <div className="story-bible__state plot-plan-panel__state">
            {analysis === null ? (
              <p>发布后可按话语序位查看 pending / due / overdue / resolved。</p>
            ) : (
              <>
                {analysis.obligations.map((obligation) => (
                  <article key={obligation.dramaticObligationId}>
                    <small>{obligation.lifecycleState}</small>
                    <strong>{obligation.dueStatus}</strong>
                    <span>{obligation.dramaticObligationId}</span>
                  </article>
                ))}
                {analysis.diagnostics.map((diagnostic) => (
                  <article key={`${diagnostic.code}:${diagnostic.ownerId}`}>
                    <small>{diagnostic.code}</small>
                    <strong>{diagnostic.severity}</strong>
                    <span>{diagnostic.message}</span>
                  </article>
                ))}
              </>
            )}
          </div>
        </form>
      </div>
    </section>
  );
}

function TextControl({
  label,
  onChange,
  value,
}: {
  readonly label: string;
  readonly onChange: (value: string) => void;
  readonly value: string;
}) {
  return (
    <label className="create-control">
      <span>{label}</span>
      <input
        maxLength={2_000}
        onChange={(event) => onChange(event.target.value)}
        required
        value={value}
      />
    </label>
  );
}

function buildPlan(input: {
  readonly climaxChoice: string;
  readonly current: PlotPlanVersion | null;
  readonly ids: PlotIds;
  readonly locationId: string | null;
  readonly obligationTitle: string;
  readonly protagonistId: string;
  readonly sceneTitle: string;
  readonly theme: string;
  readonly threadGoal: string;
  readonly threadTitle: string;
}): PlotPlanDraft {
  const ids: PlotIds =
    input.current === null
      ? input.ids
      : {
          arc: input.current.arcContracts[0]?.arcContractId ?? input.ids.arc,
          beat: input.current.beatContracts[0]?.beatContractId ?? input.ids.beat,
          climax: input.current.climaxContract.climaxContractId,
          episode: input.current.episodeContracts[0]?.episodeContractId ?? input.ids.episode,
          obligation:
            input.current.dramaticObligations[0]?.dramaticObligationId ?? input.ids.obligation,
          scene: input.current.sceneContracts[0]?.sceneContractId ?? input.ids.scene,
          thread: input.current.plotThreads[0]?.plotThreadId ?? input.ids.thread,
        };
  return {
    arcContracts: [
      {
        arcContractId: ids.arc,
        cost: '失去旧有的安全感。',
        criticalChoice: input.climaxChoice,
        desire: input.threadGoal,
        endState: '愿意承担选择的结果。',
        forbiddenStoryEventIds: [],
        need: '从回避转向主动行动。',
        obstacle: '外部对抗与内心恐惧。',
        obligationIds: [ids.obligation],
        requiredStoryEventIds: [],
        startState: '试图回避核心冲突。',
        subject: { characterId: input.protagonistId, kind: 'character' },
        themeRelation: input.theme,
        turningPoints: [input.sceneTitle],
      },
    ],
    beatContracts: [
      {
        action: '主角进行一次可观察的行动。',
        beatContractId: ids.beat,
        goal: input.threadGoal,
        informationChange: '获得能推进主线的新信息。',
        nextBeatContractId: null,
        order: 0,
        previousBeatContractId: null,
        reaction: '主角意识到必须做出选择。',
        referencedStoryEventIds: [],
        sceneContractId: ids.scene,
        stateDeltaRequirements: [],
      },
    ],
    climaxContract: {
      activeChoice: input.climaxChoice,
      aftermath: '选择造成不可逆的后果。',
      allowedUnresolvedObligationIds: [],
      climaxContractId: ids.climax,
      cost: '主角失去重要的旧有利益。',
      failureRisk: '若失败，主线冲突将伤害他人。',
      finalCharacterState: '主角接受了真正需要的改变。',
      irreversibleStateDeltaRequirements: [
        {
          fromState: 'advanced',
          kind: 'obligation_transition_required',
          obligationId: ids.obligation,
          toState: 'fulfilled',
        },
      ],
      mustResolveObligationIds: [ids.obligation],
      opposingForce: '外部对手与主角的内在恐惧。',
      predecessorStoryEventIds: [],
      primaryPlotThreadId: ids.thread,
      protagonistCharacterId: input.protagonistId,
      requiredSetupObligationIds: [ids.obligation],
      themeQuestion: input.theme,
    },
    dramaticObligations: [
      {
        actualPayoffSceneContractId: null,
        authorReason: null,
        dramaticObligationId: ids.obligation,
        expectedPayoff: `${input.obligationTitle}在高潮中被明确兑现。`,
        importance: 5,
        kind: 'promise',
        lifecycleState: input.current?.dramaticObligations[0]?.lifecycleState ?? 'opened',
        payoffDiscourseRange: { endOrdinal: 100, startOrdinal: 50 },
        plotThreadId: ids.thread,
        setupSceneContractId: ids.scene,
        title: input.obligationTitle,
      },
    ],
    episodeContracts: [
      {
        endingHook: '新的障碍迫使主角继续行动。',
        episodeContractId: ids.episode,
        episodeNumber: 1,
        logline: `${input.threadTitle}从${input.sceneTitle}开始推进。`,
        openingHook: input.sceneTitle,
        sceneContractIds: [ids.scene],
        seasonNumber: 1,
        targetDurationSeconds: 90,
        title: '第 1 集',
      },
    ],
    plotThreads: [
      {
        arcContractIds: [ids.arc],
        conflict: '主角的目标与必须承担的代价相冲突。',
        endSceneContractId: ids.scene,
        endingRequirement: '主线义务兑现，主题通过选择和代价得到表达。',
        goal: input.threadGoal,
        kind: 'primary',
        participantCharacterIds: [input.protagonistId],
        phase: 'setup',
        plotThreadId: ids.thread,
        startSceneContractId: ids.scene,
        title: input.threadTitle,
      },
    ],
    sceneContracts: [
      {
        advancesObligationIds: [ids.obligation],
        closesObligationIds: [],
        disclosureContract: { allowedReveals: [], mustNotRevealPropositionIds: [] },
        discourseRange: { endOrdinal: 20, startOrdinal: 10 },
        exitState: '主角进入新的冲突阶段。',
        forbiddenStoryEventIds: [],
        goal: input.threadGoal,
        hook: '新的障碍迫使主角继续行动。',
        locationStoryEntityId: input.locationId,
        nextPreconditions: ['主角已确认下一步行动。'],
        obstacle: '当前方法不足以直接达成目标。',
        plotThreadIds: [ids.thread],
        povCharacterId: input.protagonistId,
        preconditions: ['主角已进入主线冲突。'],
        presentCharacterIds: [input.protagonistId],
        productionNotes: '',
        realizationConstraints: ['保持单一 POV。'],
        requiredActions: ['展示主角推进目标的行动。'],
        requiredChoices: [],
        requiredStoryEventIds: [],
        sceneContractId: ids.scene,
        stateDeltaRequirements: [],
        title: input.sceneTitle,
        turn: '主角必须重新选择策略。',
        worldRange: { endOrdinal: 20, startOrdinal: 10 },
      },
    ],
    sceneTreatments:
      input.current?.sceneTreatments.map(
        ({
          atmosphere,
          dramaticAction,
          elements,
          exitHook,
          heading,
          participants,
          sceneContractId,
          sceneTreatmentId,
          turn,
        }) => ({
          atmosphere,
          dramaticAction,
          elements,
          exitHook,
          heading,
          participants,
          sceneContractId,
          sceneTreatmentId,
          turn,
        }),
      ) ?? [],
    themeStatement: input.theme,
  };
}
