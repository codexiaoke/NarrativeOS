import { setTimeout as sleep } from 'node:timers/promises';
import { createHash } from 'node:crypto';
import type { DecisionFailure, DecisionProvider, ProviderEvaluation } from '@narrativeos/core/ports';
import type { ApplicationConfig } from '@narrativeos/contracts/configuration';
import { parseResponse, requestBody } from './protocol.js';

export function createJevProvider(config: ApplicationConfig['jev'], options: { fetch?: typeof fetch; timeoutMs?: number; maxRetries?: number } = {}): DecisionProvider {
  const fetcher = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? config.timeoutMs ?? 15000;
  const maxRetries = options.maxRetries ?? config.maxRetries ?? 1;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60000 || !Number.isInteger(maxRetries) || maxRetries < 0 || maxRetries > 2) throw new Error('Invalid Jev request limits.');
  const identity = createHash('sha256').update(JSON.stringify([config.apiUrl, config.model, config.apiKey])).digest('hex');
  return {
    identity,
    async evaluate(input): Promise<ProviderEvaluation> {
      const start = Date.now(); let attempts = 0;
      const unavailable = (reason: DecisionFailure, retryable: boolean): ProviderEvaluation => ({ status: 'unavailable', reason, retryable, elapsedMs: Date.now() - start, attempts });
      if (!config.apiKey) return unavailable('not_configured', false);
      // Production config is validated before construction; never follow a redirect with a credential.
      let endpoint: URL;
      try { endpoint = new URL(config.apiUrl); } catch { return unavailable('invalid_request', false); }
      if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) return unavailable('invalid_request', false);
      const body = JSON.stringify(requestBody(config.model, input.state, input.question));
      if (Buffer.byteLength(body) > 96 * 1024 || Object.keys(input.question.options).length < 2) return unavailable('invalid_request', false);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        for (;;) {
          attempts++;
          let response: Response;
          try { response = await fetcher(endpoint, { method: 'POST', headers: { authorization: `Bearer ${config.apiKey}`, 'content-type': 'application/json' }, body, redirect: 'error', signal: controller.signal }); }
          catch { return unavailable(controller.signal.aborted ? 'timeout' : 'network_error', true); }
          if (!response.ok) {
            await response.body?.cancel().catch(() => {});
            if (response.status === 401 || response.status === 403) return unavailable('invalid_credentials', false);
            if (response.status >= 400 && response.status < 500 && response.status !== 429) return unavailable('invalid_request', false);
            const transient = response.status === 429 || response.status === 529 || response.status >= 500;
            const reason = response.status === 429 ? 'rate_limited' : 'provider_error';
            if (!transient || attempts > maxRetries) return unavailable(reason, transient);
            const header = response.headers.get('retry-after');
            const retryAfter = header === null ? 0 : /^\d+(\.\d+)?$/.test(header) ? Number(header) * 1000 : Math.max(0, Date.parse(header) - Date.now());
            const delay = Math.max(250 * 2 ** (attempts - 1), Number.isFinite(retryAfter) ? retryAfter : 0);
            if (Date.now() - start + delay >= timeoutMs) return unavailable(reason, true);
            try { await sleep(delay, undefined, { signal: controller.signal }); } catch { return unavailable('timeout', true); }
            continue;
          }
          try {
            const reader = response.body?.getReader();
            if (!reader) return unavailable('invalid_response', false);
            const chunks: Uint8Array[] = []; let bytes = 0;
            try {
              for (;;) { const chunk = await reader.read(); if (chunk.done) break; bytes += chunk.value.byteLength; if (bytes > 128 * 1024) { await reader.cancel(); return unavailable('invalid_response', false); } chunks.push(chunk.value); }
            } finally { reader.releaseLock(); }
            const parsed = parseResponse(JSON.parse(Buffer.concat(chunks).toString('utf8')), input.question);
            return { status: 'answered', ...parsed, elapsedMs: Date.now() - start, attempts };
          } catch { return unavailable(controller.signal.aborted ? 'timeout' : 'invalid_response', controller.signal.aborted); }
        }
      } finally { clearTimeout(timer); }
    },
  };
}
