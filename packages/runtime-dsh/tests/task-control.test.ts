import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { runtimeTaskIntentSchema, type RuntimeTaskIntent } from '@narrativeos/runtime-contracts';
import {
  createTaskRecord,
  fallbackTaskIntentForPlanningFailure,
  isTaskContinuation,
  resumeIncompleteTask,
  RuntimeTaskStore,
  resolveTaskIntent,
  TASK_PLANNING_PROMPT,
  taskPlanningParameters,
} from '../src/task-control';

const projectId = '11111111-1111-4111-8111-111111111111';
const edit: RuntimeTaskIntent = {
  objective: '增加陈姨并保留现有人物',
  mode: 'edit',
  deliverable: 'characters',
  writeDomains: ['characters'],
  authorizationQuote: '加一个叫陈姨的配角',
  continuesPrevious: false,
  constraints: ['保留现有人物'],
};
const request = { text: '给故事加一个叫陈姨的配角，保留现有人物。', projectId };
const record = () => createTaskRecord(request, edit, 'task-test', randomUUID());

test('keeps assistant-invented delegated details out of task constraints', () => {
  expect(TASK_PLANNING_PROMPT).toContain('constraint 只能写“继承正式故事姓名年龄”');
  expect(TASK_PLANNING_PROMPT).toContain('不能从 assistant 历史填入具体姓名年龄');
});

test('copies authorization in the host instead of asking the model to reconstruct quotations', () => {
  const { authorizationQuote: _quote, ...output } = edit;
  void _quote;
  const intent = resolveTaskIntent(request, { ...output, authorizationSource: 'current_message' });
  expect(intent.authorizationQuote).toBe(request.text);
  const input = { text: '继续', projectId, previous: record() };
  expect(
    resolveTaskIntent(input, {
      ...output,
      continuesPrevious: true,
      authorizationSource: 'previous_task',
    }).authorizationQuote,
  ).toBe(request.text);
  expect(() =>
    resolveTaskIntent(
      { ...input, projectId: randomUUID() },
      { ...output, continuesPrevious: true, authorizationSource: 'previous_task' },
    ),
  ).toThrow();
  expect(() =>
    resolveTaskIntent(request, {
      ...output,
      authorizationQuote: '拼接文字',
      authorizationSource: 'current_message',
    }),
  ).toThrow();
  expect(JSON.stringify(taskPlanningParameters(request))).not.toContain('authorizationQuote');
});

test('treats a fully restated current commission as a new task boundary', () => {
  const previous = record();
  const text = '云端已经恢复了。请重新生成：让陈穗在关店后的餐馆里拿着钥匙看向门口，做成五秒视频。';
  const intent = resolveTaskIntent(
    { text, projectId, previous },
    {
      objective: '生成陈穗五秒视频',
      mode: 'edit',
      deliverable: 'media_generation',
      writeDomains: ['media_generation'],
      authorizationSource: 'previous_task',
      continuesPrevious: true,
      constraints: ['五秒'],
      adoptMediaCandidates: false,
    },
  );
  expect(intent).toMatchObject({
    authorizationQuote: text,
    continuesPrevious: false,
    mode: 'edit',
  });
  expect(
    createTaskRecord({ text, projectId, previous }, intent, 'task-test', randomUUID()),
  ).toMatchObject({ authorizationSource: text, userMessage: text });
});

test('keeps an explicit reference to the previous task as a continuation', () => {
  const previous = record();
  const text = '按刚才的建议改好并保存。';
  const intent = resolveTaskIntent(
    { text, projectId, previous },
    {
      objective: '按上一轮建议完成修改',
      mode: 'edit',
      deliverable: 'characters',
      writeDomains: ['characters'],
      authorizationSource: 'previous_task',
      continuesPrevious: true,
      constraints: [],
    },
  );
  expect(intent).toMatchObject({
    authorizationQuote: previous.authorizationSource,
    continuesPrevious: true,
  });
});

