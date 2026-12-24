import { Type } from '../common/index.js';
export const StoryDataSchema = Type.Object({ title: Type.String({ minLength: 1, maxLength: 200 }), premise: Type.Optional(Type.String({ minLength: 1, maxLength: 4000 })), synopsis: Type.Optional(Type.String({ minLength: 1, maxLength: 20000 })) }, { additionalProperties: false });
