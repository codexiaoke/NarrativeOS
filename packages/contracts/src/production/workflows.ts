import { Type, type Static, ReferenceSchema, IdempotencyKeySchema } from '../common/index.js';
import { WorkflowRecordSchema, WorkflowSummarySchema, WorkflowRegisterInputSchema, WorkflowCheckInputSchema, ProductionWriteOutputSchema } from './index.js';
export const GlobalWorkflowStateSchema = Type.Object({ revision: ReferenceSchema,
  defaultWorkflowRef: Type.Union([ReferenceSchema, Type.Null()]), workflows: Type.Array(WorkflowRecordSchema),
}, { additionalProperties: false });
export type GlobalWorkflowState = Static<typeof GlobalWorkflowStateSchema>;
export const GlobalWorkflowReadInputSchema = Type.Object({}, { additionalProperties: false });
export const GlobalWorkflowReadOutputSchema = Type.Object({ revision: ReferenceSchema,
  defaultWorkflowRef: GlobalWorkflowStateSchema.properties.defaultWorkflowRef, workflows: Type.Array(WorkflowSummarySchema),
}, { additionalProperties: false });
export type GlobalWorkflowReadOutput = Static<typeof GlobalWorkflowReadOutputSchema>;
const Write = { expectedLibraryRevision: ReferenceSchema, idempotencyKey: IdempotencyKeySchema };
export const GlobalWorkflowRegisterInputSchema = Type.Object({
  ...Type.Omit(WorkflowRegisterInputSchema, ['scopeRef', 'expectedProductionRevision', 'idempotencyKey']).properties,
  ...Write, setDefault: Type.Optional(Type.Boolean()),
}, { additionalProperties: false });
export type GlobalWorkflowRegisterInput = Static<typeof GlobalWorkflowRegisterInputSchema>;
export const GlobalWorkflowPublishInputSchema = Type.Object({ ...Write, scopeRef: ReferenceSchema,
  workflowRef: ReferenceSchema, expectedWorkflowVersion: Type.Integer({ minimum: 1 }), setDefault: Type.Optional(Type.Boolean()),
}, { additionalProperties: false });
export type GlobalWorkflowPublishInput = Static<typeof GlobalWorkflowPublishInputSchema>;
export const GlobalWorkflowDefaultInputSchema = Type.Object({ ...Write,
  workflowRef: GlobalWorkflowStateSchema.properties.defaultWorkflowRef,
}, { additionalProperties: false });
export type GlobalWorkflowDefaultInput = Static<typeof GlobalWorkflowDefaultInputSchema>;
export const GlobalWorkflowCheckInputSchema = Type.Omit(WorkflowCheckInputSchema, ['scopeRef']);
export type GlobalWorkflowCheckInput = Static<typeof GlobalWorkflowCheckInputSchema>;
export const GlobalWorkflowWriteOutputSchema = ProductionWriteOutputSchema;
