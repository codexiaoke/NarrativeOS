import {
  plotStructureStageProposalSchema,
  scenePlanningStageProposalSchema,
  type ExecutableStoryPlotStageId,
} from '@narrativeos/contracts';
import { z } from 'zod';

const PLOT_ARRAY_LIMITS: Readonly<Record<string, number>> = {
  arcContracts: 3,
  beatContracts: 1,
  decisionProposals: 4,
  dramaticObligations: 3,
  openQuestions: 4,
  options: 4,
  plotThreads: 2,
  sceneContracts: 1,
};
const SCENE_ARRAY_LIMITS: Readonly<Record<string, number>> = {
  beatContractUpserts: 2,
  decisionProposals: 3,
  openQuestions: 3,
  options: 3,
  sceneContractUpserts: 1,
};

export function createPlotStageOutputParameters(
  stageId: ExecutableStoryPlotStageId,
): Readonly<Record<string, unknown>> {
  const schema = z.toJSONSchema(
    stageId === 'plot_structure'
      ? plotStructureStageProposalSchema
      : scenePlanningStageProposalSchema,
  ) as Readonly<Record<string, unknown>>;
  return constrainPlotSchema(
    schema,
    undefined,
    stageId === 'plot_structure'
      ? { arrayLimits: PLOT_ARRAY_LIMITS, defaultArrayMaximum: 8, stringMaximum: 300 }
      : { arrayLimits: SCENE_ARRAY_LIMITS, defaultArrayMaximum: 4, stringMaximum: 160 },
  ) as Readonly<Record<string, unknown>>;
}

function constrainPlotSchema(
  value: unknown,
  propertyName: string | undefined,
  limits: {
    readonly arrayLimits: Readonly<Record<string, number>>;
    readonly defaultArrayMaximum: number;
    readonly stringMaximum: number;
  },
): unknown {
  if (Array.isArray(value))
    return value.map((item) => constrainPlotSchema(item, undefined, limits));
  if (typeof value !== 'object' || value === null) return value;

  const source = value as Readonly<Record<string, unknown>>;
  const constrained = Object.fromEntries(
    Object.entries(source).map(([key, item]) => [
      key,
      key === 'properties' && typeof item === 'object' && item !== null
        ? Object.fromEntries(
            Object.entries(item).map(([name, property]) => [
              name,
              constrainPlotSchema(property, name, limits),
            ]),
          )
        : constrainPlotSchema(item, propertyName, limits),
    ]),
  );

  if (source.type === 'string' && source.const === undefined && source.enum === undefined) {
    const currentMaximum = typeof source.maxLength === 'number' ? source.maxLength : 300;
    constrained.maxLength = Math.min(
      currentMaximum,
      source.format === 'uuid' ? 36 : limits.stringMaximum,
    );
  }
  if (source.type === 'array') {
    const currentMaximum =
      typeof source.maxItems === 'number' ? source.maxItems : limits.defaultArrayMaximum;
    constrained.maxItems = Math.min(
      currentMaximum,
      limits.arrayLimits[propertyName ?? ''] ?? limits.defaultArrayMaximum,
    );
  }
  return constrained;
}
