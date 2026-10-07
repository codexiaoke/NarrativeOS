import { Type, type Static } from '../common/index.js';

const InstanceId = Type.String({ pattern: '^pro-[A-Za-z0-9-]+$', maxLength: 128 });
export const AutoDLPrivateConfigSchema = Type.Object({
  token: Type.String({ maxLength: 4096 }),
  powerRequest: Type.Optional(Type.Object({ instanceUuid: InstanceId, action: Type.Union([Type.Literal('start'), Type.Literal('stop')]), requestedAt: Type.String() }, { additionalProperties: false })),
  instanceUuid: Type.Optional(InstanceId),
  serverRef: Type.Optional(Type.String({ minLength: 1, maxLength: 128 })),
  idleShutdownMinutes: Type.Union([Type.Integer({ minimum: 1, maximum: 120 }), Type.Null()]),
}, { additionalProperties: false });
export type AutoDLConfig = Static<typeof AutoDLPrivateConfigSchema>;
export const AutoDLReadInputSchema = Type.Object({}, { additionalProperties: false });
export const AutoDLSettingsInputSchema = Type.Object({
  expectedRevision: Type.String({ minLength: 1 }),
  token: Type.Optional(Type.String({ minLength: 1, maxLength: 4096 })),
  clearToken: Type.Optional(Type.Boolean()),
  binding: Type.Optional(Type.Union([Type.Object({ instanceUuid: InstanceId, serverRef: Type.String({ minLength: 1, maxLength: 128 }) }, { additionalProperties: false }), Type.Null()])),
  idleShutdownMinutes: Type.Optional(AutoDLPrivateConfigSchema.properties.idleShutdownMinutes),
}, { additionalProperties: false });
export type AutoDLSettingsInput = Static<typeof AutoDLSettingsInputSchema>;
export const AutoDLSettingsOutputSchema = Type.Object({
  revision: Type.String(), tokenConfigured: Type.Boolean(),
  binding: Type.Union([Type.Object({ instanceUuid: InstanceId, serverRef: Type.String(), serverName: Type.String(), apiUrl: Type.String() }, { additionalProperties: false }), Type.Null()]),
  idleShutdownMinutes: AutoDLPrivateConfigSchema.properties.idleShutdownMinutes,
  monitor: Type.Object({ checkedAt: Type.Union([Type.String(), Type.Null()]), status: Type.String(), message: Type.String(),
    idleSince: Type.Union([Type.String(), Type.Null()]), pendingJobs: Type.Integer({ minimum: 0 }),
  }, { additionalProperties: false }),
}, { additionalProperties: false });
export type AutoDLSettingsOutput = Static<typeof AutoDLSettingsOutputSchema>;
export const AutoDLInstanceSchema = Type.Object({ instanceUuid: InstanceId, name: Type.String(), status: Type.String(), region: Type.String(), gpu: Type.String(), application: Type.String(),
  startedAt: Type.Union([Type.String(), Type.Null()]), chargeType: Type.String(),
}, { additionalProperties: false });
export type AutoDLInstance = Static<typeof AutoDLInstanceSchema>;
export const AutoDLListInputSchema = Type.Object({ page: Type.Optional(Type.Integer({ minimum: 1, maximum: 10000 })) }, { additionalProperties: false });
export const AutoDLListOutputSchema = Type.Object({ instances: Type.Array(AutoDLInstanceSchema), page: Type.Integer(), totalPages: Type.Integer({ minimum: 0 }) }, { additionalProperties: false });
export type AutoDLListOutput = Static<typeof AutoDLListOutputSchema>;
export const AutoDLPowerInputSchema = Type.Object({ expectedRevision: Type.String({ minLength: 1 }), instanceUuid: InstanceId,
  action: Type.Union([Type.Literal('start'), Type.Literal('stop')]),
}, { additionalProperties: false });
export type AutoDLPowerInput = Static<typeof AutoDLPowerInputSchema>;
export const AutoDLPowerOutputSchema = Type.Object({ action: AutoDLPowerInputSchema.properties.action, requested: Type.Boolean(), status: Type.String(), message: Type.String() }, { additionalProperties: false });
