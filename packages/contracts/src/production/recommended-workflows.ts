import { Type, ReferenceSchema, IdempotencyKeySchema, type Static } from '../common/index.js';
import { WorkflowRegisterInputSchema } from './index.js';

const Hash = Type.String({ pattern: '^[a-f0-9]{64}$' });
const Version = Type.String({ pattern: '^[0-9]+[.][0-9]+[.][0-9]+$', maxLength: 40 });
export const RecommendedWorkflowManifestSchema = Type.Object({
  presetRef: Type.String({ pattern: '^[a-z][a-z0-9-]{0,79}$' }), version: Version,
  name: Type.String({ minLength: 1, maxLength: 200 }), description: Type.String({ minLength: 1, maxLength: 2000 }),
  application: Type.Object({ uuid: Type.String({ pattern: '^[A-Za-z0-9]{1,80}$' }), version: Type.String({ pattern: '^v[0-9.]+$', maxLength: 40 }) }, { additionalProperties: false }),
  apiSha256: Hash, mappingSha256: Hash, graphHash: Hash,
  validationNote: Type.String({ minLength: 1, maxLength: 2000 }),
}, { additionalProperties: false });
export type RecommendedWorkflowManifest = Static<typeof RecommendedWorkflowManifestSchema>;
export const RecommendedWorkflowMappingSchema = Type.Omit(WorkflowRegisterInputSchema,
  ['scopeRef', 'expectedProductionRevision', 'idempotencyKey', 'workflowRef', 'apiJson', 'fileName', 'source']);
export type RecommendedWorkflowMapping = Static<typeof RecommendedWorkflowMappingSchema>;
export const RecommendedWorkflowReadInputSchema = Type.Object({}, { additionalProperties: false });
export const RecommendedWorkflowReadOutputSchema = Type.Object({ presets: Type.Array(RecommendedWorkflowManifestSchema) }, { additionalProperties: false });
export type RecommendedWorkflowReadOutput = Static<typeof RecommendedWorkflowReadOutputSchema>;
export const RecommendedWorkflowSelectInputSchema = Type.Object({
  presetRef: RecommendedWorkflowManifestSchema.properties.presetRef, expectedPresetVersion: Version,
  expectedLibraryRevision: ReferenceSchema, idempotencyKey: IdempotencyKeySchema, setDefault: Type.Boolean(),
}, { additionalProperties: false });
export type RecommendedWorkflowSelectInput = Static<typeof RecommendedWorkflowSelectInputSchema>;
export const RecommendedWorkflowFileInputSchema = Type.Object({ presetRef: RecommendedWorkflowManifestSchema.properties.presetRef,
  version: Version, file: Type.Union([Type.Literal('api'), Type.Literal('mapping')]),
}, { additionalProperties: false });
export type RecommendedWorkflowFileInput = Static<typeof RecommendedWorkflowFileInputSchema>;
export const RecommendedWorkflowFileOutputSchema = Type.Object({ presetRef: ReferenceSchema, version: Version,
  fileName: Type.String(), sha256: Hash, content: Type.String({ maxLength: 4_000_000 }),
}, { additionalProperties: false });
export type RecommendedWorkflowFileOutput = Static<typeof RecommendedWorkflowFileOutputSchema>;
