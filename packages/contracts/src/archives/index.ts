import { Type, ReferenceSchema, type Static } from '../common/index.js';

export const ArchiveManifestSchema = Type.Object({
  format: Type.Literal('narrativeos-archive'), version: Type.Literal(1),
  archiveRef: ReferenceSchema, kind: Type.Union([Type.Literal('instance'), Type.Literal('project')]),
  createdAt: Type.String(), projects: Type.Array(Type.Object({ projectRef: ReferenceSchema, name: Type.String() }, { additionalProperties: false })),
  activeTasks: Type.Integer({ minimum: 0 }),
  files: Type.Array(Type.Object({ path: Type.String({ minLength: 1, maxLength: 1024 }),
    sha256: Type.String({ pattern: '^[a-f0-9]{64}$' }), sizeBytes: Type.Integer({ minimum: 0 }) }, { additionalProperties: false }), { minItems: 1, maxItems: 100000 }),
}, { additionalProperties: false });
export type ArchiveManifest = Static<typeof ArchiveManifestSchema>;
