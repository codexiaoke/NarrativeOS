import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { InternalCreationTaskService, type InternalCreationTask } from './internal-creation-task';
import { ProjectAgentToolError } from './project-agent-query-service';

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((p) => rm(p, { recursive: true, force: true })));
});
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'nos-creation-'));
  roots.push(root);
  let source = 'v1';
  const generate = vi.fn(async () => ({ text: 'A grounded scene.' }));
  const save = vi.fn(async () => {
    source = 'v2';
    return { status: 'saved', version: 2 };
  });
  const task: InternalCreationTask = {
    projectId: randomUUID(),
    parentTaskId: randomUUID(),
    selection: { provider: 'test', modelId: 'test', reasoningEffort: 'medium' },
    instruction: 'Write one scene',
    signal: new AbortController().signal,
  };
  const options = {
    root,
    generate,
    modelConfigurationKey: async () => 'model-v1',
    timeoutMs: 5000,
  };
  const recipe = {
    kind: 'screenplay',
    scope: { episodeNumber: 1 },
    context: { facts: ['formal fact'] },
    sourceKey: 'v1',
    readSourceKey: async () => source,
    schema: z.object({ text: z.string().min(3) }).strict(),
    systemPrompt: 'Write grounded text.',
    save,
    canReuse: async () => true,
  };
  return {
    root,
    task,
    recipe,
    options,
    generate,
    save,
    service: new InternalCreationTaskService(options),
    setSource: (value: string) => {
      source = value;
    },
  };
}

test('creates once with a parent-linked checkpoint and reuses only a verified current receipt', async () => {
  const f = await fixture();
  const saved = await f.service.run(f.task, f.recipe);
  expect(saved).toMatchObject({ status: 'saved', version: 2, reused: false });
  const restarted = new InternalCreationTaskService(f.options);
  expect(await restarted.run(f.task, { ...f.recipe, sourceKey: 'v2' })).toMatchObject({
    reused: true,
  });
  expect(f.generate).toHaveBeenCalledTimes(1);
  expect(f.save).toHaveBeenCalledTimes(1);
  expect(await readFile(join(f.root, f.task.projectId, `${saved.runId}.json`), 'utf8')).toContain(
    f.task.parentTaskId,
  );
});

test('carries the assigned stage alongside the complete user request into creation and review', async () => {
  const f = await fixture();
  const requests: { userPrompt: string; outputTool: { name: string } }[] = [];
  const service = new InternalCreationTaskService({
    ...f.options,
    generate: async (request) => {
      requests.push(request);
      return request.outputTool.name === 'submit_creation'
        ? { text: 'A grounded scene.' }
        : { issues: [], uncertainties: [] };
    },
  });
  const originalRequest = '完成故事、人物、故事线和剧本，分别正式保存。';
  const confirmedDecisions = [{ question: '结局方向？', answer: '克制和解' }];
  const creativeContext = {
    conversation: [
      { role: 'user' as const, runId: randomUUID(), text: '不要和解', truncated: false },
    ],
    research: [
      {
        tool: 'web_fetch' as const,
        runId: randomUUID(),
        input: 'https://example.org/ferry',
        result: '封航期间停航',
        failed: false,
        truncated: false,
      },
    ],
    omittedConversationItems: 0,
    omittedResearchItems: 0,
  };
  const objective = '先完成正式剧本';
  const constraints = ['父女都没有错', '结尾不彻底和好'];
  await service.run(
    { ...f.task, originalRequest, objective, constraints, confirmedDecisions, creativeContext },
    {
      ...f.recipe,
      review: { policy: 'test-stage', systemPrompt: 'Review this stage.' },
    },
  );
  const creation = JSON.parse(requests[0]!.userPrompt);
  expect(creation).toMatchObject({
    userRequest: originalRequest,
    confirmedDecisions,
    creativeContext,
    currentTask: {
      kind: 'screenplay',
      scope: { episodeNumber: 1 },
      objective,
      constraints,
    },
    context: f.recipe.context,
  });
  expect(
    JSON.parse(JSON.stringify(JSON.parse(requests[1]!.userPrompt).source).replace(/\[s\d+\]/g, '')),
  ).toEqual(creation);
  expect(f.save).toHaveBeenCalledOnce();
});

