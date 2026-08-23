import { BookMarked, RotateCcw, ShieldAlert } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';

import type {
  DirectingFact,
  DirectingKnowledgeBindingCollection,
  DirectingKnowledgeCatalog,
  DirectingRuleEvaluationResult,
} from '@narrativeos/contracts';

interface DirectingKnowledgePanelProps {
  readonly projectId: string;
}

type Phase = 'error' | 'loading' | 'ready' | 'saving';
type PreviewScenario = 'blocked' | 'dialogue-risk' | 'ready';

const ruleTypeLabels = {
  diagnostic: '诊断',
  domain_invariant: '领域不变量',
  hard_constraint: '硬约束',
  ranking_feature: '排序特征',
  recommendation: '建议',
} as const;

const statusLabels = {
  conflict: '冲突',
  error: '执行错误',
  insufficient_evidence: '证据不足',
  matched: '命中',
  not_applicable: '未命中／不适用',
} as const;

export function DirectingKnowledgePanel({ projectId }: DirectingKnowledgePanelProps) {
  const [phase, setPhase] = useState<Phase>('loading');
  const [catalog, setCatalog] = useState<DirectingKnowledgeCatalog | null>(null);
  const [bindings, setBindings] = useState<DirectingKnowledgeBindingCollection | null>(null);
  const [selectedRulePackId, setSelectedRulePackId] = useState('');
  const [reason, setReason] = useState('锁定项目导演知识版本。');
  const [scenario, setScenario] = useState<PreviewScenario>('dialogue-risk');
  const [evaluation, setEvaluation] = useState<DirectingRuleEvaluationResult | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async (): Promise<void> => {
    setPhase('loading');
    setMessage(null);
    try {
      const [nextCatalog, nextBindings] = await Promise.all([
        window.narrativeOS.directingKnowledge.getCatalog(),
        window.narrativeOS.directingKnowledge.getBinding({
          bindingVersionId: null,
          projectId,
        }),
      ]);
      const current = nextBindings.items.find(
        (item) => item.bindingVersionId === nextBindings.currentBindingVersionId,
      );
      setCatalog(nextCatalog);
      setBindings(nextBindings);
      setSelectedRulePackId(
        current?.directingRulePackReleaseId ?? nextCatalog.recommendedRulePackReleaseId,
      );
      setPhase('ready');
    } catch {
      setPhase('error');
    }
  }, [projectId]);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  const current = useMemo(
    () =>
      bindings?.items.find((item) => item.bindingVersionId === bindings.currentBindingVersionId) ??
      null,
    [bindings],
  );

  async function bind(): Promise<void> {
    if (catalog === null || bindings === null || selectedRulePackId === '') return;
    setPhase('saving');
    setMessage(null);
    try {
      await window.narrativeOS.directingKnowledge.bind({
        cinematicVocabularyReleaseId: catalog.vocabularyRelease.vocabularyReleaseId,
        directingRulePackReleaseId: selectedRulePackId,
        expectedCurrentBindingVersionId: bindings.currentBindingVersionId,
        idempotencyKey: crypto.randomUUID(),
        projectId,
        reason,
      });
      await load();
      setMessage('已创建新的不可变导演知识绑定版本。');
    } catch {
      setPhase('ready');
      setMessage('绑定失败，请刷新后检查当前版本。');
    }
  }

  async function rollback(targetBindingVersionId: string): Promise<void> {
    if (current === null) return;
    setPhase('saving');
    setMessage(null);
    try {
      await window.narrativeOS.directingKnowledge.rollback({
        expectedCurrentBindingVersionId: current.bindingVersionId,
        idempotencyKey: crypto.randomUUID(),
        projectId,
        reason: '显式回滚到已知导演知识绑定。',
        targetBindingVersionId,
      });
      await load();
      setMessage('回滚已创建新 Binding Version，历史版本未被修改。');
    } catch {
      setPhase('ready');
      setMessage('回滚失败，请刷新后重试。');
    }
  }

  async function evaluate(): Promise<void> {
    if (current === null) return;
    setPhase('saving');
    setMessage(null);
    try {
      const result = await window.narrativeOS.directingKnowledge.evaluate({
        bindingVersionId: current.bindingVersionId,
        facts: previewFacts(scenario),
        projectId,
      });
      setEvaluation(result);
      setPhase('ready');
    } catch {
      setPhase('ready');
      setMessage('规则预览失败，输入或绑定可能已过期。');
    }
  }

  if (phase === 'loading') {
    return (
      <section className="classification-panel directing-knowledge-panel">
        正在加载导演知识…
      </section>
    );
  }
  if (phase === 'error' || catalog === null || bindings === null) {
    return (
      <section className="classification-panel directing-knowledge-panel" role="alert">
        <p className="classification-error">导演知识库暂时不可用。</p>
        <button className="secondary-button" onClick={() => void load()} type="button">
          <RotateCcw aria-hidden="true" size={14} /> 重新加载
        </button>
      </section>
    );
  }

  const selectedPack = catalog.rulePackReleases.find(
    (release) => release.releaseId === selectedRulePackId,
  );
  const noChange = current?.directingRulePackReleaseId === selectedRulePackId;

  return (
    <section
      className="classification-panel directing-knowledge-panel"
      aria-labelledby="directing-knowledge-title"
    >
      <div className="section-heading classification-panel__heading">
        <div>
          <h3 id="directing-knowledge-title">导演术语与规则</h3>
          <p>Library 发布不可变知识，项目显式绑定；预览结果不会写入剧情或 Storyboard。</p>
        </div>
        <span>
          {catalog.vocabularyRelease.concepts.length} 术语 · {catalog.rulePackReleases.length}{' '}
          RulePack
        </span>
      </div>

      <div className="directing-knowledge-summary">
        <article>
          <BookMarked aria-hidden="true" size={17} />
          <div>
            <small>电影术语 Release</small>
            <strong>{catalog.vocabularyRelease.vocabularyReleaseId}</strong>
            <span>
              {new Set(catalog.vocabularyRelease.concepts.map((item) => item.schemeId)).size} 个
              Concept Scheme
            </span>
          </div>
        </article>
        <article>
          <ShieldAlert aria-hidden="true" size={17} />
          <div>
            <small>项目当前 Binding</small>
            <strong>{current === null ? '尚未绑定' : `Binding v${current.version}`}</strong>
            <span>{current?.directingRulePackReleaseId ?? '请选择一个确切 RulePack Release'}</span>
          </div>
        </article>
      </div>

      <div className="classification-form directing-knowledge-form">
        <label className="create-control">
          <span>RulePack Release</span>
          <select
            aria-label="RulePack Release"
            onChange={(event) => setSelectedRulePackId(event.target.value)}
            value={selectedRulePackId}
          >
            {catalog.rulePackReleases.map((release) => (
              <option key={release.releaseId} value={release.releaseId}>
                v{release.version} · {release.rules.length} 条规则
              </option>
            ))}
          </select>
        </label>
        <label className="create-control">
          <span>绑定理由</span>
          <input
            maxLength={500}
            onChange={(event) => setReason(event.target.value)}
            value={reason}
          />
        </label>
        {selectedPack === undefined ? null : (
          <div className="directing-rule-types classification-control--wide">
            {Object.entries(ruleTypeLabels).map(([type, label]) => (
              <span key={type}>
                {label} {selectedPack.rules.filter((rule) => rule.ruleType === type).length}
              </span>
            ))}
          </div>
        )}
        <div className="narrative-form__actions classification-control--wide">
          <button
            className="primary-button"
            disabled={phase === 'saving' || noChange || reason.trim() === ''}
            onClick={() => void bind()}
            type="button"
          >
            {current === null ? '建立绑定' : '创建新绑定版本'}
          </button>
        </div>
      </div>

      {current === null ? null : (
        <div className="directing-preview">
          <div className="section-heading">
            <div>
              <h4>确定性规则预览</h4>
              <p>使用白名单结构化示例输入，逐条保留 Unknown、硬失败与软 Finding。</p>
            </div>
          </div>
          <label className="create-control">
            <span>示例场景</span>
            <select
              aria-label="规则预览场景"
              onChange={(event) => setScenario(event.target.value as PreviewScenario)}
              value={scenario}
            >
              <option value="ready">输入完整</option>
              <option value="dialogue-risk">对白覆盖风险 + Unknown 轴线</option>
              <option value="blocked">权利与技术阻断</option>
            </select>
          </label>
          <button
            className="secondary-button"
            disabled={phase === 'saving'}
            onClick={() => void evaluate()}
            type="button"
          >
            执行规则预览
          </button>
        </div>
      )}

      {evaluation === null ? null : (
        <div className="directing-findings" aria-live="polite">
          {evaluation.items.map((item) => (
            <article data-status={item.status} key={item.ruleVersionId}>
              <div>
                <strong>{item.finding?.title ?? item.ruleId}</strong>
                <span>{statusLabels[item.status]}</span>
              </div>
              <p>{item.explanation}</p>
              <small>
                {ruleTypeLabels[item.ruleType]} · priority {item.priority}
                {item.missingInputFieldIds.length > 0
                  ? ` · Unknown: ${item.missingInputFieldIds.join(', ')}`
                  : ''}
              </small>
            </article>
          ))}
        </div>
      )}

      <details className="classification-history">
        <summary>Binding 历史（{bindings.items.length}）</summary>
        <ol>
          {bindings.items.map((item) => (
            <li key={item.bindingVersionId}>
              <div>
                <strong>
                  v{item.version} · {item.changeKind}
                </strong>
                {item.bindingVersionId === bindings.currentBindingVersionId ? (
                  <span>当前</span>
                ) : (
                  <button
                    className="secondary-button"
                    disabled={phase === 'saving' || current === null}
                    onClick={() => void rollback(item.bindingVersionId)}
                    type="button"
                  >
                    回滚到此版本
                  </button>
                )}
              </div>
              <p>{item.directingRulePackReleaseId}</p>
              <small>{item.reason}</small>
            </li>
          ))}
        </ol>
      </details>
      {message === null ? null : <p className="classification-status">{message}</p>}
    </section>
  );
}

