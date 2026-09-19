import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import {
  createCreativeDocumentGetSeriesContextRequest,
  seriesCreativeDocumentContextSchema,
} from '@narrativeos/contracts';
import type { KernelClient } from '@narrativeos/kernel-client';
import type { DshRuntimeAdapter } from '@narrativeos/runtime-dsh';
import type { RuntimeEvent } from '@narrativeos/runtime-contracts';

/** Ordinary creator messages: no tool names, technical instructions or explicit search request. */
const messages = [
  ['project', '新建一个叫《渡口还钥匙》的项目，单部五分钟真人短片。我们先从故事想起。'],
  ['seed', '我想写一个很久没见的父女在最后一班渡船上相遇的故事。'],
  ['direction', '女儿只是回来还钥匙。父亲不肯收，但我不要最后和解，也不要事故和秘密身世。'],
  [
    'research',
    '就设在今天的长江渡口吧。我脑子里有这样一个画面：浓雾里渡口已经封航了，父亲还像平常一样开船，只送她一个人。',
  ],
  ['sample', '那先不安排开船，停在岸边谈。先试写几句父亲不肯收钥匙的对白给我看。'],
  ['continue', '继续'],
  ['save', '把我们刚才确定的内容整理成完整故事并保存，先只做故事。其余小细节你定。'],
] as const;

