import { createHash, randomUUID } from 'node:crypto';
import type { System } from '@narrativeos/core/ports';
function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  const object = value as Record<string, unknown>;
  return '{' + Object.keys(object).sort().map(key => JSON.stringify(key) + ':' + canonical(object[key])).join(',') + '}';
}
export const system: System = {
  newRef: prefix => `${prefix}_${randomUUID()}`,
  now: () => new Date().toISOString(),
  fingerprint: value => createHash('sha256').update(canonical(value)).digest('hex'),
};
