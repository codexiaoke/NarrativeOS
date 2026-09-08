import { randomUUID } from 'node:crypto';

export const name = 'narrativeos-optional-skills';
export const inject = ['agents', 'tools', 'skills'];
const validName = (value) => typeof value === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(value);
const textMessage = (text, source) => ({
  id: randomUUID(),
  role: 'user',
  source,
  content: [{ type: 'text', text }],
});
const render = (skill) =>
  `创作方法：${skill.name}\n${skill.resourceBase ? `资源位置：${JSON.stringify(skill.resourceBase)}\n` : ''}${skill.content}`;

export function explicitSkillNames(messages) {
  return [
    ...new Set(
      messages
        .filter((m) => m.source?.kind === 'user')
        .flatMap((m) =>
          m.content
            .filter((b) => b.type === 'text')
            .flatMap((b) =>
              [...b.text.matchAll(/(^|\s)\/([a-z0-9]+(?:-[a-z0-9]+)*)(?=\s|$)/gu)].map((m) => m[2]),
            ),
        ),
    ),
  ];
}

/** Preserve explicit method loading without a generic mandatory-before-action policy. */
export function apply(ctx) {
  const tool = {
    name: 'skill',
    description:
      '按需读取创作方法。用户明确指定某技能时加载；通常直接调用已加载的业务创作工具，内部已组织所需资料和规则。不要只因任务类别匹配就加载整份方法。',
    parameters: {
      type: 'object',
      properties: { name: { type: 'string' } },
      required: ['name'],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          content: { type: 'string' },
          resourceBase: { type: 'object' },
        },
        required: ['name', 'content'],
        additionalProperties: false,
      },
      render: (_args, value) => [{ type: 'text', text: render(value) }],
    },
    async execute(args, exec) {
      if (
        !args ||
        typeof args !== 'object' ||
        Object.keys(args).some((k) => k !== 'name') ||
        !validName(args.name)
      )
        throw new Error('请使用当前创作方法目录中的准确名称。');
      exec.signal.throwIfAborted();
      const skill = await ctx.skills.get(args.name, {
        cwd: exec.agent?.session.header.cwd,
        scope: exec.agent,
        signal: exec.signal,
      });
      exec.signal.throwIfAborted();
      if (!skill?.invocation.modelInvocable) throw new Error('该创作方法不存在或不可由模型加载。');
      return {
        name: skill.name,
        content: skill.content,
        ...(skill.resourceBase ? { resourceBase: skill.resourceBase } : {}),
      };
    },
    presentCall: (args) => ({
      card: 'generic',
      title: `读取创作方法 ${args.name}`,
      kind: 'read',
      rawInput: args.name,
    }),
  };
  ctx.tools.register(tool);
  const published = new WeakSet();
  ctx.on('agent/pre-step', async ({ agent, messages, signal }, next) => {
    const decision = await next();
    if (decision.kind === 'reject') return decision;
    signal.throwIfAborted();
    const lookup = { cwd: agent.session.header.cwd, scope: agent, signal };
    const injections = [];
    if (!published.has(agent) && ctx.tools.get('skill', agent) === tool) {
      const snapshot = await ctx.skills.snapshot(lookup);
      signal.throwIfAborted();
      if (snapshot.complete) {
        const entries = snapshot.skills
          .filter((s) => s.invocation.modelInvocable)
          .map((s) => ({
            name: s.name,
            description: s.description.replace(/\s+/gu, ' ').slice(0, 180),
          }));
        injections.push(
          textMessage(
            `本目录替代历史技能目录的自动加载要求。创作方法可按需读取，不是业务操作的前置步骤。已有业务工具直接调用，只有用户点名或确实需要额外方法时才调用 skill；不从旧目录猜名称。\n${entries.map((s) => `${s.name}：${s.description}`).join('\n')}`,
            { kind: 'skill-catalog', form: 'catalog', update: true, entries },
          ),
        );
        published.add(agent);
      }
    }
    for (const skillName of explicitSkillNames(messages)) {
      const skill = await ctx.skills.get(skillName, lookup);
      signal.throwIfAborted();
      if (skill?.invocation.userInvocable)
        injections.push(
          textMessage(render(skill), {
            kind: 'skill-invocation',
            name: skill.name,
            form: 'instructions',
          }),
        );
    }
    return injections.length
      ? { ...decision, messages: [...decision.messages, ...injections] }
      : decision;
  });
}
