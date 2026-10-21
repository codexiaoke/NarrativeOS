import { Type, ReferenceSchema, IdempotencyKeySchema, type Static } from '../common/index.js';
import { ProjectCoverSchema } from './cover.schema.js';
export { ProjectCoverSchema, ProjectCoverStateSchema, ProjectCoverReadInputSchema, ProjectCoverSetInputSchema,
  ProjectCoverImportInputSchema, ProjectCoverWriteOutputSchema } from './cover.schema.js';
export type { ProjectCover, ProjectCoverState, ProjectCoverReadInput, ProjectCoverSetInput, ProjectCoverImportInput, ProjectCoverWriteOutput } from './cover.schema.js';

export const ProjectSchema = Type.Object({
  projectRef: ReferenceSchema,
  name: Type.String({ minLength: 1, maxLength: 120 }),
  createdAt: Type.String(),
  cover: Type.Optional(ProjectCoverSchema),
}, { additionalProperties: false });
export const ScopeSchema = Type.Object({
  scopeRef: ReferenceSchema, projectRef: ReferenceSchema,
  branchRef: ReferenceSchema, revision: ReferenceSchema,
}, { additionalProperties: false });
export const ProjectOpenSchema = Type.Object({ project: ProjectSchema, scope: ScopeSchema }, { additionalProperties: false });
export const ProjectCreateInputSchema = Type.Object({
  name: Type.String({ minLength: 1, maxLength: 120, description: '项目名称，可以先用暂定名。' }),
  idempotencyKey: IdempotencyKeySchema,
}, { additionalProperties: false });
export const ProjectCreateOutputSchema = Type.Object({
  ...ProjectOpenSchema.properties, replayed: Type.Boolean(),
}, { additionalProperties: false });
export const ProjectOpenInputSchema = Type.Object({
  projectRef: ReferenceSchema, branchRef: Type.Optional(ReferenceSchema),
}, { additionalProperties: false });
export const ProjectListInputSchema = Type.Object({
  after: Type.Optional(ReferenceSchema),
  limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 50 })),
}, { additionalProperties: false });
export const ProjectListOutputSchema = Type.Object({
  projects: Type.Array(ProjectSchema), nextCursor: Type.Union([ReferenceSchema, Type.Null()]),
}, { additionalProperties: false });
export type Project = Static<typeof ProjectSchema>;
export type ProjectScope = Static<typeof ScopeSchema>;
export type ProjectOpen = Static<typeof ProjectOpenSchema>;
export type ProjectCreateInput = Static<typeof ProjectCreateInputSchema>;
export type ProjectCreateOutput = Static<typeof ProjectCreateOutputSchema>;
export type ProjectOpenInput = Static<typeof ProjectOpenInputSchema>;
export type ProjectListInput = Static<typeof ProjectListInputSchema>;
export type ProjectListOutput = Static<typeof ProjectListOutputSchema>;
