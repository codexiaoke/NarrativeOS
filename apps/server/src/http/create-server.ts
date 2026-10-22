import fastifyStatic from '@fastify/static';
import { SessionExchangeInputSchema, SessionLoginInputSchema, SessionSetupInputSchema } from '@narrativeos/contracts/configuration';
import type { AccountStore } from './auth/account-store.js';
import { createSessions } from './auth/sessions.js';
import { registerConfigurationRoutes } from './routes/configuration.js';
import Fastify, { type FastifyRequest } from 'fastify';
import { timingSafeEqual } from 'node:crypto';
import { Readable } from 'node:stream';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { byteRange } from './media/byte-range.js';
import { BusinessError, ErrorResponseSchema } from '@narrativeos/contracts/common';
import { MAX_REQUEST_BYTES, WEB_ENTRY_HEADER } from '@narrativeos/contracts/runtime';
import { createCapabilities } from '@narrativeos/core/capabilities';
import { registerMcpHttp } from '../mcp/register-http.js';
import type { Application, ExecutionContext } from '@narrativeos/core/application';

export interface ClientCredential { token: string; context: ExecutionContext }
export function createServer(options: { application: Application; credentials: readonly ClientCredential[]; instanceId: string; accounts?: AccountStore; webDirectory?: string; version?: string; isMaintaining?: () => Promise<boolean> }) {
  const app = Fastify({ logger: false, bodyLimit: MAX_REQUEST_BYTES, ajv: { customOptions: { removeAdditional: false, coerceTypes: false, useDefaults: false } } });
  const sessions = createSessions();
  const webEntry = options.webDirectory ? readWebEntry(options.webDirectory) : undefined;
  let failedLogins = 0;
  let loginBlockedUntil = 0;
  const contexts = new WeakMap<FastifyRequest, ExecutionContext>();
  app.addHook('onRequest', async request => {
    const host = request.headers.host;
    let url: URL;
    try { url = new URL(`http://${host}`); } catch { throw denied('FORBIDDEN', '请求地址无效。'); }
    if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.username || url.password || url.pathname !== '/') throw denied('FORBIDDEN', '仅允许本机访问。');
    if (request.headers.origin && request.headers.origin !== url.origin) throw denied('FORBIDDEN', '请求来源不匹配。');
    const path = request.url.split('?')[0]!;
    if (path !== '/health' && path !== '/api/admin/stop' && await options.isMaintaining?.()) throw new BusinessError({ code: 'MAINTENANCE', message: '应用正在更新，作品已保留。请稍后重试；如更新中断，请运行 upgrade --recover。', retryable: true });
    if (options.webDirectory && request.method === 'GET' && (path === '/' || path.startsWith('/assets/'))) return;
    if ((path === '/api/session/exchange' || path === '/api/session/login' || path === '/api/session/setup') && request.method === 'POST') return;
    if (path === '/api/session/state' && request.method === 'GET') return;
    const authorization = request.headers.authorization;
    const token = authorization?.startsWith('Bearer ') ? authorization.slice(7) : '';
    const credential = options.credentials.find(candidate => equalToken(candidate.token, token));
    if (credential) { contexts.set(request, credential.context); return; }
    if (!authorization && path !== '/mcp') {
      const session = sessions.read(request.headers.cookie);
      if (session) {
        if (request.method !== 'GET' && request.headers['x-narrativeos-csrf'] !== session.csrf) throw denied('FORBIDDEN', '网页会话已变化，请刷新后再试。');
        contexts.set(request, session.context); return;
      }
    }
    throw denied('UNAUTHENTICATED', '请登录网页，或使用已配置的客户端连接。');
  });
  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof BusinessError) {
      const codes = { INVALID_INPUT: 400, NOT_FOUND: 404, FORBIDDEN: 403, UNAUTHENTICATED: 401, IDEMPOTENCY_CONFLICT: 409, REVISION_CONFLICT: 409, INTERNAL_ERROR: 500, SEMANTIC_REVIEW_REQUIRED: 422, DECISION_UNAVAILABLE: 503, MAINTENANCE: 503 };
      void reply.code(codes[error.detail.code]).send({ error: error.detail }); return;
    }
    const invalid = (error as { validation?: unknown }).validation;
    const status = (error as { statusCode?: number }).statusCode;
    if (invalid || status === 400 || status === 413 || status === 415) {
      void reply.code(status === 413 ? 413 : 400).send({ error: { code: 'INVALID_INPUT', message: '参数格式不符合要求，请检查字段和类型。', retryable: false } }); return;
    }
    void reply.code(500).send({ error: { code: 'INTERNAL_ERROR', message: '服务暂时无法完成操作，请稍后重试。', retryable: true } });
  });
  const errors = { 400: ErrorResponseSchema, 401: ErrorResponseSchema, 403: ErrorResponseSchema, 404: ErrorResponseSchema, 409: ErrorResponseSchema, 422: ErrorResponseSchema, 500: ErrorResponseSchema, 503: ErrorResponseSchema };
  app.addHook('onSend', async (_request, reply, payload) => {
    if (webEntry) reply.header(WEB_ENTRY_HEADER, webEntry);
    reply.header('cache-control', 'no-store');
    reply.header('referrer-policy', 'no-referrer');
    reply.header('x-content-type-options', 'nosniff');
    reply.header('content-security-policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    return payload;
  });
  app.post('/api/session/bootstrap', async request => {
    const context = contexts.get(request)!;
    if (!request.headers.authorization || !context.permissions.includes('admin')) throw denied('FORBIDDEN', '此操作需要本机管理权限。');
    return sessions.issue(context);
  });
  app.get('/api/session/state', async () => ({ accountConfigured: await options.accounts?.configured() ?? false }));
  app.post<{ Body: { username: 'admin'; password: string } }>('/api/session/login', { schema: { body: SessionLoginInputSchema } }, async (request, reply) => {
    if (!options.accounts || !await options.accounts.configured()) throw denied('UNAUTHENTICATED', '请先完成管理员账号设置。');
    if (Date.now() < loginBlockedUntil) throw denied('UNAUTHENTICATED', '尝试次数过多，请稍后再登录。');
    if (!await options.accounts.verify(request.body.username, request.body.password)) {
      failedLogins++;
      if (failedLogins >= 5) { loginBlockedUntil = Date.now() + 60_000; failedLogins = 0; }
      throw denied('UNAUTHENTICATED', '账号或密码不正确。');
    }
    failedLogins = 0; loginBlockedUntil = 0;
    const context = options.credentials.find(item => item.context.permissions.includes('admin'))?.context;
    if (!context) throw new Error('Missing local administrator identity.');
    const session = sessions.create(context);
    reply.header('set-cookie', sessionCookie(session.token));
    return { csrf: session.csrf };
  });
  app.post<{ Body: { username: 'admin'; password: string } }>('/api/session/setup', { schema: { body: SessionSetupInputSchema } }, async (request, reply) => {
    if (!options.accounts || await options.accounts.configured()) throw denied('FORBIDDEN', '管理员账号已经设置。');
    const context = options.credentials.find(item => item.context.permissions.includes('admin'))?.context;
    if (!context) throw new Error('Missing local administrator identity.');
    if (!await options.accounts.create(request.body.password)) throw denied('FORBIDDEN', '管理员账号已经设置。');
    const session = sessions.create(context);
    reply.header('set-cookie', sessionCookie(session.token));
    return { csrf: session.csrf };
  });
  app.post<{ Body: { code: string } }>('/api/session/exchange', { schema: { body: SessionExchangeInputSchema } }, async (request, reply) => {
    if (options.accounts && await options.accounts.configured()) throw denied('UNAUTHENTICATED', '请使用账号密码登录。');
    const session = sessions.exchange(request.body.code);
    if (!session) throw denied('UNAUTHENTICATED', '登录链接已过期或已使用，请重新打开网页。');
    reply.header('set-cookie', sessionCookie(session.token));
    return { csrf: session.csrf };
  });
  app.get('/api/session', async request => {
    const session = sessions.read(request.headers.cookie);
    if (!session) throw denied('UNAUTHENTICATED', '请重新打开网页。');
    return { csrf: session.csrf };
  });
  app.post('/api/session/logout', async (request, reply) => {
    sessions.revoke(request.headers.cookie);
    reply.header('set-cookie', 'narrativeos_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
    return { loggedOut: true };
  });
  registerConfigurationRoutes(app, options.application, request => contexts.get(request)!);
  if (options.webDirectory) {
    void app.register(fastifyStatic, { root: options.webDirectory, prefix: '/', index: false, wildcard: true, dotfiles: 'deny' });
    app.get('/', async (_request, reply) => reply.sendFile('index.html'));
  }
  app.get('/health', async () => ({ status: 'ok', instanceId: options.instanceId, pid: process.pid, version: options.version ?? 'development', maintenance: await options.isMaintaining?.() ?? false }));
  const capabilities = createCapabilities(options.application);
  app.get<{ Params: { entryRef: string; version: string; assetKey: string } }>('/api/craft/previews/:entryRef/:version/:assetKey', async (request, reply) => {
    const file = await options.application.craft.preview({ entryRef: request.params.entryRef, version: Number(request.params.version), assetKey: request.params.assetKey }, contexts.get(request)!);
    return reply.type(file.mimeType).header('content-length', file.bytes.length).send(Buffer.from(file.bytes));
  });
  app.get<{ Params: { styleRef: string; version: string }; Querystring: { scopeRef?: string; revision?: string } }>('/api/styles/previews/:styleRef/:version', async (request, reply) => {
    const file = await options.application.styles.preview({ styleRef: request.params.styleRef, version: Number(request.params.version), ...(request.query.scopeRef ? { scopeRef: request.query.scopeRef } : {}), ...(request.query.revision ? { revision: request.query.revision } : {}) }, contexts.get(request)!);
    return reply.type(file.mimeType).header('content-length', file.bytes.length).send(Buffer.from(file.bytes));
  });
  app.get<{ Params: { projectRef: string; assetRef: string } }>('/api/projects/:projectRef/cover/:assetRef', async (request, reply) => {
    const { asset, bytes } = await options.application.projectCoverFileRead(request.params.projectRef, request.params.assetRef, contexts.get(request)!);
    return reply.type(asset.mimeType).header('content-length', bytes.length).send(bytes);
  });
  app.get<{ Params: { presetRef: string; version: string; file: 'api' | 'mapping' } }>('/api/workflows/recommended/files/:presetRef/:version/:file', async (request, reply) => {
    const library = options.application.production?.globalWorkflows;
    if (!library) throw new BusinessError({ code: 'NOT_FOUND', message: '当前实例未启用工作流库。', retryable: false });
    const file = library.recommendedFile(request.params, contexts.get(request)!);
    return reply.type('application/json').header('content-disposition', `attachment; filename="${file.fileName}"`)
      .header('x-content-sha256', file.sha256).send(Buffer.from(file.content, 'utf8'));
  });
  app.get<{ Params: { inspectionRef: string; sha256: string }; Querystring: { scopeRef: string; jobRef: string } }>('/api/production/inspection/:inspectionRef/:sha256', async (request, reply) => {
    if (!options.application.inspections || !request.query.scopeRef || !request.query.jobRef) throw denied('FORBIDDEN', '无法读取声画审看材料。');
    const file = await options.application.inspections.inspectionFileRead(request.query.scopeRef, request.query.jobRef, request.params.inspectionRef, request.params.sha256, contexts.get(request)!);
    return reply.type(file.mimeType).header('content-length', file.bytes.length).send(file.bytes);
  });
  app.get<{ Params: { exportRef: string }; Querystring: { scopeRef: string; download?: string } }>('/api/films/files/:exportRef', async (request, reply) => {
    const films = options.application.production?.films;
    if (!films || !request.query.scopeRef) throw denied('FORBIDDEN', '无法读取这份成片。');
    const ctx = contexts.get(request)!, info = await films.filmFileInfo(request.query.scopeRef, request.params.exportRef, ctx), range = byteRange(request.headers.range, info.sizeBytes);
    reply.header('accept-ranges', 'bytes').type(info.mimeType);
    if (range === 'invalid') { reply.code(416).header('content-range', `bytes */${info.sizeBytes}`); return reply.send(); }
    const extension = info.mimeType === 'application/zip' ? '.zip' : '.mp4';
    if (request.query.download === '1') reply.header('content-disposition', `attachment; filename="NarrativeOS${extension}"; filename*=UTF-8''${encodeURIComponent(info.title + extension).replace(/[!'()*]/g, value => '%' + value.charCodeAt(0).toString(16))}`);
    const file = await films.filmFileRead(request.query.scopeRef, request.params.exportRef, ctx, range);
    if (range) reply.code(206).header('content-range', `bytes ${range.start}-${range.end}/${info.sizeBytes}`).header('content-length', range.end - range.start + 1);
    else reply.header('content-length', info.sizeBytes);
    return reply.send(Readable.from(file.stream, { objectMode: false }));
  });
  app.get<{ Params: { assetRef: string }; Querystring: { scopeRef: string } }>('/api/media/files/:assetRef', async (request, reply) => {
    if (!options.application.media || !request.query.scopeRef) throw denied('FORBIDDEN', '无法读取这张图片。');
    const { asset, bytes } = await options.application.media.mediaFileRead(request.query.scopeRef, request.params.assetRef, contexts.get(request)!);
    reply.type(asset.mimeType).header('content-length', bytes.length);
    return reply.send(bytes);
  });
  app.get<{ Params: { assetRef: string }; Querystring: { scopeRef: string } }>('/api/studio/files/:assetRef', async (request, reply) => {
    if (!options.application.studio || !request.query.scopeRef) throw denied('FORBIDDEN', '无法读取这张图片。');
    const { asset, bytes } = await options.application.studio.studioFileRead(request.query.scopeRef, request.params.assetRef, contexts.get(request)!);
    reply.type(asset.mimeType).header('content-length', bytes.length);
    return reply.send(bytes);
  });
  app.get<{ Params: { assetRef: string }; Querystring: { scopeRef: string } }>('/api/production/reference/:assetRef', async (request, reply) => {
    if (!options.application.production || !request.query.scopeRef) throw denied('FORBIDDEN', '无法读取这份参考素材。');
    const { asset, bytes } = await options.application.production.referenceMediaFileRead(request.query.scopeRef, request.params.assetRef, contexts.get(request)!);
    const range = byteRange(request.headers.range, bytes.length);
    reply.type(asset.mimeType).header('accept-ranges', 'bytes');
    if (range === 'invalid') { reply.code(416).header('content-range', `bytes */${bytes.length}`); return reply.send(); }
    if (range) {
      reply.code(206).header('content-range', `bytes ${range.start}-${range.end}/${bytes.length}`).header('content-length', range.end - range.start + 1);
      return reply.send(bytes.subarray(range.start, range.end + 1));
    }
    return reply.header('content-length', bytes.length).send(bytes);
  });
  app.get<{ Params: { jobRef: string; filename: string }; Querystring: { scopeRef: string } }>('/api/production/output/:jobRef/:filename', async (request, reply) => {
    if (!options.application.production) throw new Error('Production unavailable');
    const { file, bytes } = await options.application.production.outputArtifactRead(request.query.scopeRef, request.params.jobRef, request.params.filename, contexts.get(request)!);
    return reply.header('content-type', file.mimeType).header('x-content-type-options', 'nosniff')
      .header('content-disposition', `attachment; filename="${file.filename}"`).send(bytes);
  });
  app.get<{ Params: { jobRef: string }; Querystring: { scopeRef: string } }>('/api/production/video/:jobRef', async (request, reply) => {
    if (!options.application.production || !request.query.scopeRef) throw denied('FORBIDDEN', '无法读取这段视频。');
    const { file, bytes } = await options.application.production.videoFileRead(request.query.scopeRef, request.params.jobRef, contexts.get(request)!);
    const range = request.headers.range?.match(/^bytes=(\d*)-(\d*)$/);
    reply.header('accept-ranges', 'bytes').type(file.mimeType);
    if (range) {
      const start = range[1] ? Number(range[1]) : Math.max(0, bytes.length - Number(range[2] || 0));
      const end = range[1] ? range[2] ? Number(range[2]) : bytes.length - 1 : bytes.length - 1;
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start || start >= bytes.length) {
        reply.code(416).header('content-range', `bytes */${bytes.length}`); return reply.send();
      }
      const partial = bytes.subarray(start, Math.min(end, bytes.length - 1) + 1);
      reply.code(206).header('content-range', `bytes ${start}-${start + partial.length - 1}/${bytes.length}`).header('content-length', partial.length);
      return reply.send(partial);
    }
    reply.header('content-length', bytes.length); return reply.send(bytes);
  });
  for (const capability of capabilities) app.post(capability.path, {
    schema: { body: capability.inputSchema, response: { 200: capability.outputSchema, ...errors } },
  }, async request => capability.invoke(request.body, contexts.get(request)!));
  registerMcpHttp(app, capabilities, request => contexts.get(request)!);
  return app;
}
function sessionCookie(token: string) { return `narrativeos_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800`; }
function readWebEntry(directory: string): string | undefined {
  const html = readFileSync(join(directory, 'index.html'), 'utf8');
  const module = html.match(/<script\b[^>]*\btype=["']module["'][^>]*>/i)?.[0];
  return module?.match(/\bsrc=["']([^"']+)["']/i)?.[1];
}
function equalToken(expected: string, actual: string): boolean {
  const a = Buffer.from(expected); const b = Buffer.from(actual);
  return a.length > 0 && a.length === b.length && timingSafeEqual(a, b);
}
function denied(code: 'FORBIDDEN' | 'UNAUTHENTICATED', message: string): BusinessError {
  return new BusinessError({ code, message, retryable: false });
}
