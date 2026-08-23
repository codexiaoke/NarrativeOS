import { createHash } from 'node:crypto';

import { WorkspaceProjectError } from './project';

export function directingKnowledgeBindingIntentFingerprint(input: {
  readonly cinematicVocabularyReleaseId: string;
  readonly directingRulePackReleaseId: string;
  readonly expectedCurrentBindingVersionId: string | null;
  readonly projectId: string;
  readonly reason: string;
}): string {
  return hash({
    cinematicVocabularyReleaseId: input.cinematicVocabularyReleaseId,
    directingRulePackReleaseId: input.directingRulePackReleaseId,
    expectedCurrentBindingVersionId: input.expectedCurrentBindingVersionId,
    projectId: input.projectId,
    reason: normalizeDirectingKnowledgeBindingReason(input.reason),
  });
}

export function directingKnowledgeRollbackIntentFingerprint(input: {
  readonly expectedCurrentBindingVersionId: string;
  readonly projectId: string;
  readonly reason: string;
  readonly targetBindingVersionId: string;
}): string {
  return hash({
    expectedCurrentBindingVersionId: input.expectedCurrentBindingVersionId,
    projectId: input.projectId,
    reason: normalizeDirectingKnowledgeBindingReason(input.reason),
    targetBindingVersionId: input.targetBindingVersionId,
  });
}

export function normalizeDirectingKnowledgeBindingReason(reason: string): string {
  const result = reason.trim().replace(/\s+/gu, ' ');
  if (result.length === 0 || result.length > 500) {
    throw new WorkspaceProjectError('VALIDATION_ERROR', 'Binding reason is invalid.');
  }
  return result;
}

function hash(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
