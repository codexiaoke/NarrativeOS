import type { ComfyClient } from '@narrativeos/core/ports';
import { imageReferenceGraph } from '@narrativeos/core/production';
import type { WorkflowGraph, WorkflowRecord } from '@narrativeos/contracts/production';
import { ContinuationRuntimeReportSchema } from '@narrativeos/contracts/production';
import { Value } from '@narrativeos/contracts/common';
import { isDeepStrictEqual } from 'node:util';
import { createHash } from 'node:crypto';
import { checkWorkflowMetadata } from './workflow-compatibility.js';

type Json = Record<string, unknown>;
const endpoint = (base: string, path: string) => new URL(path.replace(/^\//, ''), base.replace(/\/$/, '') + '/');
function object(value: unknown): Json | undefined { return value && typeof value === 'object' && !Array.isArray(value) ? value as Json : undefined; }
async function json(response: Response): Promise<Json> { const value = await response.json().catch(() => undefined); return object(value) ?? {}; }
function submissionError(uncertain: boolean): Error & { uncertain: boolean } { return Object.assign(new Error('ComfyUI submission failed'), { uncertain }); }
type Target = WorkflowRecord['promptPort'];
function graphValue(graph: WorkflowGraph, target: Target): unknown {
  const node = graph[target.nodeId];
  if (!node || !(target.inputName in node.inputs)) throw submissionError(false);
  const raw = node.inputs[target.inputName];
  if (Array.isArray(raw)) throw submissionError(false);
  if (!target.jsonPath?.length) return raw;
  let value: unknown;
  try { value = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { throw submissionError(false); }
  for (const key of target.jsonPath) {
    if (typeof key === 'string' && ['__proto__', 'prototype', 'constructor'].includes(key)) throw submissionError(false);
    if (!value || typeof value !== 'object' || !Object.hasOwn(value, key)) throw submissionError(false);
    value = (value as Record<string | number, unknown>)[key];
  }
  return value;
}
function setGraphValue(graph: WorkflowGraph, target: Target, value: string | number) {
  const node = graph[target.nodeId];
  if (!node || !(target.inputName in node.inputs)) throw submissionError(false);
  const raw = node.inputs[target.inputName];
  if (Array.isArray(raw)) throw submissionError(false);
  if (!target.jsonPath?.length) {
    if (Array.isArray(raw) || (typeof raw !== 'string' && typeof raw !== 'number')) throw submissionError(false);
    node.inputs[target.inputName] = value; return;
  }
  let root: unknown;
  try { root = typeof raw === 'string' ? JSON.parse(raw) : structuredClone(raw); } catch { throw submissionError(false); }
  let parent: unknown = root;
  for (const key of target.jsonPath.slice(0, -1)) {
    if (typeof key === 'string' && ['__proto__', 'prototype', 'constructor'].includes(key)) throw submissionError(false);
    if (!parent || typeof parent !== 'object' || !Object.hasOwn(parent, key)) throw submissionError(false);
    parent = (parent as Record<string | number, unknown>)[key];
  }
  const key = target.jsonPath.at(-1);
  if (key === undefined || typeof key === 'string' && ['__proto__', 'prototype', 'constructor'].includes(key) ||
    !parent || typeof parent !== 'object' || !Object.hasOwn(parent, key)) throw submissionError(false);
  const previous = (parent as Record<string | number, unknown>)[key];
  if (typeof previous !== typeof value) throw submissionError(false);
  (parent as Record<string | number, unknown>)[key] = value;
  node.inputs[target.inputName] = typeof raw === 'string' ? JSON.stringify(root) : root;
}
async function request(url: URL, init?: RequestInit, timeout = 30000) {
  return fetch(url, { ...init, signal: AbortSignal.timeout(timeout), redirect: 'error' });
}
export function createComfyClient(): ComfyClient {
  return {
    async queueEmpty({ baseUrl }) {
      const response = await request(endpoint(baseUrl, 'queue'));
      if (!response.ok) throw new Error('ComfyUI queue unavailable');
      const data = object(await json(response));
      if (!data || !Array.isArray(data.queue_running) || !Array.isArray(data.queue_pending)) throw new Error('ComfyUI queue invalid');
      return data.queue_running.length === 0 && data.queue_pending.length === 0;
    },
    async checkWorkflow({ baseUrl, graph }) {
      const response = await request(endpoint(baseUrl, 'object_info'), undefined, 10000);
      if (!response.ok) throw new Error('ComfyUI node metadata unavailable');
      return checkWorkflowMetadata(graph, await response.json());
    },
    async submit(input) {
      // Never accept a separately rewritten execution graph, even before media uploads.
      if (!isDeepStrictEqual(input.graph, input.workflow.graph) ||
        input.workflow.sourceDefinition && !isDeepStrictEqual(input.graph, input.workflow.sourceDefinition))
        throw submissionError(false);
      const join = input.workflow.shotPromptJoin;
      if (join && input.shotPrompts?.some(item => item.prompt.includes(join.separator)))
        throw submissionError(false);
      let graph: WorkflowGraph;
      try { graph = imageReferenceGraph(input.workflow, input.references.map(ref => ref.slotId)); }
      catch { throw submissionError(false); }
      // Validate latent bindings before any upload. They are binary state, never image references.
      if (input.latentReferences?.length && !input.continuation || input.continuation && input.latentReferences?.length !== 1)
        throw submissionError(false);
      for (const ref of input.latentReferences ?? []) {
        const slot = input.workflow.latentSlots?.find(item => item.slotId === ref.slotId);
        if (!slot || !input.readLatentArtifact || !/^[a-f0-9]{64}$/.test(ref.sha256) ||
          !Number.isSafeInteger(ref.sizeBytes) || ref.sizeBytes < 10 || ref.sizeBytes > 512 * 1024 * 1024 ||
          graph[slot.port.nodeId]?.class_type !== 'NarrativeOSH3LatentLoader' ||
          typeof graphValue(graph, slot.port) !== 'string' || typeof graphValue(graph, slot.sha256Port) !== 'string')
          throw submissionError(false);
      }
      if (input.continuation) {
        const control = input.workflow.continuationControls, continuation = input.continuation;
        if (!control || ![continuation.sourceEndSeconds, continuation.contextSeconds, continuation.newContentStartSeconds,
          continuation.newContentDurationSeconds].every(Number.isFinite) || continuation.contextSeconds <= 0 ||
          continuation.contextSeconds > continuation.sourceEndSeconds || continuation.newContentDurationSeconds <= 0)
          throw submissionError(false);
        const numeric = (target: Target, seconds: number) => {
          let value = control.unit === 'frames' ? seconds * 24 : seconds;
          if (control.unit === 'frames' && Math.abs(value - Math.round(value)) > 1e-7) throw submissionError(false);
          if (control.unit === 'frames') value = Math.round(value);
          const old = graphValue(graph, target);
          if (typeof old !== 'number' && !(typeof old === 'string' && /^\d+(?:\.\d+)?$/.test(old))) throw submissionError(false);
          setGraphValue(graph, target, typeof old === 'string' ? String(value) : value);
        };
        numeric(control.sourceEndPort, continuation.sourceEndSeconds); numeric(control.contextPort, continuation.contextSeconds);
        if (control.strategyPort) setGraphValue(graph, control.strategyPort, control.strategy);
        if (continuation.redrawStrength !== undefined) {
          if (!control.redrawPort || !Number.isFinite(continuation.redrawStrength) || continuation.redrawStrength < 0 || continuation.redrawStrength > 1)
            throw submissionError(false);
          setGraphValue(graph, control.redrawPort, continuation.redrawStrength);
        }
      }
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
        setGraphValue(graph, slot.port, filename);
        for (const target of slot.mirrorPorts ?? []) setGraphValue(graph, target, filename);
      }
      for (const ref of input.mediaReferences ?? []) {
        const slot = input.workflow.referenceMediaSlots?.find(item => item.slotId === ref.slotId);
        if (!slot || slot.kind !== ref.kind || !input.readReferenceMedia) throw submissionError(false);
        const bytes = await input.readReferenceMedia(ref.sha256);
        const extension = ref.mimeType === 'audio/wav' ? 'wav' : ref.mimeType === 'audio/mpeg' ? 'mp3' : 'mp4';
        const name = `narrativeos_${input.jobRef.replace(/[^a-zA-Z0-9_-]/g, '_')}_${ref.slotId.replace(/[^a-zA-Z0-9_-]/g, '_')}.${extension}`;
        const form = new FormData(); form.set('image', new Blob([new Uint8Array(bytes)], { type: ref.mimeType }), name); form.set('type', 'input');
        const uploaded = await request(endpoint(input.baseUrl, 'upload/image'), { method: 'POST', body: form });
        if (!uploaded.ok) throw submissionError(false);
        const result = await json(uploaded), filename = result.name;
        if (typeof filename !== 'string' || !filename) throw submissionError(false);
        setGraphValue(graph, slot.port, filename);
        for (const target of slot.mirrorPorts ?? []) setGraphValue(graph, target, filename);
      }
      for (const ref of input.latentReferences ?? []) {
        const slot = input.workflow.latentSlots!.find(item => item.slotId === ref.slotId)!;
        const bytes = await input.readLatentArtifact!(ref.sha256);
        if (bytes.length !== ref.sizeBytes || createHash('sha256').update(bytes).digest('hex') !== ref.sha256)
          throw submissionError(false);
        const uploaded = await request(endpoint(input.baseUrl, 'narrativeos/latent'), { method: 'POST',
          headers: { 'content-type': 'application/octet-stream', 'x-narrativeos-sha256': ref.sha256 },
          body: new Blob([new Uint8Array(bytes)], { type: 'application/octet-stream' }) }, 120000);
        if (!uploaded.ok) throw submissionError(false);
        const result = await json(uploaded), filename = `narrativeos_latents/${ref.sha256}.safetensors`;
        if (result.filename !== filename || result.sha256 !== ref.sha256 || result.sizeBytes !== ref.sizeBytes || result.format !== 'narrativeos-h3-av-v1')
          throw submissionError(false);
        setGraphValue(graph, slot.port, filename); setGraphValue(graph, slot.sha256Port, ref.sha256);
        for (const target of slot.mirrorPorts ?? []) setGraphValue(graph, target, filename);
      }
      setGraphValue(graph, input.workflow.promptPort, input.prompt);
      for (const target of input.workflow.promptMirrors ?? []) setGraphValue(graph, target, input.prompt);
      if (input.workflow.shotPromptSlots?.length) {
        if (input.shotPrompts?.length !== input.workflow.shotPromptSlots.length) throw submissionError(false);
        for (const [index, slot] of input.workflow.shotPromptSlots.entries()) {
          const segment = input.shotPrompts[index];
          if (segment?.slotId !== slot.slotId) throw submissionError(false);
          setGraphValue(graph, slot.port, segment.prompt);
          for (const target of slot.mirrorPorts ?? []) setGraphValue(graph, target, segment.prompt);
          if (slot.negativePort) {
            setGraphValue(graph, slot.negativePort, segment.negativePrompt ?? '');
            for (const target of slot.negativeMirrors ?? []) setGraphValue(graph, target, segment.negativePrompt ?? '');
          }
        }
        if (input.workflow.shotPromptJoin) {
          const { port, separator } = input.workflow.shotPromptJoin;
          setGraphValue(graph, port, input.shotPrompts.map(item => item.prompt).join(separator));
        }
      } else if (input.shotPrompts?.length) throw submissionError(false);
      if (input.workflow.globalPromptPort) {
        if (!input.globalPrompt) throw submissionError(false);
        setGraphValue(graph, input.workflow.globalPromptPort, input.globalPrompt);
      }
      if (input.workflow.negativePort) {
        setGraphValue(graph, input.workflow.negativePort, input.negativePrompt ?? '');
        for (const target of input.workflow.negativeMirrors ?? []) setGraphValue(graph, target, input.negativePrompt ?? '');
      }
      if (input.workflow.durationControl) {
        const control = input.workflow.durationControl, value = input.generationDuration;
        if (value === undefined || value < control.minimum || value > control.maximum ||
          (control.integer && !Number.isInteger(value))) throw submissionError(false);
        const current = graphValue(graph, control.port);
        if (typeof current !== 'number' && !(typeof current === 'string' && /^\d+(?:\.\d+)?$/.test(current))) throw submissionError(false);
        setGraphValue(graph, control.port, typeof current === 'string' ? String(value) : value);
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
    async inspect({ baseUrl, promptId, outputNodeId, outputPackNodeId, continuationReportNodeId }) {
      const response = await request(endpoint(baseUrl, `history/${encodeURIComponent(promptId)}`));
      if (!response.ok) throw new Error('ComfyUI history unavailable');
      const history = object((await json(response))[promptId]);
      if (!history) return { status: 'running' };
      const status = object(history.status);
      if (status?.status_str === 'error' || status?.status_str === 'failed') return { status: 'failed', code: 'provider_execution_failed' };
      const outputs = object(history.outputs), node = outputs && object(outputs[outputNodeId]);
      let continuationReport: import('@narrativeos/contracts/production').ContinuationRuntimeReport | undefined;
      let reportFailure: string | undefined;
      if (continuationReportNodeId) {
        if (status?.completed !== true) return { status: 'running' };
        const texts = object(outputs?.[continuationReportNodeId])?.text;
        if (!Array.isArray(texts) || texts.length !== 1 || typeof texts[0] !== 'string' || Buffer.byteLength(texts[0], 'utf8') > 64 * 1024)
          reportFailure = 'continuation_report_missing';
        else try {
          const parsed: unknown = JSON.parse(texts[0]);
          if (!Value.Check(ContinuationRuntimeReportSchema, parsed)) throw new Error('Invalid continuation report');
          continuationReport = parsed;
        } catch { reportFailure = 'continuation_report_invalid'; }
      }
      let pack: { filename: string; subfolder: string; type: string } | undefined;
      if (outputPackNodeId) {
        if (status?.completed !== true) return { status: 'running' };
        try {
          const texts = object(outputs?.[outputPackNodeId])?.text;
          const entry = Array.isArray(texts) && typeof texts[0] === 'string' ? JSON.parse(texts[0]) : null;
          if (entry?.filename !== 'manifest.json' || entry.type !== 'output' || !/^narrativeos_packs\/[a-f0-9]{32}$/.test(entry.subfolder)) throw new Error('Invalid pack');
          pack = { filename: entry.filename, subfolder: entry.subfolder, type: entry.type };
        } catch { return { status: 'failed', code: 'output_pack_missing' }; }
      }
      for (const key of ['videos', 'gifs', 'files', 'images']) {
        const rows = node?.[key];
        if (!Array.isArray(rows)) continue;
        for (const row of rows) {
          const item = object(row);
          if (pack && typeof item?.filename === 'string' && /\.(?:mp4|webm)$/i.test(item.filename) && (item.subfolder !== pack.subfolder || item.type !== 'output')) return { status: 'failed', code: 'output_pack_video_mismatch' };
          if (typeof item?.filename === 'string' && /\.(?:mp4|webm)$/i.test(item.filename)) {
            const output = { ...(pack ? { pack } : {}), filename: item.filename,
              subfolder: typeof item.subfolder === 'string' ? item.subfolder : '', type: typeof item.type === 'string' ? item.type : 'output' };
            // A completed video/pack remains recoverable even when its declared
            // technical report fails. It must never turn that failure into success.
            if (reportFailure) return { status: 'failed', code: reportFailure, output };
            return { status: 'complete', ...output, ...(continuationReport ? { continuationReport } : {}) };
          }
        }
      }
      if (status?.completed === true) return { status: 'failed', code: reportFailure ?? 'video_output_missing' };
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
    async cancel({ baseUrl, promptId }) {
      const response = await request(endpoint(baseUrl, `api/jobs/${encodeURIComponent(promptId)}/cancel`), { method: 'POST' });
      if (!response.ok && response.status !== 404) throw new Error('ComfyUI targeted cancellation unavailable');
      if (response.ok && (await json(response)).cancelled === true) return true;
      {
        // An unavailable extension or an unconfirmed cancellation may mean the
        // job disappeared. Reconcile it without interrupting other generations.
        const queueResponse = await request(endpoint(baseUrl, 'queue'));
        if (!queueResponse.ok) throw new Error('ComfyUI queue unavailable');
        const queue = object(await queueResponse.json());
        if (!queue || !Array.isArray(queue.queue_running) || !Array.isArray(queue.queue_pending))
          throw new Error('ComfyUI queue invalid');
        const rows = [...queue.queue_running, ...queue.queue_pending];
        if (rows.some(row => !Array.isArray(row) || typeof row[1] !== 'string'))
          throw new Error('ComfyUI queue invalid');
        if (rows.some(row => row[1] === promptId)) return false;
        const historyResponse = await request(endpoint(baseUrl, `history/${encodeURIComponent(promptId)}`));
        if (!historyResponse.ok) throw new Error('ComfyUI history unavailable');
        const history = object(await historyResponse.json());
        if (!history) throw new Error('ComfyUI history invalid');
        return !Object.hasOwn(history, promptId);
      }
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
