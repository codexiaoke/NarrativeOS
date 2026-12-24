import { randomBytes, createHash } from 'node:crypto';
import type { ExecutionContext } from '@narrativeos/core/application';
const key = (value: string) => createHash('sha256').update(value).digest('hex');
interface Session { context: ExecutionContext; csrf: string; expiresAt: number }
export function createSessions() {
  const bootstraps = new Map<string, { context: ExecutionContext; expiresAt: number }>();
  const sessions = new Map<string, Session>();
  function cleanup() {
    const now = Date.now();
    for (const [id, value] of bootstraps) if (value.expiresAt <= now) bootstraps.delete(id);
    for (const [id, value] of sessions) if (value.expiresAt <= now) sessions.delete(id);
  }
  return {
    issue(context: ExecutionContext) {
      cleanup();
      if (bootstraps.size >= 64) throw new Error('Too many pending browser logins.');
      const code = randomBytes(32).toString('base64url'); const expiresAt = Date.now() + 60000;
      bootstraps.set(key(code), { context, expiresAt });
      return { code, expiresAt: new Date(expiresAt).toISOString() };
    },
    exchange(code: string) {
      const context = this.consumeBootstrap(code);
      return context ? this.create(context) : undefined;
    },
    consumeBootstrap(code: string) {
      cleanup(); const hash = key(code); const bootstrap = bootstraps.get(hash);
      if (!bootstrap) return undefined;
      bootstraps.delete(hash);
      return bootstrap.context;
    },
    create(context: ExecutionContext) {
      cleanup();
      if (sessions.size >= 128) throw new Error('Too many browser sessions.');
      const token = randomBytes(32).toString('base64url');
      const session = { context, csrf: randomBytes(32).toString('base64url'), expiresAt: Date.now() + 8 * 60 * 60 * 1000 };
      sessions.set(key(token), session);
      return { token, ...session };
    },
    read(cookie: string | undefined) {
      cleanup(); const token = cookieToken(cookie);
      return token ? sessions.get(key(token)) : undefined;
    },
    revoke(cookie: string | undefined) { const token = cookieToken(cookie); if (token) sessions.delete(key(token)); },
  };
}
function cookieToken(cookie: string | undefined) { return cookie?.split(';').map(part => part.trim()).find(part => part.startsWith('narrativeos_session='))?.slice('narrativeos_session='.length); }
