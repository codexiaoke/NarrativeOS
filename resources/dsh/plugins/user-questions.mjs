import { randomUUID } from 'node:crypto';

export const name = 'narrativeos-user-questions';

export function questionEndpoint(toolUrl) {
  const endpoint = new URL(toolUrl);
  endpoint.pathname = '/user-questions';
  endpoint.search = '';
  endpoint.hash = '';
  return endpoint;
}

export async function askThroughNarrativeOs(request, environment = process.env) {
  const toolUrl = environment.NARRATIVEOS_KERNEL_TOOL_URL;
  const authorization = environment.NARRATIVEOS_KERNEL_TOOL_AUTHORIZATION;
  if (!toolUrl || !authorization) throw new Error('NarrativeOS 用户问答服务尚未连接。');
  const response = await fetch(questionEndpoint(toolUrl), {
    method: 'POST',
    redirect: 'error',
    headers: { Authorization: authorization, 'Content-Type': 'application/json' },
    body: JSON.stringify({ requestId: randomUUID(), questions: request.questions }),
    ...(request.signal ? { signal: request.signal } : {}),
  });
  const result = await response.json();
  if (!response.ok || !Array.isArray(result.answers))
    throw new Error(result.error ?? 'NarrativeOS 用户问答服务暂时不可用。');
  return result;
}

export function apply(ctx) {
  ctx.on('user-questions/request', (request) => askThroughNarrativeOs(request));
}