test('preserves semantic story questions for the visible agent and rejects invalid question shapes', () => {
  const text = '把父女重逢的故事写出来，我还没想好最后和解还是分开。';
  const input = { text, projectId };
  const question = {
    id: 'ending',
    question: '你希望父女最后怎样？',
    options: [{ label: '克制和解 (Recommended)' }, { label: '彻底分开' }],
  };
  const intent = resolveTaskIntent(input, {
    objective: '创作父女重逢故事',
    mode: 'edit',
    deliverable: 'story',
    writeDomains: ['story'],
    authorizationSource: 'current_message',
    continuesPrevious: false,
    constraints: [],
    requiredQuestions: [question],
  });
  expect(
    createTaskRecord(input, intent, 'task-test', randomUUID()).intent.requiredQuestions,
  ).toEqual([question]);
  expect(
    runtimeTaskIntentSchema.safeParse({
      ...intent,
      requiredQuestions: [
        {
          ...question,
          options: [...question.options, { label: '开放结局' }, { label: '重归于好' }],
        },
      ],
    }).success,
  ).toBe(false);
});

test('drops a technical screenplay question after the user delegated remaining small actions', () => {
  const text =
    '现在把这个故事写成90秒的剧本吧。少说多做，妈妈不出镜，最后两个人一起离开。其余这场戏的小动作你安排。';
  const intent = resolveTaskIntent(
    { text, projectId },
    {
      objective: '完成90秒剧本',
      mode: 'edit',
      deliverable: 'screenplay',
      writeDomains: ['storyline', 'screenplay'],
      authorizationSource: 'current_message',
      continuesPrevious: false,
      constraints: ['妈妈不出镜', '最后两个人一起离开'],
      allowDynamicCreativeQuestions: true,
      requiredQuestions: [
        {
          id: 'after_off_screen_line',
          header: '画外对白后怎么收',
          question: '画外对白落下后姐妹该怎么反应？',
          detail: '工具语义返修产生冲突，需要用户拍板才能最终保存。',
          options: [{ label: '无反应' }, { label: '只写动作' }, { label: '允许剪影' }],
        },
      ],
    },
  );

  expect(intent.requiredQuestions).toBeUndefined();
  expect(intent.mode).toBe('edit');
  expect(intent.writeDomains).toEqual(['storyline', 'screenplay']);
});

test('keeps explicit permission for important creative questions discovered during writing', () => {
  const text = '故事线也设计一下，有什么重要问题可以和我讨论。';
  const intent = resolveTaskIntent(
    { text, projectId },
    {
      objective: '设计故事线并讨论重要剧情分歧',
      mode: 'edit',
      deliverable: 'storyline',
      writeDomains: ['storyline'],
      authorizationSource: 'current_message',
      continuesPrevious: false,
      constraints: [],
      allowDynamicCreativeQuestions: true,
    },
  );
  expect(intent.allowDynamicCreativeQuestions).toBe(true);
  expect(createTaskRecord({ text, projectId }, intent, 'task-test', randomUUID()).intent).toEqual(
    intent,
  );
  expect(
    runtimeTaskIntentSchema.safeParse({
      ...intent,
      mode: 'answer',
      deliverable: 'answer',
      writeDomains: [],
      authorizationQuote: '',
    }).success,
  ).toBe(false);
  expect(
    runtimeTaskIntentSchema.safeParse({
      ...intent,
      deliverable: 'production',
      writeDomains: ['production'],
    }).success,
  ).toBe(false);
});

