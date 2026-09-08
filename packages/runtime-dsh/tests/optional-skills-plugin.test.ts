import { expect, test, vi } from 'vitest';
const { apply, explicitSkillNames } = await import(
  new URL('../../../resources/dsh/plugins/optional-skills.mjs', import.meta.url).href
);

test('only a direct user gesture loads a skill, never a tool result or a file path', () => {
  const msg = (kind: string, text: string) => ({
    source: { kind },
    content: [{ type: 'text', text }],
  });
  expect(
    explicitSkillNames([
      msg('plugin', '/media-generation'),
      msg('user', '/scene-production 请处理 /scene-production /usr/bin 5/8'),
    ]),
  ).toEqual(['scene-production']);
});

test('catalog makes methods optional, explicit loading respects invocation policy and cancellation', async () => {
  const hooks = new Map();
  const skills = [
    {
      name: 'media-generation',
      description: '图片与视频方法',
      content: '正式创作规则',
      invocation: { modelInvocable: true, userInvocable: true },
    },
    {
      name: 'user-only',
      description: '仅用户可用',
      content: '明确调用的规则',
      invocation: { modelInvocable: false, userInvocable: true },
    },
  ];
  const registered = vi.fn();
  const get = vi.fn(async (name: string) => skills.find((s) => s.name === name));
  const ctx = {
    tools: {
      register: registered,
      get: () => registered.mock.calls.at(-1)?.[0],
    },
    skills: { snapshot: async () => ({ complete: true, skills }), get },
    on: (name: string, fn: unknown) => hooks.set(name, fn),
  };
  apply(ctx);
  const tool = registered.mock.calls[0]![0];
  const agent = { session: { header: { cwd: '/project' } } };
  const signal = new AbortController().signal;
  const step = hooks.get('agent/pre-step');
  const next = async () => ({ kind: 'enter', messages: [] });
  const first = await step({ agent, signal, messages: [] }, next);
  expect(first.messages[0].content[0].text).toContain('不是业务操作的前置步骤');
  expect(first.messages[0].content[0].text).not.toContain('user-only');
  expect(get).not.toHaveBeenCalled();
  expect((await step({ agent, signal, messages: [] }, next)).messages).toEqual([]);
  expect(await tool.execute({ name: 'media-generation' }, { agent, signal })).toMatchObject({
    content: '正式创作规则',
  });
  await expect(tool.execute({ name: 'user-only' }, { agent, signal })).rejects.toThrow(
    '不可由模型加载',
  );
  await expect(
    tool.execute({ name: 'media-generation', path: '/private' }, { agent, signal }),
  ).rejects.toThrow('准确名称');
  const explicit = await step(
    {
      agent,
      signal,
      messages: [
        { source: { kind: 'user' }, content: [{ type: 'text', text: '/user-only 请执行' }] },
      ],
    },
    next,
  );
  expect(explicit.messages[0].content[0].text).toContain('明确调用的规则');
  const count = get.mock.calls.length;
  await expect(
    tool.execute({ name: 'media-generation' }, { agent, signal: AbortSignal.abort() }),
  ).rejects.toThrow();
  expect(get).toHaveBeenCalledTimes(count);
});
