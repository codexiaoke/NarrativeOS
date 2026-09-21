import { expect, test, vi } from 'vitest';

const pluginUrl = new URL('../../../resources/dsh/plugins/task-control.mjs', import.meta.url);
const { createCompletionTracker, createFailureTracker } = await import(pluginUrl.href);
const config = {
  objective: '写完单部剧本，保留结局',
  completionTools: ['save_script'],
  qualityTool: 'check',
  maxRecoveries: 3,
};

test.each([2, 3])(
  'the internal %s-step budget rejects another step before invoking the model',
  async (limit) => {
    const previous = process.env.NARRATIVEOS_TASK_CONTROL_JSON;
    process.env.NARRATIVEOS_TASK_CONTROL_JSON = JSON.stringify({ ...config, maxModelSteps: limit });
    try {
      const hooks = new Map();
      const { apply } = await import(pluginUrl.href);
      apply({ on: (name: string, handler: unknown) => hooks.set(name, handler) });
      const agent = { cancel: vi.fn() };
      const next = vi.fn(async () => ({ kind: 'enter' }));
      const step = hooks.get('agent/pre-step');
      for (let i = 0; i < limit; i++) await step({ agent }, next);
      expect(await step({ agent }, next)).toEqual({ kind: 'reject' });
      expect(next).toHaveBeenCalledTimes(limit);
      expect(agent.cancel).toHaveBeenCalledWith({
        kind: 'hook',
        reason: 'narrativeos-model-step-budget-exceeded',
      });
    } finally {
      if (previous === undefined) delete process.env.NARRATIVEOS_TASK_CONTROL_JSON;
      else process.env.NARRATIVEOS_TASK_CONTROL_JSON = previous;
    }
  },
);

test('identical failed arguments stop after two retries, while actual corrections and success reset the streak', () => {
  const failed = createFailureTracker();
  const result = {
    isError: true,
    content: [{ type: 'text', text: 'authorizationQuote must be empty' }],
  };
  const exec = {
    name: 'submit_task_intent',
    arguments: { mode: 'answer', authorizationQuote: '问题' },
  };
  expect(failed(exec, result)).toBe(false);
  expect(failed(exec, result)).toBe(false);
  expect(failed(exec, result)).toBe(true);
  expect(
    failed({ ...exec, arguments: { ...exec.arguments, authorizationQuote: '' } }, result),
  ).toBe(false);
  expect(failed(exec, { isError: false })).toBe(false);
  expect(failed(exec, result)).toBe(false);
});

test('stops after two unavailable ComfyUI connections even when their ids differ', () => {
  const failed = createFailureTracker();
  const unavailable = {
    isError: true,
    content: [
      {
        type: 'text',
        text: 'Error: {"code":"SERVICE_UNAVAILABLE","message":"CONNECTION_FAILED"}',
      },
    ],
  };
  expect(
    failed(
      { name: 'media_generation.validate_workflow', arguments: { connectionId: 'first' } },
      unavailable,
    ),
  ).toBe(false);
  expect(
    failed(
      { name: 'media_generation.validate_workflow', arguments: { connectionId: 'second' } },
      unavailable,
    ),
  ).toBe(true);
});

test('read-only tasks never receive a save reminder', () => {
  const tracker = createCompletionTracker({ ...config, completionTools: [] });
  expect(tracker.reminder()).toBeUndefined();
});

test('keeps mixed writes and factual questions open until web research succeeds', () => {
  const tracker = createCompletionTracker({
    ...config,
    completionTools: ['project.update_settings'],
    qualityTool: undefined,
    researchRequired: true,
  });
  tracker.observe('project.update_settings', { isError: false });
  expect(tracker.reminder().content[0].text).toContain('外部事实尚未');
  tracker.observe('web_search', { isError: true });
  expect(tracker.reminder().content[0].text).toContain('外部事实尚未');
  tracker.observe('web_search', { isError: false });
  expect(tracker.reminder()).toBeUndefined();
});

