import { BusinessError } from '@narrativeos/contracts/common';
export function normalizeProjectName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 120) {
    throw new BusinessError({ code: 'INVALID_INPUT', message: '请提供 1–120 个字符的项目名称。', retryable: false });
  }
  return trimmed;
}
