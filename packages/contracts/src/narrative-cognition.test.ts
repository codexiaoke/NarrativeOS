import { describe, expect, it } from 'vitest';

import {
  createNarrativeCreatePropositionRequest,
  narrativeGetAudienceDisclosureRequestSchema,
  narrativeSetCharacterEpistemicStateRequestSchema,
} from './narrative-cognition';
import { PROTOCOL_VERSION } from './protocol';

const id = '870dc547-1cd8-42ae-87d2-08a6ed3c4257';
const otherId = '1942f65e-f169-4171-b277-651838e0b53a';

describe('Narrative cognition contracts', () => {
  it('keeps a Proposition distinct from World Truth and locked to a Baseline', () => {
    const request = createNarrativeCreatePropositionRequest(id, {
      canonicalExpression: '林澜位于北岸灯塔。',
      canonScopeId: id,
      claim: {
        object: { kind: 'entity', storyEntityId: otherId },
        predicateDefinitionId: 'nos.rel.located_at',
        predicateKind: 'relation',
        subject: { kind: 'entity', storyEntityId: id },
      },
      evidence: [{ kind: 'author_decision', note: '作者建立可被认知的命题。' }],
      expectedStoryBaselineId: id,
      idempotencyKey: id,
      projectId: id,
      reason: '建立位置命题。',
    });

    expect(request).toMatchObject({
      operation: 'narrative.createProposition',
      protocolVersion: PROTOCOL_VERSION,
    });
    expect(request.payload).not.toHaveProperty('assertionKind');
  });

  it('requires explicit world time for character state and discourse time for audience state', () => {
    expect(
      narrativeSetCharacterEpistemicStateRequestSchema.safeParse({
        operation: 'narrative.setCharacterEpistemicState',
        payload: {
          branchId: id,
          canonScopeId: id,
          cause: { kind: 'author_decision', note: '初始立场。' },
          confidence: 1,
          evidence: [{ kind: 'author_decision', note: '作者确认。' }],
          expectedStoryBaselineId: id,
          holderCharacterId: id,
          idempotencyKey: id,
          projectId: id,
          propositionId: id,
          realityFrameId: id,
          reason: '确认角色立场。',
          stance: 'knows',
          supersedesEpistemicStateId: null,
        },
        protocolVersion: PROTOCOL_VERSION,
        requestId: id,
      }).success,
    ).toBe(false);
    expect(
      narrativeGetAudienceDisclosureRequestSchema.safeParse({
        operation: 'narrative.getAudienceDisclosureAt',
        payload: {
          audienceScope: 'general',
          branchId: id,
          canonScopeId: id,
          projectId: id,
          propositionIds: [],
          realityFrameId: id,
          reviewScope: 'accepted',
          storyBaselineId: id,
          worldOrdinal: 3,
        },
        protocolVersion: PROTOCOL_VERSION,
        requestId: id,
      }).success,
    ).toBe(false);
  });
});
