/** Product-owned adapters; native DSH web tools own schemas, rendering and citations. */
export const name = 'narrativeos-local-web';
export const inject = ['web'];
export function apply(ctx) {
  const endpoint = process.env.NARRATIVEOS_WEB_URL;
  const authorization = process.env.NARRATIVEOS_WEB_AUTHORIZATION;
  const available = () => Boolean(endpoint && authorization);
  async function request(route, input, signal) {
    if (!available()) throw new Error('内置联网服务未连接，请重新启动应用。');
    const response = await fetch(new URL(route, endpoint), {
      method: 'POST',
      redirect: 'error',
      headers: { Authorization: authorization, 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
      signal: AbortSignal.any([AbortSignal.timeout(45000), ...(signal ? [signal] : [])]),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error ?? '本机联网服务请求失败。');
    return result;
  }
  ctx.web.registerSearchProvider({
    id: 'searxng-local',
    available,
    search: (input, signal) => request('/search', input, signal),
  });
  ctx.web.registerFetchProvider({
    id: 'narrativeos-http',
    available,
    fetch: (input, signal) => request('/fetch', input, signal),
  });
}
