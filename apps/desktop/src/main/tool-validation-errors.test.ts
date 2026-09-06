import { expect, it } from 'vitest';
import { z } from 'zod';
import { formatToolValidationIssues } from './tool-validation-errors';

it('retains actionable required, length and enum constraints without the Zod locale', () => {
  const result = z
    .object({
      summary: z.string().min(20),
      learns: z.array(z.string()),
      role: z.enum(['lead', 'support']),
    })
    .safeParse({ summary: '短', role: 'wrong' });
  if (result.success) throw new Error('Expected invalid fixture');
  const message = formatToolValidationIssues(
    result.error.issues.map((issue) => ({ ...issue, message: 'Invalid input' })),
  );
  expect(message).toContain('summary: string 最少 20');
  expect(message).toContain('learns: 字段缺失或类型不符，需要 array');
  expect(message).toContain('role: 允许值：lead、support');
});
