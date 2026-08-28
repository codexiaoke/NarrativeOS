import { createHash } from 'node:crypto';

import type {
  CreativeDecision,
  CreativeDecisionOption,
  StoryPlotStageAgentCandidateHistoryEntry,
} from '@narrativeos/contracts';

interface PlotDecisionState {
  readonly allowCustom: boolean;
  readonly context: string;
  readonly introducedCandidateId: string;
  readonly introducedRevision: number;
  readonly options: readonly CreativeDecisionOption[];
  readonly question: string;
  readonly recommendationReason: string;
  readonly recommendedOptionId: string;
  readonly resolution: string | null;
  readonly resolvedCandidateId: string | null;
  readonly resolvedRevision: number | null;
  readonly status: 'pending' | 'resolved';
}

export function projectPlotStageDecisions(
  history: readonly StoryPlotStageAgentCandidateHistoryEntry[],
): readonly CreativeDecision[] {
  const chronological = [...history]
    .filter(({ candidate }) => candidate.status !== 'rejected')
    .sort((left, right) => left.revision - right.revision);
  const decisions = new Map<string, PlotDecisionState>();
  for (const entry of chronological) {
    if (entry.instruction !== null) {
      resolveSelectedDecision(entry.instruction, entry, decisions);
    }
    const proposals =
      'decisionProposals' in entry.candidate.content
        ? (entry.candidate.content.decisionProposals ?? [])
        : [];
    for (const proposal of proposals) {
      const existing = decisions.get(proposal.question);
      decisions.set(proposal.question, {
        allowCustom: proposal.allowCustom,
        context: proposal.context,
        introducedCandidateId: existing?.introducedCandidateId ?? entry.candidate.candidateId,
        introducedRevision: existing?.introducedRevision ?? entry.revision,
        options: proposal.options,
        question: proposal.question,
        recommendationReason: proposal.recommendationReason,
        recommendedOptionId: proposal.recommendedOptionId,
        resolution: existing?.resolution ?? null,
        resolvedCandidateId: existing?.resolvedCandidateId ?? null,
        resolvedRevision: existing?.resolvedRevision ?? null,
        status: existing?.status ?? 'pending',
      });
    }
  }
  return [...decisions.values()]
    .map((decision) => ({
      ...decision,
      decisionId: `decision:${createHash('sha256').update(decision.question).digest('hex')}`,
      kind: 'choice' as const,
      options: [...decision.options],
    }))
    .sort((left, right) => {
      if (left.status !== right.status) return left.status === 'pending' ? -1 : 1;
      return right.introducedRevision - left.introducedRevision;
    });
}

function resolveSelectedDecision(
  instruction: string,
  entry: StoryPlotStageAgentCandidateHistoryEntry,
  decisions: Map<string, PlotDecisionState>,
): void {
  for (const [question, decision] of decisions) {
    if (
      decision.status === 'pending' &&
      (instruction.includes(`我选择剧情结构决策“${question}”中的方案“`) ||
        instruction.includes(`我选择场景规划决策“${question}”中的方案“`))
    ) {
      decisions.set(question, {
        ...decision,
        resolution: instruction,
        resolvedCandidateId: entry.candidate.candidateId,
        resolvedRevision: entry.revision,
        status: 'resolved',
      });
      return;
    }
  }
}
