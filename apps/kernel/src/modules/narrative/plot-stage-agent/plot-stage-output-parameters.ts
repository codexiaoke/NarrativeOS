import {
  storyPlotStageProposalSchema,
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

export function createPlotStageOutputParameters(
  stageId: ExecutableStoryPlotStageId,
): Readonly<Record<string, unknown>> {
  const schema = z.toJSONSchema(storyPlotStageProposalSchema) as Readonly<Record<string, unknown>>;
  return stageId === 'plot_structure'
    ? (constrainPlotSchema(schema) as Readonly<Record<string, unknown>>)
    : schema;
}

function constrainPlotSchema(value: unknown, propertyName?: string): unknown {
  if (Array.isArray(value)) return value.map((item) => constrainPlotSchema(item));
  if (typeof value !== 'object' || value === null) return value;

  const source = value as Readonly<Record<string, unknown>>;
  const constrained = Object.fromEntries(
    Object.entries(source).map(([key, item]) => [
      key,
      key === 'properties' && typeof item === 'object' && item !== null
        ? Object.fromEntries(
            Object.entries(item).map(([name, property]) => [
              name,
              constrainPlotSchema(property, name),
            ]),
          )
        : constrainPlotSchema(item, propertyName),
    ]),
  );

  if (source.type === 'string' && source.const === undefined && source.enum === undefined) {
    const currentMaximum = typeof source.maxLength === 'number' ? source.maxLength : 300;
    constrained.maxLength = Math.min(currentMaximum, source.format === 'uuid' ? 36 : 300);
  }
  if (source.type === 'array') {
    const currentMaximum = typeof source.maxItems === 'number' ? source.maxItems : 8;
    constrained.maxItems = Math.min(currentMaximum, PLOT_ARRAY_LIMITS[propertyName ?? ''] ?? 8);
  }
  return constrained;
}
