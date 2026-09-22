import { BusinessError } from '@narrativeos/contracts/common';
import type { ExecutionContext } from '../execution-context.js';
export function authorize(ctx: ExecutionContext, permission: 'read' | 'write' | 'admin', projectRef?: string): void {
  if (!ctx.permissions.includes(permission) || (projectRef && ctx.allowedProjectRefs !== null && !ctx.allowedProjectRefs.includes(projectRef))) {
    throw new BusinessError({ code: 'FORBIDDEN', message: '当前连接没有操作这个项目的权限。', retryable: false });
  }
}
