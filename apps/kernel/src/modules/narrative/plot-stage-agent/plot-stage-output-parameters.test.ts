import { describe, expect, it } from 'vitest';

import { createPlotStageOutputParameters } from './plot-stage-output-parameters';

describe('createPlotStageOutputParameters', () => {
  it('uses separate bounded schemas for plot structure and scene planning', () => {
    const plot = createPlotStageOutputParameters('plot_structure');
    const scene = createPlotStageOutputParameters('scene_planning');
    const plotPlan = property(property(plot, 'plan'), 'sceneContracts');
    const sceneChanges = property(scene, 'changeSet');

    expect(plotPlan.maxItems).toBe(1);
    expect(property(property(plot, 'plan'), 'beatContracts').maxItems).toBe(6);
    expect(property(property(plot, 'plan'), 'plotThreads').maxItems).toBe(2);
    expect(property(plot, 'decisionProposals').maxItems).toBe(4);
    const plotThread = property(property(plot, 'plan'), 'plotThreads').items as Readonly<
      Record<string, unknown>
    >;
    expect(property(plotThread, 'plotThreadId')).not.toHaveProperty('format');
    expect(property(plotThread, 'plotThreadId')).not.toHaveProperty('pattern');
    expect(plot.required).not.toContain('stageId');
    expect((property(plot, 'plan').required as readonly string[]).toSorted()).toEqual(
      ['arcContracts', 'beatContracts', 'climaxContract'].toSorted(),
    );
    expect(property(plot, 'plan').additionalProperties).toBe(true);
    expect(property(plot, 'plan').anyOf).toHaveLength(2);
    expect(property(property(plot, 'plan'), 'climaxContract').additionalProperties).toBe(true);
    expect(property(sceneChanges, 'sceneContractUpserts').maxItems).toBe(1);
    expect(property(sceneChanges, 'beatContractUpserts').maxItems).toBe(2);
    expect(property(sceneChanges, 'sceneTreatmentUpserts').maxItems).toBe(1);
    const treatment = property(sceneChanges, 'sceneTreatmentUpserts').items as Readonly<
      Record<string, unknown>
    >;
    expect(property(treatment, 'elements').maxItems).toBe(6);
    expect(property(treatment, 'participants').maxItems).toBe(16);
    expect(property(treatment, 'dramaticAction').maxLength).toBe(320);
    expect(property(scene, 'summary').maxLength).toBe(320);
    expect(treatment.required).not.toContain('elements');
    expect(treatment.required).not.toContain('exitHook');
    expect(treatment.required).not.toContain('participants');
    const element = property(treatment, 'elements').items as Readonly<Record<string, unknown>>;
    expect(element).not.toHaveProperty('oneOf');
    expect(element.required).toEqual(['kind', 'sceneTreatmentElementId', 'text']);
    expect(element.additionalProperties).toBe(true);
    expect(sceneChanges.required).toEqual(['sceneTreatmentUpserts']);
    expect(scene.properties).not.toHaveProperty('plan');
  });

  it('uses a compact Episode-only schema for the expansion workflow', () => {
    const schema = createPlotStageOutputParameters('plot_structure', 'expand_episodes');
    const changeSet = property(schema, 'changeSet');
    const episodes = property(changeSet, 'episodeContractUpserts');
    const episode = episodes.items as Readonly<Record<string, unknown>>;

    expect(episodes.maxItems).toBe(4);
    expect(property(episode, 'sceneContractIds').maxItems).toBe(0);
    expect(property(episode, 'episodeContractId')).not.toHaveProperty('format');
    expect(schema.properties).not.toHaveProperty('plan');
    expect(schema.properties).not.toHaveProperty('decisionProposals');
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
