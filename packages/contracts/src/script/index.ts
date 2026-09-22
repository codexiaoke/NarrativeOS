import { Type } from '../common/index.js';
export const SceneDataSchema = Type.Object({ title: Type.String({ minLength: 1, maxLength: 200 }), body: Type.Optional(Type.String({ minLength: 1, maxLength: 30000 })) }, { additionalProperties: false });
