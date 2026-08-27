import {
  CheckCircle2,
  CircleAlert,
  Clock3,
  LayoutGrid,
  ListTree,
  Network,
  RefreshCcw,
  Sparkles,
  Workflow,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';

import type {
  CreativeBriefAgentWorkspace,
  CreativeClassificationSnapshot,
  NarrativeOntologySnapshot,
  NarrativeOverview,
  PlotPlanSnapshot,
  StoryPlotStageAgentWorkspace,
  StoryDevelopmentWorkflow,
  StoryAgentWorkspace,
  StoryStageAgentWorkspace,
  StoryValidationFinding,
  StoryWorkflowStageId,
  StoryAssertion,
  StoryEntityVersion,
  StoryEventVersion,
  WorldStateSnapshot,
} from '@narrativeos/contracts';

import type { StoryWorkspaceSection } from '../../app-routes';

import { StoryAgentPanel } from './story-agent-panel';
import { StoryPlotStageAgentPanel } from './story-plot-stage-agent-panel';
import { PlotStructureWorkbench } from './plot-structure-workbench';
import {
  createPlotDecisionSelectionInstruction,
  DEFAULT_PLOT_STRUCTURE_INSTRUCTION,
} from './plot-structure-workbench-model';
import { ScenePlanningWorkbench } from './scene-planning-workbench';
import {
  createSceneDecisionSelectionInstruction,
  DEFAULT_SCENE_PLANNING_INSTRUCTION,
} from './scene-planning-workbench-model';
import { useStoryPlotStageAgentRun } from './use-story-plot-stage-agent-run';
import {
  StoryFinalizationAssistantState,
  StoryFinalizationPanel,
} from './story-finalization-panel';
import { CreativeBriefAgentPanel } from './creative-brief-agent-panel';
import { CreativeSettingCanvas } from './creative-setting-workbench';
import {
  createCreativeDecisionSelectionInstruction,
  targetClassificationVersionLabel,
  type CreativeSettingSection,
} from './creative-setting-workbench-model';
import { useCreativeBriefAgentRun } from './use-creative-brief-agent-run';
import { StoryCoreCanvas } from './story-core-workbench';
import {
  createStoryCoreDecisionSelectionInstruction,
  DEFAULT_STORY_CORE_INSTRUCTION,
  type StoryCoreSection,
} from './story-core-workbench-model';
import { useStoryAgentRun } from './use-story-agent-run';
import { WorldAgentPanel } from './world-agent-panel';
import { WorldWorkbenchCanvas } from './world-workbench';
import {
  createWorldDecisionSelectionInstruction,
  DEFAULT_WORLD_INSTRUCTION,
  type WorldWorkbenchSection,
} from './world-workbench-model';
import { useWorldAgentRun } from './use-world-agent-run';
import { StorylineAgentPanel } from './storyline-agent-panel';
import { StorylineWorkbench } from './storyline-workbench';
import {
  createStorylineDecisionSelectionInstruction,
  DEFAULT_STORYLINE_INSTRUCTION,
} from './storyline-workbench-model';
import { useStorylineAgentRun } from './use-storyline-agent-run';
import {
  StoryDiagnosticsCanvas,
  StoryHistoryCanvas,
  StoryOverviewCanvas,
  StoryReviewCanvas,
  StoryWorkbenchDirectory,
} from './story-workbench-shell';
import {
  calculateStoryWorkbenchCounts,
  hasActionableStoryCandidate,
  isActionableStoryDecision,
  sectionForStage,
  stageForSection,
} from './story-workbench-model';
import {
  WorkbenchAssistantDock,
  WorkbenchPanelBackdrop,
  WorkbenchPanelToggle,
} from './workbench-layout';
import { isCompactOutlineViewport, useWorkbenchLayout } from './use-workbench-layout';

interface StoryWorkspaceProps {
  readonly onSectionChange: (section: StoryWorkspaceSection) => void;
  readonly projectId: string;
  readonly section: StoryWorkspaceSection;
}

type LoadPhase = 'error' | 'initializing' | 'loading' | 'ready';
type StoryStage = StoryWorkflowStageId;
type StoryView = 'board' | 'editor' | 'graph' | 'timeline';

const stages: readonly {
  readonly description: string;
  readonly id: StoryStage;
  readonly label: string;
}[] = [
  { description: '作品方向、背景与表达方式', id: 'creative_brief', label: '创作设定' },
  { description: '标题、梗概与创作边界', id: 'story_core', label: '故事核心' },
  { description: '人物、地点、组织与规则', id: 'world_building', label: '人物与世界' },
  { description: '事件、关系与状态变化', id: 'storyline', label: '故事线' },
  { description: '主线、支线、义务与弧光', id: 'plot_structure', label: '剧情结构' },
  { description: '场景推进与节拍规划', id: 'scene_planning', label: '场景规划' },
  { description: '事实、因果、弧光与覆盖检查', id: 'validation', label: '验证锁定' },
  { description: '冻结输入并进入剧本工作台', id: 'script_handoff', label: '剧本交接' },
];

const views: readonly { readonly id: StoryView; readonly label: string }[] = [
  { id: 'editor', label: '编辑' },
  { id: 'graph', label: '图谱' },
  { id: 'timeline', label: '时间线' },
  { id: 'board', label: '剧情板' },
];

const entityTypeLabels: Readonly<Record<StoryEntityVersion['entityTypeId'], string>> = {
  'nos.core.character': '角色',
  'nos.core.concept': '概念',
  'nos.core.location': '地点',
  'nos.core.organization': '组织',
  'nos.core.prop': '道具',
  'nos.core.world_rule': '世界规则',
};

const eventTypeLabels: Readonly<Record<StoryEventVersion['eventType'], string>> = {
  action: '行动',
  decision: '决定',
  death: '死亡',
  deception: '欺骗',
  discovery: '发现',
  injury: '受伤',
  movement: '移动',
  relationship_change: '关系变化',
  revelation: '揭示',
  rule_effect: '规则生效',
  transfer: '转移',
};

export function StoryWorkspace({ onSectionChange, projectId, section }: StoryWorkspaceProps) {
  const { assistantOpen, outlineOpen, setAssistantOpen, setOutlineOpen } = useWorkbenchLayout({
    projectId,
    workbench: 'story',
  });
  const [phase, setPhase] = useState<LoadPhase>('loading');
  const [overview, setOverview] = useState<NarrativeOverview | null>(null);
  const [ontology, setOntology] = useState<NarrativeOntologySnapshot | null>(null);
  const [worldState, setWorldState] = useState<WorldStateSnapshot | null>(null);
  const [plotPlan, setPlotPlan] = useState<PlotPlanSnapshot | null>(null);
  const [workflow, setWorkflow] = useState<StoryDevelopmentWorkflow | null>(null);
  const [classification, setClassification] = useState<CreativeClassificationSnapshot | null>(null);
  const [briefAgentWorkspace, setBriefAgentWorkspace] = useState<CreativeBriefAgentWorkspace>({
    activeRun: null,
    candidateHistory: [],
    decisions: [],
    latestCandidate: null,
    messages: [],
    researchDossier: null,
    reviewReadiness: { state: 'none' },
  });
  const [briefSection, setBriefSection] = useState<CreativeSettingSection>('document');
  const [briefReviewBusy, setBriefReviewBusy] = useState(false);
  const updateBriefAgentWorkspace = useCallback((workspace: CreativeBriefAgentWorkspace) => {
    setBriefAgentWorkspace(normalizeBriefAgentWorkspace(workspace));
  }, []);
  const [storyAgentWorkspace, setStoryAgentWorkspace] = useState<StoryAgentWorkspace>({
    activeRun: null,
    candidateHistory: [],
    decisions: [],
    latestCandidate: null,
    messages: [],
    reviewReadiness: { state: 'none' },
  });
  const [storyCoreSection, setStoryCoreSection] = useState<StoryCoreSection>('document');
  const [storyCoreReviewBusy, setStoryCoreReviewBusy] = useState(false);
  const updateStoryAgentWorkspace = useCallback((workspace: StoryAgentWorkspace) => {
    setStoryAgentWorkspace(normalizeStoryAgentWorkspace(workspace));
  }, []);
  const [worldAgentWorkspace, setWorldAgentWorkspace] = useState<StoryStageAgentWorkspace>({
    activeRun: null,
    candidateHistory: [],
    decisions: [],
    latestCandidate: null,
    messages: [],
    reviewReadiness: { state: 'none' },
    stageId: 'world_building',
  });
  const [decisionSection, setDecisionSection] = useState<StoryWorkspaceSection | null>(null);
  const [worldReviewBusy, setWorldReviewBusy] = useState(false);
  const updateWorldAgentWorkspace = useCallback((workspace: StoryStageAgentWorkspace) => {
    setWorldAgentWorkspace(normalizeStageAgentWorkspace(workspace));
  }, []);
  const [storylineAgentWorkspace, setStorylineAgentWorkspace] = useState<StoryStageAgentWorkspace>({
    activeRun: null,
    candidateHistory: [],
    decisions: [],
    latestCandidate: null,
    messages: [],
    reviewReadiness: { state: 'none' },
    stageId: 'storyline',
  });
  const [storylineReviewBusy, setStorylineReviewBusy] = useState(false);
  const updateStorylineAgentWorkspace = useCallback((workspace: StoryStageAgentWorkspace) => {
    setStorylineAgentWorkspace(normalizeStageAgentWorkspace(workspace));
  }, []);
  const [stage, setStage] = useState<StoryStage>('creative_brief');
  const [workflowBusy, setWorkflowBusy] = useState(false);
  const [workflowError, setWorkflowError] = useState<string | null>(null);
  const [viewSelection, setViewSelection] = useState<{
    readonly section: StoryWorkspaceSection;
    readonly view: StoryView;
  }>({ section: 'overview', view: 'editor' });
  const [storyIdea, setStoryIdea] = useState('');
  const briefAgentRun = useCreativeBriefAgentRun({
    cloudAllowed: classification?.delivery.privacy !== 'local-only',
    onWorkspaceChange: updateBriefAgentWorkspace,
    projectId,
  });
  const briefAgentRunning = ['prepared', 'running'].includes(
    briefAgentWorkspace.activeRun?.status ?? '',
  );
  const storyAgentRun = useStoryAgentRun({
    cloudAllowed: classification?.delivery.privacy !== 'local-only',
    onWorkspaceChange: updateStoryAgentWorkspace,
    projectId,
  });
  const storyAgentRunning = ['prepared', 'running'].includes(
    storyAgentWorkspace.activeRun?.status ?? '',
  );
  const worldAgentRun = useWorldAgentRun({
    cloudAllowed: classification?.delivery.privacy !== 'local-only',
    onWorkspaceChange: updateWorldAgentWorkspace,
    projectId,
  });
  const worldAgentRunning = ['prepared', 'running'].includes(
    worldAgentWorkspace.activeRun?.status ?? '',
  );
  const storylineAgentRun = useStorylineAgentRun({
    cloudAllowed: classification?.delivery.privacy !== 'local-only',
    onWorkspaceChange: updateStorylineAgentWorkspace,
    projectId,
  });
  const storylineAgentRunning = ['prepared', 'running'].includes(
    storylineAgentWorkspace.activeRun?.status ?? '',
  );
  const [plotAgentWorkspace, setPlotAgentWorkspace] = useState<StoryPlotStageAgentWorkspace>({
    activeRun: null,
    candidateHistory: [],
    decisions: [],
    latestCandidate: null,
    messages: [],
    reviewReadiness: { state: 'none' },
    stageId: 'plot_structure',
  });
  const [sceneAgentWorkspace, setSceneAgentWorkspace] = useState<StoryPlotStageAgentWorkspace>({
    activeRun: null,
    candidateHistory: [],
    decisions: [],
    latestCandidate: null,
    messages: [],
    reviewReadiness: { state: 'none' },
    stageId: 'scene_planning',
  });
  const [plotReviewBusy, setPlotReviewBusy] = useState(false);
  const [sceneReviewBusy, setSceneReviewBusy] = useState(false);
  const updatePlotAgentWorkspace = useCallback((workspace: StoryPlotStageAgentWorkspace) => {
    setPlotAgentWorkspace(normalizePlotStageAgentWorkspace(workspace));
  }, []);
  const updateSceneAgentWorkspace = useCallback((workspace: StoryPlotStageAgentWorkspace) => {
    setSceneAgentWorkspace(normalizePlotStageAgentWorkspace(workspace));
  }, []);
  const plotAgentRun = useStoryPlotStageAgentRun({
    cloudAllowed: classification?.delivery.privacy !== 'local-only',
    onWorkspaceChange: updatePlotAgentWorkspace,
    projectId,
    stageId: 'plot_structure',
  });
  const sceneAgentRun = useStoryPlotStageAgentRun({
    cloudAllowed: classification?.delivery.privacy !== 'local-only',
    onWorkspaceChange: updateSceneAgentWorkspace,
    projectId,
    stageId: 'scene_planning',
  });
  const plotAgentRunning = ['prepared', 'running'].includes(
    plotAgentWorkspace.activeRun?.status ?? '',
  );
  const sceneAgentRunning = ['prepared', 'running'].includes(
    sceneAgentWorkspace.activeRun?.status ?? '',
  );

  const load = useCallback(
    async (showLoading = true): Promise<boolean> => {
      if (showLoading) setPhase('loading');
      setOverview(null);
      setOntology(null);
      setWorldState(null);
      setPlotPlan(null);
      setWorkflow(null);
      setClassification(null);
      setWorkflowError(null);
      try {
        const [
          nextOverview,
          nextOntology,
          nextWorkflow,
          nextClassification,
          nextBriefWorkspace,
          nextStoryWorkspace,
          nextWorldWorkspace,
          nextStorylineWorkspace,
          nextPlotWorkspace,
          nextSceneWorkspace,
        ] = await Promise.all([
          window.narrativeOS.narrative.getOverview(projectId),
          window.narrativeOS.narrative.getOntology(projectId),
          window.narrativeOS.narrative.getStoryWorkflow(projectId),
          window.narrativeOS.creativeClassification.getSnapshot(projectId),
          window.narrativeOS.narrative.getCreativeBriefAgentWorkspace(projectId),
          window.narrativeOS.narrative.getStoryAgentWorkspace(projectId),
          window.narrativeOS.narrative.getStoryStageAgentWorkspace(projectId, 'world_building'),
          window.narrativeOS.narrative.getStoryStageAgentWorkspace(projectId, 'storyline'),
          window.narrativeOS.narrative.getStoryPlotStageAgentWorkspace(projectId, 'plot_structure'),
          window.narrativeOS.narrative.getStoryPlotStageAgentWorkspace(projectId, 'scene_planning'),
        ]);
        setOverview(nextOverview);
        setOntology(nextOntology);
        setWorkflow(nextWorkflow);
        setClassification(nextClassification);
        updateBriefAgentWorkspace(nextBriefWorkspace);
        updateStoryAgentWorkspace(nextStoryWorkspace);
        updateWorldAgentWorkspace(nextWorldWorkspace);
        updateStorylineAgentWorkspace(nextStorylineWorkspace);
        updatePlotAgentWorkspace(nextPlotWorkspace);
        updateSceneAgentWorkspace(nextSceneWorkspace);
        setStage(nextWorkflow.activeStageId);
        if (nextOverview !== null) {
          const baseline = nextOverview.currentStoryBaseline;
          const [nextWorldState, nextPlotPlan] = await Promise.all([
            window.narrativeOS.narrative.getWorldState({
              branchId: baseline.mainBranchId,
              canonScopeId: baseline.canonScopeId,
              entityIds: [],
              projectId,
              realityFrameId: baseline.mainRealityFrameId,
              reviewScope: 'accepted',
              storyBaselineId: baseline.storyBaselineId,
              worldOrdinal: 2_147_483_647,
            }),
            window.narrativeOS.narrative.getPlotPlan({ plotPlanVersionId: null, projectId }),
          ]);
          setWorldState(nextWorldState);
          setPlotPlan(nextPlotPlan);
        }
        setPhase('ready');
        return true;
      } catch {
        setPhase('error');
        return false;
      }
    },
    [
      projectId,
      updateBriefAgentWorkspace,
      updateStoryAgentWorkspace,
      updateStorylineAgentWorkspace,
      updatePlotAgentWorkspace,
      updateSceneAgentWorkspace,
      updateWorldAgentWorkspace,
    ],
  );

  useEffect(() => {
    void Promise.resolve().then(() => load());
  }, [load]);

  const entities = useMemo(() => worldState?.entities ?? [], [worldState]);
  const events = useMemo(() => worldState?.events ?? [], [worldState]);
  const relations = useMemo(
    () => worldState?.assertions.filter(isRelationAssertion) ?? [],
    [worldState],
  );
  const ontologyPredicateLabels = useMemo(
    () =>
      Object.fromEntries(
        ontology?.state !== 'ready'
          ? []
          : [
              ...ontology.release.relations.map(({ label, relationId }) => [relationId, label]),
              ...ontology.release.fields.map(({ fieldId, label }) => [fieldId, label]),
            ],
      ),
    [ontology],
  );
  const currentPlot = plotPlan?.currentVersion ?? null;
  const view = viewSelection.section === section ? viewSelection.view : defaultViewForSection();
  const contentWorldSection = worldSectionForContentSection(section);
  const worldSection =
    decisionSection === section ? 'decisions' : (contentWorldSection ?? 'overview');

  async function initialize(event: FormEvent): Promise<void> {
    event.preventDefault();
    const normalizedIdea = storyIdea.trim();
    if (normalizedIdea.length === 0 || !briefAgentRun.ready) return;
    setPhase('initializing');
    try {
      await window.narrativeOS.narrative.initialize({
        idempotencyKey: crypto.randomUUID(),
        logline: normalizedIdea,
        mode: 'original',
        projectId,
        title: '未命名故事',
      });
      const loaded = await load(false);
      if (!loaded) return;
      onSectionChange('setting');
      await briefAgentRun.sendInstruction(normalizedIdea);
    } catch {
      setPhase('error');
    }
  }

  async function activateStage(nextStage: StoryStage): Promise<void> {
    if (workflow === null || nextStage === workflow.activeStageId || workflowBusy) return;
    setWorkflowBusy(true);
    setWorkflowError(null);
    try {
      const next = await window.narrativeOS.narrative.activateStoryWorkflowStage({
        expectedWorkflowVersion: workflow.version,
        idempotencyKey: crypto.randomUUID(),
        projectId,
        stageId: nextStage,
      });
      setWorkflow(next);
      setStage(next.activeStageId);
      if (next.activeStageId === 'creative_brief' || next.activeStageId === 'story_core') {
        setViewSelection({ section, view: 'editor' });
      }
    } catch {
      setWorkflowError('阶段切换失败，请刷新当前工作流后重试。');
    } finally {
      setWorkflowBusy(false);
    }
  }

  async function requestValidationRepair(finding: StoryValidationFinding): Promise<boolean> {
    if (workflow === null || workflowBusy) return false;
    const repairStage = finding.remediation.stageId;
    const targetSection = sectionForStage(repairStage);
    setWorkflowBusy(true);
    setWorkflowError(null);
    try {
      let nextWorkflow = workflow;
      if (workflow.activeStageId !== repairStage) {
        nextWorkflow = await window.narrativeOS.narrative.activateStoryWorkflowStage({
          expectedWorkflowVersion: workflow.version,
          idempotencyKey: crypto.randomUUID(),
          projectId,
          stageId: repairStage,
        });
      }
      setWorkflow(nextWorkflow);
      setStage(nextWorkflow.activeStageId);
      setViewSelection({ section: targetSection, view: 'editor' });
      setDecisionSection(null);
      onSectionChange(targetSection);

      const started =
        repairStage === 'world_building'
          ? await worldAgentRun.sendInstruction(finding.remediation.instruction)
          : repairStage === 'plot_structure'
            ? await plotAgentRun.sendInstruction(finding.remediation.instruction)
            : await sceneAgentRun.sendInstruction(finding.remediation.instruction);
      if (!started) setWorkflowError('修复阶段已打开，但 AI 修订未启动，请检查右侧提示后重试。');
      return started;
    } catch {
      setWorkflowError('无法进入 Finding 对应的修复阶段，请刷新当前工作流后重试。');
      return false;
    } finally {
      setWorkflowBusy(false);
    }
  }

  async function completeStage(): Promise<void> {
    if (workflow === null || workflowBusy) return;
    setWorkflowBusy(true);
    setWorkflowError(null);
    try {
      let next = await window.narrativeOS.narrative.completeStoryWorkflowStage({
        expectedWorkflowVersion: workflow.version,
        idempotencyKey: crypto.randomUUID(),
        projectId,
        reason: `用户在故事工作台确认“${stageLabel(stage)}”阶段产物与门禁。`,
        stageId: stage,
      });
      if (stage === 'creative_brief') {
        next = await window.narrativeOS.narrative.activateStoryWorkflowStage({
          expectedWorkflowVersion: next.version,
          idempotencyKey: crypto.randomUUID(),
          projectId,
          stageId: 'story_core',
        });
        setViewSelection({ section, view: 'editor' });
      }
      setWorkflow(next);
      setStage(next.activeStageId);
    } catch {
      setWorkflowError('当前阶段尚未满足完成条件，请先处理左侧的必要项。');
    } finally {
      setWorkflowBusy(false);
    }
  }

  async function reviewBriefCandidate(action: 'adopt' | 'reject'): Promise<void> {
    const candidate = briefAgentWorkspace.latestCandidate;
    if (
      candidate === null ||
      candidate.status !== 'pending' ||
      briefAgentWorkspace.reviewReadiness.state !== 'actionable'
    )
      return;
    setBriefReviewBusy(true);
    setWorkflowError(null);
    try {
      if (action === 'adopt') {
        const result = await window.narrativeOS.narrative.adoptCreativeBriefAgentCandidate({
          candidateId: candidate.candidateId,
          idempotencyKey: crypto.randomUUID(),
          projectId,
        });
        updateBriefAgentWorkspace(result.workspace);
        await load();
      } else {
        updateBriefAgentWorkspace(
          await window.narrativeOS.narrative.rejectCreativeBriefAgentCandidate({
            candidateId: candidate.candidateId,
            idempotencyKey: crypto.randomUUID(),
            projectId,
          }),
        );
      }
    } catch {
      setWorkflowError(
        action === 'adopt' ? '采用失败：目标分类版本可能已经变化。' : '拒绝候选失败。',
      );
    } finally {
      setBriefReviewBusy(false);
    }
  }

  async function selectBriefDecision(decisionId: string, optionId: string): Promise<void> {
    if (briefAgentRunning || !isActionableStoryDecision(briefAgentWorkspace, decisionId)) return;
    const decision = briefAgentWorkspace.decisions.find(
      (item) => item.decisionId === decisionId && item.status === 'pending',
    );
    const option = decision?.options.find((item) => item.optionId === optionId);
    if (decision === undefined || option === undefined) return;
    await briefAgentRun.sendInstruction(
      createCreativeDecisionSelectionInstruction(decision, option),
    );
  }

  async function reviewStoryCoreCandidate(action: 'adopt' | 'reject'): Promise<void> {
    const candidate = storyAgentWorkspace.latestCandidate;
    if (
      candidate === null ||
      candidate.status !== 'pending' ||
      storyAgentWorkspace.reviewReadiness.state !== 'actionable'
    )
      return;
    setStoryCoreReviewBusy(true);
    setWorkflowError(null);
    try {
      if (action === 'adopt') {
        const result = await window.narrativeOS.narrative.adoptStoryAgentCandidate({
          candidateId: candidate.candidateId,
          idempotencyKey: crypto.randomUUID(),
          projectId,
        });
        updateStoryAgentWorkspace(result.workspace);
        await load();
      } else {
        updateStoryAgentWorkspace(
          await window.narrativeOS.narrative.rejectStoryAgentCandidate({
            candidateId: candidate.candidateId,
            idempotencyKey: crypto.randomUUID(),
            projectId,
          }),
        );
      }
    } catch {
      setWorkflowError(action === 'adopt' ? '采用失败：故事基线可能已经变化。' : '放弃候选失败。');
    } finally {
      setStoryCoreReviewBusy(false);
    }
  }

  async function selectStoryCoreDecision(decisionId: string, optionId: string): Promise<void> {
    if (storyAgentRunning || !isActionableStoryDecision(storyAgentWorkspace, decisionId)) return;
    const decision = storyAgentWorkspace.decisions.find(
      (item) => item.decisionId === decisionId && item.status === 'pending',
    );
    const option = decision?.options.find((item) => item.optionId === optionId);
    if (decision === undefined || option === undefined) return;
    await storyAgentRun.sendInstruction(
      createStoryCoreDecisionSelectionInstruction(decision, option),
    );
  }

  async function reviewWorldCandidate(action: 'adopt' | 'reject'): Promise<void> {
    const candidate = worldAgentWorkspace.latestCandidate;
    if (
      candidate === null ||
      candidate.status !== 'pending' ||
      worldAgentWorkspace.reviewReadiness.state !== 'actionable'
    )
      return;
    setWorldReviewBusy(true);
    setWorkflowError(null);
    try {
      if (action === 'adopt') {
        const result = await window.narrativeOS.narrative.adoptStoryStageAgentCandidate({
          candidateId: candidate.candidateId,
          idempotencyKey: crypto.randomUUID(),
          projectId,
          stageId: 'world_building',
        });
        updateWorldAgentWorkspace(result.workspace);
        await load();
      } else {
        updateWorldAgentWorkspace(
          await window.narrativeOS.narrative.rejectStoryStageAgentCandidate({
            candidateId: candidate.candidateId,
            idempotencyKey: crypto.randomUUID(),
            projectId,
            stageId: 'world_building',
          }),
        );
      }
    } catch (error) {
      setWorkflowError(
        action === 'adopt'
          ? error instanceof Error
            ? error.message
            : '采用失败：人物与世界候选未通过校验。'
          : '放弃候选失败。',
      );
    } finally {
      setWorldReviewBusy(false);
    }
  }

  async function selectWorldDecision(decisionId: string, optionId: string): Promise<void> {
    if (worldAgentRunning || !isActionableStoryDecision(worldAgentWorkspace, decisionId)) return;
    const decision = worldAgentWorkspace.decisions.find(
      (item) => item.decisionId === decisionId && item.status === 'pending',
    );
    const option = decision?.options.find((item) => item.optionId === optionId);
    if (decision === undefined || option === undefined) return;
    await worldAgentRun.sendInstruction(createWorldDecisionSelectionInstruction(decision, option));
  }

  async function reviewStorylineCandidate(action: 'adopt' | 'reject'): Promise<void> {
    const candidate = storylineAgentWorkspace.latestCandidate;
    if (
      candidate === null ||
      candidate.status !== 'pending' ||
      storylineAgentWorkspace.reviewReadiness.state !== 'actionable'
    )
      return;
    setStorylineReviewBusy(true);
    setWorkflowError(null);
    try {
      if (action === 'adopt') {
        const result = await window.narrativeOS.narrative.adoptStoryStageAgentCandidate({
          candidateId: candidate.candidateId,
          idempotencyKey: crypto.randomUUID(),
          projectId,
          stageId: 'storyline',
        });
        updateStorylineAgentWorkspace(result.workspace);
        await load();
      } else {
        updateStorylineAgentWorkspace(
          await window.narrativeOS.narrative.rejectStoryStageAgentCandidate({
            candidateId: candidate.candidateId,
            idempotencyKey: crypto.randomUUID(),
            projectId,
            stageId: 'storyline',
          }),
        );
      }
    } catch (error) {
      setWorkflowError(
        action === 'adopt'
          ? error instanceof Error
            ? error.message
            : '采用失败：故事线候选未通过因果或状态校验。'
          : '放弃候选失败。',
      );
    } finally {
      setStorylineReviewBusy(false);
    }
  }

  async function selectStorylineDecision(decisionId: string, optionId: string): Promise<void> {
    if (storylineAgentRunning || !isActionableStoryDecision(storylineAgentWorkspace, decisionId))
      return;
    const decision = storylineAgentWorkspace.decisions.find(
      (item) => item.decisionId === decisionId && item.status === 'pending',
    );
    const option = decision?.options.find((item) => item.optionId === optionId);
    if (decision === undefined || option === undefined) return;
    await storylineAgentRun.sendInstruction(
      createStorylineDecisionSelectionInstruction(decision, option),
    );
  }

  async function reviewPlotCandidate(action: 'adopt' | 'reject'): Promise<void> {
    const candidate = plotAgentWorkspace.latestCandidate;
    if (
      candidate === null ||
      candidate.status !== 'pending' ||
      plotAgentWorkspace.reviewReadiness.state !== 'actionable'
    )
      return;
    setPlotReviewBusy(true);
    setWorkflowError(null);
    try {
      if (action === 'adopt') {
        const result = await window.narrativeOS.narrative.adoptStoryPlotStageAgentCandidate({
          candidateId: candidate.candidateId,
          idempotencyKey: crypto.randomUUID(),
          projectId,
          stageId: 'plot_structure',
        });
        updatePlotAgentWorkspace(result.workspace);
        await load();
      } else {
        updatePlotAgentWorkspace(
          await window.narrativeOS.narrative.rejectStoryPlotStageAgentCandidate({
            candidateId: candidate.candidateId,
            idempotencyKey: crypto.randomUUID(),
            projectId,
            stageId: 'plot_structure',
          }),
        );
      }
    } catch (error) {
      setWorkflowError(
        action === 'adopt'
          ? error instanceof Error
            ? error.message
            : '采用失败：剧情结构候选未通过版本或引用校验。'
          : '放弃候选失败。',
      );
    } finally {
      setPlotReviewBusy(false);
    }
  }

  async function selectPlotDecision(decisionId: string, optionId: string): Promise<void> {
    if (plotAgentRunning || !isActionableStoryDecision(plotAgentWorkspace, decisionId)) return;
    const decision = plotAgentWorkspace.decisions.find(
      (item) => item.decisionId === decisionId && item.status === 'pending',
    );
    const option = decision?.options.find((item) => item.optionId === optionId);
    if (decision === undefined || option === undefined) return;
    await plotAgentRun.sendInstruction(createPlotDecisionSelectionInstruction(decision, option));
  }

  async function reviewSceneCandidate(action: 'adopt' | 'reject'): Promise<void> {
    const candidate = sceneAgentWorkspace.latestCandidate;
    if (
      candidate === null ||
      candidate.status !== 'pending' ||
      candidate.content.stageId !== 'scene_planning' ||
      sceneAgentWorkspace.reviewReadiness.state !== 'actionable'
    )
      return;
    setSceneReviewBusy(true);
    setWorkflowError(null);
    try {
      if (action === 'adopt') {
        const result = await window.narrativeOS.narrative.adoptStoryPlotStageAgentCandidate({
          candidateId: candidate.candidateId,
          idempotencyKey: crypto.randomUUID(),
          projectId,
          stageId: 'scene_planning',
        });
        updateSceneAgentWorkspace(result.workspace);
        await load();
      } else {
        updateSceneAgentWorkspace(
          await window.narrativeOS.narrative.rejectStoryPlotStageAgentCandidate({
            candidateId: candidate.candidateId,
            idempotencyKey: crypto.randomUUID(),
            projectId,
            stageId: 'scene_planning',
          }),
        );
      }
    } catch (error) {
      setWorkflowError(
        action === 'adopt'
          ? error instanceof Error
            ? error.message
            : '采用失败：场景候选未通过版本、顺序或引用校验。'
          : '放弃候选失败。',
      );
    } finally {
      setSceneReviewBusy(false);
    }
  }

  async function selectSceneDecision(decisionId: string, optionId: string): Promise<void> {
    if (sceneAgentRunning || !isActionableStoryDecision(sceneAgentWorkspace, decisionId)) return;
    const decision = sceneAgentWorkspace.decisions.find(
      (item) => item.decisionId === decisionId && item.status === 'pending',
    );
    const option = decision?.options.find((item) => item.optionId === optionId);
    if (decision === undefined || option === undefined) return;
    await sceneAgentRun.sendInstruction(createSceneDecisionSelectionInstruction(decision, option));
  }

  if (phase === 'loading') {
    return (
      <section className="story-workspace story-workspace--state" aria-live="polite">
        <span className="project-state-panel__spinner" aria-hidden="true" />
        <strong>正在打开故事工作台</strong>
        <p>正在整理作品内容和创作进度。</p>
      </section>
    );
  }

  const candidateWorkingTitle =
    briefAgentWorkspace.latestCandidate?.content.creativeSetting?.workingTitle;
  const hasPendingCreativeSetting = hasActionableStoryCandidate(briefAgentWorkspace);
  const visibleTitle =
    phase === 'error'
      ? '读取失败'
      : (candidateWorkingTitle ?? overview?.currentStoryDesign.title ?? '尚未建立');

  const activeWorkflowStage = workflow?.stages.find((item) => item.isActive) ?? null;
  const recommendedWorkflowStage =
    workflow?.stages.find((item) => item.readiness === 'stale' || item.readiness === 'ready') ??
    workflow?.stages.find((item) => item.readiness !== 'complete') ??
    activeWorkflowStage;
  const activeFinalizationStageId =
    activeWorkflowStage?.readiness !== 'complete' &&
    (activeWorkflowStage?.stageId === 'validation' ||
      activeWorkflowStage?.stageId === 'script_handoff')
      ? activeWorkflowStage.stageId
      : null;
  const recommendedFinalizationStageId =
    recommendedWorkflowStage?.stageId === 'validation' ||
    recommendedWorkflowStage?.stageId === 'script_handoff'
      ? recommendedWorkflowStage.stageId
      : null;
  const contentStageId =
    section === 'diagnostics' &&
    (activeFinalizationStageId !== null || recommendedFinalizationStageId !== null)
      ? (activeFinalizationStageId ?? recommendedFinalizationStageId ?? stage)
      : stageForSection(section, workflow?.activeStageId ?? stage);
  const finalizationStageId =
    section === 'diagnostics' &&
    (contentStageId === 'validation' || contentStageId === 'script_handoff')
      ? contentStageId
      : null;
  const selectedWorkflowStage =
    workflow?.stages.find((item) => item.stageId === contentStageId) ?? null;
  const canComplete =
    selectedWorkflowStage !== null &&
    selectedWorkflowStage.isActive &&
    selectedWorkflowStage.readiness !== 'blocked' &&
    selectedWorkflowStage.readiness !== 'complete';
  const assertions = worldState?.assertions ?? [];
  const counts = calculateStoryWorkbenchCounts({
    assertions,
    briefWorkspace: briefAgentWorkspace,
    entities,
    events,
    plotPlan,
    plotWorkspace: plotAgentWorkspace,
    sceneWorkspace: sceneAgentWorkspace,
    storyWorkspace: storyAgentWorkspace,
    storylineWorkspace: storylineAgentWorkspace,
    workflow,
    worldWorkspace: worldAgentWorkspace,
  });
  const sectionStageIsActive = selectedWorkflowStage?.isActive ?? false;
  const canActivateSelectedStage =
    selectedWorkflowStage !== null &&
    !selectedWorkflowStage.isActive &&
    selectedWorkflowStage.requirements.every(
      ({ kind, requirementId, satisfied }) =>
        kind !== 'hard' || !requirementId.endsWith('.previous') || satisfied,
    );
  const stageBlockedReason = sectionStageIsActive
    ? null
    : canActivateSelectedStage
      ? `「${selectedWorkflowStage?.label ?? '当前内容'}」尚未进入创作。点击“在此继续创作”后即可开始。`
      : `请先完成「${recommendedWorkflowStage?.label ?? '当前创作阶段'}」，再进入「${selectedWorkflowStage?.label ?? '当前内容'}」创作。这里仍可查看已有正式内容。`;

  function selectStorySection(nextSection: StoryWorkspaceSection): void {
    onSectionChange(nextSection);
    if (isCompactOutlineViewport()) setOutlineOpen(false);
  }

  function renderStoryEditor(
    editorStage: StoryStage,
    sections?: {
      readonly brief?: CreativeSettingSection;
      readonly core?: StoryCoreSection;
      readonly world?: WorldWorkbenchSection;
    },
  ): React.ReactNode {
    return (
      <StoryEditor
        briefAgentWorkspace={briefAgentWorkspace}
        briefDecisionBusy={briefAgentRun.busy || briefAgentRunning}
        briefDecisionError={briefAgentRun.error}
        briefReviewBusy={briefReviewBusy}
        briefSection={sections?.brief ?? briefSection}
        classification={classification}
        entities={entities}
        events={events}
        onBriefCandidateReview={reviewBriefCandidate}
        onBriefDecisionSelect={selectBriefDecision}
        onStoryCoreCandidateReview={reviewStoryCoreCandidate}
        onStoryCoreDecisionSelect={selectStoryCoreDecision}
        onStoryCoreGenerate={() =>
          storyAgentRun.sendInstruction(DEFAULT_STORY_CORE_INSTRUCTION).then(() => undefined)
        }
        onWorldCandidateReview={reviewWorldCandidate}
        onWorldDecisionSelect={selectWorldDecision}
        onWorldGenerate={() =>
          worldAgentRun.sendInstruction(DEFAULT_WORLD_INSTRUCTION).then(() => undefined)
        }
        onStorylineCandidateReview={reviewStorylineCandidate}
        onStorylineDecisionSelect={selectStorylineDecision}
        onStorylineGenerate={() =>
          storylineAgentRun.sendInstruction(DEFAULT_STORYLINE_INSTRUCTION).then(() => undefined)
        }
        onPlotCandidateReview={reviewPlotCandidate}
        onPlotDecisionSelect={selectPlotDecision}
        onPlotGenerate={() =>
          plotAgentRun.sendInstruction(DEFAULT_PLOT_STRUCTURE_INSTRUCTION).then(() => undefined)
        }
        onSceneCandidateReview={reviewSceneCandidate}
        onSceneDecisionSelect={selectSceneDecision}
        onSceneGenerate={() =>
          sceneAgentRun.sendInstruction(DEFAULT_SCENE_PLANNING_INSTRUCTION).then(() => undefined)
        }
        overview={overview}
        predicateLabels={ontologyPredicateLabels}
        plotPlan={plotPlan}
        plotAgentDecisionBusy={plotAgentRun.busy || plotAgentRunning}
        plotAgentDecisionError={plotAgentRun.error}
        plotAgentWorkspace={plotAgentWorkspace}
        plotReviewBusy={plotReviewBusy}
        sceneAgentDecisionBusy={sceneAgentRun.busy || sceneAgentRunning}
        sceneAgentDecisionError={sceneAgentRun.error}
        sceneAgentWorkspace={sceneAgentWorkspace}
        sceneReviewBusy={sceneReviewBusy}
        stage={editorStage}
        storyAgentDecisionBusy={storyAgentRun.busy || storyAgentRunning}
        storyAgentDecisionError={storyAgentRun.error}
        storyAgentWorkspace={storyAgentWorkspace}
        storyCoreReviewBusy={storyCoreReviewBusy}
        storyCoreSection={sections?.core ?? storyCoreSection}
        storylineAgentDecisionBusy={storylineAgentRun.busy || storylineAgentRunning}
        storylineAgentDecisionError={storylineAgentRun.error}
        storylineAgentWorkspace={storylineAgentWorkspace}
        stageBlockedReason={stageBlockedReason}
        storylineReviewBusy={storylineReviewBusy}
        worldAgentDecisionBusy={worldAgentRun.busy || worldAgentRunning}
        worldAgentDecisionError={worldAgentRun.error}
        worldAgentWorkspace={worldAgentWorkspace}
        worldReviewBusy={worldReviewBusy}
        worldSection={sections?.world ?? worldSection}
        worldState={worldState}
      />
    );
  }

  return (
    <section className="story-workspace" aria-labelledby="story-workspace-title">
      <header className="story-toolbar">
        <div className="story-toolbar__title">
          <span>故事</span>
          <strong id="story-workspace-title">{visibleTitle}</strong>
          <small>
            {phase === 'error'
              ? '可以重新加载'
              : overview === null
                ? '还没有开始创作'
                : hasPendingCreativeSetting
                  ? 'AI 草稿等待确认'
                  : `${overview.mode === 'adaptation' ? '改编作品' : '原创作品'} · 已保存第 ${overview.currentStoryBaseline.version} 版`}
          </small>
          {workflow === null ? null : (
            <span className="story-toolbar__progress">
              {counts.pending > 0
                ? '整体结构已建立 · 继续确认草稿'
                : workflow.progress.completed === workflow.progress.total
                  ? '整体故事已建立'
                  : `已完成 ${workflow.progress.completed}/${workflow.progress.total} 步 · 当前完善 ${recommendedWorkflowStage?.label ?? '故事内容'}`}
            </span>
          )}
        </div>
        <div className="story-toolbar__actions">
          <WorkbenchPanelToggle
            controls="story-content-directory"
            label="内容目录"
            onToggle={() => setOutlineOpen(!outlineOpen)}
            open={outlineOpen}
            panel="outline"
          />
          {counts.pending > 0 ? (
            <span className="story-toolbar__pending">{counts.pending} 项待确认</span>
          ) : null}
          {sectionStageIsActive && canComplete ? (
            <button
              className="primary-button"
              disabled={workflowBusy}
              onClick={() => void completeStage()}
              title="确认当前正式产物"
              type="button"
            >
              {workflowBusy
                ? '处理中'
                : `确认「${selectedWorkflowStage?.label ?? stageLabel(stage)}」`}
            </button>
          ) : !sectionStageIsActive &&
            (isContentSection(section) || finalizationStageId !== null) &&
            canActivateSelectedStage ? (
            <button
              className="secondary-button"
              disabled={workflowBusy}
              onClick={() => void activateStage(selectedWorkflowStage.stageId)}
              type="button"
            >
              在此继续创作
            </button>
          ) : recommendedWorkflowStage === null ? null : (
            <button
              className="secondary-button"
              onClick={() => selectStorySection(sectionForStage(recommendedWorkflowStage.stageId))}
              type="button"
            >
              继续完善「{recommendedWorkflowStage.label}」
            </button>
          )}
          {overview === null ? null : (
            <WorkbenchPanelToggle
              attentionCount={counts.pending}
              controls="story-ai-partner"
              label="AI 创作伙伴"
              onToggle={() => setAssistantOpen(!assistantOpen)}
              open={assistantOpen}
              panel="assistant"
            />
          )}
        </div>
      </header>

      <div
        className={`story-layout${outlineOpen ? ' is-outline-open' : ''}${assistantOpen ? ' is-assistant-open' : ''}`}
      >
        {outlineOpen ? (
          <StoryWorkbenchDirectory
            counts={counts}
            id="story-content-directory"
            onSectionChange={selectStorySection}
            overview={overview}
            section={section}
            workflow={workflow}
          />
        ) : null}

        <main className="story-canvas" aria-label="故事创作画布">
          <div className="story-canvas__toolbar">
            {section === 'setting' ? (
              <StorySubsectionSwitcher
                items={[
                  { id: 'document', label: '设定稿' },
                  { id: 'research', label: '调研依据' },
                  { id: 'questions', label: '创作决策' },
                ]}
                onChange={(id) => setBriefSection(id as CreativeSettingSection)}
                selected={briefSection}
              />
            ) : section === 'core' ? (
              <StorySubsectionSwitcher
                items={[
                  { id: 'document', label: '核心稿' },
                  { id: 'decisions', label: '创作决策' },
                ]}
                onChange={(id) => setStoryCoreSection(id as StoryCoreSection)}
                selected={storyCoreSection}
              />
            ) : availableViews(section).length === 0 ? (
              <strong>{sectionLabel(section)}</strong>
            ) : (
              <div className="story-view-switcher" aria-label="故事视图" role="tablist">
                {views
                  .filter((item) => availableViews(section).includes(item.id))
                  .map((item) => (
                    <button
                      aria-selected={view === item.id}
                      key={item.id}
                      onClick={() => {
                        setViewSelection({ section, view: item.id });
                        if (item.id === 'editor') setDecisionSection(null);
                      }}
                      role="tab"
                      type="button"
                    >
                      <ViewIcon view={item.id} />
                      {item.label}
                    </button>
                  ))}
                {section === 'characters' || section === 'world' || section === 'relations' ? (
                  <button
                    aria-selected={view === 'editor' && worldSection === 'decisions'}
                    onClick={() => {
                      setViewSelection({ section, view: 'editor' });
                      setDecisionSection(section);
                    }}
                    role="tab"
                    type="button"
                  >
                    <ListTree aria-hidden="true" size={13} />
                    创作决策
                  </button>
                ) : null}
              </div>
            )}
            <span>
              {overview === null
                ? '写下想法，AI 会从这里开始'
                : section === 'setting'
                  ? targetClassificationVersionLabel(classification) === '分类待确认'
                    ? '作品方向等待确认'
                    : '作品方向已确认'
                  : '当前已确认内容'}
            </span>
          </div>

          <div className="story-canvas__body">
            {phase === 'error' ? (
              <StoryError onRetry={() => void load()} />
            ) : overview === null ? (
              <StoryInitializer
                aiError={briefAgentRun.error}
                aiReady={briefAgentRun.ready}
                initializing={phase === 'initializing'}
                idea={storyIdea}
                onIdeaChange={setStoryIdea}
                onSubmit={initialize}
              />
            ) : section === 'overview' ? (
              <StoryOverviewCanvas
                counts={counts}
                onSectionChange={onSectionChange}
                overview={overview}
                workflow={workflow}
              />
            ) : section === 'review' ? (
              <StoryReviewCanvas
                briefWorkspace={briefAgentWorkspace}
                onSectionChange={onSectionChange}
                storyWorkspace={storyAgentWorkspace}
                storylineWorkspace={storylineAgentWorkspace}
                plotWorkspace={plotAgentWorkspace}
                sceneWorkspace={sceneAgentWorkspace}
                workflow={workflow}
                worldWorkspace={worldAgentWorkspace}
              />
            ) : section === 'diagnostics' ? (
              finalizationStageId === null ? (
                <StoryDiagnosticsCanvas workflow={workflow} />
              ) : (
                <StoryFinalizationPanel
                  isActive={selectedWorkflowStage?.isActive ?? false}
                  onChanged={async () => {
                    await load();
                  }}
                  onRequestRepair={requestValidationRepair}
                  overview={overview}
                  plotPlan={plotPlan}
                  projectId={projectId}
                  stageId={finalizationStageId}
                />
              )
            ) : section === 'history' ? (
              <StoryHistoryCanvas
                briefWorkspace={briefAgentWorkspace}
                overview={overview}
                storyWorkspace={storyAgentWorkspace}
                storylineWorkspace={storylineAgentWorkspace}
                plotWorkspace={plotAgentWorkspace}
                sceneWorkspace={sceneAgentWorkspace}
                workflow={workflow}
                worldWorkspace={worldAgentWorkspace}
              />
            ) : view === 'graph' ? (
              <StoryGraph
                entities={entities}
                events={events}
                relations={relations}
                workspace={section === 'storyline' ? storylineAgentWorkspace : null}
              />
            ) : view === 'timeline' ? (
              <StoryTimeline
                events={events}
                plotPlan={plotPlan}
                workspace={section === 'storyline' ? storylineAgentWorkspace : null}
              />
            ) : view === 'board' ? (
              <StoryBoard plotPlan={plotPlan} />
            ) : (
              renderStoryEditor(contentStageId)
            )}
          </div>
        </main>

        {assistantOpen ? (
          <WorkbenchPanelBackdrop onDismiss={() => setAssistantOpen(false)} panel="assistant" />
        ) : outlineOpen ? (
          <WorkbenchPanelBackdrop onDismiss={() => setOutlineOpen(false)} panel="outline" />
        ) : null}

        {assistantOpen && overview !== null ? (
          <WorkbenchAssistantDock
            ariaLabel="故事创作辅助"
            className="story-assistant"
            contextLabel={selectedWorkflowStage?.label ?? '当前故事'}
            id="story-ai-partner"
            onClose={() => setAssistantOpen(false)}
          >
            <div className="story-assistant__content">
              <StoryAssistantContent
                briefAgentWorkspace={briefAgentWorkspace}
                briefAgentError={briefAgentRun.error}
                briefAgentSendBusy={briefAgentRun.busy}
                currentStageLabel={recommendedWorkflowStage?.label ?? null}
                onBriefAgentWorkspaceChange={updateBriefAgentWorkspace}
                onBriefAgentSendInstruction={briefAgentRun.sendInstruction}
                onPlotAgentSendInstruction={plotAgentRun.sendInstruction}
                onPlotAgentWorkspaceChange={updatePlotAgentWorkspace}
                onSceneAgentSendInstruction={sceneAgentRun.sendInstruction}
                onSceneAgentWorkspaceChange={updateSceneAgentWorkspace}
                overview={overview}
                plotAgentError={plotAgentRun.error}
                plotAgentSendBusy={plotAgentRun.busy}
                plotAgentWorkspace={plotAgentWorkspace}
                projectId={projectId}
                stage={selectedWorkflowStage}
                storyAgentError={storyAgentRun.error}
                storyAgentSendBusy={storyAgentRun.busy}
                storyAgentWorkspace={storyAgentWorkspace}
                sceneAgentError={sceneAgentRun.error}
                sceneAgentSendBusy={sceneAgentRun.busy}
                sceneAgentWorkspace={sceneAgentWorkspace}
                storylineAgentError={storylineAgentRun.error}
                storylineAgentSendBusy={storylineAgentRun.busy}
                storylineAgentWorkspace={storylineAgentWorkspace}
                onStoryAgentSendInstruction={storyAgentRun.sendInstruction}
                onStoryAgentWorkspaceChange={updateStoryAgentWorkspace}
                onStorylineAgentSendInstruction={storylineAgentRun.sendInstruction}
                onStorylineAgentWorkspaceChange={updateStorylineAgentWorkspace}
                onWorldAgentSendInstruction={worldAgentRun.sendInstruction}
                onWorldAgentWorkspaceChange={updateWorldAgentWorkspace}
                worldAgentError={worldAgentRun.error}
                worldAgentSendBusy={worldAgentRun.busy}
                worldAgentWorkspace={worldAgentWorkspace}
              />
            </div>
          </WorkbenchAssistantDock>
        ) : null}
      </div>

      <footer className="story-statusbar">
        <span>
          {counts.pending > 0
            ? `${counts.pending} 项草稿待确认`
            : workflow === null
              ? '创作进度暂不可用'
              : `已完成 ${workflow.progress.completed}/${workflow.progress.total} 步`}
        </span>
        <span>故事资料 · {entities.length} 个对象</span>
        <span>{events.length} 事件</span>
        <span>{relations.length} 关系</span>
        <span>
          {workflowError ??
            (currentPlot === null
              ? '剧情结构还未开始'
              : `剧情结构已保存第 ${currentPlot.version} 版`)}
        </span>
      </footer>
    </section>
  );
}

function StoryInitializer({
  aiError,
  aiReady,
  idea,
  initializing,
  onIdeaChange,
  onSubmit,
}: {
  readonly aiError: string | null;
  readonly aiReady: boolean;
  readonly idea: string;
  readonly initializing: boolean;
  readonly onIdeaChange: (value: string) => void;
  readonly onSubmit: (event: FormEvent) => Promise<void>;
}) {
  const canStart = aiReady && idea.trim().length > 0 && !initializing;
  return (
    <form className="story-initializer" onSubmit={(event) => void onSubmit(event)}>
      <div className="story-initializer__intro">
        <span className="story-initializer__icon">
          <Sparkles aria-hidden="true" size={20} />
        </span>
        <div>
          <small>从任何已有内容开始</small>
          <h2>粘贴一个片段，或说说你想做的场景</h2>
          <p>一句灵感、人物冲突或小说片段都可以。AI 会先理解素材，再和你一起搭出完整故事。</p>
        </div>
      </div>
      <label className="story-initializer__composer" htmlFor="story-initial-idea">
        <span>你的片段或想法</span>
        <textarea
          aria-label="你的片段或想法"
          autoFocus
          id="story-initial-idea"
          maxLength={500}
          onChange={(event) => onIdeaChange(event.target.value)}
          placeholder="例如：粘贴一小段小说；或描述一个场景——女儿整理父亲遗物时，发现他每年都在给一个不存在的人寄信……"
          required
          value={idea}
        />
        <small>{idea.length}/500</small>
      </label>
      <div className="story-initializer__promise" aria-label="AI 创作步骤">
        <span>
          <i>1</i>
          理解片段，整理已知内容与暂定方向
        </span>
        <span>
          <i>2</i>
          先搭出一版完整故事，让你看到整体
        </span>
        <span>
          <i>3</i>
          每次只确认一个关键选择，再逐步细化
        </span>
      </div>
      {aiError !== null && !initializing ? (
        <p className="story-initializer__error" role="status">
          {aiError}
        </p>
      ) : null}
      <div className="story-initializer__actions">
        <small>
          {initializing
            ? '正在建立作品并请 AI 分析…'
            : aiReady
              ? 'AI 会先给出可修改的草稿，只有你确认后才会保存为正式内容。'
              : '正在准备 AI…'}
        </small>
        <button className="primary-button" disabled={!canStart} type="submit">
          {initializing ? '正在开始' : '开始创作'}
        </button>
      </div>
    </form>
  );
}

function StoryEditor({
  briefAgentWorkspace,
  briefDecisionBusy,
  briefDecisionError,
  briefReviewBusy,
  briefSection,
  classification,
  entities,
  events,
  onBriefCandidateReview,
  onBriefDecisionSelect,
  onStoryCoreCandidateReview,
  onStoryCoreDecisionSelect,
  onStoryCoreGenerate,
  onStorylineCandidateReview,
  onStorylineDecisionSelect,
  onStorylineGenerate,
  onPlotCandidateReview,
  onPlotDecisionSelect,
  onPlotGenerate,
  onSceneCandidateReview,
  onSceneDecisionSelect,
  onSceneGenerate,
  onWorldCandidateReview,
  onWorldDecisionSelect,
  onWorldGenerate,
  overview,
  predicateLabels,
  plotPlan,
  plotAgentDecisionBusy,
  plotAgentDecisionError,
  plotAgentWorkspace,
  plotReviewBusy,
  sceneAgentDecisionBusy,
  sceneAgentDecisionError,
  sceneAgentWorkspace,
  sceneReviewBusy,
  stage,
  storyAgentDecisionBusy,
  storyAgentDecisionError,
  storyAgentWorkspace,
  storyCoreReviewBusy,
  storyCoreSection,
  storylineAgentDecisionBusy,
  storylineAgentDecisionError,
  storylineAgentWorkspace,
  stageBlockedReason,
  storylineReviewBusy,
  worldState,
  worldAgentDecisionBusy,
  worldAgentDecisionError,
  worldAgentWorkspace,
  worldReviewBusy,
  worldSection,
}: {
  readonly briefAgentWorkspace: CreativeBriefAgentWorkspace;
  readonly briefDecisionBusy: boolean;
  readonly briefDecisionError: string | null;
  readonly briefReviewBusy: boolean;
  readonly briefSection: CreativeSettingSection;
  readonly classification: CreativeClassificationSnapshot | null;
  readonly entities: readonly StoryEntityVersion[];
  readonly events: readonly StoryEventVersion[];
  readonly onBriefCandidateReview: (action: 'adopt' | 'reject') => Promise<void>;
  readonly onBriefDecisionSelect: (decisionId: string, optionId: string) => Promise<void>;
  readonly onStoryCoreCandidateReview: (action: 'adopt' | 'reject') => Promise<void>;
  readonly onStoryCoreDecisionSelect: (decisionId: string, optionId: string) => Promise<void>;
  readonly onStoryCoreGenerate: () => Promise<void>;
  readonly onStorylineCandidateReview: (action: 'adopt' | 'reject') => Promise<void>;
  readonly onStorylineDecisionSelect: (decisionId: string, optionId: string) => Promise<void>;
  readonly onStorylineGenerate: () => Promise<void>;
  readonly onPlotCandidateReview: (action: 'adopt' | 'reject') => Promise<void>;
  readonly onPlotDecisionSelect: (decisionId: string, optionId: string) => Promise<void>;
  readonly onPlotGenerate: () => Promise<void>;
  readonly onSceneCandidateReview: (action: 'adopt' | 'reject') => Promise<void>;
  readonly onSceneDecisionSelect: (decisionId: string, optionId: string) => Promise<void>;
  readonly onSceneGenerate: () => Promise<void>;
  readonly onWorldCandidateReview: (action: 'adopt' | 'reject') => Promise<void>;
  readonly onWorldDecisionSelect: (decisionId: string, optionId: string) => Promise<void>;
  readonly onWorldGenerate: () => Promise<void>;
  readonly overview: NarrativeOverview | null;
  readonly predicateLabels: Readonly<Record<string, string>>;
  readonly plotPlan: PlotPlanSnapshot | null;
  readonly plotAgentDecisionBusy: boolean;
  readonly plotAgentDecisionError: string | null;
  readonly plotAgentWorkspace: StoryPlotStageAgentWorkspace;
  readonly plotReviewBusy: boolean;
  readonly sceneAgentDecisionBusy: boolean;
  readonly sceneAgentDecisionError: string | null;
  readonly sceneAgentWorkspace: StoryPlotStageAgentWorkspace;
  readonly sceneReviewBusy: boolean;
  readonly stage: StoryStage;
  readonly storyAgentDecisionBusy: boolean;
  readonly storyAgentDecisionError: string | null;
  readonly storyAgentWorkspace: StoryAgentWorkspace;
  readonly storyCoreReviewBusy: boolean;
  readonly storyCoreSection: StoryCoreSection;
  readonly storylineAgentDecisionBusy: boolean;
  readonly storylineAgentDecisionError: string | null;
  readonly storylineAgentWorkspace: StoryStageAgentWorkspace;
  readonly stageBlockedReason: string | null;
  readonly storylineReviewBusy: boolean;
  readonly worldState: WorldStateSnapshot | null;
  readonly worldAgentDecisionBusy: boolean;
  readonly worldAgentDecisionError: string | null;
  readonly worldAgentWorkspace: StoryStageAgentWorkspace;
  readonly worldReviewBusy: boolean;
  readonly worldSection: WorldWorkbenchSection;
}) {
  if (overview === null)
    return (
      <StoryEmpty
        icon={<Sparkles size={24} />}
        title="还没有开始创作"
        text="回到故事总览，写下你现在想到的内容。"
      />
    );
  if (stage === 'creative_brief') {
    return (
      <CreativeSettingCanvas
        agentWorkspace={briefAgentWorkspace}
        classification={classification}
        decisionBusy={briefDecisionBusy}
        decisionError={briefDecisionError}
        onCandidateReview={onBriefCandidateReview}
        onDecisionSelect={onBriefDecisionSelect}
        overview={overview}
        reviewBusy={briefReviewBusy}
        section={briefSection}
      />
    );
  }
  if (stage === 'story_core') {
    return (
      <StoryCoreCanvas
        blockedReason={stageBlockedReason}
        decisionBusy={storyAgentDecisionBusy}
        decisionError={storyAgentDecisionError}
        onCandidateReview={onStoryCoreCandidateReview}
        onDecisionSelect={onStoryCoreDecisionSelect}
        onGenerate={onStoryCoreGenerate}
        onSectionChange={() => undefined}
        overview={overview}
        reviewBusy={storyCoreReviewBusy}
        section={storyCoreSection}
        workspace={storyAgentWorkspace}
      />
    );
  }
  if (stage === 'world_building') {
    return (
      <WorldWorkbenchCanvas
        assertions={worldState?.assertions ?? []}
        blockedReason={stageBlockedReason}
        decisionBusy={worldAgentDecisionBusy}
        decisionError={worldAgentDecisionError}
        entities={entities}
        onCandidateReview={onWorldCandidateReview}
        onDecisionSelect={onWorldDecisionSelect}
        onGenerate={onWorldGenerate}
        onSectionChange={() => undefined}
        predicateLabels={predicateLabels}
        reviewBusy={worldReviewBusy}
        section={worldSection}
        workspace={worldAgentWorkspace}
      />
    );
  }
  if (stage === 'storyline') {
    return (
      <StorylineWorkbench
        blockedReason={stageBlockedReason}
        decisionBusy={storylineAgentDecisionBusy}
        decisionError={storylineAgentDecisionError}
        entities={entities}
        events={events}
        onCandidateReview={onStorylineCandidateReview}
        onDecisionSelect={onStorylineDecisionSelect}
        onGenerate={onStorylineGenerate}
        predicateLabels={predicateLabels}
        reviewBusy={storylineReviewBusy}
        workspace={storylineAgentWorkspace}
      />
    );
  }
  if (stage === 'plot_structure') {
    return (
      <PlotStructureWorkbench
        blockedReason={stageBlockedReason}
        decisionBusy={plotAgentDecisionBusy}
        decisionError={plotAgentDecisionError}
        onCandidateReview={onPlotCandidateReview}
        onDecisionSelect={onPlotDecisionSelect}
        onGenerate={onPlotGenerate}
        plotPlan={plotPlan}
        reviewBusy={plotReviewBusy}
        workspace={plotAgentWorkspace}
      />
    );
  }
  if (stage === 'scene_planning') {
    return (
      <ScenePlanningWorkbench
        blockedReason={stageBlockedReason}
        decisionBusy={sceneAgentDecisionBusy}
        decisionError={sceneAgentDecisionError}
        entities={entities}
        onCandidateReview={onSceneCandidateReview}
        onDecisionSelect={onSceneDecisionSelect}
        onGenerate={onSceneGenerate}
        plotPlan={plotPlan}
        reviewBusy={sceneReviewBusy}
        workspace={sceneAgentWorkspace}
      />
    );
  }
  if (stage === 'validation') {
    return <StoryValidation overview={overview} plotPlan={plotPlan} worldState={worldState} />;
  }
  return (
    <article className="story-document story-handoff">
      <header>
        <small>进入剧本创作</small>
        <h2>确认故事版本后，开始逐集写剧本</h2>
        <p>交接会锁定当前人物、剧情和场景，不会让后续 AI 静默改动已经确认的故事。</p>
      </header>
      <section className="story-handoff-chain">
        <span>故事第 {overview.currentStoryBaseline.version} 版</span>
        <i>→</i>
        <span>
          {plotPlan?.currentVersion === null || plotPlan === null
            ? '剧情结构待建立'
            : `剧情结构第 ${plotPlan.currentVersion.version} 版`}
        </span>
        <i>→</i>
        <span>剧本草稿</span>
      </section>
    </article>
  );
}

function StoryGraph({
  entities,
  events,
  relations,
  workspace,
}: {
  readonly entities: readonly StoryEntityVersion[];
  readonly events: readonly StoryEventVersion[];
  readonly relations: readonly RelationAssertion[];
  readonly workspace?: StoryStageAgentWorkspace | null;
}) {
  const candidate =
    workspace?.latestCandidate?.status === 'pending' &&
    workspace.reviewReadiness.state === 'actionable' &&
    workspace.latestCandidate.content.stageId === 'storyline'
      ? workspace.latestCandidate.content
      : null;
  const nodes = [
    ...entities.map((entity) => ({
      id: entity.storyEntityId,
      kind: entityTypeLabels[entity.entityTypeId],
      label: entity.displayName,
      type: 'entity' as const,
    })),
    ...events.map((event) => ({
      id: event.storyEventId,
      kind: eventTypeLabels[event.eventType],
      label: event.title,
      type: 'event' as const,
    })),
    ...(candidate?.events.map((event) => ({
      id: `candidate:${event.proposedEventKey}`,
      kind: '候选事件',
      label: event.title,
      type: 'candidate' as const,
    })) ?? []),
    ...(candidate?.eventRevisions.map((event) => ({
      id: `candidate:${event.storyEventId}`,
      kind: '候选修订',
      label: event.title,
      type: 'candidate' as const,
    })) ?? []),
  ];
  const nodePositions = new Map(
    nodes.map((node, index) => [node.id, graphPosition(index, nodes.length)]),
  );
  if (nodes.length === 0)
    return (
      <StoryEmpty
        icon={<Network size={26} />}
        title="知识图谱还没有节点"
        text="创建人物、地点、规则或事件后，它们会作为同一 Story Baseline 的另一种视图出现在这里。"
      />
    );
  return (
    <section className="story-graph" aria-label="故事知识图谱">
      <div className="story-graph__legend">
        <span>
          <i className="is-entity" />
          实体
        </span>
        <span>
          <i className="is-event" />
          事件
        </span>
        <span>{relations.length} 条正式关系</span>
      </div>
      <svg
        aria-hidden="true"
        className="story-graph__edges"
        preserveAspectRatio="none"
        viewBox="0 0 1000 620"
      >
        {relations.map((relation) => {
          const subject = nodePositions.get(storyNodeId(relation.subject));
          const object =
            relation.object.kind === 'entity'
              ? nodePositions.get(relation.object.storyEntityId)
              : nodePositions.get(relation.object.storyEventId);
          if (subject === undefined || object === undefined) return null;
          return (
            <line
              key={relation.assertionId}
              x1={subject.x * 10}
              x2={object.x * 10}
              y1={subject.y * 6.2}
              y2={object.y * 6.2}
            />
          );
        })}
        {candidate === null
          ? null
          : [...candidate.events, ...candidate.eventRevisions].flatMap((event) => {
              const targetId =
                'proposedEventKey' in event
                  ? `candidate:${event.proposedEventKey}`
                  : `candidate:${event.storyEventId}`;
              const target = nodePositions.get(targetId);
              if (target === undefined) return [];
              return event.causalPredecessors.flatMap((predecessor, index) => {
                const sourceId =
                  predecessor.kind === 'existing'
                    ? predecessor.storyEventId
                    : `candidate:${predecessor.proposedEventKey}`;
                const source = nodePositions.get(sourceId);
                if (source === undefined) return [];
                return [
                  <line
                    className="is-candidate"
                    key={`${sourceId}:${targetId}:${index}`}
                    x1={source.x * 10}
                    x2={target.x * 10}
                    y1={source.y * 6.2}
                    y2={target.y * 6.2}
                  />,
                ];
              });
            })}
      </svg>
      {nodes.slice(0, 18).map((node, index) => {
        const position = graphPosition(index, nodes.length);
        return (
          <article
            className={`story-graph-node story-graph-node--${node.type}`}
            key={node.id}
            style={{ left: `${position.x}%`, top: `${position.y}%` }}
          >
            <span>{node.kind}</span>
            <strong>{node.label}</strong>
          </article>
        );
      })}
      {relations.length > 0 ? (
        <div className="story-graph__relations">
          {relations.slice(0, 5).map((relation) => (
            <span key={relation.assertionId}>
              {nodeLabel(relation.subject, entities, events)}{' '}
              <strong>{relationLabel(relation.predicateDefinitionId)}</strong>{' '}
              {nodeLabel(relation.object, entities, events)}
            </span>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function StoryTimeline({
  events,
  plotPlan,
  workspace,
}: {
  readonly events: readonly StoryEventVersion[];
  readonly plotPlan: PlotPlanSnapshot | null;
  readonly workspace?: StoryStageAgentWorkspace | null;
}) {
  const items = [...events].sort(
    (left, right) => left.worldRange.startOrdinal - right.worldRange.startOrdinal,
  );
  const hasPendingCandidate =
    workspace?.latestCandidate?.content.stageId === 'storyline' &&
    workspace.latestCandidate.status === 'pending' &&
    workspace.reviewReadiness.state === 'actionable';
  if (items.length === 0 && !hasPendingCandidate)
    return (
      <StoryEmpty
        icon={<Clock3 size={24} />}
        title="时间线上还没有事件"
        text="这里会区分故事世界发生顺序与观众看到的叙事顺序。"
      />
    );
  return (
    <section className="story-timeline">
      <header>
        <div>
          <small>WORLD ORDER</small>
          <strong>故事世界时间</strong>
        </div>
        <span>
          {plotPlan?.currentVersion === null || plotPlan === null
            ? '剧情顺序尚未规划'
            : '可与剧情话语顺序对照'}
        </span>
      </header>
      {workspace?.latestCandidate?.content.stageId === 'storyline' &&
      workspace.latestCandidate.status === 'pending' &&
      workspace.reviewReadiness.state === 'actionable'
        ? [
            ...workspace.latestCandidate.content.events,
            ...workspace.latestCandidate.content.eventRevisions,
          ]
            .sort((left, right) => left.worldRange.startOrdinal - right.worldRange.startOrdinal)
            .map((event) => (
              <article
                className="is-candidate"
                key={'proposedEventKey' in event ? event.proposedEventKey : event.storyEventId}
              >
                <span>{event.worldRange.startOrdinal}</span>
                <i />
                <div>
                  <small>待采用 · {eventTypeLabels[event.eventType]}</small>
                  <h3>{event.title}</h3>
                  <p>{event.outcome}</p>
                </div>
              </article>
            ))
        : null}
      {items.map((event) => (
        <article key={event.storyEventId}>
          <span>{event.worldRange.startOrdinal}</span>
          <i />
          <div>
            <small>{eventTypeLabels[event.eventType]}</small>
            <h3>{event.title}</h3>
            <p>
              世界区间 {event.worldRange.startOrdinal} → {event.worldRange.endOrdinal ?? '持续'}
            </p>
          </div>
        </article>
      ))}
    </section>
  );
}

function StoryBoard({ plotPlan }: { readonly plotPlan: PlotPlanSnapshot | null }) {
  const scenes = plotPlan?.currentVersion?.sceneContracts ?? [];
  if (scenes.length === 0)
    return (
      <StoryEmpty
        icon={<LayoutGrid size={24} />}
        title="还没有剧情板"
        text="剧情计划发布后，场景合同会按叙事顺序形成可检查的剧情板。"
      />
    );
  return (
    <section className="story-board">
      {scenes.map((scene, index) => (
        <article key={scene.sceneContractId}>
          <header>
            <span>{String(index + 1).padStart(2, '0')}</span>
            <small>话语序位 {scene.discourseRange.startOrdinal}</small>
          </header>
          <h3>{scene.title}</h3>
          <p>
            <strong>目标</strong>
            {scene.goal}
          </p>
          <p>
            <strong>阻力</strong>
            {scene.obstacle}
          </p>
          <footer>
            <span>{scene.requiredActions.length} 个必要行动</span>
            <span>{scene.stateDeltaRequirements.length} 个状态变化</span>
          </footer>
        </article>
      ))}
    </section>
  );
}

function StoryValidation({
  overview,
  plotPlan,
  worldState,
}: {
  readonly overview: NarrativeOverview;
  readonly plotPlan: PlotPlanSnapshot | null;
  readonly worldState: WorldStateSnapshot | null;
}) {
  const checks = [
    {
      detail: `${worldState?.conflicts.length ?? 0} 组冲突`,
      label: '世界事实一致性',
      passed: (worldState?.conflicts.length ?? 0) === 0,
    },
    {
      detail: `${plotPlan?.currentVersion?.plotThreads.length ?? 0} 条故事线`,
      label: '剧情结构已发布',
      passed: plotPlan?.currentVersion !== null && plotPlan !== null,
    },
    {
      detail: `${plotPlan?.currentVersion?.sceneContracts.length ?? 0} 个场景`,
      label: '场景覆盖',
      passed: (plotPlan?.currentVersion?.sceneContracts.length ?? 0) > 0,
    },
    {
      detail: `Story Baseline v${overview.currentStoryBaseline.version}`,
      label: '故事基线可追溯',
      passed: true,
    },
  ];
  return (
    <section className="story-validation-panel">
      <header>
        <small>DETERMINISTIC VALIDATION</small>
        <h2>先检查，再由用户锁定</h2>
        <p>硬校验决定能否交接；软诊断只提醒，不允许 Agent 静默修复正式事实。</p>
      </header>
      <div>
        {checks.map((check) => (
          <article className={check.passed ? 'is-passed' : 'is-pending'} key={check.label}>
            {check.passed ? (
              <CheckCircle2 aria-hidden="true" size={18} />
            ) : (
              <CircleAlert aria-hidden="true" size={18} />
            )}
            <span>
              <strong>{check.label}</strong>
              <small>{check.detail}</small>
            </span>
          </article>
        ))}
      </div>
    </section>
  );
}

function StoryAssistantContent({
  currentStageLabel,
  briefAgentError,
  briefAgentSendBusy,
  briefAgentWorkspace,
  onBriefAgentSendInstruction,
  onBriefAgentWorkspaceChange,
  onPlotAgentSendInstruction,
  onPlotAgentWorkspaceChange,
  onSceneAgentSendInstruction,
  onSceneAgentWorkspaceChange,
  onStoryAgentSendInstruction,
  onStoryAgentWorkspaceChange,
  onStorylineAgentSendInstruction,
  onStorylineAgentWorkspaceChange,
  onWorldAgentSendInstruction,
  onWorldAgentWorkspaceChange,
  overview,
  plotAgentError,
  plotAgentSendBusy,
  plotAgentWorkspace,
  projectId,
  stage,
  storyAgentError,
  storyAgentSendBusy,
  storyAgentWorkspace,
  sceneAgentError,
  sceneAgentSendBusy,
  sceneAgentWorkspace,
  storylineAgentError,
  storylineAgentSendBusy,
  storylineAgentWorkspace,
  worldAgentError,
  worldAgentSendBusy,
  worldAgentWorkspace,
}: {
  readonly currentStageLabel: string | null;
  readonly briefAgentError: string | null;
  readonly briefAgentSendBusy: boolean;
  readonly briefAgentWorkspace: CreativeBriefAgentWorkspace;
  readonly onBriefAgentSendInstruction: (instruction: string) => Promise<boolean>;
  readonly onBriefAgentWorkspaceChange: (workspace: CreativeBriefAgentWorkspace) => void;
  readonly onPlotAgentSendInstruction: (instruction: string) => Promise<boolean>;
  readonly onPlotAgentWorkspaceChange: (workspace: StoryPlotStageAgentWorkspace) => void;
  readonly onSceneAgentSendInstruction: (instruction: string) => Promise<boolean>;
  readonly onSceneAgentWorkspaceChange: (workspace: StoryPlotStageAgentWorkspace) => void;
  readonly onStoryAgentSendInstruction: (instruction: string) => Promise<boolean>;
  readonly onStoryAgentWorkspaceChange: (workspace: StoryAgentWorkspace) => void;
  readonly onStorylineAgentSendInstruction: (instruction: string) => Promise<boolean>;
  readonly onStorylineAgentWorkspaceChange: (workspace: StoryStageAgentWorkspace) => void;
  readonly onWorldAgentSendInstruction: (instruction: string) => Promise<boolean>;
  readonly onWorldAgentWorkspaceChange: (workspace: StoryStageAgentWorkspace) => void;
  readonly overview: NarrativeOverview | null;
  readonly plotAgentError: string | null;
  readonly plotAgentSendBusy: boolean;
  readonly plotAgentWorkspace: StoryPlotStageAgentWorkspace;
  readonly projectId: string;
  readonly stage: StoryDevelopmentWorkflow['stages'][number] | null;
  readonly storyAgentError: string | null;
  readonly storyAgentSendBusy: boolean;
  readonly storyAgentWorkspace: StoryAgentWorkspace;
  readonly sceneAgentError: string | null;
  readonly sceneAgentSendBusy: boolean;
  readonly sceneAgentWorkspace: StoryPlotStageAgentWorkspace;
  readonly storylineAgentError: string | null;
  readonly storylineAgentSendBusy: boolean;
  readonly storylineAgentWorkspace: StoryStageAgentWorkspace;
  readonly worldAgentError: string | null;
  readonly worldAgentSendBusy: boolean;
  readonly worldAgentWorkspace: StoryStageAgentWorkspace;
}) {
  if (overview === null) {
    return (
      <div className="story-assistant-state">
        <strong>先说说你的想法</strong>
        <p>从中间的输入区开始。AI 会先理解和整理，不需要你填写专业表单。</p>
      </div>
    );
  }
  const disabledReason = stage?.isActive
    ? null
    : currentStageLabel === stage?.label
      ? `请先点击“在此继续创作”进入「${stage?.label ?? '当前内容'}」阶段。当前内容为只读。`
      : `请先完成「${currentStageLabel ?? '当前创作阶段'}」，再进入「${stage?.label ?? '当前内容'}」创作。当前内容为只读。`;
  if (stage?.stageId === 'creative_brief') {
    return (
      <CreativeBriefAgentPanel
        disabledReason={disabledReason}
        error={briefAgentError}
        onSendInstruction={onBriefAgentSendInstruction}
        onWorkspaceChange={onBriefAgentWorkspaceChange}
        projectId={projectId}
        sendBusy={briefAgentSendBusy}
        workspace={briefAgentWorkspace}
      />
    );
  }
  if (stage?.stageId === 'world_building') {
    return (
      <WorldAgentPanel
        disabledReason={disabledReason}
        error={worldAgentError}
        onSendInstruction={onWorldAgentSendInstruction}
        onWorkspaceChange={onWorldAgentWorkspaceChange}
        projectId={projectId}
        sendBusy={worldAgentSendBusy}
        workspace={worldAgentWorkspace}
      />
    );
  }
  if (stage?.stageId === 'storyline') {
    return (
      <StorylineAgentPanel
        disabledReason={disabledReason}
        error={storylineAgentError}
        onSendInstruction={onStorylineAgentSendInstruction}
        onWorkspaceChange={onStorylineAgentWorkspaceChange}
        projectId={projectId}
        sendBusy={storylineAgentSendBusy}
        workspace={storylineAgentWorkspace}
      />
    );
  }
  if (stage?.stageId === 'plot_structure' || stage?.stageId === 'scene_planning') {
    const isPlot = stage.stageId === 'plot_structure';
    return (
      <StoryPlotStageAgentPanel
        disabledReason={disabledReason}
        error={isPlot ? plotAgentError : sceneAgentError}
        key={stage.stageId}
        onSendInstruction={isPlot ? onPlotAgentSendInstruction : onSceneAgentSendInstruction}
        onWorkspaceChange={isPlot ? onPlotAgentWorkspaceChange : onSceneAgentWorkspaceChange}
        projectId={projectId}
        sendBusy={isPlot ? plotAgentSendBusy : sceneAgentSendBusy}
        stageId={stage.stageId}
        workspace={isPlot ? plotAgentWorkspace : sceneAgentWorkspace}
      />
    );
  }
  if (stage?.stageId === 'validation' || stage?.stageId === 'script_handoff') {
    return <StoryFinalizationAssistantState key={stage.stageId} stageId={stage.stageId} />;
  }
  if (stage?.stageId === 'story_core') {
    return (
      <StoryAgentPanel
        disabledReason={disabledReason}
        error={storyAgentError}
        onSendInstruction={onStoryAgentSendInstruction}
        onWorkspaceChange={onStoryAgentWorkspaceChange}
        projectId={projectId}
        sendBusy={storyAgentSendBusy}
        workspace={storyAgentWorkspace}
      />
    );
  }
  return (
    <div className="story-assistant-state story-stage-agent-state">
      <span className="story-assistant-state__icon">
        <Workflow aria-hidden="true" size={18} />
      </span>
      <small>当前节点</small>
      <strong>{stage?.label ?? '故事工作流'}</strong>
      <p>{stage?.description ?? '选择当前要完善的内容，AI 会只围绕这个范围与你协作。'}</p>
      <div className="story-agent-policy">
        <span>
          <CheckCircle2 aria-hidden="true" size={13} />
          只为当前内容提出草稿
        </span>
        <span>
          <CheckCircle2 aria-hidden="true" size={13} />
          采纳草稿后仍由你确认完成
        </span>
        <span>
          <CheckCircle2 aria-hidden="true" size={13} />
          不直接改动已确认内容
        </span>
      </div>
    </div>
  );
}

function StoryError({ onRetry }: { readonly onRetry: () => void }) {
  return (
    <div className="story-empty" role="alert">
      <CircleAlert aria-hidden="true" size={28} />
      <h2>故事工作台暂时不可用</h2>
      <p>没有展示底层错误或项目路径。请重新加载当前项目的故事数据。</p>
      <button className="secondary-button" onClick={onRetry} type="button">
        <RefreshCcw aria-hidden="true" size={14} />
        重新加载
      </button>
    </div>
  );
}

function normalizeStoryAgentWorkspace(workspace: StoryAgentWorkspace): StoryAgentWorkspace {
  return {
    ...workspace,
    candidateHistory: workspace.candidateHistory ?? [],
    decisions: workspace.decisions ?? [],
    messages: workspace.messages ?? [],
    reviewReadiness:
      workspace.reviewReadiness ?? legacyReviewReadiness(workspace.latestCandidate?.status ?? null),
  };
}

function normalizeBriefAgentWorkspace(
  workspace: CreativeBriefAgentWorkspace,
): CreativeBriefAgentWorkspace {
  return {
    ...workspace,
    candidateHistory: workspace.candidateHistory ?? [],
    decisions: workspace.decisions ?? [],
    messages: workspace.messages ?? [],
    researchDossier: workspace.researchDossier ?? null,
    reviewReadiness:
      workspace.reviewReadiness ?? legacyReviewReadiness(workspace.latestCandidate?.status ?? null),
  };
}

function normalizeStageAgentWorkspace(
  workspace: StoryStageAgentWorkspace,
): StoryStageAgentWorkspace {
  return {
    ...workspace,
    candidateHistory: workspace.candidateHistory ?? [],
    decisions: workspace.decisions ?? [],
    messages: workspace.messages ?? [],
    reviewReadiness:
      workspace.reviewReadiness ?? legacyReviewReadiness(workspace.latestCandidate?.status ?? null),
  };
}

function normalizePlotStageAgentWorkspace(
  workspace: StoryPlotStageAgentWorkspace,
): StoryPlotStageAgentWorkspace {
  return {
    ...workspace,
    candidateHistory: workspace.candidateHistory ?? [],
    decisions: workspace.decisions ?? [],
    messages: workspace.messages ?? [],
    reviewReadiness:
      workspace.reviewReadiness ?? legacyReviewReadiness(workspace.latestCandidate?.status ?? null),
  };
}

function legacyReviewReadiness(status: 'adopted' | 'pending' | 'rejected' | null) {
  if (status === null) return { state: 'none' as const };
  if (status === 'pending') return { state: 'actionable' as const };
  return { state: 'closed' as const };
}

function StoryEmpty({
  icon,
  text,
  title,
}: {
  readonly icon: React.ReactNode;
  readonly text: string;
  readonly title: string;
}) {
  return (
    <div className="story-empty">
      <span>{icon}</span>
      <h2>{title}</h2>
      <p>{text}</p>
    </div>
  );
}

function ViewIcon({ view }: { readonly view: StoryView }) {
  if (view === 'graph') return <Network aria-hidden="true" size={13} />;
  if (view === 'timeline') return <Clock3 aria-hidden="true" size={13} />;
  if (view === 'board') return <LayoutGrid aria-hidden="true" size={13} />;
  return <ListTree aria-hidden="true" size={13} />;
}

function StorySubsectionSwitcher({
  items,
  onChange,
  selected,
}: {
  readonly items: readonly { readonly id: string; readonly label: string }[];
  readonly onChange: (id: string) => void;
  readonly selected: string;
}) {
  return (
    <div className="story-view-switcher" aria-label="当前内容视图" role="tablist">
      {items.map((item) => (
        <button
          aria-selected={selected === item.id}
          key={item.id}
          onClick={() => onChange(item.id)}
          role="tab"
          type="button"
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

type RelationAssertion = Extract<StoryAssertion, { predicateKind: 'relation' }>;

function isRelationAssertion(assertion: StoryAssertion): assertion is RelationAssertion {
  return assertion.predicateKind === 'relation';
}

function storyNodeId(node: StoryAssertion['subject']): string {
  return node.kind === 'entity' ? node.storyEntityId : node.storyEventId;
}

function nodeLabel(
  node: StoryAssertion['subject'],
  entities: readonly StoryEntityVersion[],
  events: readonly StoryEventVersion[],
): string {
  return node.kind === 'entity'
    ? (entities.find((item) => item.storyEntityId === node.storyEntityId)?.displayName ??
        '未知实体')
    : (events.find((item) => item.storyEventId === node.storyEventId)?.title ?? '未知事件');
}

function relationLabel(id: string): string {
  const labels: Readonly<Record<string, string>> = {
    'nos.rel.causes': '直接导致',
    'nos.rel.located_at': '位于',
    'nos.rel.member_of': '隶属于',
    'nos.rel.possesses': '持有',
  };
  return labels[id] ?? '关联';
}

function graphPosition(index: number, total: number): { readonly x: number; readonly y: number } {
  const columns = total <= 4 ? 2 : total <= 9 ? 3 : 4;
  const rows = Math.ceil(Math.min(total, 18) / columns);
  const column = index % columns;
  const row = Math.floor(index / columns);
  return {
    x: 14 + (column * 72) / Math.max(columns - 1, 1),
    y: 18 + (row * 65) / Math.max(rows - 1, 1),
  };
}

function stageLabel(stage: StoryStage): string {
  return stages.find((item) => item.id === stage)?.label ?? '故事核心';
}

function sectionLabel(section: StoryWorkspaceSection): string {
  const labels: Readonly<Record<StoryWorkspaceSection, string>> = {
    characters: '人物',
    core: '故事核心',
    diagnostics: '诊断与影响',
    history: '版本历史',
    overview: '故事总览',
    plot: '剧情结构',
    relations: '关系与规则',
    review: '待确认',
    scenes: '场景',
    setting: '作品设定',
    storyline: '故事线',
    world: '世界',
  };
  return labels[section];
}

function availableViews(section: StoryWorkspaceSection): readonly StoryView[] {
  if (section === 'characters' || section === 'world' || section === 'relations') {
    return ['editor', 'graph'];
  }
  if (section === 'storyline') return ['editor', 'timeline', 'graph'];
  if (section === 'plot') return ['editor', 'timeline', 'board'];
  if (section === 'scenes') return ['editor', 'board'];
  return [];
}

function defaultViewForSection(): StoryView {
  return 'editor';
}

function isContentSection(section: StoryWorkspaceSection): boolean {
  return !['diagnostics', 'history', 'overview', 'review'].includes(section);
}

function worldSectionForContentSection(
  section: StoryWorkspaceSection,
): WorldWorkbenchSection | null {
  if (section === 'characters') return 'characters';
  if (section === 'world') return 'places';
  if (section === 'relations') return 'relations';
  return null;
}