test('requires requested research even when the task has no write deliverable', () => {
  const tracker = createCompletionTracker({
    ...config,
    completionTools: [],
    qualityTool: undefined,
    researchRequired: true,
  });
  expect(tracker.reminder().content[0].text).toContain('外部事实尚未');
  tracker.observe('web_fetch', { isError: false });
  expect(tracker.reminder()).toBeUndefined();
});

test('an explicit host scope blocker stops futile recovery without turning it into acceptance', () => {
  const tracker = createCompletionTracker(config);
  const evidence = { episodeAccepted: false, sourceReviewRequired: true, blockedByScope: true };
  tracker.observe('check', { isError: false, value: { structuredContent: evidence } });
  expect(tracker.reminder()).toBeDefined();
  tracker.observe('save_script', { isError: false });
  tracker.observe('check', { isError: false, value: { structuredContent: evidence } });
  expect(tracker.reminder()).toBeUndefined();
  expect(evidence.episodeAccepted).toBe(false);
  tracker.observe('save_script', { isError: false });
  expect(tracker.reminder()).toBeDefined();
});

test('recovery is bounded and preserves plugin provenance and the original objective', () => {
  const tracker = createCompletionTracker(config);
  const first = tracker.reminder();
  expect(first.source).toMatchObject({ kind: 'plugin', plugin: 'narrativeos-task-control' });
  expect(first.content[0].text).toContain(config.objective);
  expect(first.content[0].text).toContain('不是新的用户要求');
  expect(tracker.reminder()).toBeDefined();
  expect(tracker.reminder()).toBeDefined();
  expect(tracker.reminder()).toBeUndefined();
});

test('directs stale production history to the exact current completion tool', () => {
  const preferredCompletionTool =
    'mcp__narrativeos__storyboard_autonomously_remake_sc_76434df9eb8b';
  const tracker = createCompletionTracker({
    ...config,
    completionTools: [preferredCompletionTool],
    preferredCompletionTool,
    productionStartingStage: 'directing',
  });
  tracker.observe('mcp__narrativeos__storyboard_get_status_old', {
    isError: true,
    content: [
      {
        type: 'text',
        text: 'Error: unknown tool "mcp__narrativeos__storyboard_get_status_old"',
      },
    ],
  });
  const reminder = tracker.reminder().content[0].text;
  expect(reminder).toContain(preferredCompletionTool);
  expect(reminder).toContain('不存在的历史工具名');
  expect(reminder).toContain('不要再查询 tool.describe');
  expect(reminder).toContain('restartFrom 使用 directing');
  expect(reminder).toContain('历史任务的停止状态不能替代本轮调用');
});

test('never accepts stale history in place of the required current character image call', () => {
  const requiredCurrentTool = 'mcp__narrativeos__media_generation_generate_character_image_fixture';
  const tracker = createCompletionTracker({
    ...config,
    completionTools: [requiredCurrentTool],
    preferredCompletionTool: requiredCurrentTool,
    requiredCurrentTool,
    maxRecoveries: 2,
  });

  tracker.observe('mcp__narrativeos__media_generation_get_workspace_fixture', {
    isError: false,
  });
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const reminder = tracker.reminder();
    expect(reminder).toBeDefined();
    expect(reminder.content[0].text).toContain(requiredCurrentTool);
    expect(reminder.content[0].text).toContain('历史失败、旧回执');
  }

  tracker.observe(requiredCurrentTool, { isError: false });
  expect(tracker.reminder()).toBeUndefined();
});

test('a current failed character image call permits a bounded plain-language failure report', () => {
  const requiredCurrentTool = 'mcp__narrativeos__media_generation_generate_character_image_fixture';
  const tracker = createCompletionTracker({
    ...config,
    completionTools: [requiredCurrentTool],
    preferredCompletionTool: requiredCurrentTool,
    requiredCurrentTool,
    maxRecoveries: 2,
  });

  tracker.observe(requiredCurrentTool, {
    isError: true,
    content: [{ type: 'text', text: '本轮工作流尚未准备好' }],
  });
  expect(tracker.reminder()).toBeDefined();
  expect(tracker.reminder()).toBeDefined();
  expect(tracker.reminder()).toBeUndefined();
});

