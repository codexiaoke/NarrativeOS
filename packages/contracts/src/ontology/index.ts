import { Type, type Static } from '../common/index.js';
export const EntityTypeSchema = Type.Union((['StoryPlan', 'Character', 'Location', 'Plotline', 'Event', 'Scene', 'Source', 'CreativeIntent', 'UserDecision', 'OpenQuestion'] as const).map(value => Type.Literal(value)));
export const OntologySchema = Type.Object({
  namespace: Type.Literal('narrativeos.filmmaking'), version: Type.String({ pattern: '^0\\.1\\.0$' }),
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
