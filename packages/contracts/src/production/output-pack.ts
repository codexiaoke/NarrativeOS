import { Type, type Static } from '../common/index.js';
export const OutputPackManifestSchema = Type.Object({
  schemaVersion: Type.Literal(1), status: Type.Literal('auxiliary_files_saved'),
  packId: Type.String({ pattern: '^[a-f0-9]{32}$' }),
  files: Type.Array(Type.Object({
    file: Type.String({ pattern: '^(frame-[0-9]{6}\\.png|native-audio\\.wav|latent\\.safetensors|executed-api\\.json)$' }),
    sha256: Type.String({ pattern: '^[a-f0-9]{64}$' }), sizeBytes: Type.Integer({ minimum: 1, maximum: 512 * 1024 * 1024 }),
  }, { additionalProperties: false }), { minItems: 1, maxItems: 64 }),
}, { additionalProperties: true });
export type OutputPackManifest = Static<typeof OutputPackManifestSchema>;
