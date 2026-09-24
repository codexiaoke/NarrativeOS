import type { ComfyClient } from '@narrativeos/core/ports';

type Json = Record<string, unknown>;
const endpoint = (base: string, path: string) => new URL(path.replace(/^\//, ''), base.replace(/\/$/, '') + '/');
function object(value: unknown): Json | undefined { return value && typeof value === 'object' && !Array.isArray(value) ? value as Json : undefined; }
async function json(response: Response): Promise<Json> { const value = await response.json().catch(() => undefined); return object(value) ?? {}; }
function submissionError(uncertain: boolean): Error & { uncertain: boolean } { return Object.assign(new Error('ComfyUI submission failed'), { uncertain }); }
async function request(url: URL, init?: RequestInit, timeout = 30000) {
  return fetch(url, { ...init, signal: AbortSignal.timeout(timeout), redirect: 'error' });
}
export function createComfyClient(): ComfyClient {
  return {
    async submit(input) {
      const graph = structuredClone(input.graph);
      for (const ref of input.references) {
        const slot = input.workflow.imageSlots.find(item => item.slotId === ref.slotId);
        if (!slot) throw submissionError(false);
        const bytes = await input.readImage(ref.sha256);
        const extension = ref.mimeType === 'image/png' ? 'png' : ref.mimeType === 'image/jpeg' ? 'jpg' : 'webp';
        const name = `narrativeos_${input.jobRef.replace(/[^a-zA-Z0-9_-]/g, '_')}_${ref.slotId.replace(/[^a-zA-Z0-9_-]/g, '_')}.${extension}`;
        const form = new FormData(); form.set('image', new Blob([new Uint8Array(bytes)], { type: ref.mimeType }), name); form.set('type', 'input');
        const uploaded = await request(endpoint(input.baseUrl, 'upload/image'), { method: 'POST', body: form });
        if (!uploaded.ok) throw submissionError(false);
        const result = await json(uploaded), filename = result.name;
        if (typeof filename !== 'string' || !filename) throw submissionError(false);
        const node = graph[slot.port.nodeId]; if (!node) throw submissionError(false);
        node.inputs[slot.port.inputName] = filename;
      }
      const promptNode = graph[input.workflow.promptPort.nodeId]; if (!promptNode) throw submissionError(false);
      promptNode.inputs[input.workflow.promptPort.inputName] = input.prompt;
      if (input.workflow.globalPromptPort) {
        const node = graph[input.workflow.globalPromptPort.nodeId]; if (!node || !input.globalPrompt) throw submissionError(false);
        node.inputs[input.workflow.globalPromptPort.inputName] = input.globalPrompt;
      }
      if (input.workflow.negativePort) {
        const node = graph[input.workflow.negativePort.nodeId]; if (!node) throw submissionError(false);
        node.inputs[input.workflow.negativePort.inputName] = input.negativePrompt ?? '';
      }
      if (input.workflow.durationControl) {
        const control = input.workflow.durationControl, value = input.generationDuration;
        if (value === undefined || value < control.minimum || value > control.maximum ||
          (control.integer && !Number.isInteger(value))) throw submissionError(false);
        const node = graph[control.port.nodeId], current = node?.inputs[control.port.inputName];
        if (!node) throw submissionError(false);
        if (typeof current !== 'number' && !(typeof current === 'string' && /^\d+(?:\.\d+)?$/.test(current))) throw submissionError(false);
        node.inputs[control.port.inputName] = typeof current === 'string' ? String(value) : value;
      } else if (input.generationDuration !== undefined) throw submissionError(false);
      let response: Response;
      try { response = await request(endpoint(input.baseUrl, 'prompt'), { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ prompt: graph, client_id: input.jobRef, extra_data: { narrativeos_job_ref: input.jobRef } }) }, 60000); }
      catch { throw submissionError(true); }
      if (!response.ok) throw submissionError(false);
      const result = await json(response);
      if (typeof result.prompt_id !== 'string' || !result.prompt_id) throw submissionError(true);
      return { promptId: result.prompt_id };
    },
    async inspect({ baseUrl, promptId, outputNodeId }) {
      const response = await request(endpoint(baseUrl, `history/${encodeURIComponent(promptId)}`));
      if (!response.ok) throw new Error('ComfyUI history unavailable');
      const history = object((await json(response))[promptId]);
      if (!history) return { status: 'running' };
      const status = object(history.status);
      if (status?.status_str === 'error' || status?.status_str === 'failed') return { status: 'failed', code: 'provider_execution_failed' };
      const outputs = object(history.outputs), node = outputs && object(outputs[outputNodeId]);
      for (const key of ['videos', 'gifs', 'files', 'images']) {
        const rows = node?.[key];
        if (!Array.isArray(rows)) continue;
        for (const row of rows) {
          const item = object(row);
          if (typeof item?.filename === 'string' && /\.(?:mp4|webm)$/i.test(item.filename))
            return { status: 'complete', filename: item.filename,
              subfolder: typeof item.subfolder === 'string' ? item.subfolder : '', type: typeof item.type === 'string' ? item.type : 'output' };
        }
      }
      if (status?.completed === true) return { status: 'failed', code: 'video_output_missing' };
      return { status: 'running' };
    },
    async reconcile({ baseUrl, jobRef }) {
      const queue = await request(endpoint(baseUrl, 'queue'));
      if (!queue.ok) throw new Error('ComfyUI queue unavailable');
      const data = await json(queue);
      for (const key of ['queue_running', 'queue_pending']) {
        const rows = data[key]; if (!Array.isArray(rows)) continue;
        for (const item of rows) {
          if (!Array.isArray(item)) continue;
          const details = object(item[3]);
          if (details?.narrativeos_job_ref === jobRef && typeof item[1] === 'string') return { promptId: item[1] };
        }
      }
      const history = await request(endpoint(baseUrl, 'history?max_items=200'));
      if (!history.ok) throw new Error('ComfyUI history unavailable');
      for (const [promptId, value] of Object.entries(await json(history))) {
        const row = object(value), prompt = row?.prompt;
        if (!Array.isArray(prompt)) continue;
        if (object(prompt[3])?.narrativeos_job_ref === jobRef) return { promptId };
      }
      return undefined;
    },
    async collect({ baseUrl, filename, subfolder, type }) {
      const url = endpoint(baseUrl, 'view'); url.searchParams.set('filename', filename); url.searchParams.set('subfolder', subfolder); url.searchParams.set('type', type);
      const response = await request(url, undefined, 120000);
      if (!response.ok) throw new Error('ComfyUI output unavailable');
      if (Number(response.headers.get('content-length') ?? 0) > 512 * 1024 * 1024) throw new Error('ComfyUI output too large');
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length > 512 * 1024 * 1024) throw new Error('ComfyUI output too large');
      return bytes;
    },
  };
}
