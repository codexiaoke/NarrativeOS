import type {
  CreativeDecision,
  CreativeDecisionOption,
  PlotPlanDraft,
} from '@narrativeos/contracts';

export const DEFAULT_PLOT_STRUCTURE_INSTRUCTION =
  '基于已确认的故事核心、人物世界与因果故事线，生成第一版完整剧情结构。明确主题、唯一主线、必要支线、戏剧义务、人物弧与高潮。当前阶段只建立 1 个代表性场景和 1 个节拍作为结构锚点，完整场景与节拍留给下一阶段；保持候选紧凑，非必要数组为空。';

export function createPlotDecisionSelectionInstruction(
  decision: CreativeDecision,
  option: CreativeDecisionOption,
): string {
  return `我选择剧情结构决策“${decision.question}”中的方案“${option.label}”（${option.optionId}）。请把这个方向落实到新的完整剧情结构候选中，并保留其他未要求改变的内容。具体方向：${option.description}。需要考虑的影响：${option.impact}`;
}

export interface PlotStructureDiffSummary {
  readonly arcs: number;
  readonly beats: number;
  readonly obligations: number;
  readonly scenes: number;
  readonly themeChanged: boolean;
  readonly threads: number;
}

export function summarizePlotStructureDiff(
  formal: PlotPlanDraft | null,
  candidate: PlotPlanDraft,
): PlotStructureDiffSummary {
  return {
    arcs: candidate.arcContracts.length - (formal?.arcContracts.length ?? 0),
    beats: candidate.beatContracts.length - (formal?.beatContracts.length ?? 0),
    obligations: candidate.dramaticObligations.length - (formal?.dramaticObligations.length ?? 0),
    scenes: candidate.sceneContracts.length - (formal?.sceneContracts.length ?? 0),
    themeChanged: formal === null || formal.themeStatement !== candidate.themeStatement,
    threads: candidate.plotThreads.length - (formal?.plotThreads.length ?? 0),
  };
}
