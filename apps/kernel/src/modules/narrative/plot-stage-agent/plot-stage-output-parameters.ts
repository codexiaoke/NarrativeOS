import {
  episodeExpansionStageProposalSchema,
  plotStructureStageProposalSchema,
  scenePlanningStageProposalSchema,
  type ExecutableStoryPlotStageId,
  type StoryPlotStageAgentRunIntent,
} from '@narrativeos/contracts';
import { z } from 'zod';

const PLOT_ARRAY_LIMITS: Readonly<Record<string, number>> = {
  arcContracts: 3,
  beatContracts: 6,
  decisionProposals: 4,
  dramaticObligations: 3,
  episodeContracts: 24,
  openQuestions: 4,
  options: 4,
  plotThreads: 2,
  sceneContracts: 1,
};
const SCENE_ARRAY_LIMITS: Readonly<Record<string, number>> = {
  addresseeCharacterIds: 16,
  beatContractUpserts: 2,
  decisionProposals: 3,
  elements: 6,
  openQuestions: 3,
  options: 3,
  participants: 16,
  referencedStoryEventIds: 16,
  sceneContractUpserts: 1,
  sceneTreatmentUpserts: 1,
};
const EPISODE_ARRAY_LIMITS: Readonly<Record<string, number>> = {
  episodeContractUpserts: 4,
  openQuestions: 3,
  sceneContractIds: 0,
};

export function createPlotStageOutputParameters(
  stageId: ExecutableStoryPlotStageId,
  intentKind?: StoryPlotStageAgentRunIntent['kind'],
): Readonly<Record<string, unknown>> {
  const isEpisodeExpansion = intentKind === 'expand_episodes';
  const schema = z.toJSONSchema(
    isEpisodeExpansion
      ? episodeExpansionStageProposalSchema
      : stageId === 'plot_structure'
        ? plotStructureStageProposalSchema
        : scenePlanningStageProposalSchema,
  ) as Readonly<Record<string, unknown>>;
  const constrained = constrainPlotSchema(
    schema,
    undefined,
    isEpisodeExpansion
      ? { arrayLimits: EPISODE_ARRAY_LIMITS, defaultArrayMaximum: 4, stringMaximum: 600 }
      : stageId === 'plot_structure'
        ? { arrayLimits: PLOT_ARRAY_LIMITS, defaultArrayMaximum: 8, stringMaximum: 300 }
        : { arrayLimits: SCENE_ARRAY_LIMITS, defaultArrayMaximum: 4, stringMaximum: 320 },
  ) as Record<string, unknown>;
  return isEpisodeExpansion
    ? simplifyEpisodeExpansionTransportSchema(constrained)
    : stageId === 'scene_planning'
      ? simplifyScenePlanningTransportSchema(constrained)
      : simplifyPlotStructureTransportSchema(constrained);
}

function simplifyPlotStructureTransportSchema(
  schema: Record<string, unknown>,
): Readonly<Record<string, unknown>> {
  const completePlanFields = [
    'dramaticObligations',
    'episodeContracts',
    'plotThreads',
    'sceneContracts',
    'sceneTreatments',
    'themeStatement',
  ] as const;
  const relaxed = relaxUuidTransportIdentifiers(schema) as Record<string, unknown>;
  const plan = mutableProperty(relaxed, 'plan');
  const climax = mutableProperty(plan, 'climaxContract');
  relaxed.required = requiredWithout(relaxed, ['stageId']);
  plan.additionalProperties = true;
  plan.required = ['arcContracts', 'beatContracts', 'climaxContract'];
  plan.anyOf = [
    { required: completePlanFields },
    {
      properties: {
        climaxContract: { required: completePlanFields, type: 'object' },
      },
      required: ['climaxContract'],
      type: 'object',
    },
  ];
  climax.additionalProperties = true;
  return relaxed;
}

