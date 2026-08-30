import { describe, expect, it } from 'vitest';

import { STORYLINE_OUTPUT_TOOL, WORLD_BUILDING_OUTPUT_TOOL } from './stage-output-contract';

describe('world-building output tool', () => {
  it('keeps a complete proposal within the supported model output budget', () => {
    const properties = WORLD_BUILDING_OUTPUT_TOOL.parameters.properties;

    expect(properties.entities.maxItems).toBe(4);
    expect(properties.entityRevisions.maxItems).toBe(4);
    expect(properties.assertions.maxItems).toBe(10);
    expect(properties.assertionEnds.maxItems).toBe(10);
    expect(properties.decisionProposals.maxItems).toBe(2);
    expect(properties.openQuestions.maxItems).toBe(5);
    expect(properties.rationale.maxLength).toBe(320);
    expect(WORLD_BUILDING_OUTPUT_TOOL.description).toContain('at most 4 new entities');
    expect(WORLD_BUILDING_OUTPUT_TOOL.description).toContain(
      'only entities included in this batch or existing entities',
    );
  });
});

describe('storyline output tool', () => {
  it('bounds each review batch below the selected model output budget', () => {
    const properties = STORYLINE_OUTPUT_TOOL.parameters.properties;

    expect(properties.events.maxItems).toBe(6);
    expect(properties.eventRevisions.maxItems).toBe(6);
    expect(properties.decisionProposals.maxItems).toBe(2);
    expect(properties.openQuestions.maxItems).toBe(4);
    expect(properties.rationale.maxLength).toBe(400);
    expect(STORYLINE_OUTPUT_TOOL.description).toContain('at most 6 total');
    expect(STORYLINE_OUTPUT_TOOL.description).toContain('Do not emit analysis');
  });
});
