import type {
  RuntimeCreativeContext,
  RuntimeStoredConversation,
  RuntimeWebResult,
} from '@narrativeos/runtime-contracts';

type Research = RuntimeCreativeContext['research'][number];

/** Raw excerpts keep user choices distinct from assistant suggestions and external evidence. */
export function projectCreativeContext(stored?: RuntimeStoredConversation): RuntimeCreativeContext {
  const conversation: RuntimeCreativeContext['conversation'] = [];
  let context: RuntimeCreativeContext = {
    conversation,
    research: [],
    omittedConversationItems: 0,
    omittedResearchItems: 0,
  };
  for (const turn of stored?.turns ?? []) {
    conversation.push({
      role: 'user',
      runId: turn.runId,
      text: turn.prompt.slice(0, 6000),
      truncated: turn.prompt.length > 6000,
    });
    const calls = new Map<string, { name: string; input: unknown }>();
    for (const event of turn.events) {
      if (event.type === 'tool.started')
        calls.set(event.callId, { name: event.toolName, input: event.input });
      if (event.type === 'message.completed') {
        conversation.push({
          role: 'assistant',
          runId: turn.runId,
          text: event.text.slice(0, 6000),
          truncated: event.text.length > 6000,
        });
      }
      if (event.type !== 'tool.completed') continue;
      const call = calls.get(event.callId);
      if (call?.name === 'ask_user_question' && !event.failed && event.output) {
        conversation.push({
          role: 'decision',
          runId: turn.runId,
          text: JSON.stringify({ questions: call.input, answer: event.output }).slice(0, 6000),
          truncated: JSON.stringify({ questions: call.input, answer: event.output }).length > 6000,
        });
      }
      context = appendCreativeResearch(context, {
        toolName: call?.name,
        runId: turn.runId,
        input: call?.input,
        output: event.output ?? '',
        failed: event.failed,
        web: event.web,
      });
    }
  }
  // appendCreativeResearch keeps the conversation reference untouched.
  let budget = 16000;
  const kept: typeof conversation = [];
  for (const item of conversation.slice().reverse()) {
    if (kept.length >= 24 || item.text.length > budget) break;
    kept.unshift(item);
    budget -= item.text.length;
  }
  return {
    ...context,
    conversation: kept,
    omittedConversationItems: conversation.length - kept.length,
  };
}

export function appendCreativeResearch(
  context: RuntimeCreativeContext,
  evidence: {
    toolName?: string | undefined;
    runId: string;
    input: unknown;
    output: string;
    failed: boolean;
    web?: RuntimeWebResult | undefined;
  },
): RuntimeCreativeContext {
  if (evidence.toolName !== 'web_search' && evidence.toolName !== 'web_fetch') return context;
  const input = JSON.stringify(evidence.input ?? {});
  // URLs and snippets are present even if the search tool's visible output is empty.
  const result = JSON.stringify({ web: evidence.web, output: evidence.output });
  const receipt: Research = {
    tool: evidence.toolName,
    runId: evidence.runId,
    input: input.slice(0, 1500),
    result: result.slice(0, 6000),
    failed: evidence.failed,
    truncated: result.length > 6000 || input.length > 1500 || evidence.web?.truncated === true,
  };
  const research = [...context.research, receipt];
  let size = research.reduce((sum, item) => sum + item.input.length + item.result.length, 0);
  let omitted = context.omittedResearchItems;
  while (research.length > 8 || size > 12000) {
    const removed = research.shift()!;
    size -= removed.input.length + removed.result.length;
    omitted += 1;
  }
  return { ...context, research, omittedResearchItems: omitted };
}
