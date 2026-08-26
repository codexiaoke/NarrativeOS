import { createHash } from 'node:crypto';

import type {
  CreativeDecision,
  CreativeDecisionOption,
  CreativeDecisionProposal,
  StoryStageAgentCandidateHistoryEntry,
} from '@narrativeos/contracts';

interface DecisionProjectionState {
  readonly allowCustom: boolean;
  readonly context: string;
  readonly introducedCandidateId: string;
  readonly introducedRevision: number;
  readonly kind: 'choice';
  readonly options: readonly CreativeDecisionOption[];
  readonly question: string;
  readonly recommendationReason: string;
  readonly recommendedOptionId: string;
  readonly resolution: string | null;
  readonly resolvedCandidateId: string | null;
  readonly resolvedRevision: number | null;
  readonly status: 'pending' | 'resolved';
}

export function projectWorldDecisions(
  history: readonly StoryStageAgentCandidateHistoryEntry[],
): readonly CreativeDecision[] {
  const chronological = [...history]
    .filter(
      ({ candidate }) => candidate.stageId === 'world_building' && candidate.status !== 'rejected',
    )
    .sort((left, right) => left.revision - right.revision);
  const decisions = new Map<string, DecisionProjectionState>();
  for (const entry of chronological) {
    const selectedQuestion = findSelectedQuestion(entry.instruction, decisions);
    if (selectedQuestion !== null) {
      const selected = decisions.get(selectedQuestion);
      if (selected?.status === 'pending') {
        decisions.set(selectedQuestion, {
          ...selected,
          resolution: entry.instruction,
          resolvedCandidateId: entry.candidate.candidateId,
          resolvedRevision: entry.revision,
          status: 'resolved',
        });
      }
    }
    for (const proposal of candidateProposals(entry)) {
      const existing = decisions.get(proposal.question);
      if (existing === undefined) {
        decisions.set(proposal.question, {
          ...proposal,
          introducedCandidateId: entry.candidate.candidateId,
          introducedRevision: entry.revision,
          kind: 'choice',
          resolution: null,
          resolvedCandidateId: null,
          resolvedRevision: null,
          status: 'pending',
        });
      } else if (existing.status === 'pending') {
        decisions.set(proposal.question, { ...existing, ...proposal });
      }
    }
  }
  return [...decisions.values()]
    .map((decision) => ({
      ...decision,
      context: decision.context,
      decisionId: `decision:${createHash('sha256').update(decision.question).digest('hex')}`,
      options: [...decision.options],
      recommendationReason: decision.recommendationReason,
      recommendedOptionId: decision.recommendedOptionId,
    }))
    .sort((left, right) => {
      if (left.status !== right.status) return left.status === 'pending' ? -1 : 1;
      return right.introducedRevision - left.introducedRevision;
    });
}

function candidateProposals(
  entry: StoryStageAgentCandidateHistoryEntry,
): readonly CreativeDecisionProposal[] {
  return entry.candidate.content.stageId === 'world_building'
    ? (entry.candidate.content.decisionProposals ?? [])
    : [];
}

function findSelectedQuestion(
  instruction: string | null,
  decisions: ReadonlyMap<string, DecisionProjectionState>,
): string | null {
  if (instruction === null) return null;
  for (const [question, decision] of decisions) {
    if (
      decision.status === 'pending' &&
      instruction.includes(`我选择人物与世界决策“${question}”中的方案“`)
    ) {
      return question;
    }
  }
  return null;
}