function previewFacts(scenario: PreviewScenario): DirectingFact[] {
  const common = [
    { fieldId: 'scene.character_count', state: 'known', value: 2 },
    { fieldId: 'scene.has_dialogue', state: 'known', value: true },
    { fieldId: 'coverage.beat_coverage_complete', state: 'known', value: true },
  ] as const;
  if (scenario === 'blocked') {
    return [
      ...common,
      { fieldId: 'shot.rights_status', state: 'known', value: 'blocked' },
      { fieldId: 'shot.technical_capability_satisfied', state: 'known', value: false },
      { fieldId: 'shot.duration_frames', state: 'known', value: 0 },
      { fieldId: 'scene.spatial_axis_defined', state: 'known', value: true },
      { fieldId: 'coverage.has_master', state: 'known', value: true },
      { fieldId: 'shot.has_attention_target', state: 'known', value: true },
    ];
  }
  if (scenario === 'dialogue-risk') {
    return [
      ...common,
      { fieldId: 'shot.rights_status', state: 'known', value: 'cleared' },
      { fieldId: 'shot.technical_capability_satisfied', state: 'known', value: true },
      { fieldId: 'shot.duration_frames', state: 'known', value: 48 },
      { fieldId: 'scene.spatial_axis_defined', reason: '尚未建立 Staging。', state: 'unknown' },
      { fieldId: 'coverage.has_master', state: 'known', value: false },
      { fieldId: 'shot.has_attention_target', state: 'known', value: false },
    ];
  }
  return [
    ...common,
    { fieldId: 'shot.rights_status', state: 'known', value: 'cleared' },
    { fieldId: 'shot.technical_capability_satisfied', state: 'known', value: true },
    { fieldId: 'shot.duration_frames', state: 'known', value: 48 },
    { fieldId: 'scene.spatial_axis_defined', state: 'known', value: true },
    { fieldId: 'coverage.has_master', state: 'known', value: true },
    { fieldId: 'shot.has_attention_target', state: 'known', value: true },
  ];
}