test('a definite save rejection blocks identical resubmission and regenerates for a new task', async () => {
  const f = await fixture();
  f.save.mockRejectedValueOnce(
    new ProjectAgentToolError('VALIDATION_ERROR', 'Fix domain dependency'),
  );
  await expect(f.service.run(f.task, f.recipe)).rejects.toThrow('Fix domain dependency');
  await expect(new InternalCreationTaskService(f.options).run(f.task, f.recipe)).rejects.toThrow(
    '不在同一任务重复提交',
  );
  expect(f.generate).toHaveBeenCalledTimes(1);
  expect(f.save).toHaveBeenCalledTimes(1);
  expect(
    await new InternalCreationTaskService(f.options).run(
      { ...f.task, parentTaskId: randomUUID() },
      f.recipe,
    ),
  ).toMatchObject({
    status: 'saved',
  });
  expect(f.generate).toHaveBeenCalledTimes(2);
  expect(f.save.mock.calls).toHaveLength(2);
});

test('an unknown save outcome blocks another generation after restart', async () => {
  const f = await fixture();
  f.save.mockRejectedValueOnce(new Error('Transport lost'));
  await expect(f.service.run(f.task, f.recipe)).rejects.toThrow('正式保存尚未确认');
  await expect(
    new InternalCreationTaskService(f.options).run({ ...f.task, regenerate: true }, f.recipe),
  ).rejects.toThrow('上次创作的保存结果');
  expect(f.generate).toHaveBeenCalledTimes(1);
});

test('changed formal sources and invalid generated shapes are never saved', async () => {
  const f = await fixture();
  f.generate.mockImplementationOnce(async () => {
    f.setSource('new-version');
    return { text: 'Old content' };
  });
  await expect(f.service.run(f.task, f.recipe)).rejects.toThrow('正式来源已变化');
  expect(f.save).not.toHaveBeenCalled();
  f.setSource('v1');
  f.generate.mockResolvedValueOnce({ text: '' });
  await expect(f.service.run(f.task, f.recipe)).rejects.toThrow();
  expect(f.save).not.toHaveBeenCalled();
});

test('a hanging provider is bounded, cancelled, and its late response cannot save', async () => {
  const f = await fixture();
  f.options.timeoutMs = 100;
  let finish!: (result: { text: string }) => void;
  f.generate.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  await expect(f.service.run(f.task, f.recipe)).rejects.toThrow('超时');
  finish({ text: 'Late content' });
  await new Promise((resolve) => setImmediate(resolve));
  expect(f.save).not.toHaveBeenCalled();
  await expect(f.service.run(f.task, f.recipe)).rejects.toMatchObject({ code: 'TIMEOUT' });
  expect(f.generate).toHaveBeenCalledOnce();
  expect(await f.service.run({ ...f.task, parentTaskId: randomUUID() }, f.recipe)).toMatchObject({
    status: 'saved',
  });
});

test('oversized context fails without silently truncating or invoking a model', async () => {
  const f = await fixture();
  await expect(f.service.run(f.task, { ...f.recipe, context: 'x'.repeat(120001) })).rejects.toThrow(
    '预算',
  );
  expect(f.generate).not.toHaveBeenCalled();
});

test('concurrent task requests cannot launch duplicate generation', async () => {
  const f = await fixture();
  const abort = new AbortController();
  let entered!: () => void;
  const started = new Promise<void>((resolve) => {
    entered = resolve;
  });
  f.generate.mockImplementationOnce(() => {
    entered();
    return new Promise(() => undefined);
  });
  const running = f.service.run({ ...f.task, signal: abort.signal }, f.recipe);
  const rejected = expect(running).rejects.toThrow();
  await started;
  await expect(f.service.run(f.task, f.recipe)).rejects.toThrow('已有内部创作');
  abort.abort();
  await rejected;
  expect(f.generate).toHaveBeenCalledTimes(1);
  expect((await readdir(join(f.root, f.task.projectId))).some((p) => p.endsWith('.tmp'))).toBe(
    false,
  );
});

test('a persisted in-flight generation blocks a second service instance without calling a model', async () => {
  const f = await fixture();
  const abort = new AbortController();
  let entered!: () => void;
  const started = new Promise<void>((resolve) => {
    entered = resolve;
  });
  f.generate.mockImplementationOnce(() => {
    entered();
    return new Promise(() => undefined);
  });
  const running = f.service.run({ ...f.task, signal: abort.signal }, f.recipe);
  const cancelled = expect(running).rejects.toThrow();
  await started;
  await expect(new InternalCreationTaskService(f.options).run(f.task, f.recipe)).rejects.toThrow(
    '在生成期间中断',
  );
  expect(f.generate).toHaveBeenCalledTimes(1);
  abort.abort();
  await cancelled;
});

