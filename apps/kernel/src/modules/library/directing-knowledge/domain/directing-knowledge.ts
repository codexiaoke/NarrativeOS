import { createHash } from 'node:crypto';

import {
  DIRECTING_RULE_EVALUATOR_VERSION,
  directingRuleEvaluationResultSchema,
  type DirectingCondition,
  type DirectingFact,
  type DirectingFieldDefinition,
  type DirectingRuleEvaluationResult,
  type DirectingRulePackRelease,
} from '@narrativeos/contracts';

export class DirectingKnowledgeError extends Error {
  public constructor(
    public readonly code:
      'CONFLICT' | 'DEPENDENCY_ERROR' | 'INTERNAL_ERROR' | 'NOT_FOUND' | 'VALIDATION_ERROR',
    message: string,
    public readonly retryable = false,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'DirectingKnowledgeError';
  }
}

type Truth = 'false' | 'true' | 'unknown';
interface ConditionResult {
  readonly missing: ReadonlySet<DirectingFieldDefinition['fieldId']>;
  readonly truth: Truth;
}

export function evaluateDirectingRules(input: {
  readonly bindingVersionId: string;
  readonly evaluatedAt: string;
  readonly facts: readonly DirectingFact[];
  readonly fieldRegistry: readonly DirectingFieldDefinition[];
  readonly projectId: string;
  readonly release: DirectingRulePackRelease;
}): DirectingRuleEvaluationResult {
  const fields = new Map(input.fieldRegistry.map((field) => [field.fieldId, field]));
  const facts = normalizeFacts(input.facts, fields);
  const provisional = [...input.release.rules]
    .sort(
      (left, right) => right.priority - left.priority || left.ruleId.localeCompare(right.ruleId),
    )
    .map((rule) => {
      try {
        const missingRequired = rule.requiredInputFieldIds.filter(
          (fieldId) => facts.get(fieldId)?.state !== 'known',
        );
        if (missingRequired.length > 0) {
          return {
            conditionTruth: 'unknown' as const,
            conflictRuleIds: [],
            explanation: '规则所需的结构化输入未知，未将缺失信息当作不满足。',
            finding: null,
            missingInputFieldIds: missingRequired.sort(),
            priority: rule.priority,
            ruleId: rule.ruleId,
            ruleType: rule.ruleType,
            ruleVersionId: rule.ruleVersionId,
            status: 'insufficient_evidence' as const,
          };
        }
        const applicability = evaluateCondition(rule.applicability, facts);
        if (applicability.truth === 'unknown') {
          return insufficient(rule, applicability.missing);
        }
        if (applicability.truth === 'false') {
          return noMatch(rule, '规则的适用条件明确不成立。');
        }
        const condition = evaluateCondition(rule.condition, facts);
        if (condition.truth === 'unknown') return insufficient(rule, condition.missing);
        if (condition.truth === 'false') return noMatch(rule, '规则条件明确未命中。');
        return {
          conditionTruth: 'true' as const,
          conflictRuleIds: [],
          explanation: rule.finding.explanation,
          finding: rule.finding,
          missingInputFieldIds: [],
          priority: rule.priority,
          ruleId: rule.ruleId,
          ruleType: rule.ruleType,
          ruleVersionId: rule.ruleVersionId,
          status: 'matched' as const,
        };
      } catch {
        return {
          conditionTruth: 'unknown' as const,
          conflictRuleIds: [],
          explanation: '规则与当前执行器不兼容，未产生隐式结论。',
          finding: null,
          missingInputFieldIds: [],
          priority: rule.priority,
          ruleId: rule.ruleId,
          ruleType: rule.ruleType,
          ruleVersionId: rule.ruleVersionId,
          status: 'error' as const,
        };
      }
    });
  const ruleById = new Map(input.release.rules.map((rule) => [rule.ruleId, rule]));
  const matched = new Set(
    provisional.filter((item) => item.status === 'matched').map((item) => item.ruleId),
  );
  const groups = new Map<string, string[]>();
  for (const rule of input.release.rules) {
    if (rule.conflictGroupId !== null && matched.has(rule.ruleId)) {
      const members = groups.get(rule.conflictGroupId) ?? [];
      members.push(rule.ruleId);
      groups.set(rule.conflictGroupId, members);
    }
  }
  const items = provisional.map((item) => {
    if (item.status !== 'matched') return item;
    const rule = ruleById.get(item.ruleId);
    if (rule === undefined) return item;
    const conflictRuleIds = new Set(
      rule.conflictsWithRuleIds.filter((ruleId) => matched.has(ruleId)),
    );
    if (rule.conflictGroupId !== null) {
      for (const ruleId of groups.get(rule.conflictGroupId) ?? []) {
        if (ruleId !== rule.ruleId) conflictRuleIds.add(ruleId);
      }
    }
    if (conflictRuleIds.size === 0) return item;
    return {
      ...item,
      conflictRuleIds: [...conflictRuleIds].sort(),
      explanation: '多个已命中规则声明互斥，冲突未被优先级或汇总分隐藏。',
      status: 'conflict' as const,
    };
  });
  return directingRuleEvaluationResultSchema.parse({
    bindingVersionId: input.bindingVersionId,
    evaluatedAt: input.evaluatedAt,
    evaluatorVersion: DIRECTING_RULE_EVALUATOR_VERSION,
    inputHash: factsHash(input.facts),
    items,
    projectId: input.projectId,
    rulePackReleaseId: input.release.releaseId,
  });
}