test('an unrelated save or a rejected commit cannot satisfy the requested deliverable', () => {
  const tracker = createCompletionTracker(config);
  tracker.observe('save_visual', { isError: false });
  tracker.observe('save_script', { isError: true });
  expect(tracker.reminder().content[0].text).toContain('保存失败');
});

test('every script revision invalidates the previous quality acceptance', () => {
  const tracker = createCompletionTracker(config);
  const passed = {
    isError: false,
    value: {
      structuredContent: {
        episodeAccepted: true,
        acceptanceScope: 'literary_draft',
        editorial: { durationSupport: 'supported' },
      },
    },
  };
  tracker.observe('check', passed);
  expect(tracker.reminder()).toBeDefined();
  tracker.observe('save_script', { isError: false });
  expect(tracker.reminder()).toBeDefined();
  tracker.observe('check', passed);
  expect(tracker.reminder()).toBeUndefined();
  tracker.observe('save_script', { isError: false });
  expect(tracker.reminder()).toBeDefined();
});

test('ordinary structured tasks finish only after their exact output tool succeeds', () => {
  const tracker = createCompletionTracker({
    ...config,
    completionTools: ['submit_output'],
    qualityTool: undefined,
  });
  tracker.observe('submit_output', { isError: false });
  expect(tracker.reminder()).toBeUndefined();
});

test('stops automatic retrying when only timing evidence is pending, without accepting that script', () => {
  const tracker = createCompletionTracker(config);
  tracker.observe('save_script', { isError: false });
  const deferred = {
    episodeAccepted: false,
    acceptanceScope: 'literary_draft',
    timingReviewPending: true,
    repairRequired: false,
    editorial: { durationSupport: 'uncertain' },
  };
  tracker.observe('check', { isError: false, value: { structuredContent: deferred } });
  expect(tracker.reminder()).toBeUndefined();
  tracker.observe('save_script', { isError: false });
  expect(tracker.reminder()).toBeDefined();
  tracker.observe('check', {
    isError: false,
    value: { structuredContent: { ...deferred, repairRequired: true } },
  });
  expect(tracker.reminder()).toBeDefined();
});

test('a plain in-range or legacy acceptance cannot satisfy the screenplay gate', () => {
  const tracker = createCompletionTracker(config);
  tracker.observe('save_script', { isError: false });
  tracker.observe('check', {
    isError: false,
    value: { structuredContent: { episodeAccepted: true, durationStatus: 'in_range' } },
  });
  expect(tracker.reminder()).toBeDefined();
});

test('accepts quality evidence from an integrated screenplay creation tool without another check call', () => {
  const tracker = createCompletionTracker({
    completionTools: ['screenplay.develop'],
    qualityTool: 'screenplay.check_quality',
    integratedQualityTools: ['screenplay.develop'],
    objective: '写剧本',
    maxRecoveries: 3,
  });
  tracker.observe('screenplay.develop', {
    isError: false,
    value: {
      structuredContent: {
        episodeAccepted: true,
        acceptanceScope: 'literary_draft',
        editorial: { durationSupport: 'supported' },
      },
    },
  });
  expect(tracker.reminder()).toBeUndefined();
});

test('host-bounded screenplay repair stops reminders without accepting the draft', () => {
  const tracker = createCompletionTracker({
    ...config,
    completionTools: ['screenplay.develop'],
    integratedQualityTools: ['screenplay.develop'],
  });
  const receipt = { episodeAccepted: false, automaticRepairStopped: true, repairAttempts: 1 };
  tracker.observe('read', { isError: false, value: { structuredContent: receipt } });
  expect(tracker.reminder()).toBeDefined();
  tracker.observe('screenplay.develop', { isError: false, value: { structuredContent: receipt } });
  expect(tracker.reminder()).toBeUndefined();
  expect(receipt.episodeAccepted).toBe(false);
  tracker.observe('screenplay.develop', {
    isError: false,
    value: { structuredContent: { episodeAccepted: false } },
  });
  expect(tracker.reminder()).toBeDefined();
});