test('repairs an explicit screenplay continuity edit misclassified as production', () => {
  const text =
    '我发现剧本里卷帘门的动作对不上，请把这个连续性问题修好并保存正式剧本。修完做一次完整连续性和文学质量检查，仍然是90秒。';
  const intent = resolveTaskIntent(
    { text, projectId },
    {
      objective: '修复卷帘门动作并保持90秒',
      mode: 'edit',
      deliverable: 'production',
      writeDomains: ['production'],
      authorizationSource: 'current_message',
      continuesPrevious: false,
      constraints: ['仍然是90秒'],
      productionStartingStage: 'shots',
      allowDynamicCreativeQuestions: true,
    },
  );

  expect(intent).toMatchObject({
    authorizationQuote: text,
    deliverable: 'screenplay',
    mode: 'edit',
    writeDomains: ['screenplay'],
  });
  expect(intent.productionStartingStage).toBeUndefined();
  expect(intent.allowDynamicCreativeQuestions).toBeUndefined();
});

test('drops creative-question controls when the planned task has no creative write domain', () => {
  const text = '把现有剧本做成文字分镜，不生成图片或视频。';
  const intent = resolveTaskIntent(
    { text, projectId },
    {
      objective: '制作文字分镜',
      mode: 'edit',
      deliverable: 'production',
      writeDomains: ['production'],
      authorizationSource: 'current_message',
      continuesPrevious: false,
      constraints: ['不生成图片或视频'],
      productionStartingStage: 'continue',
      allowDynamicCreativeQuestions: true,
      requiredQuestions: [
        {
          id: 'camera_style',
          question: '镜头风格怎么处理？',
        },
      ],
    },
  );

  expect(intent.deliverable).toBe('production');
  expect(intent.allowDynamicCreativeQuestions).toBeUndefined();
  expect(intent.requiredQuestions).toBeUndefined();
});

test('carries confirmed story choices only when the user continues the same task', () => {
  const previous = {
    ...record(),
    confirmedDecisions: [{ question: '父女最后怎样？', answer: '和解，但留下现实代价' }],
  };
  const continued = createTaskRecord(
    { text: '继续', projectId, previous },
    { ...edit, authorizationQuote: edit.authorizationQuote, continuesPrevious: true },
    'task-test',
    randomUUID(),
  );
  expect(continued.confirmedDecisions).toEqual(previous.confirmedDecisions);
  expect(record().confirmedDecisions).toBeUndefined();
});

test('an answer cannot acquire write access and every write requires user evidence', () => {
  expect(runtimeTaskIntentSchema.safeParse({ ...edit, mode: 'answer' }).success).toBe(false);
  expect(() =>
    createTaskRecord(
      { text: '世界观是否合理，怎么修改呢？', projectId },
      edit,
      'task-test',
      randomUUID(),
    ),
  ).toThrow('authorization');
  expect(record().authorizationSource).toBe(request.text);
});

test('continuations use the previous real request only in the same project', () => {
  const previous = record();
  const intent = { ...edit, continuesPrevious: true };
  expect(
    createTaskRecord({ text: '继续', projectId, previous }, intent, 'task-test', randomUUID())
      .authorizationSource,
  ).toBe(request.text);
  expect(() =>
    createTaskRecord(
      { text: '继续', projectId: randomUUID(), previous },
      intent,
      'task-test',
      randomUUID(),
    ),
  ).toThrow('authorization');
  expect(() =>
    createTaskRecord({ text: '继续', projectId, previous }, edit, 'task-test', randomUUID()),
  ).toThrow('authorization');
});

test('resumes an incomplete write deterministically for consumer continuation wording', () => {
  const previous = {
    ...record(),
    status: 'incomplete' as const,
    detail: '内部检查没有顺利完成。',
  };
  expect(isTaskContinuation('好滴，继续做吧')).toBe(true);
  expect(resumeIncompleteTask({ text: '继续', projectId, previous })).toEqual({
    ...previous.intent,
    authorizationQuote: previous.authorizationSource,
    continuesPrevious: true,
    objective: `${previous.intent.objective}；从上次未完成处继续。上次结果：${previous.detail}`,
  });
  expect(resumeIncompleteTask({ text: '继续', projectId: randomUUID(), previous })).toBeUndefined();
  expect(
    resumeIncompleteTask({
      text: '继续',
      projectId,
      previous: { ...previous, status: 'completed' },
    }),
  ).toBeUndefined();
});

