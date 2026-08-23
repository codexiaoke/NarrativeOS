import { describe, expect, it } from 'vitest';

import {
  DIRECTING_RULE_EVALUATOR_VERSION,
  LIBRARY_EVALUATE_DIRECTING_RULES_OPERATION,
  PROTOCOL_VERSION,
  createLibraryEvaluateDirectingRulesRequest,
  createProjectBindDirectingKnowledgeRequest,
  directingConditionSchema,
  directingKnowledgeBindingVersionSchema,
  directingRuleEvaluationResultSchema,
  libraryEvaluateDirectingRulesRequestSchema,
} from './index';

describe('directing knowledge contracts', () => {
  let idCounter = 0;
  const nextId = () => `00000000-0000-4000-8000-${String(++idCounter).padStart(12, '0')}`;

  it('accepts only the bounded condition AST', () => {
    expect(
      directingConditionSchema.parse({
        expressions: [
          {
            fieldId: 'scene.has_dialogue',
            kind: 'predicate',
            operator: 'eq',
            value: true,
          },
          { fieldId: 'coverage.has_master', kind: 'known' },
        ],
        kind: 'all',
      }),
    ).toMatchObject({ kind: 'all' });
    expect(() =>
      directingConditionSchema.parse({
        kind: 'script',
        source: 'globalThis.process.mainModule.require("node:fs")',
      }),
    ).toThrow();
    expect(() =>
      directingConditionSchema.parse({
        fieldId: 'scene.unregistered',
        kind: 'predicate',
        operator: 'eq',
        value: true,
      }),
    ).toThrow();
  });

  it('requires unique registered facts at the public boundary', () => {
    const requestId = nextId();
    const bindingVersionId = nextId();
    const projectId = nextId();
    const request = createLibraryEvaluateDirectingRulesRequest(requestId, {
      bindingVersionId,
      facts: [
        { fieldId: 'scene.has_dialogue', state: 'known', value: true },
        {
          fieldId: 'coverage.has_master',
          reason: '尚未创建 Coverage Plan。',
          state: 'unknown',
        },
      ],
      projectId,
    });
    expect(request).toMatchObject({
      operation: LIBRARY_EVALUATE_DIRECTING_RULES_OPERATION,
      protocolVersion: PROTOCOL_VERSION,
    });
    expect(() =>
      libraryEvaluateDirectingRulesRequestSchema.parse({
        ...request,
        payload: {
          ...request.payload,
          facts: [request.payload.facts[0], request.payload.facts[0]],
        },
      }),
    ).toThrow();
  });

  it('keeps rollback lineage and per-rule evaluation states explicit', () => {
    const bindingVersionId = nextId();
    const projectId = nextId();
    const targetBindingVersionId = nextId();
    expect(
      directingKnowledgeBindingVersionSchema.parse({
        bindingId: nextId(),
        bindingVersionId,
        changeKind: 'rollback',
        cinematicVocabularyReleaseId: 'nos.library.cinematic-vocabulary:v1',
        createdAt: '2026-08-24T00:00:00.000Z',
        createdBy: 'user',
        directingRulePackReleaseId: 'nos.library.directing-rule-pack.foundation:v1',
        parentBindingVersionId: nextId(),
        projectId,
        reason: '回滚存在回归的规则包。',
        rolledBackToBindingVersionId: targetBindingVersionId,
        version: 3,
      }),
    ).toMatchObject({
      changeKind: 'rollback',
      rolledBackToBindingVersionId: targetBindingVersionId,
    });

    expect(
      directingRuleEvaluationResultSchema.parse({
        bindingVersionId,
        evaluatedAt: '2026-08-24T00:00:00.000Z',
        evaluatorVersion: DIRECTING_RULE_EVALUATOR_VERSION,
        inputHash: 'a'.repeat(64),
        items: [
          {
            conditionTruth: 'unknown',
            conflictRuleIds: [],
            explanation: '必需输入未知，不能判定为不适用。',
            finding: null,
            missingInputFieldIds: ['coverage.has_master'],
            priority: 300,
            ruleId: 'nos.directing.rule.dialogue_coverage',
            ruleType: 'recommendation',
            ruleVersionId: 'nos.directing.rule.dialogue_coverage:v1',
            status: 'insufficient_evidence',
          },
        ],
        projectId,
        rulePackReleaseId: 'nos.library.directing-rule-pack.foundation:v1',
      }),
    ).toMatchObject({ items: [{ status: 'insufficient_evidence' }] });
  });

  it('rejects extra binding input fields', () => {
    expect(() =>
      createProjectBindDirectingKnowledgeRequest(nextId(), {
        cinematicVocabularyReleaseId: 'nos.library.cinematic-vocabulary:v1',
        directingRulePackReleaseId: 'nos.library.directing-rule-pack.foundation:v1',
        expectedCurrentBindingVersionId: null,
        idempotencyKey: nextId(),
        projectId: nextId(),
        reason: '建立初始知识绑定。',
        // @ts-expect-error Verifies that unknown transport keys are rejected at runtime.
        sql: 'DROP TABLE library_directing_rule_versions',
      }),
    ).toThrow();
  });
});
