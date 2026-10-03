import { Type, ReferenceSchema } from '../common/index.js';
const characters = Type.Optional(Type.Array(ReferenceSchema, { maxItems: 20, uniqueItems: true }));
export const EventDataSchema = Type.Object({ title: Type.String({ minLength: 1, maxLength: 200 }), description: Type.Optional(Type.String({ minLength: 1, maxLength: 10000 })),
  locationRef: Type.Optional(Type.Union([ReferenceSchema, Type.Null()])), plotlineRef: Type.Optional(Type.Union([ReferenceSchema, Type.Null()])),
  characterRefs: characters, timeLabel: Type.Optional(Type.String({ minLength: 1, maxLength: 500 })),
}, { additionalProperties: false });
export const PlotlineDataSchema = Type.Object({ title: Type.String({ minLength: 1, maxLength: 200 }), description: Type.Optional(Type.String({ minLength: 1, maxLength: 10000 })),
  characterRefs: characters,
}, { additionalProperties: false });