function simplifyEpisodeExpansionTransportSchema(
  schema: Record<string, unknown>,
): Readonly<Record<string, unknown>> {
  const changeSet = mutableProperty(schema, 'changeSet');
  const episodeArray = mutableProperty(changeSet, 'episodeContractUpserts');
  const episode = mutableObject(episodeArray.items, 'Episode Contract array items');
  const episodeProperties = mutableObject(episode.properties, 'Episode Contract properties');
  episode.properties = {
    ...episodeProperties,
    episodeContractId: { maxLength: 80, minLength: 1, type: 'string' },
  };
  return schema;
}

function simplifyScenePlanningTransportSchema(
  schema: Record<string, unknown>,
): Readonly<Record<string, unknown>> {
  const changeSet = mutableProperty(schema, 'changeSet');
  const treatmentArray = mutableProperty(changeSet, 'sceneTreatmentUpserts');
  const treatment = mutableObject(treatmentArray.items, 'SceneTreatment array items');
  const participantArray = mutableProperty(treatment, 'participants');
  const participant = mutableObject(participantArray.items, 'SceneTreatment participant items');
  const elementArray = mutableProperty(treatment, 'elements');
  const elementUnion = mutableObject(elementArray.items, 'SceneTreatment element items');
  const variants = elementUnion.oneOf;
  if (!Array.isArray(variants) || variants.length !== 2) {
    throw new Error('SceneTreatment element JSON Schema variants are missing.');
  }
  const action = mutableObject(variants[0], 'SceneTreatment action schema');
  const dialogue = mutableObject(variants[1], 'SceneTreatment dialogue schema');
  const actionProperties = mutableObject(action.properties, 'SceneTreatment action properties');
  const dialogueProperties = mutableObject(
    dialogue.properties,
    'SceneTreatment dialogue properties',
  );

  changeSet.additionalProperties = true;
  changeSet.required = ['sceneTreatmentUpserts'];
  treatment.additionalProperties = true;
  treatment.properties = {
    ...mutableObject(treatment.properties, 'SceneTreatment properties'),
    sceneTreatmentId: { maxLength: 80, minLength: 1, type: 'string' },
  };
  treatment.required = (Array.isArray(treatment.required) ? treatment.required : []).filter(
    (name) => !['elements', 'exitHook', 'participants'].includes(String(name)),
  );
  participant.additionalProperties = true;
  elementArray.items = {
    additionalProperties: true,
    properties: {
      ...actionProperties,
      ...dialogueProperties,
      kind: { enum: ['action', 'dialogue'], type: 'string' },
      sceneTreatmentElementId: { maxLength: 80, minLength: 1, type: 'string' },
    },
    required: ['kind', 'sceneTreatmentElementId', 'text'],
    type: 'object',
  };
  return schema;
}

function mutableProperty(schema: Record<string, unknown>, name: string): Record<string, unknown> {
  const properties = mutableObject(schema.properties, 'JSON Schema properties');
  return mutableObject(properties[name], `JSON Schema property ${name}`);
}

function mutableObject(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`${label} must be an object.`);
  }
  return value as Record<string, unknown>;
}

function requiredWithout(
  schema: Readonly<Record<string, unknown>>,
  excluded: readonly string[],
): readonly unknown[] {
  return (Array.isArray(schema.required) ? schema.required : []).filter(
    (name) => !excluded.includes(String(name)),
  );
}

function relaxUuidTransportIdentifiers(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => relaxUuidTransportIdentifiers(item));
  if (typeof value !== 'object' || value === null) return value;
  const source = value as Readonly<Record<string, unknown>>;
  if (source.type === 'string' && source.format === 'uuid') {
    return {
      description:
        'Use an existing UUID from context for formal story data; for a new plot-local object, use a short semantic key and the system will assign its stable UUID.',
      maxLength: 80,
      minLength: 1,
      type: 'string',
    };
  }
  return Object.fromEntries(
    Object.entries(source).map(([key, item]) => [key, relaxUuidTransportIdentifiers(item)]),
  );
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
