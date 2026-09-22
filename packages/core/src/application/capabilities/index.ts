import { BusinessError, Value, type Static, type TObject } from '@narrativeos/contracts/common';
import { ProjectCreateInputSchema, ProjectCreateOutputSchema, ProjectListInputSchema, ProjectListOutputSchema, ProjectOpenInputSchema, ProjectOpenSchema } from '@narrativeos/contracts/projects';
import { DecisionEvaluateInputSchema, DecisionReadInputSchema, DecisionOutputSchema } from '@narrativeos/contracts/decisions';
import type { Application, ExecutionContext } from '../create-application.js';
import { authorize } from '../access/authorize.js';
export interface Capability {
  name: string; path: string; description: string; inputSchema: TObject; outputSchema: TObject;
  permission: 'read' | 'write'; readOnly: boolean; idempotent: boolean; external: boolean;
  invoke(input: unknown, context: ExecutionContext): Promise<Record<string, unknown>>;
}
function define<I extends TObject, O extends TObject>(definition: Omit<Capability, 'invoke' | 'inputSchema' | 'outputSchema'> & {
  inputSchema: I; outputSchema: O; run(input: Static<I>, context: ExecutionContext): Static<O> | Promise<Static<O>>;
}): Capability {
  const { run, ...metadata } = definition;
  return { ...metadata, async invoke(input, ctx) {
    authorize(ctx, metadata.permission);
    if (!Value.Check(metadata.inputSchema, input)) throw new BusinessError({ code: 'INVALID_INPUT', message: '参数不符合要求，请按照工具定义重新填写。', retryable: false });
    const output = await run(input, ctx);
    if (!Value.Check(metadata.outputSchema, output)) throw new BusinessError({ code: 'INTERNAL_ERROR', message: '服务返回格式异常，请稍后重试。', retryable: true });
    return output as Record<string, unknown>;
  } };
}
export function createCapabilities(application: Application): readonly Capability[] {
  return [
    define({ name: 'project_create', path: '/api/projects/create', description: '创建一个暂定名也可以的项目。一次逻辑创建使用同一 idempotencyKey 重试。不会自动写故事或推进创作阶段。',
      inputSchema: ProjectCreateInputSchema, outputSchema: ProjectCreateOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: application.projectCreate }),
    define({ name: 'project_list', path: '/api/projects/list', description: '列出当前连接可访问的项目。使用返回的 projectRef 打开项目；nextCursor 用作下一页 after。',
      inputSchema: ProjectListInputSchema, outputSchema: ProjectListOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: application.projectList }),
    define({ name: 'project_open', path: '/api/projects/open', description: '用 project_list 或创建结果中的 projectRef 打开项目，得到后续操作的 scopeRef 和 revision。不改变其他客户端的当前项目。',
      inputSchema: ProjectOpenInputSchema, outputSchema: ProjectOpenSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: application.projectOpen }),
    define({ name: 'decision_evaluate', path: '/api/decisions/evaluate', description: '对当前原话或文本做有限 Jev 判断：意图、当前步骤的信息充分性/调研需求、证据支持、反馈分类。scopeRef/revision 来自 project_open。判断不构成授权，不写正文；uncertain 要补充信息，unavailable 要修复配置。会发送所填文本和项目基本信息到已配置 Jev，并保存判断记录。',
      inputSchema: DecisionEvaluateInputSchema, outputSchema: DecisionOutputSchema, permission: 'write', readOnly: false, idempotent: false, external: true, run: application.decisionEvaluate }),
    define({ name: 'decision_read', path: '/api/decisions/read', description: '读取同一 scopeRef 内的判断记录。decisionRef 来自 decision_evaluate；isCurrent=false 表示项目已变更，不能直接沿用旧判断。',
      inputSchema: DecisionReadInputSchema, outputSchema: DecisionOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: application.decisionRead }),
  ].sort((a, b) => a.name.localeCompare(b.name));
}
export function visibleCapabilities(capabilities: readonly Capability[], context: ExecutionContext) {
  return capabilities.filter(item => context.permissions.includes(item.permission) && (item.name !== 'project_create' || context.allowedProjectRefs === null));
}
