import { randomUUID } from 'node:crypto';
import { lstat, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  artifactImportResponseSchema,
  createExecutionAnalyzeComfyUiWorkflowRequest,
  createExecutionImportWorkflowCandidateRequest,
  executionAnalyzeComfyUiWorkflowResponseSchema,
  executionImportWorkflowCandidateResponseSchema,
  type MediaGenerationConnection,
  type WorkflowManifest,
} from '@narrativeos/contracts';
import { createInternalArtifactImportRequest } from '@narrativeos/contracts/internal';
import type { KernelClient } from '@narrativeos/kernel-client';

import { ProjectAgentToolError } from './project-agent-query-service';

const REQUEST_TIMEOUT_MS = 60_000;
const REMOTE_WORKFLOW_DIRECTORY = 'workflows';

type JsonObject = Record<string, unknown>;

export const REMOTE_CHARACTER_REFERENCE_PROFILE_NAME = '人物参考编辑 · 云端 ComfyUI';
export const REMOTE_CHARACTER_TEXT_PROFILE_NAME = '人物文生图 · 云端 ComfyUI';

export interface RemoteComfyUiWorkflow {
  readonly apiGraph: JsonObject;
  readonly authorGraph: JsonObject;
  readonly fileName: string;
}

export async function importRemoteCharacterReferenceWorkflow(
  kernel: KernelClient,
  projectId: string,
  connection: MediaGenerationConnection,
  fetchImpl: typeof fetch = fetch,
) {
  const remote = await loadRemoteCharacterReferenceWorkflow(connection, fetchImpl);
  const directory = await mkdtemp(path.join(tmpdir(), 'narrativeos-remote-workflow-'));
  try {
    const [apiArtifact, authorArtifact] = await Promise.all([
      importJsonArtifact(
        kernel,
        projectId,
        directory,
        `remote-${path.basename(remote.fileName, '.json')}.api.json`,
        remote.apiGraph,
      ),
      importJsonArtifact(
        kernel,
        projectId,
        directory,
        `remote-${path.basename(remote.fileName)}`,
        remote.authorGraph,
      ),
    ]);
    const analysis = executionAnalyzeComfyUiWorkflowResponseSchema.parse(
      await kernel.request(
        createExecutionAnalyzeComfyUiWorkflowRequest(randomUUID(), {
          projectId,
          displayName: REMOTE_CHARACTER_REFERENCE_PROFILE_NAME,
          mediaKind: 'image',
          workflowArtifact: apiArtifact,
        }),
      ),
    );
    if (!analysis.ok) throw new ProjectAgentToolError(analysis.error.code, analysis.error.message);
    if (!analysis.result.suggestedManifest)
      throw new ProjectAgentToolError(
        'VALIDATION_ERROR',
        '云端人物工作流没有识别出可执行的图片输入或输出。',
      );
    const manifest = remoteCharacterReferenceManifest(
      analysis.result.suggestedManifest,
      remote.apiGraph,
      authorArtifact,
      remote.fileName,
    );
    const candidate = executionImportWorkflowCandidateResponseSchema.parse(
      await kernel.request(
        createExecutionImportWorkflowCandidateRequest(randomUUID(), {
          projectId,
          manifest,
          idempotencyKey: randomUUID(),
          reason: `从当前 ComfyUI 连接主动导入服务器工作流“${remote.fileName}”；来源图和可执行 API 图均已保存，仍需依赖检查和真实试跑。`,
        }),
      ),
    );
    if (!candidate.ok)
      throw new ProjectAgentToolError(candidate.error.code, candidate.error.message);
    return { candidate: candidate.result, fileName: remote.fileName };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export async function importRemoteCharacterTextWorkflow(
  kernel: KernelClient,
  projectId: string,
  connection: MediaGenerationConnection,
  fetchImpl: typeof fetch = fetch,
) {
  const remote = await loadRemoteCharacterTextWorkflow(connection, fetchImpl);
  const directory = await mkdtemp(path.join(tmpdir(), 'narrativeos-remote-workflow-'));
  try {
    const [apiArtifact, authorArtifact] = await Promise.all([
      importJsonArtifact(
        kernel,
        projectId,
        directory,
        `remote-${path.basename(remote.fileName, '.json')}.api.json`,
        remote.apiGraph,
      ),
      importJsonArtifact(
        kernel,
        projectId,
        directory,
        `remote-${path.basename(remote.fileName)}`,
        remote.authorGraph,
      ),
    ]);
    const analysis = executionAnalyzeComfyUiWorkflowResponseSchema.parse(
      await kernel.request(
        createExecutionAnalyzeComfyUiWorkflowRequest(randomUUID(), {
          projectId,
          displayName: REMOTE_CHARACTER_TEXT_PROFILE_NAME,
          mediaKind: 'image',
          workflowArtifact: apiArtifact,
        }),
      ),
    );
    if (!analysis.ok) throw new ProjectAgentToolError(analysis.error.code, analysis.error.message);
    if (!analysis.result.suggestedManifest)
      throw new ProjectAgentToolError(
        'VALIDATION_ERROR',
        '云端人物文生图工作流没有识别出可执行的图片输入或输出。',
      );
    const manifest = remoteCharacterTextManifest(
      analysis.result.suggestedManifest,
      remote.apiGraph,
      authorArtifact,
      remote.fileName,
    );
    const candidate = executionImportWorkflowCandidateResponseSchema.parse(
      await kernel.request(
        createExecutionImportWorkflowCandidateRequest(randomUUID(), {
          projectId,
          manifest,
          idempotencyKey: randomUUID(),
          reason: `从当前 ComfyUI 连接主动导入服务器工作流“${remote.fileName}”用于人物初始设计；来源图和可执行 API 图均已保存，仍需依赖检查和真实试跑。`,
        }),
      ),
    );
    if (!candidate.ok)
      throw new ProjectAgentToolError(candidate.error.code, candidate.error.message);
    return { candidate: candidate.result, fileName: remote.fileName };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export async function loadRemoteCharacterReferenceWorkflow(
  connection: Pick<MediaGenerationConnection, 'baseUrl'>,
  fetchImpl: typeof fetch = fetch,
): Promise<RemoteComfyUiWorkflow> {
  const baseUrl = connection.baseUrl.replace(/\/+$/u, '');
  const listed = await requestJson(
    fetchImpl,
    `${baseUrl}/api/userdata?dir=${REMOTE_WORKFLOW_DIRECTORY}&recurse=true`,
  );
  const fileName = selectCharacterReferenceWorkflowFile(listed);
  const [authorGraph, objectInfo] = await Promise.all([
    requestJson(
      fetchImpl,
      `${baseUrl}/api/userdata/${encodeURIComponent(`${REMOTE_WORKFLOW_DIRECTORY}/${fileName}`)}`,
    ),
    requestJson(fetchImpl, `${baseUrl}/object_info`),
  ]);
  if (!isRecord(authorGraph) || !isUiWorkflow(authorGraph)) {
    throw new ProjectAgentToolError(
      'VALIDATION_ERROR',
      `云端工作流“${fileName}”不是可识别的 ComfyUI 界面工作流。`,
    );
  }
  if (!isRecord(objectInfo))
    throw new ProjectAgentToolError('SERVICE_UNAVAILABLE', '当前 ComfyUI 没有返回节点信息。');
  return {
    apiGraph: convertComfyUiUiWorkflowToApi(authorGraph, objectInfo),
    authorGraph,
    fileName,
  };
}

export async function loadRemoteCharacterTextWorkflow(
  connection: Pick<MediaGenerationConnection, 'baseUrl'>,
  fetchImpl: typeof fetch = fetch,
): Promise<RemoteComfyUiWorkflow> {
  const baseUrl = connection.baseUrl.replace(/\/+$/u, '');
  const listed = await requestJson(
    fetchImpl,
    `${baseUrl}/api/userdata?dir=${REMOTE_WORKFLOW_DIRECTORY}&recurse=true`,
  );
  const fileName = selectCharacterTextWorkflowFile(listed);
  const [authorGraph, objectInfo] = await Promise.all([
    requestJson(
      fetchImpl,
      `${baseUrl}/api/userdata/${encodeURIComponent(`${REMOTE_WORKFLOW_DIRECTORY}/${fileName}`)}`,
    ),
    requestJson(fetchImpl, `${baseUrl}/object_info`),
  ]);
  if (!isRecord(authorGraph) || !isUiWorkflow(authorGraph)) {
    throw new ProjectAgentToolError(
      'VALIDATION_ERROR',
      `云端工作流“${fileName}”不是可识别的 ComfyUI 界面工作流。`,
    );
  }
  if (!isRecord(objectInfo))
    throw new ProjectAgentToolError('SERVICE_UNAVAILABLE', '当前 ComfyUI 没有返回节点信息。');
  return {
    apiGraph: convertComfyUiUiWorkflowToApi(authorGraph, objectInfo),
    authorGraph,
    fileName,
  };
}

export function selectCharacterReferenceWorkflowFile(value: unknown): string {
  if (!Array.isArray(value))
    throw new ProjectAgentToolError('INVALID_RESPONSE', '当前 ComfyUI 没有返回工作流列表。');
  const ranked = workflowFileNames(value)
    .map((fileName) => ({ fileName, score: characterReferenceWorkflowScore(fileName) }))
    .filter((entry) => entry.score > 0)
    .sort((left, right) => right.score - left.score || left.fileName.localeCompare(right.fileName));
  if (!ranked[0])
    throw new ProjectAgentToolError(
      'WORKFLOW_REQUIRED',
      '当前 ComfyUI 工作流库里没有识别出可用于人物单图参考编辑的工作流。',
    );
  return ranked[0].fileName;
}

export function selectCharacterTextWorkflowFile(value: unknown): string {
  if (!Array.isArray(value))
    throw new ProjectAgentToolError('INVALID_RESPONSE', '当前 ComfyUI 没有返回工作流列表。');
  const ranked = workflowFileNames(value)
    .map((fileName) => ({ fileName, score: characterTextWorkflowScore(fileName) }))
    .filter((entry) => entry.score > 0)
    .sort((left, right) => right.score - left.score || left.fileName.localeCompare(right.fileName));
  if (!ranked[0])
    throw new ProjectAgentToolError(
      'WORKFLOW_REQUIRED',
      '当前 ComfyUI 工作流库里没有识别出可用于人物初始设计的文生图工作流。',
    );
  return ranked[0].fileName;
}

export function convertComfyUiUiWorkflowToApi(
  root: JsonObject,
  objectInfo: JsonObject,
): JsonObject {
  if (!isUiWorkflow(root))
    throw new ProjectAgentToolError('VALIDATION_ERROR', '云端工作流缺少界面节点图。');
  const links = new Map<string, readonly [string, number]>();
  const connectedNodeIds = new Set<string>();
  for (const value of Array.isArray(root.links) ? root.links : []) {
    if (
      Array.isArray(value) &&
      (typeof value[0] === 'number' || typeof value[0] === 'string') &&
      (typeof value[1] === 'number' || typeof value[1] === 'string') &&
      typeof value[2] === 'number'
    ) {
      links.set(String(value[0]), [String(value[1]), value[2]]);
      connectedNodeIds.add(String(value[1]));
      if (typeof value[3] === 'number' || typeof value[3] === 'string')
        connectedNodeIds.add(String(value[3]));
    }
  }
  const graph: JsonObject = {};
  for (const value of root.nodes) {
    if (
      !isRecord(value) ||
      (typeof value.id !== 'number' && typeof value.id !== 'string') ||
      typeof value.type !== 'string' ||
      value.type.trim() === '' ||
      value.mode === 4
    ) {
      continue;
    }
    const definition = objectInfo[value.type];
    if (!isRecord(definition) || !isRecord(definition.input)) {
      if (!connectedNodeIds.has(String(value.id))) continue;
      throw new ProjectAgentToolError(
        'DEPENDENCY_ERROR',
        `当前 ComfyUI 缺少工作流节点：${value.type}`,
      );
    }
    const allowedInputs = new Set<string>();
    for (const group of ['required', 'optional']) {
      const definitions = definition.input[group];
      if (isRecord(definitions)) {
        for (const inputName of Object.keys(definitions)) allowedInputs.add(inputName);
      }
    }
    const namedWidgetValues = isRecord(value.widgets_values_named)
      ? value.widgets_values_named
      : null;
    const widgetInputs = Array.isArray(value.inputs)
      ? value.inputs.filter((input) => isRecord(input) && isRecord(input.widget))
      : [];
    const inputs: JsonObject = {};
    if (Array.isArray(value.inputs)) {
      for (const input of value.inputs) {
        if (!isRecord(input) || typeof input.name !== 'string') continue;
        if (!allowedInputs.has(input.name)) continue;
        const linked =
          typeof input.link === 'number' || typeof input.link === 'string'
            ? links.get(String(input.link))
            : undefined;
        if (linked !== undefined) {
          inputs[input.name] = linked;
          continue;
        }
        if (!isRecord(input.widget)) continue;
        const widgetIndex = widgetInputs.indexOf(input);
        const widgetValues = value.widgets_values;
        const widgetValue =
          namedWidgetValues !== null && input.name in namedWidgetValues
            ? namedWidgetValues[input.name]
            : Array.isArray(widgetValues)
              ? widgetValues[widgetIndex]
              : isRecord(widgetValues)
                ? widgetValues[input.name]
                : undefined;
        if (widgetValue !== undefined) inputs[input.name] = widgetValue;
      }
    }
    graph[String(value.id)] = { class_type: value.type, inputs };
  }
  if (Object.keys(graph).length === 0)
    throw new ProjectAgentToolError('VALIDATION_ERROR', '云端工作流没有可执行节点。');
  return graph;
}

export function remoteCharacterReferenceManifest(
  manifest: WorkflowManifest,
  graph: JsonObject,
  authorWorkflowArtifact: WorkflowManifest['authorWorkflowArtifact'],
  fileName: string,
): WorkflowManifest {
  const positive = findPromptInput(graph, 'positive');
  const negative = findPromptInput(graph, 'negative');
  const reference = Object.entries(graph).find(([, value]) => {
    return (
      isRecord(value) &&
      value.class_type === 'LoadImage' &&
      isRecord(value.inputs) &&
      typeof value.inputs.image === 'string'
    );
  });
  if (!positive || !reference)
    throw new ProjectAgentToolError(
      'VALIDATION_ERROR',
      '云端人物工作流没有识别出正向提示词或单图参考端口。',
    );
  const referenceNode = reference[1] as { readonly inputs: JsonObject };
  const retained = manifest.inputSlots.filter(
    (slot) =>
      !['positive_prompt', 'negative_prompt', 'source_image', 'character_reference'].includes(
        slot.slotId,
      ),
  );
  const inputSlots: WorkflowManifest['inputSlots'] = [
    ...retained,
    {
      inputName: positive.inputName,
      nodeId: positive.nodeId,
      required: true,
      runtimeSource: { kind: 'positive_prompt' },
      slotId: 'positive_prompt',
      valueType: 'text',
    },
    ...(negative
      ? [
          {
            inputName: negative.inputName,
            nodeId: negative.nodeId,
            required: false,
            runtimeSource: { kind: 'negative_prompt' as const },
            slotId: 'negative_prompt' as const,
            valueType: 'text' as const,
          },
        ]
      : []),
    {
      inputName: 'image',
      nodeId: reference[0],
      required: true,
      runtimeSource: { kind: 'artifact' },
      slotId: 'character_reference',
      valueType: 'artifact',
    },
  ];
  if (!('image' in referenceNode.inputs))
    throw new ProjectAgentToolError('VALIDATION_ERROR', '云端人物工作流的图片端口无效。');
  return {
    ...manifest,
    authorWorkflowArtifact,
    capability: {
      ...manifest.capability,
      controlCapabilities: [
        ...new Set([...manifest.capability.controlCapabilities, 'character_reference' as const]),
      ],
      maximumReferenceCount: 1,
    },
    displayName: REMOTE_CHARACTER_REFERENCE_PROFILE_NAME,
    inputSlots,
    knownLimitations: [
      ...manifest.knownLimitations,
      `运行图主动取自当前 ComfyUI 服务器的“${fileName}”；生成结果仍需逐张检查人物身份、装造与构图。`,
    ],
    permissions: { ...manifest.permissions, projectFileRead: true },
  };
}

export function remoteCharacterTextManifest(
  manifest: WorkflowManifest,
  graph: JsonObject,
  authorWorkflowArtifact: WorkflowManifest['authorWorkflowArtifact'],
  fileName: string,
): WorkflowManifest {
  const positive = findPromptInput(graph, 'positive');
  const negative = findPromptInput(graph, 'negative');
  const requiredArtifact = manifest.inputSlots.find(
    (slot) => slot.valueType === 'artifact' && slot.required,
  );
  if (!positive || requiredArtifact)
    throw new ProjectAgentToolError(
      'VALIDATION_ERROR',
      requiredArtifact
        ? '云端人物初始设计工作流仍要求图片输入，不能作为第一张人物图。'
        : '云端人物初始设计工作流没有识别出正向提示词入口。',
    );
  const retained = manifest.inputSlots.filter(
    (slot) => !['positive_prompt', 'negative_prompt'].includes(slot.slotId),
  );
  return {
    ...manifest,
    authorWorkflowArtifact,
    displayName: REMOTE_CHARACTER_TEXT_PROFILE_NAME,
    inputSlots: [
      ...retained,
      {
        inputName: positive.inputName,
        nodeId: positive.nodeId,
        required: true,
        runtimeSource: { kind: 'positive_prompt' },
        slotId: 'positive_prompt',
        valueType: 'text',
      },
      ...(negative &&
      (negative.nodeId !== positive.nodeId || negative.inputName !== positive.inputName)
        ? [
            {
              inputName: negative.inputName,
              nodeId: negative.nodeId,
              required: false,
              runtimeSource: { kind: 'negative_prompt' as const },
              slotId: 'negative_prompt' as const,
              valueType: 'text' as const,
            },
          ]
        : []),
    ],
    knownLimitations: [
      ...manifest.knownLimitations,
      `运行图主动取自当前 ComfyUI 服务器的“${fileName}”；生成结果仍需逐张检查人物身份、装造与构图。`,
    ],
  };
}

async function importJsonArtifact(
  kernel: KernelClient,
  projectId: string,
  directory: string,
  fileName: string,
  value: JsonObject,
) {
  const sourcePath = path.join(directory, fileName);
  await writeFile(sourcePath, JSON.stringify(value), { mode: 0o600 });
  const metadata = await lstat(sourcePath);
  const grantId = randomUUID();
  const imported = artifactImportResponseSchema.parse(
    await kernel.request(
      createInternalArtifactImportRequest(randomUUID(), {
        projectId,
        idempotencyKey: randomUUID(),
        fileGrantId: grantId,
        grant: {
          grantId,
          sourcePath,
          displayName: path.basename(sourcePath),
          byteSize: metadata.size,
          modifiedAtMilliseconds: Math.trunc(metadata.mtimeMs),
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
        },
      }),
    ),
  );
  if (!imported.ok) throw new ProjectAgentToolError(imported.error.code, imported.error.message);
  return { artifactId: imported.result.artifactId, expectedSha256: imported.result.sha256 };
}

async function requestJson(fetchImpl: typeof fetch, url: string): Promise<unknown> {
  let response: Response;
  const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  try {
    response = await fetchImpl(url, { signal });
  } catch {
    throw new ProjectAgentToolError('SERVICE_UNAVAILABLE', '暂时无法读取当前 ComfyUI 的工作流库。');
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new ProjectAgentToolError('SERVICE_UNAVAILABLE', '当前 ComfyUI 没有返回可导入的工作流。');
  }
  try {
    return (await response.json()) as unknown;
  } catch {
    if (signal.aborted)
      throw new ProjectAgentToolError('SERVICE_UNAVAILABLE', '读取当前 ComfyUI 工作流超时。');
    throw new ProjectAgentToolError('INVALID_RESPONSE', '当前 ComfyUI 返回的工作流无效。');
  }
}

function characterReferenceWorkflowScore(fileName: string): number {
  let score = 0;
  if (/单图修改/u.test(fileName)) score += 100;
  if (/Qwen/iu.test(fileName)) score += 40;
  if (/编辑/u.test(fileName)) score += 20;
  if (/人物|角色/u.test(fileName)) score += 10;
  if (/双图|三图|多图|多角度|视频/u.test(fileName)) score -= 100;
  return score;
}

function characterTextWorkflowScore(fileName: string): number {
  let score = 0;
  if (/生图/u.test(fileName)) score += 100;
  if (/人物定妆/u.test(fileName)) score += 100;
  if (/人物|角色/u.test(fileName)) score += 30;
  if (/RedZDX|Z[-_ ]?Image/iu.test(fileName)) score += 20;
  if (/含放大|高清/u.test(fileName)) score += 5;
  if (/场景|道具/u.test(fileName)) score -= 20;
  if (/编辑|修改|双图|三图|多图|视频/u.test(fileName)) score -= 200;
  return score;
}

function workflowFileNames(value: readonly unknown[]): string[] {
  return value
    .flatMap((entry) => {
      const candidate = Array.isArray(entry) ? entry[0] : entry;
      return typeof candidate === 'string' ? [candidate] : [];
    })
    .filter(
      (candidate) =>
        candidate.endsWith('.json') &&
        !candidate.includes('..') &&
        !candidate.startsWith('/') &&
        !candidate.includes('\\'),
    );
}

function findPromptInput(
  graph: JsonObject,
  samplerInput: 'negative' | 'positive',
): { readonly inputName: 'prompt' | 'text' | 'value'; readonly nodeId: string } | null {
  const sampler = Object.values(graph).find(
    (value) => isRecord(value) && /sampler/iu.test(String(value.class_type)),
  );
  if (!isRecord(sampler) || !isRecord(sampler.inputs)) return null;
  const start = linkedNodeId(sampler.inputs[samplerInput]);
  if (start === null) return null;
  const queue = [start];
  const visited = new Set<string>();
  while (queue.length > 0) {
    const nodeId = queue.shift();
    if (nodeId === undefined || visited.has(nodeId)) continue;
    visited.add(nodeId);
    const node = graph[nodeId];
    if (!isRecord(node) || !isRecord(node.inputs)) continue;
    if (typeof node.inputs.prompt === 'string') return { inputName: 'prompt', nodeId };
    if (typeof node.inputs.text === 'string') return { inputName: 'text', nodeId };
    if (typeof node.inputs.value === 'string') return { inputName: 'value', nodeId };
    for (const input of Object.values(node.inputs)) {
      const linked = linkedNodeId(input);
      if (linked !== null) queue.push(linked);
    }
  }
  return null;
}

function linkedNodeId(value: unknown): string | null {
  return Array.isArray(value) &&
    (typeof value[0] === 'string' || typeof value[0] === 'number') &&
    Number.isInteger(value[1])
    ? String(value[0])
    : null;
}

function isUiWorkflow(value: JsonObject): value is JsonObject & { readonly nodes: unknown[] } {
  return Array.isArray(value.nodes) && ('last_node_id' in value || Array.isArray(value.links));
}

function isRecord(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
