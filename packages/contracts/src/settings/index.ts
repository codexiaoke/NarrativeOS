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
  }, { additionalProperties: false }),
}, { additionalProperties: false });
export type ApplicationConfig = Static<typeof ApplicationConfigSchema>;

export function defaultApplicationConfig(): ApplicationConfig {
  return {
    schemaVersion: 1,
    server: { host: '127.0.0.1', port: 43123 },
    jev: { apiKey: '', apiUrl: 'https://api.typesafe.ai/v1/systemone', model: 'jev-latest' },
  };
}