test('stale context is rejected before spending any model tokens', async () => {
  const f = await fixture();
  f.setSource('changed-before-start');
  await expect(f.service.run(f.task, f.recipe)).rejects.toThrow('未调用模型');
  expect(f.generate).not.toHaveBeenCalled();
  expect(f.save).not.toHaveBeenCalled();
});

test('cancellation during an issued save reports the committed outcome truthfully', async () => {
  const f = await fixture();
  const abort = new AbortController();
  f.save.mockImplementationOnce(async () => {
    abort.abort();
    f.setSource('v2');
    return { status: 'saved', version: 2 };
  });
  expect(await f.service.run({ ...f.task, signal: abort.signal }, f.recipe)).toMatchObject({
    status: 'saved',
    cancellationRequested: true,
  });
});

test('preserves the original request separately and does not reuse a receipt for a different user requirement', async () => {
  const f = await fixture();
  f.task.instruction = '新增三年背景并让人物握拳';
  await f.service.run({ ...f.task, originalRequest: '只补衔接，不新增年份' }, f.recipe);
  const request = f.generate.mock.calls[0] as unknown as [{ userPrompt: string }];
  expect(JSON.parse(request[0].userPrompt)).toMatchObject({
    userRequest: '只补衔接，不新增年份',
  });
  expect(request[0].userPrompt).not.toContain('stageInstruction');
  expect(request[0].userPrompt).not.toContain('握拳');
  await f.service.run(
    { ...f.task, originalRequest: '允许新增背景' },
    { ...f.recipe, sourceKey: 'v2' },
  );
  expect(f.generate).toHaveBeenCalledTimes(2);
});

test('a reviewed candidate rejected by the domain is regenerated and reviewed for a new task', async () => {
  const f = await fixture();
  f.generate
    .mockResolvedValueOnce({ text: 'A grounded scene.' })
    .mockResolvedValueOnce({ issues: [], uncertainties: [] } as never)
    .mockResolvedValueOnce({ text: 'A corrected grounded scene.' })
    .mockResolvedValueOnce({ issues: [], uncertainties: [] } as never);
  f.save.mockRejectedValueOnce(
    new ProjectAgentToolError('VALIDATION_ERROR', 'Definite save rejection'),
  );
  const recipe = {
    ...f.recipe,
    review: { policy: 'grounding-v1', systemPrompt: 'Review the facts.' },
  };
  await expect(f.service.run(f.task, recipe)).rejects.toThrow('Definite save rejection');
  await expect(new InternalCreationTaskService(f.options).run(f.task, recipe)).rejects.toThrow(
    '不在同一任务重复提交',
  );
  const result = await new InternalCreationTaskService(f.options).run(
    { ...f.task, parentTaskId: randomUUID() },
    recipe,
  );
  expect(result).toMatchObject({
    quality: { accepted: true, scope: 'facts_and_continuity' },
    status: 'saved',
  });
  expect(f.generate).toHaveBeenCalledTimes(4);
  expect(f.save).toHaveBeenCalledTimes(2);
  const audit = JSON.parse(
    await readFile(join(f.root, f.task.projectId, `${result.runId}.json`), 'utf8'),
  );
  expect(audit.phaseRunIds).toHaveLength(2);
});

test('an unaccepted review never saves and retains both candidate and critic evidence', async () => {
  const f = await fixture();
  const issue = {
    path: ['text'],
    kind: 'unsupported_fact',
    candidateQuote: 'grounded',
    reason: 'Unsupported detail',
  };
  f.generate
    .mockResolvedValueOnce({ text: 'A grounded scene.' })
    .mockResolvedValueOnce({ issues: [issue], uncertainties: [] } as never)
    .mockResolvedValueOnce({
      replacements: [{ field: 'text_1', text: 'A grounded scene.' }],
    } as never)
    .mockResolvedValueOnce({ issues: [issue], uncertainties: [] } as never)
    .mockResolvedValueOnce({
      replacements: [{ field: 'text_1', text: 'A grounded scene.' }],
    } as never)
    .mockResolvedValueOnce({ issues: [issue], uncertainties: [] } as never);
  await expect(
    f.service.run(f.task, { ...f.recipe, review: { policy: 'v1', systemPrompt: 'Review' } }),
  ).rejects.toThrow('已完成两次内部返修');
  expect(f.save).not.toHaveBeenCalled();
  expect(f.generate).toHaveBeenCalledTimes(6);
  const files = await readdir(join(f.root, f.task.projectId));
  expect(files.some((p) => p.endsWith('.candidate-0.json'))).toBe(true);
  expect(files.some((p) => p.endsWith('.review-2.json'))).toBe(true);
});

