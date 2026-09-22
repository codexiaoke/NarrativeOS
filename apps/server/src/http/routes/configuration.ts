import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Application, ExecutionContext } from '@narrativeos/core/application';
import { BusinessError } from '@narrativeos/contracts/common';
import { ConfigurationReadInputSchema, ConfigurationOutputSchema, ConfigurationUpdateInputSchema, ConfigurationCheckOutputSchema, type ConfigurationUpdateInput } from '@narrativeos/contracts/configuration';
export function registerConfigurationRoutes(app: FastifyInstance, application: Application, contextFor: (request: FastifyRequest) => ExecutionContext) {
  const settings = () => {
    if (!application.configuration) throw new BusinessError({ code: 'NOT_FOUND', message: '当前实例尚未启用应用配置存储。', retryable: false });
    return application.configuration;
  };
  app.post('/api/configuration/read', { schema: { body: ConfigurationReadInputSchema, response: { 200: ConfigurationOutputSchema } } }, async request => settings().configurationRead(contextFor(request)));
  app.post<{ Body: ConfigurationUpdateInput }>('/api/configuration/update', { schema: { body: ConfigurationUpdateInputSchema, response: { 200: ConfigurationOutputSchema } } }, async request => settings().configurationUpdate(request.body, contextFor(request)));
  app.post('/api/configuration/check', { schema: { body: ConfigurationReadInputSchema, response: { 200: ConfigurationCheckOutputSchema } } }, async request => settings().configurationCheck(contextFor(request)));
}
