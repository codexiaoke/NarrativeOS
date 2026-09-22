import Fastify, { type FastifyRequest } from 'fastify';
import { timingSafeEqual } from 'node:crypto';
import { BusinessError, ErrorResponseSchema } from '@narrativeos/contracts/common';
import { ProjectCreateInputSchema, ProjectCreateOutputSchema, ProjectListInputSchema, ProjectListOutputSchema, ProjectOpenInputSchema, ProjectOpenSchema, type ProjectCreateInput, type ProjectListInput, type ProjectOpenInput } from '@narrativeos/contracts/projects';
import type { Application, ExecutionContext } from '@narrativeos/core/application';

export interface ClientCredential { token: string; context: ExecutionContext }
export function createServer(options: { application: Application; credentials: readonly ClientCredential[]; instanceId: string }) {
  const app = Fastify({ logger: false, bodyLimit: 1024 * 1024, ajv: { customOptions: { removeAdditional: false, coerceTypes: false, useDefaults: false } } });
  const contexts = new WeakMap<FastifyRequest, ExecutionContext>();
  app.addHook('onRequest', async request => {
    const host = request.headers.host;
    let url: URL;
    try { url = new URL(`http://${host}`); } catch { throw denied('FORBIDDEN', '请求地址无效。'); }
    if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.username || url.password || url.pathname !== '/') throw denied('FORBIDDEN', '仅允许本机访问。');
    if (request.headers.origin && request.headers.origin !== url.origin) throw denied('FORBIDDEN', '请求来源不匹配。');
    const authorization = request.headers.authorization;
    const token = authorization?.startsWith('Bearer ') ? authorization.slice(7) : '';
    const credential = options.credentials.find(candidate => equalToken(candidate.token, token));
    if (!credential) throw denied('UNAUTHENTICATED', '请使用已配置的客户端连接。');
    contexts.set(request, credential.context);
  });
  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof BusinessError) {
      const codes = { INVALID_INPUT: 400, NOT_FOUND: 404, FORBIDDEN: 403, UNAUTHENTICATED: 401, IDEMPOTENCY_CONFLICT: 409, REVISION_CONFLICT: 409, INTERNAL_ERROR: 500 };
      void reply.code(codes[error.detail.code]).send({ error: error.detail }); return;
    }
    const invalid = (error as { validation?: unknown }).validation;
    const status = (error as { statusCode?: number }).statusCode;
    if (invalid || status === 400 || status === 413 || status === 415) {
      void reply.code(status === 413 ? 413 : 400).send({ error: { code: 'INVALID_INPUT', message: '参数格式不符合要求，请检查字段和类型。', retryable: false } }); return;
    }
    void reply.code(500).send({ error: { code: 'INTERNAL_ERROR', message: '服务暂时无法完成操作，请稍后重试。', retryable: true } });
  });
  const errors = { 400: ErrorResponseSchema, 401: ErrorResponseSchema, 403: ErrorResponseSchema, 404: ErrorResponseSchema, 409: ErrorResponseSchema, 500: ErrorResponseSchema };
  app.get('/health', async () => ({ status: 'ok', instanceId: options.instanceId }));
  app.post<{ Body: ProjectCreateInput }>('/api/projects/create', {
    schema: { body: ProjectCreateInputSchema, response: { 200: ProjectCreateOutputSchema, ...errors } },
  }, async request => options.application.projectCreate(request.body, contexts.get(request)!));
  app.post<{ Body: ProjectListInput }>('/api/projects/list', {
    schema: { body: ProjectListInputSchema, response: { 200: ProjectListOutputSchema, ...errors } },
  }, async request => options.application.projectList(request.body, contexts.get(request)!));
  app.post<{ Body: ProjectOpenInput }>('/api/projects/open', {
    schema: { body: ProjectOpenInputSchema, response: { 200: ProjectOpenSchema, ...errors } },
  }, async request => options.application.projectOpen(request.body, contexts.get(request)!));
  return app;
}
function equalToken(expected: string, actual: string): boolean {
  const a = Buffer.from(expected); const b = Buffer.from(actual);
  return a.length > 0 && a.length === b.length && timingSafeEqual(a, b);
}
function denied(code: 'FORBIDDEN' | 'UNAUTHENTICATED', message: string): BusinessError {
  return new BusinessError({ code, message, retryable: false });
}
