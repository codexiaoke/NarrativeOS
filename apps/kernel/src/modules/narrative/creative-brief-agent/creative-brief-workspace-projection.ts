import { createHash } from 'node:crypto';

import type {
  CreativeBriefCandidateHistoryEntry,
  CreativeBriefDecision,
} from '@narrativeos/contracts';

export function projectCreativeBriefDecisions(
  history: readonly CreativeBriefCandidateHistoryEntry[],
): readonly CreativeBriefDecision[] {
  const chronological = [...history]
    .filter(({ candidate }) => candidate.status !== 'rejected')
    .sort((left, right) => left.revision - right.revision);
  const decisions = new Map<
    string,
    {
      introducedCandidateId: string;
      introducedRevision: number;
      question: string;
      resolution: string | null;
      resolvedCandidateId: string | null;
      resolvedRevision: number | null;
      status: 'pending' | 'resolved';
    }
  >();
  let previousQuestions = new Set<string>();
  for (const entry of chronological) {
    const currentQuestions = new Set(entry.candidate.content.openQuestions);
    for (const question of currentQuestions) {
      if (!decisions.has(question)) {
        decisions.set(question, {
          introducedCandidateId: entry.candidate.candidateId,
          introducedRevision: entry.revision,
          question,
          resolution: null,
          resolvedCandidateId: null,
          resolvedRevision: null,
          status: 'pending',
        });
      }
    }
    for (const question of previousQuestions) {
      if (currentQuestions.has(question)) continue;
      const decision = decisions.get(question);
      if (decision === undefined || decision.status === 'resolved') continue;
      decisions.set(question, {
        ...decision,
        resolution: entry.instruction,
        resolvedCandidateId: entry.candidate.candidateId,
        resolvedRevision: entry.revision,
        status: 'resolved',
      });
    }
    previousQuestions = currentQuestions;
  }
  return [...decisions.values()]
    .map((decision) => ({
      decisionId: `decision:${createHash('sha256').update(decision.question).digest('hex')}`,
      ...decision,
    }))
    .sort((left, right) => {
      if (left.status !== right.status) return left.status === 'pending' ? -1 : 1;
      return right.introducedRevision - left.introducedRevision;
    });
}
