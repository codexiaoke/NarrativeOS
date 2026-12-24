import { Type } from '../common/index.js';
export const CharacterDataSchema = Type.Object({ name: Type.String({ minLength: 1, maxLength: 200 }), description: Type.Optional(Type.String({ minLength: 1, maxLength: 8000 })), motivation: Type.Optional(Type.String({ minLength: 1, maxLength: 8000 })) }, { additionalProperties: false });
