// @vitest-environment jsdom

import type {
  DirectingKnowledgeBindingCollection,
  DirectingKnowledgeCatalog,
  DirectingRuleEvaluationResult,
} from '@narrativeos/contracts';
import {
  CORE_CINEMATIC_VOCABULARY_RELEASE_ID,
  DIRECTING_RULE_EVALUATOR_VERSION,
  FOUNDATION_DIRECTING_RULE_PACK_V1_RELEASE_ID,
  FOUNDATION_DIRECTING_RULE_PACK_V2_RELEASE_ID,
} from '@narrativeos/contracts';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DirectingKnowledgePanel } from './directing-knowledge-panel';

const projectId = '9b3cb9a1-bac2-4508-950a-e17868aa5543';
const bindingVersionId = '1a0bd96f-734e-49d0-a935-3f4f1f377b86';
const catalog = {
  fieldDefinitions: [],
  recommendedRulePackReleaseId: FOUNDATION_DIRECTING_RULE_PACK_V2_RELEASE_ID,
  rulePackReleases: [
    { releaseId: FOUNDATION_DIRECTING_RULE_PACK_V1_RELEASE_ID, rules: [], version: 1 },
    { releaseId: FOUNDATION_DIRECTING_RULE_PACK_V2_RELEASE_ID, rules: [], version: 2 },
  ],
  vocabularyRelease: {
    concepts: [{ schemeId: 'nos.cinematic.shot_scale' }],
    vocabularyReleaseId: CORE_CINEMATIC_VOCABULARY_RELEASE_ID,
  },
} as unknown as DirectingKnowledgeCatalog;
const emptyBindings: DirectingKnowledgeBindingCollection = {
  currentBindingVersionId: null,
  items: [],
  projectId,
  state: 'empty',
};
const readyBindings: DirectingKnowledgeBindingCollection = {
  currentBindingVersionId: bindingVersionId,
  items: [
    {
      bindingId: '8ca9b51b-e1ec-4b75-b493-88d918c12d34',
      bindingVersionId,
      changeKind: 'initial',
      cinematicVocabularyReleaseId: CORE_CINEMATIC_VOCABULARY_RELEASE_ID,
      createdAt: '2026-08-23T10:00:00.000Z',
      createdBy: 'user',
      directingRulePackReleaseId: FOUNDATION_DIRECTING_RULE_PACK_V2_RELEASE_ID,
      parentBindingVersionId: null,
      projectId,
      reason: '锁定推荐版本。',
      rolledBackToBindingVersionId: null,
      version: 1,
    },
  ],
  projectId,
  state: 'ready',
};

afterEach(() => cleanup());

describe('DirectingKnowledgePanel', () => {
  it('creates an explicit binding to the recommended exact RulePack release', async () => {
    const bind = vi.fn().mockResolvedValue(readyBindings.items[0]);
    exposeDirectingKnowledge({ bind, bindings: emptyBindings });

    render(<DirectingKnowledgePanel projectId={projectId} />);
    fireEvent.click(await screen.findByRole('button', { name: '建立绑定' }));

    await waitFor(() => {
      expect(bind).toHaveBeenCalledWith(
        expect.objectContaining({
          cinematicVocabularyReleaseId: CORE_CINEMATIC_VOCABULARY_RELEASE_ID,
          directingRulePackReleaseId: FOUNDATION_DIRECTING_RULE_PACK_V2_RELEASE_ID,
          expectedCurrentBindingVersionId: null,
          projectId,
        }),
      );
    });
  });

  it('evaluates against the current binding and displays Unknown evidence', async () => {
    const result = {
      bindingVersionId,
      evaluatedAt: '2026-08-23T10:10:00.000Z',
      evaluatorVersion: DIRECTING_RULE_EVALUATOR_VERSION,
      inputHash: 'a'.repeat(64),
      items: [
        {
          conditionTruth: 'unknown',
          conflictRuleIds: [],
          explanation: '缺少空间轴线输入，保留 Unknown。',
          finding: null,
          missingInputFieldIds: ['scene.spatial_axis_defined'],
          priority: 90,
          ruleId: 'nos.directing.rule.axis_continuity',
          ruleType: 'diagnostic',
          ruleVersionId: 'nos.directing.rule.axis_continuity:v1',
          status: 'insufficient_evidence',
        },
      ],
      projectId,
      rulePackReleaseId: FOUNDATION_DIRECTING_RULE_PACK_V2_RELEASE_ID,
    } satisfies DirectingRuleEvaluationResult;
    const evaluate = vi.fn().mockResolvedValue(result);
    exposeDirectingKnowledge({ bindings: readyBindings, evaluate });

    render(<DirectingKnowledgePanel projectId={projectId} />);
    fireEvent.click(await screen.findByRole('button', { name: '执行规则预览' }));

    expect(await screen.findByText('证据不足')).toBeTruthy();
    expect(screen.getByText(/Unknown: scene\.spatial_axis_defined/u)).toBeTruthy();
    expect(evaluate).toHaveBeenCalledWith(expect.objectContaining({ bindingVersionId, projectId }));
  });
});

function exposeDirectingKnowledge(options: {
  readonly bind?: ReturnType<typeof vi.fn>;
  readonly bindings: DirectingKnowledgeBindingCollection;
  readonly evaluate?: ReturnType<typeof vi.fn>;
}): void {
  Object.defineProperty(window, 'narrativeOS', {
    configurable: true,
    value: {
      directingKnowledge: {
        bind: options.bind ?? vi.fn(),
        evaluate: options.evaluate ?? vi.fn(),
        getBinding: vi.fn().mockResolvedValue(options.bindings),
        getCatalog: vi.fn().mockResolvedValue(catalog),
        rollback: vi.fn(),
      },
    },
  });
}
