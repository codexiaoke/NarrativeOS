import { Tags } from 'lucide-react';
import { useState, type FormEvent } from 'react';

import {
  CORE_CREATIVE_VOCABULARY_RELEASE_ID,
  type ClassificationDimensionId,
  type ClassificationTermDefinition,
  type CreativeClassificationSnapshot,
  type NarrativeClassificationSelection,
  type NarrativeClassificationScopeSnapshot,
} from '@narrativeos/contracts';

interface CreativeBriefClassificationEditorProps {
  readonly onSaved: () => Promise<void>;
  readonly projectId: string;
  readonly snapshot: CreativeClassificationSnapshot;
  readonly targetScope: NarrativeClassificationScopeSnapshot;
}

export function CreativeBriefClassificationEditor({
  onSaved,
  projectId,
  snapshot,
  targetScope,
}: CreativeBriefClassificationEditorProps) {
  const [selection, setSelection] = useState<NarrativeClassificationSelection>(
    targetScope.currentClassification?.selection ?? emptyNarrativeClassification(),
  );
  const [reason, setReason] = useState(
    targetScope.currentClassification === null
      ? '确认目标故事创作分类。'
      : '修订目标故事创作分类。',
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const terms = snapshot.vocabularyRelease.terms;
  const termOptions = (
    dimensionId: ClassificationDimensionId,
  ): readonly ClassificationTermDefinition[] =>
    terms.filter((term) => term.dimensionId === dimensionId && term.status === 'published');

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await window.narrativeOS.narrative.setClassification({
        canonScopeId: targetScope.canonScope.canonScopeId,
        expectedCurrentVersionId:
          targetScope.currentClassification?.narrativeClassificationVersionId ?? null,
        idempotencyKey: crypto.randomUUID(),
        projectId,
        reason,
        selection,
        vocabularyReleaseId: CORE_CREATIVE_VOCABULARY_RELEASE_ID,
      });
      await onSaved();
    } catch {
      setError('分类版本未保存。可能没有实际变化、版本已更新，或选择不符合当前词汇。');
    } finally {
      setSaving(false);
    }
  }

  const current = targetScope.currentClassification;
  return (
    <form
      className="classification-form creative-brief-classification"
      onSubmit={(event) => void submit(event)}
    >
      <header className="creative-brief-section-heading">
        <div>
          <small>故事分类</small>
          <h2>
            {current === null ? '确认目标故事的创作坐标' : `目标故事分类 v${current.version}`}
          </h2>
          <p>这些维度约束检索、提示词和诊断，不会自动写入人物、事件或世界事实。</p>
        </div>
        <span className={current === null ? 'is-pending' : 'is-confirmed'}>
          {current === null ? '待确认' : '正式版本'}
        </span>
      </header>

      <TermSelect
        label="故事时代"
        onChange={(storyEraTermId) => setSelection({ ...selection, storyEraTermId })}
        options={termOptions('narrative.story_era')}
        value={selection.storyEraTermId}
      />
      <TermSelect
        label="世界类型"
        onChange={(worldModeTermId) => setSelection({ ...selection, worldModeTermId })}
        options={termOptions('narrative.world_mode')}
        value={selection.worldModeTermId}
      />
      <label className="create-control">
        <span>主题材</span>
        <select
          onChange={(event) =>
            setSelection({
              ...selection,
              primaryGenreTermId: event.target.value === '' ? null : event.target.value,
              secondaryGenreTermIds: selection.secondaryGenreTermIds.filter(
                (termId) => termId !== event.target.value,
              ),
            })
          }
          value={selection.primaryGenreTermId ?? ''}
        >
          <option value="">未指定</option>
          {termOptions('narrative.genre').map((term) => (
            <option key={term.termId} value={term.termId}>
              {term.label}
            </option>
          ))}
        </select>
      </label>
      <MultiTermSelect
        label="辅助题材"
        onChange={(secondaryGenreTermIds) => setSelection({ ...selection, secondaryGenreTermIds })}
        options={termOptions('narrative.genre').filter(
          (term) => term.termId !== selection.primaryGenreTermId,
        )}
        value={selection.secondaryGenreTermIds}
      />
      <MultiTermSelect
        label="叙事场域"
        onChange={(settingTermIds) => setSelection({ ...selection, settingTermIds })}
        options={termOptions('narrative.setting')}
        value={selection.settingTermIds}
      />
      <MultiTermSelect
        label="叙事基调"
        onChange={(toneTermIds) => setSelection({ ...selection, toneTermIds })}
        options={termOptions('narrative.tone')}
        value={selection.toneTermIds}
      />
      <label className="create-control classification-control--wide">
        <span>确认理由</span>
        <input
          maxLength={500}
          onChange={(event) => setReason(event.target.value)}
          required
          value={reason}
        />
      </label>
      <div className="classification-status classification-control--wide" role="status">
        <Tags aria-hidden="true" size={16} />
        {current === null ? (
          <span>首次确认将创建正式 v1，并锁定当前 Vocabulary Release。</span>
        ) : (
          <span>
            当前 v{current.version} · 最近影响 {current.impactAssessment.items.length} 项，其中{' '}
            {current.impactAssessment.items.filter((item) => item.requiresReview).length} 项需要复核
          </span>
        )}
      </div>
      {error === null ? null : (
        <p className="classification-error classification-control--wide" role="alert">
          {error}
        </p>
      )}
      <div className="narrative-form__actions classification-control--wide">
        <button className="primary-button" disabled={saving} type="submit">
          {saving ? '保存中' : current === null ? '确认分类版本' : '创建修订版本'}
        </button>
      </div>
    </form>
  );
}

function TermSelect({
  label,
  onChange,
  options,
  value,
}: {
  readonly label: string;
  readonly onChange: (value: string) => void;
  readonly options: readonly ClassificationTermDefinition[];
  readonly value: string;
}) {
  return (
    <label className="create-control">
      <span>{label}</span>
      <select onChange={(event) => onChange(event.target.value)} value={value}>
        {options.map((term) => (
          <option key={term.termId} value={term.termId}>
            {term.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function MultiTermSelect({
  label,
  onChange,
  options,
  value,
}: {
  readonly label: string;
  readonly onChange: (value: string[]) => void;
  readonly options: readonly ClassificationTermDefinition[];
  readonly value: readonly string[];
}) {
  return (
    <label className="create-control classification-multi-select">
      <span>{label}（可多选）</span>
      <select
        multiple
        onChange={(event) =>
          onChange(Array.from(event.currentTarget.selectedOptions, (option) => option.value))
        }
        size={4}
        value={[...value]}
      >
        {options.map((term) => (
          <option key={term.termId} value={term.termId}>
            {term.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function emptyNarrativeClassification(): NarrativeClassificationSelection {
  return {
    primaryGenreTermId: null,
    secondaryGenreTermIds: [],
    settingTermIds: [],
    storyEraTermId: 'nos.narrative.era.unspecified',
    toneTermIds: [],
    worldModeTermId: 'nos.narrative.world.unspecified',
  };
}