test('upgrades legacy character image tasks to the complete visual and generation scope', () => {
  const text = '我们来生成人物资产，先把主角做了，可以直接生成主角的全部资产。';
  const previous = {
    ...createTaskRecord(
      { text, projectId },
      {
        objective: '生成主角全部人物资产',
        mode: 'edit' as const,
        deliverable: 'media_generation' as const,
        writeDomains: ['media_generation'] as const,
        authorizationQuote: text,
        continuesPrevious: false,
        constraints: [],
        adoptMediaCandidates: false,
      },
      'task-test',
      randomUUID(),
    ),
    status: 'incomplete' as const,
    detail: '人物视觉目标尚未建立。',
  };
  expect(isTaskContinuation('进行')).toBe(true);
  expect(resumeIncompleteTask({ text: '进行', projectId, previous })).toMatchObject({
    authorizationQuote: text,
    continuesPrevious: true,
    deliverable: 'media_generation',
    writeDomains: ['character_visual', 'media_generation'],
  });
});

test('treats a consumer request to draw a character sheet as generation even when the planner calls it a question', () => {
  const text = '给姐姐画一张人物三视图吧。';
  expect(
    resolveTaskIntent(
      { text, projectId },
      {
        objective: '询问能否为姐姐生成一张人物三视图',
        mode: 'answer',
        deliverable: 'answer',
        writeDomains: [],
        readDomains: ['characters', 'media_generation'],
        authorizationSource: 'current_message',
        continuesPrevious: false,
        constraints: [],
        adoptMediaCandidates: false,
      },
    ),
  ).toMatchObject({
    authorizationQuote: text,
    deliverable: 'media_generation',
    mode: 'edit',
    writeDomains: ['character_visual', 'media_generation'],
  });
});

test('does not turn a story and character save into image generation when the user explicitly defers images', () => {
  const text =
    '现在把我们已经聊定的90秒故事正式整理保存，再按这个选择建立两姐妹的人物档案；做到人物建档就停，先不要生成图片。';
  expect(
    resolveTaskIntent(
      { text, projectId },
      {
        objective: '保存正式故事和两姐妹人物档案',
        mode: 'edit',
        deliverable: 'characters',
        writeDomains: ['story', 'characters'],
        authorizationSource: 'current_message',
        continuesPrevious: false,
        constraints: ['做到人物建档就停', '先不要生成图片'],
        allowDynamicCreativeQuestions: true,
      },
    ),
  ).toMatchObject({
    authorizationQuote: text,
    deliverable: 'characters',
    mode: 'edit',
    writeDomains: ['story', 'characters'],
  });
});

test('keeps text-only directing requests in production despite character and negated media words', () => {
  const text =
    '为第 1 集 · 第 1 场「外景 老屋门口 黄昏」完成导演意图、场面调度、镜头序列与首尾帧文字设计；复用正式剧本和人物场景版本，不生成图片或视频。';
  const intent = resolveTaskIntent(
    { text, projectId },
    {
      objective: '错误地识别成人物图片生成',
      mode: 'edit',
      deliverable: 'media_generation',
      writeDomains: ['character_visual', 'media_generation'],
      authorizationSource: 'current_message',
      continuesPrevious: false,
      constraints: [],
      adoptMediaCandidates: false,
    },
  );
  expect(intent).toMatchObject({
    authorizationQuote: text,
    deliverable: 'production',
    mode: 'edit',
    writeDomains: ['production'],
  });
});

