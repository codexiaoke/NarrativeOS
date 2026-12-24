import { Type, ReferenceSchema, type Static } from '../common/index.js';
import { ProjectSchema, ScopeSchema, ProjectOpenInputSchema } from './index.js';
import { VideoJobStatusSchema } from '../production/index.js';

const object = { additionalProperties: false } as const;
const count = Type.Integer({ minimum: 0 });
export const ProjectOverviewInputSchema = ProjectOpenInputSchema;
export const ProjectOverviewOutputSchema = Type.Object({
  project: ProjectSchema, scope: ScopeSchema, capturedAt: Type.String(),
  coverage: Type.Object({ contentInitialized: Type.Boolean(), historyIncluded: Type.Literal(false), previewLimit: Type.Literal(5) }, object),
  content: Type.Object({ entities: count, claims: count,
    entityTypes: Type.Array(Type.Object({ entityType: Type.String(), count }, object)),
    scenes: count, scenePreviewTruncated: Type.Boolean(),
    scenePreview: Type.Array(Type.Object({ entityRef: ReferenceSchema, title: Type.String({ maxLength: 120 }), blocks: count }, object), { maxItems: 5 }),
  }, object),
  production: Type.Object({ revision: ReferenceSchema, shots: count, prompts: count, plans: count, projectWorkflows: count, sequences: count,
    shotPreviewTruncated: Type.Boolean(),
    shotPreview: Type.Array(Type.Object({ shotRef: ReferenceSchema, sceneRef: ReferenceSchema, version: Type.Integer({ minimum: 1 }), title: Type.String({ maxLength: 120 }) }, object), { maxItems: 5 }),
    videoJobs: Type.Object({ total: count, statuses: Type.Array(Type.Object({ status: VideoJobStatusSchema, count }, object)),
      active: count, activePreviewTruncated: Type.Boolean(),
      activePreview: Type.Array(Type.Object({ jobRef: ReferenceSchema, planRef: ReferenceSchema, status: VideoJobStatusSchema,
        stage: Type.String({ maxLength: 160 }), updatedAt: Type.String() }, object), { maxItems: 5 }),
    }, object),
  }, object),
  assets: Type.Object({ characterCandidates: count, visualCandidates: count, adoptedCharacterRequirements: count, adoptedVisualSubjects: count }, object),
  recycle: Type.Object({ deletedGroups: count }, object),
  message: Type.String(),
}, object);
export type ProjectOverviewInput = Static<typeof ProjectOverviewInputSchema>;
export type ProjectOverviewOutput = Static<typeof ProjectOverviewOutputSchema>;
