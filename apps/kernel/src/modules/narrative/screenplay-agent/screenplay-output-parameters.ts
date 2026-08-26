import { z } from 'zod';

import { screenplayModelOutputSchema } from './screenplay-model-output';

const ARRAY_LIMITS: Readonly<Record<string, number>> = {
  actionBlocks: 24,
  communicatedPropositionIds: 0,
  dialogueInteractions: 12,
  dialogueLines: 24,
  performanceBeats: 16,
  referencedStoryEventIds: 8,
  sceneContractIds: 2,
  scenes: 2,
  scriptBeats: 8,
};

export function createScreenplayOutputParameters(): Readonly<Record<string, unknown>> {
  return constrain(z.toJSONSchema(screenplayModelOutputSchema), undefined) as Readonly<
    Record<string, unknown>
  >;
}

function constrain(value: unknown, propertyName: string | undefined): unknown {
  if (Array.isArray(value)) return value.map((item) => constrain(item, undefined));
  if (typeof value !== 'object' || value === null) return value;
  const source = value as Readonly<Record<string, unknown>>;
  const result = Object.fromEntries(
    Object.entries(source).map(([key, item]) => [
      key,
      key === 'properties' && typeof item === 'object' && item !== null
        ? Object.fromEntries(
            Object.entries(item).map(([name, property]) => [name, constrain(property, name)]),
          )
        : constrain(item, propertyName),
    ]),
  );
  if (source.type === 'string' && source.const === undefined && source.enum === undefined) {
    const current = typeof source.maxLength === 'number' ? source.maxLength : 500;
    result.maxLength = Math.min(current, source.format === 'uuid' ? 36 : 500);
  }
  if (source.type === 'array') {
    const current = typeof source.maxItems === 'number' ? source.maxItems : 24;
    result.maxItems = Math.min(current, ARRAY_LIMITS[propertyName ?? ''] ?? 24);
  }
  return result;
}
