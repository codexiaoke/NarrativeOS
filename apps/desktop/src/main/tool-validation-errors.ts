import type { z } from 'zod';

/** Retain constraints even when the bundled Zod locale only says "Invalid input". */
export function formatToolValidationIssues(issues: readonly z.core.$ZodIssue[]): string {
  return issues
    .map((issue) => {
      let requirement: string;
      switch (issue.code) {
        case 'invalid_type':
          requirement = `字段缺失或类型不符，需要 ${issue.expected}`;
          break;
        case 'too_small':
          requirement = `${issue.origin} ${issue.inclusive ? '最少' : '须大于'} ${issue.minimum}`;
          break;
        case 'too_big':
          requirement = `${issue.origin} ${issue.inclusive ? '最多' : '须小于'} ${issue.maximum}`;
          break;
        case 'invalid_value':
          requirement = `允许值：${issue.values.map(String).join('、')}`;
          break;
        case 'unrecognized_keys':
          requirement = `未声明的字段：${issue.keys.join('、')}`;
          break;
        default:
          requirement = issue.message;
      }
      return `${issue.path.join('.') || '(root)'}: ${requirement}`;
    })
    .join('；');
}