test('keeps an explicit story-only request in story when later domains are deferred', () => {
  const text =
    '好，就按这个方向把故事完整做出来。还没定的地方你帮我选稳一点，先只做故事，人物和剧本后面再说。';
  const intent = resolveTaskIntent(
    { text, projectId },
    {
      objective: '按上一轮确定的方向把故事完整写出来',
      mode: 'edit',
      deliverable: 'media_generation',
      writeDomains: ['character_visual', 'media_generation'],
      readDomains: ['story'],
      authorizationSource: 'current_message',
      continuesPrevious: false,
      constraints: ['本轮只做故事，人物和剧本后面再说'],
      adoptMediaCandidates: false,
    },
  );
  expect(intent).toMatchObject({
    authorizationQuote: text,
    deliverable: 'story',
    mode: 'edit',
    writeDomains: ['story'],
  });
});

test('repairs an incomplete story-only task when the user continues', () => {
  const text = '按这个方向把故事完整做出来，先只做故事，人物和剧本后面再说。';
  const previous = {
    ...createTaskRecord(
      { text, projectId },
      {
        objective: '把故事完整写出来',
        mode: 'edit' as const,
        deliverable: 'media_generation' as const,
        writeDomains: ['character_visual', 'media_generation'] as const,
        authorizationQuote: text,
        continuesPrevious: false,
        constraints: ['先只做故事'],
        adoptMediaCandidates: false,
      },
      'task-test',
      randomUUID(),
    ),
    status: 'incomplete' as const,
    detail: '没有加载故事写入工具。',
  };
  expect(resumeIncompleteTask({ text: '继续', projectId, previous })).toMatchObject({
    authorizationQuote: text,
    continuesPrevious: true,
    deliverable: 'story',
    writeDomains: ['story'],
  });
});

test('repairs an existing-candidate presentation misclassified as a media write', () => {
  const text = '把刚才生成的陈晓三视图新候选直接放在这句话下面给我看，不要重新生成，也不要采用。';
  const intent = resolveTaskIntent(
    { text, projectId },
    {
      objective: '展示陈晓三视图候选',
      mode: 'edit',
      deliverable: 'media_generation',
      writeDomains: ['character_visual', 'media_generation'],
      authorizationSource: 'current_message',
      continuesPrevious: false,
      constraints: ['不重新生成', '不采用'],
      adoptMediaCandidates: false,
    },
  );
  expect(intent).toMatchObject({
    authorizationQuote: '',
    continuesPrevious: false,
    deliverable: 'answer',
    mode: 'answer',
    writeDomains: [],
  });
});

test('keeps an explicit candidate adoption as a media write', () => {
  const text = '把刚才生成的候选展示出来，并采用为正式人物参考图。';
  const intent = resolveTaskIntent(
    { text, projectId },
    {
      objective: '展示并采用候选',
      mode: 'edit',
      deliverable: 'media_generation',
      writeDomains: ['media_generation'],
      authorizationSource: 'current_message',
      continuesPrevious: false,
      constraints: [],
      adoptMediaCandidates: true,
    },
  );
  expect(intent).toMatchObject({
    authorizationQuote: text,
    deliverable: 'media_generation',
    mode: 'edit',
    writeDomains: ['media_generation'],
  });
});

test('repairs a legacy misclassified directing task when the user continues', () => {
  const text =
    '为第 1 集 · 第 1 场完成导演意图、镜头序列与首尾帧文字设计；复用人物场景版本，不生成图片或视频。';
  const previous = {
    ...createTaskRecord(
      { text, projectId },
      {
        objective: '完成本场文字导演设计',
        mode: 'edit' as const,
        deliverable: 'media_generation' as const,
        writeDomains: ['character_visual', 'media_generation'] as const,
        authorizationQuote: text,
        continuesPrevious: false,
        constraints: [],
        adoptMediaCandidates: false,
      },
      'task-test',
      randomUUID(),
    ),
    status: 'incomplete' as const,
    detail: '没有加载导演工具。',
  };
  expect(resumeIncompleteTask({ text: '继续', projectId, previous })).toMatchObject({
    authorizationQuote: text,
    continuesPrevious: true,
    deliverable: 'production',
    writeDomains: ['production'],
  });
});