function normalizeFacts(
  input: readonly DirectingFact[],
  fields: ReadonlyMap<string, DirectingFieldDefinition>,
): Map<DirectingFieldDefinition['fieldId'], DirectingFact> {
  const result = new Map<DirectingFieldDefinition['fieldId'], DirectingFact>();
  for (const fact of input) {
    const definition = fields.get(fact.fieldId);
    if (definition === undefined || result.has(fact.fieldId)) {
      throw new DirectingKnowledgeError('VALIDATION_ERROR', 'Rule facts are invalid.');
    }
    if (fact.state === 'known') {
      if (typeof fact.value !== definition.fieldType) {
        throw new DirectingKnowledgeError(
          'VALIDATION_ERROR',
          'Rule fact value does not match the registered field type.',
        );
      }
      if (
        definition.allowedValues.length > 0 &&
        (typeof fact.value !== 'string' || !definition.allowedValues.includes(fact.value))
      ) {
        throw new DirectingKnowledgeError(
          'VALIDATION_ERROR',
          'Rule fact value is outside the registered field vocabulary.',
        );
      }
      if (typeof fact.value === 'number' && !Number.isFinite(fact.value)) {
        throw new DirectingKnowledgeError('VALIDATION_ERROR', 'Rule fact number is invalid.');
      }
    }
    result.set(fact.fieldId, fact);
  }
  return result;
}

function evaluateCondition(
  condition: DirectingCondition,
  facts: ReadonlyMap<DirectingFieldDefinition['fieldId'], DirectingFact>,
): ConditionResult {
  if (condition.kind === 'all') {
    const results = condition.expressions.map((item) => evaluateCondition(item, facts));
    return combine(results, 'all');
  }
  if (condition.kind === 'any') {
    const results = condition.expressions.map((item) => evaluateCondition(item, facts));
    return combine(results, 'any');
  }
  if (condition.kind === 'not') {
    const result = evaluateCondition(condition.expression, facts);
    return {
      missing: result.missing,
      truth: result.truth === 'unknown' ? 'unknown' : result.truth === 'true' ? 'false' : 'true',
    };
  }
  const fact = facts.get(condition.fieldId);
  if (condition.kind === 'known') {
    return { missing: new Set(), truth: fact?.state === 'known' ? 'true' : 'false' };
  }
  if (fact === undefined || fact.state === 'unknown') {
    return { missing: new Set([condition.fieldId]), truth: 'unknown' };
  }
  return {
    missing: new Set(),
    truth: compare(fact.value, condition.operator, condition.value) ? 'true' : 'false',
  };
}

function combine(results: readonly ConditionResult[], mode: 'all' | 'any'): ConditionResult {
  const missing = new Set(results.flatMap((item) => [...item.missing]));
  if (mode === 'all') {
    if (results.some((item) => item.truth === 'false'))
      return { missing: new Set(), truth: 'false' };
    return {
      missing,
      truth: results.some((item) => item.truth === 'unknown') ? 'unknown' : 'true',
    };
  }
  if (results.some((item) => item.truth === 'true')) return { missing: new Set(), truth: 'true' };
  return { missing, truth: results.some((item) => item.truth === 'unknown') ? 'unknown' : 'false' };
}

function compare(
  actual: boolean | number | string,
  operator: Extract<DirectingCondition, { kind: 'predicate' }>['operator'],
  expected: boolean | number | string | readonly (boolean | number | string)[],
): boolean {
  if (operator === 'eq') return actual === expected;
  if (operator === 'neq') return actual !== expected;
  if (operator === 'in') return Array.isArray(expected) && expected.includes(actual);
  if (operator === 'contains')
    return typeof actual === 'string' && typeof expected === 'string' && actual.includes(expected);
  if (typeof actual !== 'number' || typeof expected !== 'number')
    throw new Error('Invalid ordered comparison.');
  if (operator === 'gt') return actual > expected;
  if (operator === 'gte') return actual >= expected;
  if (operator === 'lt') return actual < expected;
  return actual <= expected;
}

function insufficient(
  rule: DirectingRulePackRelease['rules'][number],
  missing: ReadonlySet<DirectingFieldDefinition['fieldId']>,
) {
  return {
    conditionTruth: 'unknown' as const,
    conflictRuleIds: [],
    explanation: '条件包含 Unknown，未将缺失证据折叠为 False。',
    finding: null,
    missingInputFieldIds: [...missing].sort(),
    priority: rule.priority,
    ruleId: rule.ruleId,
    ruleType: rule.ruleType,
    ruleVersionId: rule.ruleVersionId,
    status: 'insufficient_evidence' as const,
  };
}

function noMatch(rule: DirectingRulePackRelease['rules'][number], explanation: string) {
  return {
    conditionTruth: 'false' as const,
    conflictRuleIds: [],
    explanation,
    finding: null,
    missingInputFieldIds: [],
    priority: rule.priority,
    ruleId: rule.ruleId,
    ruleType: rule.ruleType,
    ruleVersionId: rule.ruleVersionId,
    status: 'not_applicable' as const,
  };
}

function factsHash(facts: readonly DirectingFact[]): string {
  return hash([...facts].sort((left, right) => left.fieldId.localeCompare(right.fieldId)));
}

function hash(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
