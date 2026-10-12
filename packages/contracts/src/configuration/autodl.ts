import { Type, ReferenceSchema, IdempotencyKeySchema, type Static } from '../common/index.js';

const InstanceId = Type.String({ pattern: '^pro-[A-Za-z0-9-]+$', maxLength: 128 });
const PresetSelection = Type.Object({ presetRef: ReferenceSchema, presetVersion: ReferenceSchema }, { additionalProperties: false });
export const AutoDLPrivateConfigSchema = Type.Object({
  token: Type.String({ maxLength: 4096 }),
  powerRequest: Type.Optional(Type.Object({ instanceUuid: InstanceId, action: Type.Union([Type.Literal('start'), Type.Literal('stop')]), requestedAt: Type.String() }, { additionalProperties: false })),
  instanceUuid: Type.Optional(InstanceId),
  serverRef: Type.Optional(Type.String({ minLength: 1, maxLength: 128 })),
  recommendedPreset: Type.Optional(PresetSelection),
  idleShutdownMinutes: Type.Union([Type.Integer({ minimum: 1, maximum: 120 }), Type.Null()]),
}, { additionalProperties: false });
export type AutoDLConfig = Static<typeof AutoDLPrivateConfigSchema>;
export const AutoDLReadInputSchema = Type.Object({}, { additionalProperties: false });
export const AutoDLSettingsInputSchema = Type.Object({
  expectedRevision: Type.String({ minLength: 1 }),
  token: Type.Optional(Type.String({ minLength: 1, maxLength: 4096 })),
  clearToken: Type.Optional(Type.Boolean()),
  binding: Type.Optional(Type.Union([Type.Object({ instanceUuid: InstanceId, serverRef: Type.String({ minLength: 1, maxLength: 128 }), recommendedPreset: Type.Optional(PresetSelection) }, { additionalProperties: false }), Type.Null()])),
  idleShutdownMinutes: Type.Optional(AutoDLPrivateConfigSchema.properties.idleShutdownMinutes),
}, { additionalProperties: false });
export type AutoDLSettingsInput = Static<typeof AutoDLSettingsInputSchema>;
export const AutoDLSettingsOutputSchema = Type.Object({
  revision: Type.String(), tokenConfigured: Type.Boolean(),
  binding: Type.Union([Type.Object({ instanceUuid: InstanceId, serverRef: Type.String(), serverName: Type.String(), apiUrl: Type.String(), recommendedPreset: Type.Optional(PresetSelection) }, { additionalProperties: false }), Type.Null()]),
  idleShutdownMinutes: AutoDLPrivateConfigSchema.properties.idleShutdownMinutes,
  monitor: Type.Object({ checkedAt: Type.Union([Type.String(), Type.Null()]), status: Type.String(), message: Type.String(),
    idleSince: Type.Union([Type.String(), Type.Null()]), pendingJobs: Type.Integer({ minimum: 0 }),
  }, { additionalProperties: false }),
}, { additionalProperties: false });
export type AutoDLSettingsOutput = Static<typeof AutoDLSettingsOutputSchema>;
export const AutoDLInstanceSchema = Type.Object({ instanceUuid: InstanceId, name: Type.String(), status: Type.String(), region: Type.String(), gpu: Type.String(), application: Type.String(),
  applicationUuid: Type.Optional(Type.String()), applicationVersion: Type.Optional(Type.String()),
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

export const AutoDLApplicationCheckInputSchema = Type.Object({ instanceUuid: InstanceId, presetRef: ReferenceSchema, expectedPresetVersion: ReferenceSchema }, { additionalProperties: false });
export type AutoDLApplicationCheckInput = Static<typeof AutoDLApplicationCheckInputSchema>;
export const AutoDLApplicationCheckOutputSchema = Type.Object({ instanceUuid: InstanceId, applicationUuid: Type.Union([Type.String(), Type.Null()]),
  applicationVersion: Type.Union([Type.String(), Type.Null()]), expectedApplicationUuid: Type.String(), expectedApplicationVersion: Type.String(),
  status: Type.Union([Type.Literal('matched'), Type.Literal('different'), Type.Literal('unknown')]), message: Type.String(),
}, { additionalProperties: false });
export type AutoDLApplicationCheckOutput = Static<typeof AutoDLApplicationCheckOutputSchema>;
export const AutoDLInstanceDetailsSchema = Type.Object({ instanceUuid: InstanceId, applicationUuid: Type.Union([Type.String(), Type.Null()]), applicationVersion: Type.Union([Type.String(), Type.Null()]) }, { additionalProperties: false });
export type AutoDLInstanceDetails = Static<typeof AutoDLInstanceDetailsSchema>;
export const AutoDLCreateInputSchema = Type.Object({ expectedRevision: ReferenceSchema, presetRef: ReferenceSchema, expectedPresetVersion: ReferenceSchema,
  idempotencyKey: IdempotencyKeySchema, name: Type.String({ minLength: 1, maxLength: 60 }),
  gpuSpec: Type.Union(['h800', 'v-48g', 'pro6000-p', 'v-32g-p', 'v-48g-350w', '5090-p'].map(value => Type.Literal(value))),
  gpuAmount: Type.Integer({ minimum: 1, maximum: 4 }), expandSystemDiskGb: Type.Integer({ minimum: 0, maximum: 500 }),
  dataCenters: Type.Array(Type.String({ pattern: '^[A-Za-z][A-Za-z0-9-]{0,79}$' }), { maxItems: 8, uniqueItems: true }), chargeType: Type.Literal('payg'),
}, { additionalProperties: false });
export type AutoDLCreateInput = Static<typeof AutoDLCreateInputSchema>;
export const AutoDLCreateRecordSchema = Type.Object({ requestRef: ReferenceSchema, clientId: ReferenceSchema, idempotencyKey: IdempotencyKeySchema,
  fingerprint: Type.String({ pattern: '^[a-f0-9]{64}$' }), input: AutoDLCreateInputSchema, providerName: Type.String(),
  applicationUuid: Type.String(), applicationVersion: Type.String(), requestedAt: Type.String(),
  status: Type.Union([Type.Literal('confirmation_pending'), Type.Literal('created')]), instanceUuid: Type.Optional(InstanceId),
}, { additionalProperties: false });
export type AutoDLCreateRecord = Static<typeof AutoDLCreateRecordSchema>;
export const AutoDLCreateStatusInputSchema = Type.Object({ requestRef: ReferenceSchema }, { additionalProperties: false });
export type AutoDLCreateStatusInput = Static<typeof AutoDLCreateStatusInputSchema>;
export const AutoDLCreateOutputSchema = Type.Object({ requestRef: ReferenceSchema, status: AutoDLCreateRecordSchema.properties.status,
  instanceUuid: Type.Union([InstanceId, Type.Null()]), replayed: Type.Boolean(), message: Type.String(),
}, { additionalProperties: false });
export type AutoDLCreateOutput = Static<typeof AutoDLCreateOutputSchema>;
export const AutoDLCreateReadInputSchema = Type.Object({}, { additionalProperties: false });
export const AutoDLCreateReadOutputSchema = Type.Object({ requests: Type.Array(Type.Object({
  ...Type.Omit(AutoDLCreateRecordSchema, ['clientId', 'idempotencyKey', 'fingerprint', 'input', 'providerName']).properties, name: Type.String(),
}, { additionalProperties: false })), total: Type.Integer({ minimum: 0 }) }, { additionalProperties: false });
