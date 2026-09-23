import { ProviderEvaluationSchema } from '../decisions/index.js';
import { Type, type Static } from '../common/index.js';

// Local configuration only. Secret-bearing values must never be returned by MCP or API.
export const ApplicationConfigSchema = Type.Object({
  schemaVersion: Type.Literal(1),
  server: Type.Object({
    host: Type.Literal('127.0.0.1'),
    port: Type.Integer({ minimum: 1024, maximum: 65535 }),
  }, { additionalProperties: false }),
  jev: Type.Object({
    apiKey: Type.String({ maxLength: 4096, pattern: '^[^\\s]*$' }),
    apiUrl: Type.String({ maxLength: 2048, pattern: '^https://' }),
    model: Type.String({ minLength: 1, maxLength: 128, pattern: '^\\S+$' }),
    timeoutMs: Type.Optional(Type.Integer({ minimum: 1000, maximum: 60000 })),
    maxRetries: Type.Optional(Type.Integer({ minimum: 0, maximum: 2 })),
  }, { additionalProperties: false }),
  comfyui: Type.Optional(Type.Object({
    apiUrl: Type.String({ maxLength: 2048 }),
  }, { additionalProperties: false })),
}, { additionalProperties: false });
export type ApplicationConfig = Static<typeof ApplicationConfigSchema>;

export function defaultApplicationConfig(): ApplicationConfig {
  return {
    schemaVersion: 1,
    server: { host: '127.0.0.1', port: 43123 },
    jev: { apiKey: '', apiUrl: 'https://api.typesafe.ai/v1/systemone', model: 'jev-latest' },
    comfyui: { apiUrl: '' },
  };
}

export const PublicConfigurationSchema = Type.Object({
  schemaVersion: Type.Literal(1), server: ApplicationConfigSchema.properties.server,
  comfyui: Type.Object({ apiUrl: Type.String() }, { additionalProperties: false }),
  jev: Type.Object({
    apiKeyConfigured: Type.Boolean(), apiUrl: Type.String(), model: Type.String(),
    timeoutMs: Type.Integer(), maxRetries: Type.Integer(),
  }, { additionalProperties: false }),
}, { additionalProperties: false });
export const ConfigurationReadInputSchema = Type.Object({}, { additionalProperties: false });
export const ConfigurationUpdateInputSchema = Type.Object({
  expectedRevision: Type.String({ minLength: 1 }),
  changes: Type.Object({
    comfyui: Type.Optional(Type.Object({ apiUrl: Type.String({ maxLength: 2048 }) }, { additionalProperties: false })),
    jev: Type.Optional(Type.Object({
      apiKey: Type.Optional(Type.Union([ApplicationConfigSchema.properties.jev.properties.apiKey, Type.Null()])),
      apiUrl: Type.Optional(ApplicationConfigSchema.properties.jev.properties.apiUrl),
      model: Type.Optional(ApplicationConfigSchema.properties.jev.properties.model),
      timeoutMs: Type.Optional(Type.Integer({ minimum: 1000, maximum: 60000 })),
      maxRetries: Type.Optional(Type.Integer({ minimum: 0, maximum: 2 })),
    }, { additionalProperties: false, minProperties: 1 })),
  }, { additionalProperties: false, minProperties: 1 }),
}, { additionalProperties: false });
export const ConfigurationOutputSchema = Type.Object({
  revision: Type.String(), configuration: PublicConfigurationSchema,
  effectiveSource: Type.Literal('application_config_file'),
}, { additionalProperties: false });
export type ConfigurationUpdateInput = Static<typeof ConfigurationUpdateInputSchema>;
export type ConfigurationOutput = Static<typeof ConfigurationOutputSchema>;

export const ConfigurationCheckOutputSchema = Type.Object({
  checkedRevision: Type.String(), isCurrent: Type.Boolean(), result: ProviderEvaluationSchema,
}, { additionalProperties: false });
export type ConfigurationCheckOutput = Static<typeof ConfigurationCheckOutputSchema>;
export const SessionExchangeInputSchema = Type.Object({ code: Type.String({ minLength: 32, maxLength: 128 }) }, { additionalProperties: false });
export const SessionLoginInputSchema = Type.Object({ username: Type.Literal('admin'), password: Type.String({ minLength: 1, maxLength: 256 }) }, { additionalProperties: false });
export const SessionSetupInputSchema = Type.Object({ code: Type.String({ minLength: 32, maxLength: 128 }), username: Type.Literal('admin'), password: Type.String({ minLength: 10, maxLength: 256 }) }, { additionalProperties: false });
export const SessionStateOutputSchema = Type.Object({ accountConfigured: Type.Boolean() }, { additionalProperties: false });
export const SessionAuthOutputSchema = Type.Object({ csrf: Type.String({ minLength: 1 }) }, { additionalProperties: false });
