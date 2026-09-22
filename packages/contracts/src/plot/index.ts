import { Type } from '../common/index.js';
export const EventDataSchema = Type.Object({ title: Type.String({ minLength: 1, maxLength: 200 }), description: Type.Optional(Type.String({ minLength: 1, maxLength: 10000 })) }, { additionalProperties: false });
export const PlotlineDataSchema = Type.Object({ title: Type.String({ minLength: 1, maxLength: 200 }), description: Type.Optional(Type.String({ minLength: 1, maxLength: 10000 })) }, { additionalProperties: false });