test('formal changes during review stop before a repair model is called', async () => {
  const f = await fixture();
  f.generate
    .mockResolvedValueOnce({ text: 'A grounded scene.' })
    .mockImplementationOnce(async () => {
      f.setSource('changed');
      return {
        issues: [
          {
            path: ['text'],
            kind: 'continuity',
            candidateQuote: 'grounded',
            reason: 'Needs repair',
          },
        ],
        uncertainties: [],
      } as never;
    });
  await expect(
    f.service.run(f.task, { ...f.recipe, review: { policy: 'v1', systemPrompt: 'Review' } }),
  ).rejects.toThrow('未调用下一阶段模型');
  expect(f.save).not.toHaveBeenCalled();
  expect(f.generate).toHaveBeenCalledTimes(2);
});

test.each(['AGENT_OUTPUT_REJECTED', 'AGENT_MODEL_STEP_BUDGET_EXCEEDED', 'AGENT_OUTPUT_LIMIT'])(
  'retries a %s structured phase inside the same task without spending a content repair',
  async (code) => {
    const f = await fixture();
    f.generate
      .mockResolvedValueOnce({ text: 'A grounded scene.' })
      .mockRejectedValueOnce(new ProjectAgentToolError(code, 'invalid review format'))
      .mockResolvedValueOnce({ issues: [], uncertainties: [] } as never);
    const result = await f.service.run(f.task, {
      ...f.recipe,
      review: { policy: 'v1', systemPrompt: 'Review' },
    });
    expect(result).toMatchObject({
      status: 'saved',
      quality: { accepted: true, repairAttempts: 0 },
    });
    expect(f.generate).toHaveBeenCalledTimes(3);
    const retry = f.generate.mock.calls[2] as unknown as [
      { runId: string; systemPrompt: string; outputTool: { name: string } },
    ];
    expect(retry[0].runId).not.toBe(
      (f.generate.mock.calls[1] as unknown as [{ runId: string }])[0].runId,
    );
    expect(retry[0].systemPrompt).toContain('上一次提交只因结构格式没有通过');
    expect(retry[0].outputTool.name).toBe('submit_creation_review');
  },
);

test('stops a structured correction when its independent retry times out', async () => {
  const f = await fixture();
  f.generate
    .mockRejectedValueOnce(new ProjectAgentToolError('AGENT_OUTPUT_REJECTED', 'invalid output'))
    .mockRejectedValueOnce(new ProjectAgentToolError('TIMEOUT', 'provider timed out'));

  await expect(f.service.run(f.task, f.recipe)).rejects.toMatchObject({
    code: 'INTERNAL_FORMAT_RETRY_EXHAUSTED',
  });
  expect(f.generate).toHaveBeenCalledTimes(2);
  expect(f.save).not.toHaveBeenCalled();
});

test('the aggregate generation and review deadline cannot be reset for the next model', async () => {
  const f = await fixture();
  const now = vi.spyOn(Date, 'now').mockReturnValue(1000);
  try {
    f.generate.mockImplementationOnce(async () => {
      now.mockReturnValue(1200);
      return { text: 'A grounded scene.' };
    });
    const service = new InternalCreationTaskService({ ...f.options, reviewedTaskTimeoutMs: 100 });
    await expect(
      service.run(f.task, { ...f.recipe, review: { policy: 'v1', systemPrompt: 'Review' } }),
    ).rejects.toThrow('总时限');
    expect(f.generate).toHaveBeenCalledTimes(1);
    expect(f.save).not.toHaveBeenCalled();
  } finally {
    now.mockRestore();
  }
});

