import { projectWebResult } from './web-result.ts';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

import type {
  RuntimeEvent,
  RuntimeStoredConversation,
  RuntimeStoredSessionCatalog,
  RuntimeStoredSessionSummary,
  RuntimeStoredTurn,
} from '@narrativeos/runtime-contracts';

import { presentCreatorText } from './creator-text-presentation.ts';
import { presentRuntimeError } from './presentable-error.ts';
import { candidateGenerationFailureFromResult } from './candidate-failure-receipt.ts';

const MAX_STORED_SESSIONS = 200;
const MAX_STORED_TURNS = 500;
const SESSION_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/u;

interface MutableSession {
  readonly sessionId: string;
  readonly createdAt: number;
  readonly turns: Map<number, MutableTurn>;
  blank: boolean;
  currentTurn: number | undefined;
  internalDelegation: boolean;
  title: string;
  updatedAt: number;
}

interface MutableTurn {
  readonly pendingCandidateScopes: Set<string>;
  candidateFailure: string | undefined;
  readonly events: RuntimeEvent[];
  readonly runId: string;
  readonly startedAt: number;
  assistantText: string;
  completedAt: number | undefined;
  prompt: string;
}

/** Reads DSH's official JSONL persistence into a path-free desktop projection. */
export class DshSessionCatalogReader {
  readonly #root: string;

  public constructor(root: string) {
    this.#root = root;
  }

  public async list(): Promise<RuntimeStoredSessionCatalog> {
    const sessions: RuntimeStoredSessionSummary[] = [];
    for (const filePath of await this.#sessionFiles()) {
      const stored = await this.#read(filePath, false);
      if (stored === undefined || stored.internalDelegation) continue;
      sessions.push(summary(stored));
    }
    sessions.sort(
      (left, right) =>
        right.updatedAt - left.updatedAt || left.sessionId.localeCompare(right.sessionId),
    );
    return { sessions: sessions.slice(0, MAX_STORED_SESSIONS) };
  }

  public async load(sessionId: string): Promise<RuntimeStoredConversation> {
    const stored = await this.loadIfExists(sessionId);
    if (!stored) throw new Error('未找到指定的 DSH 会话。');
    return stored;
  }

  public async loadIfExists(sessionId: string): Promise<RuntimeStoredConversation | undefined> {
    const validated = validateSessionId(sessionId);
    for (const filePath of await this.#sessionFiles()) {
      const stored = await this.#read(filePath, true);
      if (stored?.sessionId !== validated || stored.internalDelegation) continue;
      return {
        createdAt: stored.createdAt,
        sessionId: stored.sessionId,
        title: stored.title,
        turns: [...stored.turns.entries()]
          .sort(([left], [right]) => left - right)
          .slice(-MAX_STORED_TURNS)
          .map(([, turn]) => storedTurn(turn)),
        updatedAt: stored.updatedAt,
      };
    }
    return undefined;
  }

