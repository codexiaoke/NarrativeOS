import { describe, expect, it } from 'vitest';

import {
  createNarrativeCreateStoryEntityRequest,
  narrativeAssertStoryFactRequestSchema,
  narrativeTimeRangeSchema,
} from './narrative-graph';
import { PROTOCOL_VERSION } from './protocol';

describe('Temporal Narrative Graph contracts', () => {
  it('creates a strict entity mutation locked to the expected Story Baseline', () => {
    const id = '870dc547-1cd8-42ae-87d2-08a6ed3c4257';
    const request = createNarrativeCreateStoryEntityRequest(id, {
      aliases: ['阿澜'],
      canonScopeId: id,
      description: '寻找失踪航线的领航员。',
      displayName: '林澜',
      entityTypeId: 'nos.core.character',
      expectedStoryBaselineId: id,
      idempotencyKey: id,
      projectId: id,
      reason: '建立主角。',
    });

    expect(request).toMatchObject({
      operation: 'narrative.createStoryEntity',
      protocolVersion: PROTOCOL_VERSION,
    });
    expect(
      narrativeAssertStoryFactRequestSchema.safeParse({
        ...request,
        operation: 'narrative.assertStoryFact',
        payload: { ...request.payload, scalarValue: 'untyped' },
      }).success,
    ).toBe(false);
  });

  it('accepts only non-empty half-open ordinal ranges', () => {
    expect(narrativeTimeRangeSchema.parse({ endOrdinal: 2, startOrdinal: 1 })).toEqual({
      endOrdinal: 2,
      startOrdinal: 1,
    });
    expect(narrativeTimeRangeSchema.safeParse({ endOrdinal: 1, startOrdinal: 1 }).success).toBe(
      false,
    );
  });
});
