import { Type, type Static } from '../common/index.js';
// Allow the media contracts' base64 payloads plus their JSON/MCP envelope.
// Keep stdio and HTTP aligned so a valid image cannot close the client bridge.
export const MAX_REQUEST_BYTES = 24 * 1024 * 1024;
// The current web entry identifies the contracts bundled into an open page.
export const WEB_ENTRY_HEADER = 'x-narrativeos-web-entry';
export const IdentitySchema = Type.Object({ instanceId: Type.String({ minLength: 16 }), adminToken: Type.String({ minLength: 32 }), clientTokens: Type.Object({ codex: Type.String({ minLength: 32 }), workbuddy: Type.String({ minLength: 32 }) }, { additionalProperties: false }) }, { additionalProperties: false });
// SemVer 2.0 numbered-capture pattern: https://semver.org/#is-there-a-suggested-regular-expression-regex-to-check-a-semver-string
export const RELEASE_VERSION_PATTERN = String.raw`^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$`;
export const ReleaseVersionSchema = Type.String({ pattern: RELEASE_VERSION_PATTERN });
export const ActiveReleaseSchema = Type.Object({ version: ReleaseVersionSchema, packageDirectory: Type.String(), nodePath: Type.String(), activatedAt: Type.String() }, { additionalProperties: false });
export const ServiceStateSchema = Type.Object({ instanceId: Type.String(), pid: Type.Integer({ minimum: 1 }), address: Type.String(), version: Type.String(), startedAt: Type.String() }, { additionalProperties: false });
export type Identity = Static<typeof IdentitySchema>;
export type ActiveRelease = Static<typeof ActiveReleaseSchema>;
export type ServiceState = Static<typeof ServiceStateSchema>;
export const UpgradeJournalSchema = Type.Object({ schemaVersion: Type.Literal(1),
  phase: Type.Union([Type.Literal('prepared'), Type.Literal('backed_up'), Type.Literal('restored')]),
  previous: ActiveReleaseSchema, candidate: ActiveReleaseSchema,
  backupId: Type.String({ pattern: '^[0-9a-f-]{36}$' }), createdAt: Type.String(),
  databaseHash: Type.Optional(Type.String({ pattern: '^[a-f0-9]{64}$' })),
}, { additionalProperties: false });
export type UpgradeJournal = Static<typeof UpgradeJournalSchema>;
export const RestoreJournalSchema = Type.Object({ version: Type.Literal(1), phase: Type.Union([Type.Literal('prepared'), Type.Literal('committed')]),
  recoveryId: Type.String({ pattern: '^[a-f0-9-]{36}$' }), stageName: Type.String({ pattern: '^restore-[a-zA-Z0-9]+$' }),
}, { additionalProperties: false });
