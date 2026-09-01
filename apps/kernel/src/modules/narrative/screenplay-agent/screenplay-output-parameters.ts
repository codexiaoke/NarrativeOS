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
  const schema = constrain(z.toJSONSchema(screenplayModelOutputSchema), undefined) as Record<
    string,
    unknown
  >;
  return simplifyScreenplayTransportSchema(schema);
}

function simplifyScreenplayTransportSchema(
  schema: Record<string, unknown>,
): Readonly<Record<string, unknown>> {
  const properties = mutableObject(schema.properties, 'Screenplay properties');
  const scenes = mutableObject(properties.scenes, 'Screenplay scenes');
  const scene = mutableObject(scenes.items, 'Screenplay scene item');
  const nextScope = mutableObject(properties.nextScope, 'Screenplay next scope');
  const nextScopeVariants = nextScope.anyOf;
  if (Array.isArray(nextScopeVariants)) {
    const textVariant = nextScopeVariants.find(
      (variant) =>
        typeof variant === 'object' &&
        variant !== null &&
        (variant as Readonly<Record<string, unknown>>).type === 'string',
    );
    if (textVariant !== undefined) {
      (textVariant as Record<string, unknown>).minLength = 0;
    }
  }
  const tailFields = ['status', 'summary', 'title'] as const;
  const tailProperties = Object.fromEntries(
    tailFields.map((name) => [name, properties[name]]),
  );
  scenes.items = {
    anyOf: [
      scene,
      {
        additionalProperties: false,
        properties: tailProperties,
        required: tailFields,
        type: 'object',
      },
    ],
  };
  schema.required = (Array.isArray(schema.required) ? schema.required : []).filter(
    (name) => !tailFields.includes(String(name) as (typeof tailFields)[number]),
  );
  schema.anyOf = [
    { required: tailFields },
    {
      properties: {
        scenes: {
          contains: { required: tailFields, type: 'object' },
          minContains: 1,
        },
      },
      required: ['scenes'],
    },
  ];
  return schema;
}

function mutableObject(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`${label} must be an object.`);
  }
  return value as Record<string, unknown>;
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
