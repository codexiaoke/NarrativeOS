import { Type, ReferenceSchema, type Static } from '../common/index.js';
export const EntityTypeSchema = Type.Union((['AdaptationPlan', 'DevelopmentProposal', 'StoryPlan', 'Character', 'Location', 'Plotline', 'Event', 'Scene', 'Episode', 'IPBible', 'Season', 'CharacterState', 'StoryThread', 'Source', 'CreativeIntent', 'UserDecision', 'OpenQuestion'] as const).map(value => Type.Literal(value)));
export const OntologySchema = Type.Object({
  namespace: Type.Literal('narrativeos.filmmaking'), version: Type.Union([Type.Literal('0.1.0'), Type.Literal('0.2.0'), Type.Literal('0.3.0'), Type.Literal('0.4.0')]),
  entities: Type.Array(EntityTypeSchema, { uniqueItems: true, minItems: 1 }),
  predicates: Type.Array(Type.Object({
    name: Type.String({ pattern: '^[a-z][a-z_]+$' }), subjectTypes: Type.Array(EntityTypeSchema, { minItems: 1 }),
    objectKind: Type.Union([Type.Literal('reference'), Type.Literal('text')]),
    objectTypes: Type.Array(EntityTypeSchema), description: Type.String({ minLength: 1 }),
    propagatesImpact: Type.Boolean(),
  }, { additionalProperties: false }), { minItems: 1 }),
}, { additionalProperties: false });
export type Ontology = Static<typeof OntologySchema>;
export type EntityType = Static<typeof EntityTypeSchema>;
export const OntologyUpgradePreviewInputSchema = Type.Object({ scopeRef: ReferenceSchema, expectedRevision: ReferenceSchema }, { additionalProperties: false });
export const OntologyUpgradePreviewOutputSchema = Type.Object({ revision: ReferenceSchema,
  namespace: Type.String(), currentVersion: Type.String(), availableVersion: Type.Optional(Type.String()),
  canUpgrade: Type.Boolean(), message: Type.String(), addedEntities: Type.Array(EntityTypeSchema), addedPredicates: Type.Array(Type.String()),
}, { additionalProperties: false });
export type OntologyUpgradePreviewInput = Static<typeof OntologyUpgradePreviewInputSchema>;
export type OntologyUpgradePreviewOutput = Static<typeof OntologyUpgradePreviewOutputSchema>;
