import { AutoDLReadInputSchema, AutoDLSettingsInputSchema, AutoDLSettingsOutputSchema, AutoDLListInputSchema, AutoDLListOutputSchema, type AutoDLSettingsInput } from '@narrativeos/contracts/configuration/autodl';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Application, ExecutionContext } from '@narrativeos/core/application';
import { BusinessError } from '@narrativeos/contracts/common';
import { ConfigurationReadInputSchema, ConfigurationOutputSchema, ConfigurationUpdateInputSchema, type ConfigurationUpdateInput } from '@narrativeos/contracts/configuration';
export function registerConfigurationRoutes(app: FastifyInstance, application: Application, contextFor: (request: FastifyRequest) => ExecutionContext) {
  const settings = () => {
    if (!application.configuration) throw new BusinessError({ code: 'NOT_FOUND', message: '当前实例尚未启用应用配置存储。', retryable: false });
    return application.configuration;
  };
  const autodl = () => {
    if (!application.autodl) throw new BusinessError({ code: 'NOT_FOUND', message: '当前实例未启用 AutoDL 接入。', retryable: false });
    return application.autodl;
  };
  app.post('/api/autodl/settings/read', { schema: { body: AutoDLReadInputSchema, response: { 200: AutoDLSettingsOutputSchema } } }, request => autodl().settingsRead(contextFor(request)));
  app.post<{ Body: AutoDLSettingsInput }>('/api/autodl/settings/save', { schema: { body: AutoDLSettingsInputSchema, response: { 200: AutoDLSettingsOutputSchema } } }, request => autodl().settingsSave(request.body, contextFor(request)));
  app.post<{ Body: { page?: number } }>('/api/autodl/instances/read', { schema: { body: AutoDLListInputSchema, response: { 200: AutoDLListOutputSchema } } }, request => autodl().instancesRead(request.body.page ?? 1, contextFor(request)));
  app.post('/api/configuration/read', { schema: { body: ConfigurationReadInputSchema, response: { 200: ConfigurationOutputSchema } } }, async request => settings().configurationRead(contextFor(request)));
  app.post<{ Body: ConfigurationUpdateInput }>('/api/configuration/update', { schema: { body: ConfigurationUpdateInputSchema, response: { 200: ConfigurationOutputSchema } } }, async request => settings().configurationUpdate(request.body, contextFor(request)));
}