  async #sessionFiles(): Promise<readonly string[]> {
    let workspaceEntries;
    try {
      workspaceEntries = await readdir(this.#root, { withFileTypes: true });
    } catch (error) {
      if (isMissing(error)) return [];
      throw error;
    }

    const files: string[] = [];
    for (const workspaceEntry of workspaceEntries) {
      if (!workspaceEntry.isDirectory()) continue;
      const workspacePath = join(this.#root, workspaceEntry.name);
      let sessionEntries;
      try {
        sessionEntries = await readdir(workspacePath, { withFileTypes: true });
      } catch (error) {
        if (isMissing(error)) continue;
        throw error;
      }
      for (const sessionEntry of sessionEntries) {
        if (sessionEntry.isDirectory()) {
          files.push(join(workspacePath, sessionEntry.name, 'session.jsonl'));
        }
      }
    }
    return files;
  }

  async #read(filePath: string, includeTurns: boolean): Promise<MutableSession | undefined> {
    const stream = createReadStream(filePath, { encoding: 'utf8' });
    const lines = createInterface({ crlfDelay: Number.POSITIVE_INFINITY, input: stream });
    let session: MutableSession | undefined;
    try {
      for await (const line of lines) {
        const record = parseRecord(line);
        if (record === undefined) continue;
        if (record.type === 'session') {
          if (
            typeof record.id !== 'string' ||
            !SESSION_ID_PATTERN.test(record.id) ||
            !isTimestamp(record.createdAt)
          ) {
            continue;
          }
          session = {
            blank: true,
            createdAt: Math.trunc(record.createdAt),
            currentTurn: undefined,
            internalDelegation:
              record.origin === 'subagent' ||
              typeof record.parentSession === 'string' ||
              (typeof record.delegationDepth === 'number' && record.delegationDepth > 0),
            sessionId: record.id,
            title: '新创作',
            turns: new Map(),
            updatedAt: Math.trunc(record.createdAt),
          };
          continue;
        }
        if (session === undefined) continue;
        const time = isTimestamp(record.time) ? Math.trunc(record.time) : session.updatedAt;
        session.updatedAt = Math.max(session.updatedAt, time);
        const data = asRecord(record.data);

        if (record.type === 'session/title' && typeof data?.title === 'string') {
          const title = data.title.trim();
          if (title !== '') session.title = title.slice(0, 500);
          continue;
        }
        if (record.type === 'turn/start' && isTurn(data?.turn)) {
          session.blank = false;
          session.currentTurn = data.turn;
          if (includeTurns && !session.turns.has(data.turn)) {
            session.turns.set(data.turn, emptyTurn(session.sessionId, data.turn, time));
          }
          continue;
        }
        if (!includeTurns) continue;
        const turnNumber = session.currentTurn;
        if (turnNumber === undefined) continue;
        const turn =
          session.turns.get(turnNumber) ?? emptyTurn(session.sessionId, turnNumber, time);
        session.turns.set(turnNumber, turn);

        if (record.type === 'user/message') {
          if (!isDisplayUserMessage(data)) continue;
          turn.prompt = messageContent(data).text.slice(0, 200_000);
          if (session.title === '新创作' && turn.prompt !== '') {
            session.title = titleFrom(turn.prompt);
          }
          continue;
        }
        if (record.type === 'assistant/message') {
          const content = messageContent(data?.message);
          const reasoning = presentCreatorText(content.reasoning);
          const text = presentCreatorText(content.text);
          if (reasoning !== '') {
            pushEvent(turn, {
              runId: turn.runId,
              sessionId: session.sessionId,
              text: reasoning.slice(0, 1_000_000),
              type: 'reasoning.delta',
            });
          }
          if (text !== '') {
            turn.assistantText += text;
            pushEvent(turn, {
              runId: turn.runId,
              sessionId: session.sessionId,
              text: text.slice(0, 1_000_000),
              type: 'message.delta',
            });
          }
          continue;
        }
        if (record.type === 'tool/call') {
          if (typeof data?.callId !== 'string' || typeof data.name !== 'string') continue;
          const callId = bounded(data.callId, 200);
          const toolName = bounded(data.name, 160);
          if (callId === '' || toolName === '') continue;
          const input = toolArguments(data.arguments);
          pushEvent(turn, {
            callId,
            ...(input === undefined ? {} : { input }),
            runId: turn.runId,
            sessionId: session.sessionId,
            toolName,
            type: 'tool.started',
          });
          continue;
        }
        if (record.type === 'tool/result') {
          if (data === undefined) continue;
          const result = toolResult(data);
          if (result === undefined) continue;
          const call = turn.events.findLast(
            (event) => event.type === 'tool.started' && event.callId === result.callId,
          );
          if (!result.failed && call?.type === 'tool.started') {
            const failure = candidateGenerationFailureFromResult(
              call.toolName,
              result.output,
              turn.pendingCandidateScopes,
            );
            if (failure !== undefined) turn.candidateFailure = failure;
          }
          pushEvent(turn, {
            callId: result.callId,
            failed: result.failed,
            ...(result.failed
              ? {}
              : {
                  web: projectWebResult(
                    call?.type === 'tool.started' ? call.toolName : undefined,
                    data.meta,
                  ),
                }),
            ...(result.output === '' ? {} : { output: result.output }),
            runId: turn.runId,
            sessionId: session.sessionId,
            type: 'tool.completed',
          });
          continue;
        }
        if (record.type === 'tool-workflow/run-start' && typeof data?.runId === 'string') {
          const workflowRunId = bounded(data.runId, 200);
          if (workflowRunId === '') continue;
          pushEvent(turn, {
            name: boundedString(data.name, '工作流', 300),
            runId: turn.runId,
            sessionId: session.sessionId,
            type: 'workflow.started',
            workflowRunId,
          });
          continue;
        }
        if (
          record.type === 'tool-workflow/agent-start' &&
          typeof data?.runId === 'string' &&
          isTurn(data.seq) &&
          typeof data.label === 'string' &&
          typeof data.childId === 'string' &&
          SESSION_ID_PATTERN.test(data.childId)
        ) {
          const workflowRunId = bounded(data.runId, 200);
          const label = bounded(data.label, 2_000);
          if (workflowRunId === '' || label === '') continue;
          pushEvent(turn, {
            childSessionId: data.childId,
            label,
            ...(typeof data.phase === 'string' && bounded(data.phase, 300) !== ''
              ? { phase: bounded(data.phase, 300) }
              : {}),
            runId: turn.runId,
            sequence: data.seq,
            sessionId: session.sessionId,
            type: 'workflow.agent.started',
            workflowRunId,
          });
          continue;
        }
        if (
          record.type === 'tool-workflow/agent-end' &&
          typeof data?.runId === 'string' &&
          isTurn(data.seq)
        ) {
          const workflowRunId = bounded(data.runId, 200);
          if (workflowRunId === '') continue;
          pushEvent(turn, {
            outcome: boundedString(data.outcome, 'completed', 120),
            runId: turn.runId,
            sequence: data.seq,
            sessionId: session.sessionId,
            type: 'workflow.agent.completed',
            workflowRunId,
          });
          continue;
        }
        if (record.type === 'tool-workflow/run-end' && typeof data?.runId === 'string') {
          const workflowRunId = bounded(data.runId, 200);
          if (workflowRunId === '') continue;
          pushEvent(turn, {
            runId: turn.runId,
            sessionId: session.sessionId,
            stopReason: boundedString(data.stopReason, 'completed', 120),
            type: 'workflow.completed',
            workflowRunId,
          });
          continue;
        }
        if (record.type === 'turn/end' && isTurn(data?.turn)) {
          const completed = session.turns.get(data.turn);
          if (completed === undefined) continue;
          completed.completedAt = time;
          const reason = asRecord(data.reason);
          if (reason?.kind === 'aborted' && completed.candidateFailure !== undefined) {
            // The host emits run.failed after disposing the DSH turn. Its exact
            // failure receipt is already durable even though that synthetic event is not.
            pushEvent(completed, {
              message: completed.candidateFailure,
              runId: completed.runId,
              sessionId: session.sessionId,
              type: 'run.failed',
            });
          } else if (reason?.kind === 'error') {
            const message = asRecord(reason.error)?.message;
            pushEvent(completed, {
              message: presentRuntimeError(message),
              runId: completed.runId,
              sessionId: session.sessionId,
              type: 'run.failed',
            });
          } else {
            pushEvent(completed, {
              runId: completed.runId,
              sessionId: session.sessionId,
              text: completed.assistantText.slice(0, 1_000_000),
              type: 'message.completed',
            });
            pushEvent(completed, {
              runId: completed.runId,
              sessionId: session.sessionId,
              type: reason?.kind === 'aborted' ? 'run.cancelled' : 'run.completed',
            });
          }
        }
      }
    } catch (error) {
      if (isMissing(error)) return undefined;
      throw error;
    } finally {
      lines.close();
      stream.destroy();
    }
    return session;
  }
}