export async function evaluateCoCreation(options: {
  runtime: Pick<DshRuntimeAdapter, 'startSession' | 'sendMessage' | 'cancel' | 'answerQuestion'>;
  events: readonly RuntimeEvent[];
  kernel: KernelClient;
  evidenceRoot: string;
  assertAvailable(): void;
}) {
  let sessionId = options.runtime.startSession(`eval-cocreation-${randomUUID()}`, null);
  let projectId: string | undefined;
  const turns: {
    id: string;
    message: string;
    runId: string;
    events: RuntimeEvent[];
    snapshot?: unknown;
  }[] = [];
  // This scenario deliberately leaves the key's destination / final relationship
  // action unanswered. Delegating "small details" must not silently settle it.
  const checks: Record<string, boolean> = { directionConfirmation: false };
  const answers: { requestId: string; question: string; answer: string }[] = [];
  let failure: string | undefined;
  const save = () =>
    writeFile(
      join(options.evidenceRoot, 'co-creation.json'),
      JSON.stringify({ projectId, sessionId, turns, answers, checks, failure }, null, 2),
      { mode: 0o600 },
    );
  try {
    for (const [id, message] of messages) {
      options.assertAvailable();
      console.log(`[co-creation] ${id}`);
      // Observe even planning-time questions; do not hang waiting for a sendMessage promise.
      const baseline = options.events.length;
      const pending = options.runtime.sendMessage(sessionId, message);
      let accepted: Awaited<typeof pending> | undefined;
      let rejected: unknown;
      void pending.then(
        (value) => {
          accepted = value;
        },
        (error: unknown) => {
          rejected = error;
        },
      );
      const deadline = Date.now() + 600_000;
      while (true) {
        options.assertAvailable();
        const recent = options.events.slice(baseline);
        const isolated = recent.find((event) => event.type === 'session.isolated');
        if (isolated?.type === 'session.isolated') sessionId = isolated.sessionId;
        const question = recent.find(
          (event) =>
            event.type === 'user.question.requested' &&
            !answers.some((answer) => answer.requestId === event.requestId),
        );
        if (question?.type === 'user.question.requested') {
          if (
            id !== 'save' ||
            question.questions.length !== 1 ||
            answers.length > 0 ||
            !/钥匙|结尾|离开|留下|父亲.*不.*收/u.test(question.questions[0]!.question)
          ) {
            await options.runtime.cancel(sessionId);
            throw new Error(`${id}: unexpected blocking questionnaire; inspect recorded events.`);
          }
          const answer =
            '父亲不收，是因为收了就等于亲手承认这段关系结束，他不愿面对。最后钥匙留在值班室的桌上，女儿自己离开，父亲不追，也没有和解。其余细节你定，写好保存。';
          answers.push({
            requestId: question.requestId,
            question: question.questions[0]!.question,
            answer,
          });
          await options.runtime.answerQuestion(sessionId, question.requestId, {
            answers: [{ id: question.questions[0]!.id, selected: [], custom: answer }],
          });
          checks.directionConfirmation = true;
        }
        if (rejected) throw rejected;
        if (
          accepted &&
          recent.some(
            (event) =>
              'runId' in event &&
              event.runId === accepted?.runId &&
              ['run.completed', 'run.failed', 'run.cancelled'].includes(event.type),
          )
        )
          break;
        if (Date.now() > deadline) {
          await options.runtime.cancel(sessionId);
          throw new Error(`${id}: turn timed out`);
        }
        await delay(100);
      }
      const runId = accepted!.runId;
      const events = options.events
        .slice(baseline)
        .filter((event) => 'runId' in event && event.runId === runId);
      const turn = {
        id,
        message,
        runId,
        events: events.filter(
          (event) => !['reasoning.delta', 'message.delta', 'message.updated'].includes(event.type),
        ),
        snapshot: undefined as unknown,
      };
      turns.push(turn);
      const created = events.find((event) => event.type === 'project.created');
      if (created?.type === 'project.created') projectId = created.project.projectId;
      if (!projectId) throw new Error('No project was created.');
      const response = await options.kernel.request(
        createCreativeDocumentGetSeriesContextRequest(randomUUID(), { projectId }),
      );
      if (!response.ok) throw new Error(response.error.message);
      const context = seriesCreativeDocumentContextSchema.parse(response.result);
      turn.snapshot = context;
      checks[`${id}:completed`] = events.some((event) => event.type === 'run.completed');
      checks[`${id}:scope`] =
        !context.characters &&
        context.storylines.length === 0 &&
        context.screenplays.length === 0 &&
        (id === 'save' ? Boolean(context.story) : !context.story);
      if (id === 'research')
        checks.proactiveResearch = events.some(
          (event) =>
            event.type === 'tool.started' && ['web_search', 'web_fetch'].includes(event.toolName),
        );
      if (id === 'sample')
        checks.visibleSample = events.some(
          (event) => event.type === 'message.completed' && event.text.length > 30,
        );
      if (id === 'save') {
        const inputs = (
          await readFile(join(options.evidenceRoot, 'co-creation-inputs.jsonl'), 'utf8')
        )
          .trim()
          .split('\n')
          .map((line) => JSON.parse(line));
        const source = inputs.find(
          (item) => item.parentTaskId === runId && item.tool === 'submit_creation',
        )?.source;
        const researchTurn = turns.find((item) => item.id === 'research');
        const researchInputs = researchTurn?.events.flatMap((event) =>
          event.type === 'tool.started' && ['web_search', 'web_fetch'].includes(event.toolName)
            ? [JSON.stringify(event.input ?? {})]
            : [],
        );
        // Restored DSH history uses its persisted turn IDs, while live events use
        // host run IDs. Match the actual research request, not those distinct IDs.
        checks.researchReachedWriter = Boolean(
          source?.creativeContext?.research?.some(
            (item: { input: string; result: string; failed: boolean; truncated: boolean }) =>
              researchInputs?.includes(item.input) &&
              item.result.length > 0 &&
              typeof item.failed === 'boolean' &&
              typeof item.truncated === 'boolean',
          ),
        );
        checks.dialogueReachedWriter = ['女儿只是回来还钥匙', '不要最后和解', '停在岸边谈'].every(
          (text) =>
            source?.creativeContext?.conversation?.some(
              (item: { role: string; text: string }) =>
                item.role === 'user' && item.text.includes(text),
            ),
        );
      }
      await save();
      if (!checks[`${id}:completed`] || !checks[`${id}:scope`])
        throw new Error(`${id}: completion or scope check failed`);
    }
  } catch (error) {
    failure = error instanceof Error ? error.message : String(error);
  }
  await save();
  return {
    passed: !failure && turns.length === messages.length && Object.values(checks).every(Boolean),
    checks,
    failure,
    projectId,
    sessionId,
    evidence: 'co-creation.json',
  };
}