test.each([
  'AGENT_OUTPUT_REJECTED',
  'AGENT_MODEL_STEP_BUDGET_EXCEEDED',
  'AGENT_OUTPUT_LIMIT',
  'AGENT_RUNTIME_FAILED',
  'TIMEOUT',
  'QUALITY_EVIDENCE_INVALID',
])('retains a candidate after %s and blocks same-task regeneration after restart', async (code) => {
  const f = await fixture();
  const correctableFormatFailure = [
    'AGENT_OUTPUT_REJECTED',
    'AGENT_MODEL_STEP_BUDGET_EXCEEDED',
    'AGENT_OUTPUT_LIMIT',
  ].includes(code);
  f.generate
    .mockResolvedValueOnce({ text: 'A grounded scene.' })
    .mockRejectedValueOnce(new ProjectAgentToolError(code, 'review schema exhausted'));
  if (correctableFormatFailure)
    f.generate.mockRejectedValueOnce(new ProjectAgentToolError(code, 'review schema exhausted'));
  const recipe = {
    ...f.recipe,
    review: { policy: 'bounded-review', systemPrompt: 'Review the candidate' },
  };
  await expect(f.service.run(f.task, recipe)).rejects.toMatchObject({
    code: correctableFormatFailure ? 'INTERNAL_FORMAT_RETRY_EXHAUSTED' : code,
  });
  const records = await Promise.all(
    (await readdir(join(f.root, f.task.projectId))).map(async (name) =>
      JSON.parse(await readFile(join(f.root, f.task.projectId, name), 'utf8')),
    ),
  );
  expect(records).toContainEqual(
    expect.objectContaining({
      state: 'failed',
      failureCode: correctableFormatFailure ? 'INTERNAL_FORMAT_RETRY_EXHAUSTED' : code,
      output: { text: 'A grounded scene.' },
      parentTaskId: f.task.parentTaskId,
    }),
  );
  await expect(
    new InternalCreationTaskService(f.options).run({ ...f.task, regenerate: true }, recipe),
  ).rejects.toMatchObject({
    code: correctableFormatFailure ? 'INTERNAL_FORMAT_RETRY_EXHAUSTED' : code,
  });
  expect(f.generate).toHaveBeenCalledTimes(correctableFormatFailure ? 3 : 2);
  expect(f.save).not.toHaveBeenCalled();
});

test.each([
  'AGENT_OUTPUT_REJECTED',
  'AGENT_MODEL_STEP_BUDGET_EXCEEDED',
  'AGENT_OUTPUT_LIMIT',
  'AGENT_RUNTIME_FAILED',
  'TIMEOUT',
  'QUALITY_EVIDENCE_INVALID',
])(
  'a new matching user task resumes review after %s without recreating the candidate',
  async (code) => {
    const f = await fixture();
    const correctableFormatFailure = [
      'AGENT_OUTPUT_REJECTED',
      'AGENT_MODEL_STEP_BUDGET_EXCEEDED',
      'AGENT_OUTPUT_LIMIT',
    ].includes(code);
    f.generate
      .mockResolvedValueOnce({ text: 'A grounded scene.' })
      .mockRejectedValueOnce(new ProjectAgentToolError(code, 'review exhausted'));
    if (correctableFormatFailure)
      f.generate.mockRejectedValueOnce(new ProjectAgentToolError(code, 'review exhausted'));
    f.generate.mockResolvedValueOnce({ issues: [], uncertainties: [] } as never);
    const recipe = { ...f.recipe, review: { policy: 'review-v1', systemPrompt: 'Review' } };
    await expect(f.service.run(f.task, recipe)).rejects.toMatchObject({
      code: correctableFormatFailure ? 'INTERNAL_FORMAT_RETRY_EXHAUSTED' : code,
    });
    const result = await new InternalCreationTaskService(f.options).run(
      { ...f.task, parentTaskId: randomUUID() },
      recipe,
    );
    expect(result).toMatchObject({
      status: 'saved',
      resumedReview: true,
      quality: { accepted: true, repairAttempts: 0 },
    });
    expect(f.generate).toHaveBeenCalledTimes(correctableFormatFailure ? 4 : 3);
    expect(
      (f.generate.mock.calls as unknown as [{ outputTool: { name: string } }][]).map(
        (c) => c[0].outputTool.name,
      ),
    ).toEqual(
      correctableFormatFailure
        ? [
            'submit_creation',
            'submit_creation_review',
            'submit_creation_review',
            'submit_creation_review',
          ]
        : ['submit_creation', 'submit_creation_review', 'submit_creation_review'],
    );
    expect(f.save).toHaveBeenCalledExactlyOnceWith(
      { text: 'A grounded scene.' },
      expect.any(String),
    );
  },
);