function summary(session: MutableSession): RuntimeStoredSessionSummary {
  return {
    blank: session.blank,
    createdAt: session.createdAt,
    sessionId: session.sessionId,
    title: session.title,
    updatedAt: session.updatedAt,
  };
}

function storedTurn(turn: MutableTurn): RuntimeStoredTurn {
  return {
    ...(turn.completedAt === undefined ? {} : { completedAt: turn.completedAt }),
    events: turn.events,
    prompt: turn.prompt,
    runId: turn.runId,
    startedAt: turn.startedAt,
  };
}

function emptyTurn(sessionId: string, turn: number, startedAt: number): MutableTurn {
  return {
    pendingCandidateScopes: new Set(),
    candidateFailure: undefined,
    assistantText: '',
    completedAt: undefined,
    events: [],
    prompt: '',
    runId: historicalRunId(sessionId, turn),
    startedAt,
  };
}

function historicalRunId(sessionId: string, turn: number): string {
  const digest = createHash('sha256')
    .update(`${sessionId}:${String(turn)}`)
    .digest('hex');
  return `${digest.slice(0, 8)}-${digest.slice(8, 12)}-4${digest.slice(13, 16)}-a${digest.slice(17, 20)}-${digest.slice(20, 32)}`;
}

function pushEvent(turn: MutableTurn, event: RuntimeEvent): void {
  turn.events.push(event);
}

