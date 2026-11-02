import { AutoDLPrivateConfigSchema } from './autodl.js';
import { Type, type Static } from '../common/index.js';

export const GenerationServerSchema = Type.Object({ serverRef: Type.String({ minLength: 1, maxLength: 128 }),
  name: Type.String({ minLength: 1, maxLength: 200 }), apiUrl: Type.String({ minLength: 1, maxLength: 2048 }),
  enabled: Type.Boolean(), maxConcurrent: Type.Integer({ minimum: 1, maximum: 8 }),
}, { additionalProperties: false });
export type GenerationServer = Static<typeof GenerationServerSchema>;
export const GenerationServerCatalogSchema = Type.Object({ revision: Type.String(), servers: Type.Array(GenerationServerSchema),
  defaultServerRef: Type.Union([Type.String(), Type.Null()]),
}, { additionalProperties: false });
export type GenerationServerCatalog = Static<typeof GenerationServerCatalogSchema>;
export const GenerationServerReadInputSchema = Type.Object({}, { additionalProperties: false });
const ComfyConfigurationSchema = Type.Object({ apiUrl: Type.String({ maxLength: 2048 }),
  servers: Type.Optional(Type.Array(GenerationServerSchema, { maxItems: 16 })),
  defaultServerRef: Type.Optional(Type.String({ minLength: 1, maxLength: 128 })),
}, { additionalProperties: false });

export const VideoApiPrivateConfigSchema = Type.Object({ autodl: Type.Object({
  token: Type.Optional(Type.String({ minLength: 1, maxLength: 4096 })), enabled: Type.Boolean(),
  maxConcurrent: Type.Integer({ minimum: 1, maximum: 8 }),
}, { additionalProperties: false }) }, { additionalProperties: false });
export const VideoApiPublicConfigSchema = Type.Object({ autodl: Type.Object({
  configured: Type.Boolean(), enabled: Type.Boolean(), maxConcurrent: Type.Integer({ minimum: 1, maximum: 8 }),
}, { additionalProperties: false }) }, { additionalProperties: false });

// Local configuration only. Secret-bearing values must never be returned by MCP or API.
export const ApplicationConfigSchema = Type.Object({
  schemaVersion: Type.Literal(2),
  server: Type.Object({
    host: Type.Literal('127.0.0.1'),
    port: Type.Integer({ minimum: 1024, maximum: 65535 }),
  }, { additionalProperties: false }),
  comfyui: Type.Optional(ComfyConfigurationSchema),
  autodl: Type.Optional(AutoDLPrivateConfigSchema),
  videoApi: Type.Optional(VideoApiPrivateConfigSchema),
}, { additionalProperties: false });
export type ApplicationConfig = Static<typeof ApplicationConfigSchema>;

export function defaultApplicationConfig(): ApplicationConfig {
  return {
    schemaVersion: 2,
    server: { host: '127.0.0.1', port: 43123 },
    comfyui: { apiUrl: '' },
  };
}

export const PublicConfigurationSchema = Type.Object({
  schemaVersion: Type.Literal(2), server: ApplicationConfigSchema.properties.server,
  comfyui: ComfyConfigurationSchema, videoApi: Type.Optional(VideoApiPublicConfigSchema),
}, { additionalProperties: false });
export const ConfigurationReadInputSchema = Type.Object({}, { additionalProperties: false });
export const ConfigurationUpdateInputSchema = Type.Object({
  expectedRevision: Type.String({ minLength: 1 }),
  changes: Type.Object({
    videoApi: Type.Optional(Type.Object({ autodl: Type.Object({
      token: Type.Optional(Type.Union([Type.String({ minLength: 1, maxLength: 4096 }), Type.Null()])),
      enabled: Type.Optional(Type.Boolean()), maxConcurrent: Type.Optional(Type.Integer({ minimum: 1, maximum: 8 })),
    }, { additionalProperties: false, minProperties: 1 }) }, { additionalProperties: false })),
    comfyui: Type.Optional(Type.Object({ apiUrl: Type.Optional(ComfyConfigurationSchema.properties.apiUrl),
      servers: ComfyConfigurationSchema.properties.servers,
      defaultServerRef: Type.Optional(Type.Union([Type.String({ minLength: 1, maxLength: 128 }), Type.Null()])),
    }, { additionalProperties: false, minProperties: 1 })),
  }, { additionalProperties: false, minProperties: 1 }),
}, { additionalProperties: false });
export const ConfigurationOutputSchema = Type.Object({
  revision: Type.String(), configuration: PublicConfigurationSchema,
  effectiveSource: Type.Literal('application_config_file'),
}, { additionalProperties: false });
export type ConfigurationUpdateInput = Static<typeof ConfigurationUpdateInputSchema>;
export type ConfigurationOutput = Static<typeof ConfigurationOutputSchema>;

export const SessionExchangeInputSchema = Type.Object({ code: Type.String({ minLength: 32, maxLength: 128 }) }, { additionalProperties: false });
export const SessionLoginInputSchema = Type.Object({ username: Type.Literal('admin'), password: Type.String({ minLength: 1, maxLength: 256 }) }, { additionalProperties: false });
export const SessionSetupInputSchema = Type.Object({ username: Type.Literal('admin'), password: Type.String({ minLength: 10, maxLength: 256 }) }, { additionalProperties: false });
export const SessionStateOutputSchema = Type.Object({ accountConfigured: Type.Boolean() }, { additionalProperties: false });
export const SessionAuthOutputSchema = Type.Object({ csrf: Type.String({ minLength: 1 }) }, { additionalProperties: false });