test('resuming a failed second review keeps the repaired candidate and uses the remaining repair', async () => {
  const f = await fixture();
  const issue = {
    path: ['text'],
    kind: 'unsupported_fact',
    candidateQuote: 'grounded',
    reason: 'This word needs correction',
  };
  f.generate
    .mockResolvedValueOnce({ text: 'A grounded scene.' })
    .mockResolvedValueOnce({ issues: [issue], uncertainties: [] } as never)
    .mockResolvedValueOnce({
      replacements: [{ field: 'text_1', text: 'A corrected scene.' }],
    } as never)
    .mockRejectedValueOnce(
      new ProjectAgentToolError('AGENT_OUTPUT_REJECTED', 'second review exhausted'),
    )
    .mockRejectedValueOnce(
      new ProjectAgentToolError('AGENT_OUTPUT_REJECTED', 'second review exhausted'),
    );
  const recipe = { ...f.recipe, review: { policy: 'review-v1', systemPrompt: 'Review' } };
  await expect(f.service.run(f.task, recipe)).rejects.toMatchObject({
    code: 'INTERNAL_FORMAT_RETRY_EXHAUSTED',
  });
  f.generate
    .mockResolvedValueOnce({
      issues: [{ ...issue, candidateQuote: 'corrected' }],
      uncertainties: [],
    } as never)
    .mockResolvedValueOnce({
      replacements: [{ field: 'text_1', text: 'A final scene.' }],
    } as never)
    .mockResolvedValueOnce({ issues: [], uncertainties: [] } as never);
  await expect(
    new InternalCreationTaskService(f.options).run(
      { ...f.task, parentTaskId: randomUUID() },
      recipe,
    ),
  ).resolves.toMatchObject({ resumedReview: true, quality: { repairAttempts: 2 } });
  expect(f.generate).toHaveBeenCalledTimes(8);
  const calls = f.generate.mock.calls as unknown as [
    { outputTool: { name: string }; userPrompt: string },
  ][];
  expect(calls.at(-1)![0].outputTool.name).toBe('submit_creation_review');
  expect(JSON.parse(calls.at(-1)![0].userPrompt).candidate).toEqual({
    text: '[c1]A final scene.',
  });
  expect(f.save).toHaveBeenCalledTimes(1);
});

test.each(['source', 'request', 'policy'])(
  'does not resume rejected review after %s changes',
  async (changed) => {
    const f = await fixture();
    f.generate
      .mockResolvedValueOnce({ text: 'A grounded scene.' })
      .mockRejectedValueOnce(new ProjectAgentToolError('AGENT_OUTPUT_REJECTED', 'review exhausted'))
      .mockRejectedValueOnce(
        new ProjectAgentToolError('AGENT_OUTPUT_REJECTED', 'review exhausted'),
      );
    const recipe = { ...f.recipe, review: { policy: 'review-v1', systemPrompt: 'Review' } };
    await expect(f.service.run(f.task, recipe)).rejects.toMatchObject({
      code: 'INTERNAL_FORMAT_RETRY_EXHAUSTED',
    });
    if (changed === 'source') f.setSource('v3');
    f.generate
      .mockResolvedValueOnce({ text: 'A new candidate.' })
      .mockResolvedValueOnce({ issues: [], uncertainties: [] } as never);
    const result = await new InternalCreationTaskService(f.options).run(
      {
        ...f.task,
        parentTaskId: randomUUID(),
        ...(changed === 'request' ? { originalRequest: 'A different requirement' } : {}),
      },
      {
        ...recipe,
        ...(changed === 'source' ? { sourceKey: 'v3' } : {}),
        ...(changed === 'policy'
          ? { review: { policy: 'review-v2', systemPrompt: 'New review' } }
          : {}),
      },
    );
    expect(result).not.toHaveProperty('resumedReview');
    expect(
      (f.generate.mock.calls[3] as unknown as [{ outputTool: { name: string } }])[0].outputTool
        .name,
    ).toBe('submit_creation');
    expect(f.save).toHaveBeenCalledExactlyOnceWith(
      { text: 'A new candidate.' },
      expect.any(String),
    );
  },
);