function messageContent(value: unknown): { readonly reasoning: string; readonly text: string } {
  const content = asRecord(asRecord(value)?.message)?.content ?? asRecord(value)?.content;
  if (!Array.isArray(content)) return { reasoning: '', text: '' };
  let reasoning = '';
  let text = '';
  for (const block of content) {
    const record = asRecord(block);
    if (typeof record?.text !== 'string') continue;
    if (record.type === 'reasoning') reasoning += record.text;
    if (record.type === 'text') text += record.text;
  }
  return { reasoning, text };
}

function isDisplayUserMessage(data: Readonly<Record<string, unknown>> | undefined): boolean {
  const source = asRecord(data?.source);
  return source === undefined || source.kind === 'user';
}

function toolArguments(value: unknown): Readonly<Record<string, unknown>> | undefined {
  if (typeof value !== 'string') return asRecord(value);
  try {
    return asRecord(JSON.parse(value));
  } catch {
    return { raw: value };
  }
}

function toolResult(
  data: Readonly<Record<string, unknown>>,
): { readonly callId: string; readonly failed: boolean; readonly output: string } | undefined {
  const message = asRecord(data.message);
  const source = asRecord(message?.source);
  if (typeof source?.callId !== 'string') return undefined;
  let failed = data.error !== undefined;
  const output: string[] = [];
  for (const block of Array.isArray(message?.content) ? message.content : []) {
    const result = asRecord(block);
    if (result?.type !== 'tool-result') continue;
    if (result.isError === true) failed = true;
    for (const nested of Array.isArray(result.content) ? result.content : []) {
      const content = asRecord(nested);
      if (content?.type === 'text' && typeof content.text === 'string') output.push(content.text);
    }
  }
  return { callId: source.callId, failed, output: output.join('\n').slice(0, 1_000_000) };
}

function titleFrom(text: string): string {
  const oneLine = text.replace(/\s+/gu, ' ').trim();
  return oneLine.length <= 18 ? oneLine : `${oneLine.slice(0, 18)}…`;
}

function validateSessionId(sessionId: string): string {
  if (!SESSION_ID_PATTERN.test(sessionId)) throw new Error('sessionId 格式不合法。');
  return sessionId;
}

function parseRecord(line: string): Readonly<Record<string, unknown>> | undefined {
  if (line.trim() === '') return undefined;
  try {
    return asRecord(JSON.parse(line));
  } catch {
    return undefined;
  }
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function isMissing(error: unknown): boolean {
  return asRecord(error)?.code === 'ENOENT';
}

function isTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isTurn(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function bounded(value: string, maximum: number): string {
  return value.slice(0, maximum);
}

function boundedString(value: unknown, fallback: string, maximum: number): string {
  return typeof value === 'string' && value !== '' ? bounded(value, maximum) : fallback;
}