test('a new advice task does not inherit the previous write scope', () => {
  const task = createTaskRecord(
    { text: '先讨论一下要怎么改', projectId, previous: record() },
    {
      ...edit,
      objective: '讨论修改建议',
      mode: 'answer',
      deliverable: 'answer',
      writeDomains: [],
      authorizationQuote: '',
    },
    'task-test',
    randomUUID(),
  );
  expect(task.intent.writeDomains).toEqual([]);
  expect(task.authorizationSource).toBe('先讨论一下要怎么改');
});

test('references to earlier discussion do not require a previous task when the current request is sufficient', () => {
  expect(
    createTaskRecord(
      { text: '先给优化建议，不需要保存。', projectId },
      {
        objective: '给优化建议',
        mode: 'answer',
        deliverable: 'answer',
        writeDomains: [],
        authorizationQuote: '',
        continuesPrevious: true,
        constraints: [],
      },
      'task-test',
      randomUUID(),
    ).intent.mode,
  ).toBe('answer');
  expect(
    createTaskRecord(request, { ...edit, continuesPrevious: true }, 'task-test', randomUUID())
      .authorizationSource,
  ).toBe(request.text);
});

test('task state survives restart and an old completion cannot replace a newer request', async () => {
  const root = await mkdtemp(join(tmpdir(), 'nos-task-store-'));
  try {
    const sessions = join(root, 'sessions');
    const store = new RuntimeTaskStore(sessions);
    const old = record();
    const latest = record();
    await store.save(old);
    await store.save(latest);
    await store.save({ ...old, status: 'completed' });
    expect(await new RuntimeTaskStore(sessions).load('task-test')).toEqual(latest);
    await store.save({ ...latest, status: 'incomplete', detail: '网络中断，保留草稿' });
    expect(await new RuntimeTaskStore(sessions).load('task-test')).toMatchObject({
      status: 'incomplete',
      userMessage: request.text,
    });
    await expect(store.load('../escape')).rejects.toThrow();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('finds the latest actionable task across an intervening status answer', async () => {
  const root = await mkdtemp(join(tmpdir(), 'nos-task-actionable-'));
  try {
    const store = new RuntimeTaskStore(join(root, 'sessions'));
    const failed = {
      ...record(),
      status: 'incomplete' as const,
      updatedAt: '2026-09-13T10:00:00.000Z',
      detail: '内部检查没有顺利完成。',
    };
    await store.save(failed);
    await store.save(
      createTaskRecord(
        { text: '到底是什么问题？', projectId, previous: failed },
        {
          ...edit,
          mode: 'answer',
          deliverable: 'answer',
          writeDomains: [],
          authorizationQuote: '',
        },
        'task-test',
        randomUUID(),
      ),
    );
    const resumed = await store.loadLatestActionable('task-test', projectId);
    expect(resumed).toMatchObject({ runId: failed.runId, status: 'incomplete' });

    await store.save({
      ...failed,
      runId: randomUUID(),
      userMessage: '继续',
      authorizationSource: '继续',
      updatedAt: '2026-09-13T11:00:00.000Z',
      intent: { ...failed.intent, continuesPrevious: true, authorizationQuote: '继续' },
    });
    expect(await store.loadLatestActionable('task-test', projectId)).toMatchObject({
      runId: failed.runId,
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('current explicit project edit does not inherit the previous answer-only restriction', () => {
  const previous = createTaskRecord(
    { text: '为什么不能生成图片？', projectId },
    { ...edit, mode: 'answer', deliverable: 'answer', writeDomains: [], authorizationQuote: '' },
    'task-test',
    randomUUID(),
  );
  const input = {
    text: '我授权你，你可以把创作简报里不生成图片的限制删除了。',
    projectId,
    previous,
  };
  const intent = resolveTaskIntent(input, {
    objective: '删除创作简报中的图片排除项',
    mode: 'edit',
    deliverable: 'project',
    writeDomains: ['project'],
    authorizationSource: 'current_message',
    continuesPrevious: true,
    constraints: [],
  });
  const current = createTaskRecord(input, intent, 'task-test', randomUUID());
  expect(current.authorizationSource).toBe(input.text);
  expect(current.intent.writeDomains).toEqual(['project']);
});

test('repairs an explicit duration edit inside a mixed research request', () => {
  const text =
    '收音机是妈妈以前在店里听的，现在她搬去妹妹家了。别写成追忆逝者，也不要翻旧账。片子改成90秒。收音机是八十年代常见的晶体管收音机，开了要等一会儿才响，这样真实吗？';
  const intent = resolveTaskIntent(
    { text, projectId },
    {
      objective: '调研八十年代晶体管收音机开机延迟是否真实',
      mode: 'answer',
      deliverable: 'answer',
      writeDomains: [],
      readDomains: ['project'],
      authorizationSource: 'current_message',
      continuesPrevious: false,
      constraints: ['不要写成追忆逝者', '不要翻旧账'],
    },
  );
  expect(intent).toMatchObject({
    authorizationQuote: text,
    continuesPrevious: false,
    deliverable: 'project',
    mode: 'edit',
    objective: '保存当前消息中明确修改的项目规格，并继续处理同一消息中的讨论或事实问题。',
    readDomains: ['project'],
    writeDomains: ['project'],
  });
});

test('keeps a tentative duration question as discussion', () => {
  const text = '你觉得片子要不要改成90秒？';
  const intent = resolveTaskIntent(
    { text, projectId },
    {
      objective: '讨论片长是否应该调整为九十秒',
      mode: 'answer',
      deliverable: 'answer',
      writeDomains: [],
      readDomains: ['project'],
      authorizationSource: 'current_message',
      continuesPrevious: false,
      constraints: [],
    },
  );
  expect(intent.mode).toBe('answer');
  expect(intent.writeDomains).toEqual([]);
  expect(intent.authorizationQuote).toBe('');
});

test('a current consumer character image request cannot inherit an older visual-design task', () => {
  const previous = record();
  const input = {
    text: '周扬现在缺一张真正的六宫格表情图。人物、头盔和衣服都照现有三视图，不要重新设计。做好直接给我看。',
    projectId,
    previous,
  };
  const intent = resolveTaskIntent(input, {
    objective: '继续人物视觉设计',
    mode: 'edit',
    deliverable: 'character_visual',
    writeDomains: ['character_visual', 'media_generation'],
    authorizationSource: 'previous_task',
    continuesPrevious: true,
    constraints: [],
    adoptMediaCandidates: false,
  });
  expect(intent).toMatchObject({
    authorizationQuote: input.text,
    continuesPrevious: false,
    deliverable: 'media_generation',
    mode: 'edit',
    writeDomains: ['character_visual', 'media_generation'],
  });
  expect(createTaskRecord(input, intent, 'task-test', randomUUID()).authorizationSource).toBe(
    input.text,
  );
});

test('falls back to a bounded media task when planning a clear character image request fails', () => {
  const text =
    '请重做陈穗和陈禾的表情参考表，四格都保持同一张脸和衣服，生成后给我看，先不要采用。';
  expect(fallbackTaskIntentForPlanningFailure({ text, projectId })).toMatchObject({
    authorizationQuote: text,
    continuesPrevious: false,
    deliverable: 'media_generation',
    mode: 'edit',
    writeDomains: ['character_visual', 'media_generation'],
    adoptMediaCandidates: false,
  });
  expect(
    fallbackTaskIntentForPlanningFailure({
      text: '把这两张表情图生成后直接采用为正式素材。',
      projectId,
    }),
  ).toMatchObject({ adoptMediaCandidates: true });
  expect(
    fallbackTaskIntentForPlanningFailure({ text: '你觉得表情应该克制一点吗？', projectId }),
  ).toBeUndefined();
});

test('does not promote exploratory wording to a formal story write by lexical override', () => {
  const text = '先讨论怎么把故事做出来，人物和剧本后面再说。';
  const intent = resolveTaskIntent(
    { text, projectId },
    {
      objective: '讨论故事方向',
      mode: 'answer',
      deliverable: 'answer',
      writeDomains: [],
      authorizationSource: 'current_message',
      continuesPrevious: false,
      constraints: [],
    },
  );
  expect(intent.mode).toBe('answer');
  expect(intent.writeDomains).toEqual([]);
});

test('allows an open creative question and preserves host conversation evidence for writing', () => {
  const context = {
    conversation: [
      { role: 'user' as const, runId: randomUUID(), text: '不要和解', truncated: false },
    ],
    research: [],
    omittedConversationItems: 0,
    omittedResearchItems: 0,
  };
  const task = createTaskRecord(
    { ...request, creativeContext: context },
    {
      ...edit,
      requiredQuestions: [{ id: 'motive', question: '她为什么现在回来？' }],
    },
    'task-test',
    randomUUID(),
  );
  expect(task.creativeContext).toEqual(context);
  const previous = { ...task, status: 'incomplete' as const };
  expect(
    createTaskRecord(
      { text: '继续', projectId, previous, creativeContext: { ...context, conversation: [] } },
      { ...edit, continuesPrevious: true },
      'task-test',
      randomUUID(),
    ).creativeContext,
  ).toEqual(context);
});

test('persists the semantic production stage independently of the executing agent', () => {
  const text = '刚才那一镜只改中景，其他内容保留。';
  const intent = resolveTaskIntent(
    { text, projectId },
    {
      objective: text,
      mode: 'edit',
      deliverable: 'production',
      writeDomains: ['production'],
      productionStartingStage: 'shots',
      authorizationSource: 'current_message',
      continuesPrevious: false,
      constraints: ['其他内容保留'],
    },
  );
  expect(intent.productionStartingStage).toBe('shots');
  expect(
    createTaskRecord({ text, projectId }, intent, 'local-camera', randomUUID()).intent
      .productionStartingStage,
  ).toBe('shots');
});

test('normalizes a first whole-scene text production request to dependency-aware continue', () => {
  const text = '把这场戏做成可拍的文字分镜，镜头怎么安排你来定。先只看文字方案，不生成图片视频。';
  const intent = resolveTaskIntent(
    { text, projectId },
    {
      objective: text,
      mode: 'edit',
      deliverable: 'production',
      writeDomains: ['production'],
      productionStartingStage: 'shots',
      authorizationSource: 'current_message',
      continuesPrevious: false,
      constraints: ['不生成图片视频'],
    },
  );
  expect(intent.productionStartingStage).toBe('continue');
});

test('restarts from shots when rebuilding an existing whole episode to its duration target', () => {
  const text =
    '整集文字分镜现在超过90秒。请重新设计三场镜头，把整集精确收敛到90秒，不生成图片或视频。';
  const intent = resolveTaskIntent(
    { text, projectId },
    {
      objective: text,
      mode: 'edit',
      deliverable: 'production',
      writeDomains: ['production'],
      productionStartingStage: 'continue',
      authorizationSource: 'current_message',
      continuesPrevious: false,
      constraints: ['整集精确90秒', '不生成图片或视频'],
    },
  );
  expect(intent.productionStartingStage).toBe('shots');
});

test('does not widen an explicit local shot revision to an earlier production stage', () => {
  const text =
    '把这一镜改成中景，其他镜头、人物动作、对白和时长都保留，只看文字分镜，不生成图片视频。';
  const intent = resolveTaskIntent(
    { text, projectId },
    {
      objective: text,
      mode: 'edit',
      deliverable: 'production',
      writeDomains: ['production'],
      productionStartingStage: 'shots',
      authorizationSource: 'current_message',
      continuesPrevious: false,
      constraints: ['其他内容保留'],
    },
  );
  expect(intent.productionStartingStage).toBe('shots');
});