test.each([true, false])(
  'a new user task can continue a rejected candidate once, accepted=%s',
  async (accepted) => {
    const f = await fixture();
    const issue = {
      path: ['text'],
      kind: 'contradiction',
      candidateQuote: 'grounded',
      reason: 'Action needs correction',
    };
    const review = { issues: [issue], uncertainties: [] };
    const patch = { replacements: [{ field: 'text_1', text: 'A grounded scene.' }] };
    f.generate
      .mockResolvedValueOnce({ text: 'A grounded scene.' })
      .mockResolvedValueOnce(review as never)
      .mockResolvedValueOnce(patch as never)
      .mockResolvedValueOnce(review as never)
      .mockResolvedValueOnce(patch as never)
      .mockResolvedValueOnce(review as never);
    const recipe = { ...f.recipe, review: { policy: 'review-v1', systemPrompt: 'Review' } };
    await expect(f.service.run(f.task, recipe)).rejects.toMatchObject({
      code: 'QUALITY_NOT_ACCEPTED',
    });
    await expect(
      new InternalCreationTaskService(f.options).run(f.task, recipe),
    ).rejects.toMatchObject({ code: 'QUALITY_NOT_ACCEPTED' });
    expect(f.generate).toHaveBeenCalledTimes(6);
    f.generate
      .mockResolvedValueOnce(review as never)
      .mockResolvedValueOnce(patch as never)
      .mockResolvedValueOnce((accepted ? { issues: [], uncertainties: [] } : review) as never);
    const continuationTask = {
      ...f.task,
      parentTaskId: randomUUID(),
      instruction: '继续',
      originalRequest: f.task.instruction,
      continuesPrevious: true,
    };
    const result = new InternalCreationTaskService(f.options).run(continuationTask, recipe);
    if (accepted) {
      await expect(result).resolves.toMatchObject({
        resumedReview: true,
        reviewContinuationCount: 1,
      });
      expect(f.save).toHaveBeenCalledTimes(1);
    } else {
      await expect(result).rejects.toMatchObject({ code: 'QUALITY_NOT_ACCEPTED' });
      await expect(
        new InternalCreationTaskService(f.options).run(
          { ...f.task, parentTaskId: randomUUID() },
          recipe,
        ),
      ).rejects.toMatchObject({ code: 'QUALITY_NOT_ACCEPTED' });
      expect(f.save).not.toHaveBeenCalled();
    }
    expect(f.generate).toHaveBeenCalledTimes(9);
    const calls = f.generate.mock.calls as unknown as [
      { outputTool: { name: string }; userPrompt: string },
    ][];
    expect(JSON.parse(calls[6]![0].userPrompt).previousIssues).toEqual([issue]);
    expect(calls.filter(([request]) => request.outputTool.name === 'submit_creation')).toHaveLength(
      1,
    );
    const files = await readdir(join(f.root, f.task.projectId));
    expect(files.filter((name) => name.endsWith('.candidate-0.json'))).toHaveLength(1);
    expect(files.some((name) => name.includes('.continuation-1.review-2.json'))).toBe(true);
    const originalCandidate = files.find(
      (name) => name.endsWith('.candidate-0.json') && !name.includes('.continuation-'),
    )!;
    const originalAudit = JSON.parse(
      await readFile(
        join(f.root, f.task.projectId, originalCandidate.replace('.candidate-0.json', '.json')),
        'utf8',
      ),
    );
    expect(originalAudit).toMatchObject({ state: 'failed', parentTaskId: f.task.parentTaskId });
  },
);

test('a long creation recipe can exceed the short-task deadline and still save once', async () => {
  const f = await fixture();
  f.generate.mockImplementation(async () => {
    await new Promise((resolve) => setTimeout(resolve, 100));
    return { text: 'A grounded scene.' };
  });
  const saved = await f.service.run(f.task, { ...f.recipe, generationTimeoutMs: 1000 });
  expect(saved).toMatchObject({ status: 'saved' });
  expect(f.save).toHaveBeenCalledTimes(1);
});

