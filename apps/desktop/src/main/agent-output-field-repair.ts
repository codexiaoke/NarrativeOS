import { randomUUID } from 'node:crypto';
import { z } from 'zod';

const repairKey = '_outputRepair';
const envelopeSchema = z
  .object({
    _outputRepair: z
      .object({
        candidateId: z.uuid(),
        fields: z
          .array(z.object({ path: z.string(), value: z.json() }).strict())
          .min(1)
          .max(32),
      })
      .strict(),
  })
  .strict();

interface Issue {
  readonly keyword: string;
  readonly path: string;
}

function segments(path: string): string[] | undefined {
  if (!path.startsWith('$/')) return undefined;
  const parts = path
    .slice(2)
    .split('/')
    .map((part) => part.replaceAll('~1', '/').replaceAll('~0', '~'));
  return parts.some((part) => ['__proto__', 'prototype', 'constructor'].includes(part))
    ? undefined
    : parts;
}

function missingParent(
  output: Record<string, unknown>,
  path: string,
): Record<string, unknown> | undefined {
  const parts = segments(path);
  if (!parts?.length) return undefined;
  let parent: unknown = output;
  for (const part of parts.slice(0, -1)) {
    if (typeof parent !== 'object' || parent === null || !Object.hasOwn(parent, part))
      return undefined;
    parent = (parent as Record<string, unknown>)[part];
  }
  return typeof parent === 'object' &&
    parent !== null &&
    !Array.isArray(parent) &&
    !Object.hasOwn(parent, parts.at(-1)!)
    ? (parent as Record<string, unknown>)
    : undefined;
}

/** One rejected candidate, scoped to its output capability; never changes existing fields. */
export class AgentOutputFieldRepair {
  #pending: { candidateId: string; output: Record<string, unknown>; paths: string[] } | undefined;

  public clear(): void {
    this.#pending = undefined;
  }

  public offer(output: Record<string, unknown>, issues: readonly Issue[]) {
    this.clear();
    const paths = [...new Set(issues.map((issue) => issue.path))];
    if (
      !issues.length ||
      paths.length > 32 ||
      issues.some((issue) => issue.keyword !== 'required') ||
      paths.some((path) => missingParent(output, path) === undefined)
    )
      return undefined;
    const candidateId = randomUUID();
    this.#pending = { candidateId, output: structuredClone(output), paths };
    return {
      candidateId,
      paths,
      instruction:
        'Call the same tool with {_outputRepair:{candidateId,fields:[{path,value}]}}. Fill every listed missing field once, using its original schema. The host preserves every existing field and validates the full merged candidate. Prefer this repair over resending the full candidate.',
    };
  }

  public apply(input: Record<string, unknown>): Record<string, unknown> {
    if (!Object.hasOwn(input, repairKey)) {
      this.clear();
      return input;
    }
    const parsed = envelopeSchema.safeParse(input);
    const pending = this.#pending;
    if (
      !parsed.success ||
      !pending ||
      parsed.data._outputRepair.candidateId !== pending.candidateId
    )
      throw new Error(
        'OUTPUT_REPAIR_INVALID: use the current rejected candidateId and declared repair shape.',
      );
    const fields = parsed.data._outputRepair.fields;
    if (
      fields.length !== pending.paths.length ||
      new Set(fields.map((field) => field.path)).size !== fields.length ||
      fields.some((field) => !pending.paths.includes(field.path))
    )
      throw new Error(
        'OUTPUT_REPAIR_INVALID: fill each listed missing field exactly once; existing fields cannot be changed.',
      );
    const output = structuredClone(pending.output);
    for (const field of fields) {
      const parent = missingParent(output, field.path);
      if (!parent) throw new Error('OUTPUT_REPAIR_INVALID: missing field parent changed.');
      parent[segments(field.path)!.at(-1)!] = field.value;
    }
    this.clear();
    return output;
  }
}

export function withOutputFieldRepair(
  parameters: Record<string, unknown>,
): Record<string, unknown> {
  // JSON transport constrains values; the original schema validates the merge.
  // Avoid recursive JSON $refs in the model-facing tool dialect.
  const repairSchema = {
    type: 'object',
    additionalProperties: false,
    required: [repairKey],
    properties: {
      [repairKey]: {
        type: 'object',
        additionalProperties: false,
        required: ['candidateId', 'fields'],
        properties: {
          candidateId: { type: 'string', format: 'uuid' },
          fields: {
            type: 'array',
            minItems: 1,
            maxItems: 32,
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['path', 'value'],
              properties: { path: { type: 'string' }, value: {} },
            },
          },
        },
      },
    },
  };
  return {
    type: 'object',
    ...(parameters.$schema ? { $schema: parameters.$schema } : {}),
    ...(parameters.$defs ? { $defs: parameters.$defs } : {}),
    ...(parameters.definitions ? { definitions: parameters.definitions } : {}),
    oneOf: [parameters, repairSchema],
  };
}

export function supportsOutputFieldRepair(parameters: Record<string, unknown>): boolean {
  // Keep reference-based contracts at their original root until that dialect is tested.
  return (
    parameters.type === 'object' &&
    parameters.additionalProperties === false &&
    typeof parameters.properties === 'object' &&
    parameters.properties !== null &&
    !/"(?:\$ref|\$id|\$dynamicRef|_outputRepair)"\s*:/u.test(JSON.stringify(parameters))
  );
}
