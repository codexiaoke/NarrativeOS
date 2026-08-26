import { describe, expect, it } from 'vitest';

import { createPlotStageOutputParameters } from './plot-stage-output-parameters';

describe('createPlotStageOutputParameters', () => {
  it('limits the plot-structure tool schema without shrinking the scene-planning contract', () => {
    const plot = createPlotStageOutputParameters('plot_structure');
    const scene = createPlotStageOutputParameters('scene_planning');
    const plotPlan = property(property(plot, 'plan'), 'sceneContracts');
    const scenePlan = property(property(scene, 'plan'), 'sceneContracts');

    expect(plotPlan.maxItems).toBe(1);
    expect(property(property(plot, 'plan'), 'beatContracts').maxItems).toBe(1);
    expect(property(property(plot, 'plan'), 'plotThreads').maxItems).toBe(2);
    expect(property(plot, 'decisionProposals').maxItems).toBe(4);
    expect(scenePlan.maxItems).toBe(500);
  });
});

function property(schema: Readonly<Record<string, unknown>>, name: string) {
  const properties = schema.properties as Readonly<
    Record<string, Readonly<Record<string, unknown>>>
  >;
  const value = properties[name];
  if (value === undefined) throw new Error(`Missing JSON Schema property: ${name}`);
  return value;
}