test.each([
  { phase: 'submit_creation_review', legacy: false },
  { phase: 'submit_creation_repairs', legacy: false },
  { phase: 'submit_creation_repairs', legacy: true },
  { phase: 'submit_creation_repair_scope', legacy: false },
  { phase: 'submit_creation_repair_scope', legacy: true },
])(
  'new user task resumes cancelled $phase (legacy=$legacy) without reusing old opinions',
  async ({ phase, legacy }) => {
    const f = await fixture();
    const abort = new AbortController();
    let entered!: () => void;
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    let resuming = false;
    const calls: { name: string; prompt: string }[] = [];
    const service = new InternalCreationTaskService({
      ...f.options,
      generate: async (request) => {
        calls.push({ name: request.outputTool.name, prompt: request.userPrompt });
        if (request.outputTool.name === 'submit_creation') return { text: 'A grounded scene.' };
        if (resuming) return { issues: [], uncertainties: [] };
        if (request.outputTool.name === phase) {
          entered();
          return new Promise(() => undefined);
        }
        return {
          issues: [
            {
              path: ['text'],
              kind: 'continuity',
              candidateQuote: 'A grounded scene.',
              reason: 'Review opinion',
            },
          ],
          uncertainties: [],
        };
      },
    });
    const recipe = {
      ...f.recipe,
      review: {
        policy: 'review-v1',
        systemPrompt: 'Review',
        crossFieldScope: phase === 'submit_creation_repair_scope',
      },
    };
    const running = service.run({ ...f.task, signal: abort.signal }, recipe);
    const cancelled = expect(running).rejects.toThrow();
    await started;
    abort.abort();
    await cancelled;
    if (legacy) {
      const directory = join(f.root, f.task.projectId);
      const file = (await readdir(directory)).find((name) => /^[a-f0-9]{64}\.json$/.test(name))!;
      const checkpoint = JSON.parse(await readFile(join(directory, file), 'utf8'));
      checkpoint.state = 'failed';
      delete checkpoint.failureCode;
      await writeFile(join(directory, file), JSON.stringify(checkpoint));
    }
    await expect(service.run(f.task, recipe)).rejects.toMatchObject({
      code: 'INTERNAL_CREATION_STOPPED',
    });
    resuming = true;
    expect(await service.run({ ...f.task, parentTaskId: randomUUID() }, recipe)).toMatchObject({
      resumedReview: true,
    });
    expect(calls.filter((call) => call.name === 'submit_creation')).toHaveLength(1);
    expect(JSON.parse(calls.at(-1)!.prompt).previousIssues).toBeUndefined();
    expect(f.save).toHaveBeenCalledWith({ text: 'A grounded scene.' }, expect.any(String));
  },
);

test('changed creative decisions invalidate a saved candidate even with the same final request', async () => {
  const f = await fixture();
  const context = {
    conversation: [
      { role: 'user' as const, runId: randomUUID(), text: '父女不和解', truncated: false },
    ],
    research: [],
    omittedConversationItems: 0,
    omittedResearchItems: 0,
  };
  await f.service.run({ ...f.task, creativeContext: context }, f.recipe);
  await f.service.run(
    {
      ...f.task,
      creativeContext: {
        ...context,
        conversation: [{ ...context.conversation[0]!, text: '父亲接受她离开，但没有得到原谅' }],
      },
    },
    { ...f.recipe, sourceKey: 'v2' },
  );
  expect(f.generate).toHaveBeenCalledTimes(2);
});

test('reserves space for canonical material and reports omitted optional history', async () => {
  const f = await fixture();
  let received: Record<string, unknown> | undefined;
  const service = new InternalCreationTaskService({
    ...f.options,
    generate: async (request) => {
      expect(request.userPrompt.length).toBeLessThanOrEqual(120000);
      received = JSON.parse(request.userPrompt);
      return { text: 'A grounded scene.' };
    },
  });
  const context = {
    conversation: [
      { role: 'user' as const, runId: randomUUID(), text: '旧'.repeat(6000), truncated: false },
    ],
    research: [],
    omittedConversationItems: 0,
    omittedResearchItems: 0,
  };
  const canonical = { facts: '原'.repeat(116000) };
  await service.run({ ...f.task, creativeContext: context }, { ...f.recipe, context: canonical });
  expect(received?.context).toEqual(canonical);
  expect(received?.creativeContext).toMatchObject({
    conversation: [],
    omittedConversationItems: 1,
  });
  expect(context.conversation).toHaveLength(1);
});
