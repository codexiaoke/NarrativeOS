import { createHash } from 'node:crypto';
import { isIP } from 'node:net';
import { lookup } from 'node:dns/promises';
import { request as httpsRequest } from 'node:https';
import { Readable } from 'node:stream';
import type { VideoApiClient } from '@narrativeos/core/ports';

const endpoint = 'https://www.autodl.art/api/v1/ark/v3/contents/generations/tasks';
const failure = (uncertain = false) => Object.assign(new Error('AutoDL 视频 API 请求未完成，请检查配置或任务状态。'), { uncertain });
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const taskId = (value: unknown): value is string => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
function publicAddress(address: string) {
  if (isIP(address) === 6) return !/^(::|fc|fd|fe[89ab])/i.test(address) && !address.toLowerCase().includes('ffff:');
  const [a, b] = address.split('.').map(Number);
  return a !== undefined && b !== undefined && a !== 0 && a !== 10 && a !== 127 && a < 224 &&
    !(a === 169 && b === 254) && !(a === 172 && b >= 16 && b <= 31) && !(a === 192 && b === 168) && !(a === 100 && b >= 64 && b <= 127);
}
async function downloadUrl(value: string, resolveHost: (hostname: string) => Promise<{ address: string; family: number }[]>) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.port && url.port !== '443' || url.hash) throw failure();
  const addresses = await resolveHost(url.hostname);
  if (!addresses.length || addresses.some(row => !publicAddress(row.address))) throw failure();
  return { url, addresses };
}
// Pin the validated address for this connection; a second DNS lookup could resolve to a private host.
function download(url: URL, address: string, signal: AbortSignal): Promise<Response> {
  return new Promise((resolve, reject) => {
    const request = httpsRequest({ hostname: address, port: 443, servername: url.hostname,
      path: url.pathname + url.search, headers: { Host: url.host }, method: 'GET', signal }, response => {
      const headers = new Headers();
      for (const [name, value] of Object.entries(response.headers)) if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(', ') : value);
      try { resolve(new Response(Readable.toWeb(response) as ReadableStream<Uint8Array>, { status: response.statusCode ?? 502, headers })); }
      catch { response.destroy(); reject(failure()); }
    });
    request.on('error', reject); request.end();
  });
}
export function createAutoDLVideoClient(options: { getToken(): Promise<string>; fetch?: typeof fetch; resolveHost?: (hostname: string) => Promise<{ address: string; family: number }[]> }): VideoApiClient {
  const request = options.fetch ?? fetch;
  async function api(path: string, body?: object) {
    const token = await options.getToken();
    if (!token.trim() || /[\r\n]/.test(token)) throw failure();
    let response: Response;
    try { response = await request(`${endpoint}${path ? `/${path}` : ''}`, { method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}), redirect: 'error', signal: AbortSignal.timeout(60_000) }); }
    catch { throw failure(!!body); }
    if (!response.ok) { await response.body?.cancel().catch(() => {}); throw failure(!!body && (response.status >= 500 || response.status === 408)); }
    let json: unknown;
    try { json = await response.json(); } catch { throw failure(!!body); }
    if (!object(json)) throw failure(!!body);
    if (object(json.error)) throw failure();
    return json;
  }
  return {
    async submit({ selection, prompt, durationSeconds, references, readImage }) {
      const content: object[] = [{ type: 'text', text: prompt }];
      let referenceBytes = 0;
      for (const reference of references) {
        const bytes = await readImage(reference.sha256);
        if (createHash('sha256').update(bytes).digest('hex') !== reference.sha256 || bytes.length > 30 * 1024 * 1024) throw failure();
        referenceBytes += Math.ceil(bytes.length / 3) * 4;
        if (referenceBytes > 60 * 1024 * 1024) throw failure();
        content.push({ type: 'image_url', role: 'reference_image', image_url: { url: `data:${reference.mimeType};base64,${bytes.toString('base64')}` } });
      }
      const data = await api('', { model: selection.modelId, content, duration: durationSeconds, resolution: selection.resolution,
        ratio: selection.ratio, generate_audio: selection.generateAudio, watermark: selection.watermark,
        ...(references.length && selection.modelId.replaceAll('‑', '-').includes('2-5') ? { omni_reference_task_type: 'reference' } : {}) });
      if (!taskId(data.id)) throw failure(true);
      return { taskId: data.id };
    },
    async inspect(id) {
      if (!taskId(id)) throw failure();
      const data = await api(encodeURIComponent(id));
      if (data.id !== id || typeof data.status !== 'string') throw failure();
      if (['queued', 'running'].includes(data.status)) return { status: 'running' };
      if (['failed', 'expired', 'cancelled'].includes(data.status)) return { status: 'failed', code: `provider_${data.status}` };
      if (data.status !== 'succeeded' || !object(data.content) || typeof data.content.video_url !== 'string') throw failure();
      return { status: 'complete', videoUrl: data.content.video_url };
    },
    async collect(videoUrl) {
      const controller = new AbortController(), deadline = setTimeout(() => controller.abort(), 15 * 60_000);
      let idle: ReturnType<typeof setTimeout> | undefined;
      const resetIdle = () => { clearTimeout(idle); idle = setTimeout(() => controller.abort(), 30_000); };
      const maximum = 512 * 1024 * 1024;
      try {
        let address = videoUrl;
        for (let redirects = 0; redirects <= 3; redirects++) {
          const { url, addresses } = await downloadUrl(address, options.resolveHost ?? (hostname => lookup(hostname, { all: true }))); resetIdle();
          const response = options.fetch ? await options.fetch(url, { redirect: 'manual', signal: controller.signal }) : await download(url, addresses[0]!.address, controller.signal);
          if ([301, 302, 303, 307, 308].includes(response.status)) {
            const location = response.headers.get('location'); await response.body?.cancel().catch(() => {});
            if (!location) throw failure(); address = new URL(location, url).href; continue;
          }
          if (!response.ok || !response.body || Number(response.headers.get('content-length') ?? 0) > maximum) { await response.body?.cancel().catch(() => {}); throw failure(); }
          const chunks: Buffer[] = []; let size = 0;
          for await (const chunk of response.body) {
            resetIdle(); size += chunk.length;
            if (size > maximum) { controller.abort(); throw failure(); }
            chunks.push(Buffer.from(chunk));
          }
          if (!size) throw failure(); return Buffer.concat(chunks);
        }
        throw failure();
      } finally { clearTimeout(deadline); clearTimeout(idle); }
    },
  };
}
