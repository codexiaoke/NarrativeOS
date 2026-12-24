import { BusinessError, Value } from '@narrativeos/contracts/common';
import { DecisionReadInputSchema, type DecisionReadInput, type DecisionOutput } from '@narrativeos/contracts/decisions';
import type { Persistence } from '../../ports/persistence.js';
import type { ExecutionContext } from '../execution-context.js';
import { authorize } from '../access/authorize.js';

// Read-only compatibility for historical records. No semantic provider or approvals.
export function createDecisions({ persistence }: { persistence: Persistence }) {
  return {
    decisionRead(input: DecisionReadInput, ctx: ExecutionContext): DecisionOutput {
      if (!Value.Check(DecisionReadInputSchema, input)) throw new BusinessError({ code: 'INVALID_INPUT', message: '历史判断读取参数不符合契约。', retryable: false });
      authorize(ctx, 'read');
      const project = persistence.read.projects.openScope(input.scopeRef);
      if (!project) throw new BusinessError({ code: 'NOT_FOUND', message: '项目范围不存在。', retryable: false });
      authorize(ctx, 'read', project.project.projectRef);
      const saved = persistence.read.decisions.read(input.scopeRef, input.decisionRef);
      if (!saved) throw new BusinessError({ code: 'NOT_FOUND', message: '没有找到该范围内的历史判断记录。', retryable: false });
      return { record: saved.record, currentRevision: project.scope.revision, historical: true };
    },
  };
}
