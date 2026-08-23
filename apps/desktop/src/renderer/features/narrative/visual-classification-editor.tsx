import { Palette, ShieldCheck } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';

import {
  VISUAL_CREATIVE_VOCABULARY_RELEASE_ID,
  type ClassificationDimensionId,
  type ClassificationTermDefinition,
  type CreativeClassificationSnapshot,
  type VisualClassificationCollection,
  type VisualClassificationSelection,
} from '@narrativeos/contracts';

interface VisualClassificationEditorProps {
  readonly onSaved: () => Promise<void>;
  readonly projectId: string;
  readonly snapshot: CreativeClassificationSnapshot;
}

export function VisualClassificationEditor({
  onSaved,
  projectId,
  snapshot,
}: VisualClassificationEditorProps) {
  const current = snapshot.visual.state === 'ready' ? snapshot.visual.currentClassification : null;
  const [collection, setCollection] = useState<VisualClassificationCollection | null>(null);
  const [deliveryBriefReleaseId, setDeliveryBriefReleaseId] = useState<string | null>(null);
  const [scriptReleaseId, setScriptReleaseId] = useState<string | null>(null);
  const [selection, setSelection] = useState<VisualClassificationSelection>(
    current?.selection ?? emptyVisualClassification(),
  );
  const [reason, setReason] = useState('确认视觉分类方向。');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);

  const load = useCallback(async (): Promise<void> => {
    setLoading(true);
    try {
      const [visual, delivery, scripts] = await Promise.all([
        window.narrativeOS.production.getVisualClassification({
          projectId,
          visualClassificationVersionId: null,
        }),
        window.narrativeOS.projects.getDeliveryBriefs({
          deliveryBriefReleaseId: null,
          projectId,
        }),
        window.narrativeOS.narrative.getScriptReleases({
          projectId,
          scriptReleaseId: null,
        }),
      ]);
      setCollection(visual);
      setDeliveryBriefReleaseId(delivery.currentReleaseId);
      setScriptReleaseId(scripts.currentReleaseId);
      setError(false);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (deliveryBriefReleaseId === null || scriptReleaseId === null) return;
    setSaving(true);
    setError(false);
    try {
      await window.narrativeOS.production.setVisualClassification({
        deliveryBriefReleaseId,
        expectedCurrentVersionId: current?.visualClassificationVersionId ?? null,
        idempotencyKey: crypto.randomUUID(),
        projectId,
        reason,
        scriptReleaseId,
        selection,
        vocabularyReleaseId: VISUAL_CREATIVE_VOCABULARY_RELEASE_ID,
      });
      await onSaved();
      await load();
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  }

  const terms = collection?.vocabularyRelease.terms ?? [];
  const termOptions = (
    dimensionId: ClassificationDimensionId,
  ): readonly ClassificationTermDefinition[] =>
    terms.filter((term) => term.dimensionId === dimensionId && term.status === 'published');
  const upstreamReady = deliveryBriefReleaseId !== null && scriptReleaseId !== null;

  return (
    <form
      className="classification-form visual-classification-form"
      onSubmit={(event) => void submit(event)}
    >
      <div className="section-heading classification-control--wide">
        <div>
          <h4>Production · 视觉实现分类</h4>
          <p>只保存高层媒介与风格方向；具体颜色、材质、光照和 Look 由 Visual Bible 管理。</p>
        </div>
        <span>{collection?.vocabularyRelease.vocabularyReleaseId ?? '读取词汇中'}</span>
      </div>

      <VisualTermSelect
        label="视觉媒介"
        options={termOptions('visual.medium')}
        value={selection.visualMediumTermId}
        onChange={(visualMediumTermId) => setSelection({ ...selection, visualMediumTermId })}
      />
      <VisualTermSelect
        label="写实程度"
        options={termOptions('visual.realism_level')}
        value={selection.realismLevelTermId}
        onChange={(realismLevelTermId) => setSelection({ ...selection, realismLevelTermId })}
      />
      <VisualMultiTermSelect
        label="风格家族"
        options={termOptions('visual.style_family')}
        value={selection.styleFamilyTermIds}
        onChange={(styleFamilyTermIds) => setSelection({ ...selection, styleFamilyTermIds })}
      />
      <VisualMultiTermSelect
        label="渲染技法"
        options={termOptions('visual.render_technique')}
        value={selection.renderTechniqueTermIds}
        onChange={(renderTechniqueTermIds) =>
          setSelection({ ...selection, renderTechniqueTermIds })
        }
      />
      <VisualMultiTermSelect
        label="运动风格"
        options={termOptions('visual.motion_style')}
        value={selection.motionStyleTermIds}
        onChange={(motionStyleTermIds) => setSelection({ ...selection, motionStyleTermIds })}
      />
      <VisualMultiTermSelect
        label="色调情绪"
        options={termOptions('visual.palette_mood')}
        value={selection.paletteMoodTermIds}
        onChange={(paletteMoodTermIds) => setSelection({ ...selection, paletteMoodTermIds })}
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
        {upstreamReady ? (
          <ShieldCheck aria-hidden="true" size={16} />
        ) : (
          <Palette aria-hidden="true" size={16} />
        )}
        <span>
          {loading
            ? '正在读取当前 Delivery Brief 与 Script Release。'
            : upstreamReady
              ? `将锁定 Delivery ${shortId(deliveryBriefReleaseId)} 与 Script ${shortId(scriptReleaseId)}；不会改写故事事实。`
              : '请先在发布中心完成当前 DeliveryBriefRelease 与 ScriptRelease。'}
        </span>
      </div>
      {current === null ? null : (
        <div className="classification-status classification-control--wide">
          <Palette aria-hidden="true" size={16} />
          <span>
            当前正式 v{current.version} · {shortId(current.visualClassificationVersionId)} ·{' '}
            {current.changeSet.changeItems.length} 个变化维度 ·{' '}
            {current.impactAssessment.items.length} 个影响范围
          </span>
        </div>
      )}
      {collection !== null && collection.items.length > 0 ? (
        <details className="classification-history classification-control--wide">
          <summary>视觉分类历史（{collection.items.length}）</summary>
          <ol>
            {collection.items.map((item) => (
              <li key={item.visualClassificationVersionId}>
                <div>
                  <strong>
                    v{item.version}
                    {item.visualClassificationVersionId === collection.currentVersionId
                      ? ' · 当前'
                      : ''}
                  </strong>
                  <span>{formatTimestamp(item.createdAt)}</span>
                </div>
                <p>{item.reason}</p>
                <small>
                  Delivery {shortId(item.deliveryBriefReleaseId)} · Script{' '}
                  {shortId(item.scriptReleaseId)} · {item.changeSet.changeItems.length} 个变化维度 ·{' '}
                  {item.impactAssessment.items.length} 个影响范围
                </small>
              </li>
            ))}
          </ol>
        </details>
      ) : null}
      {error ? (
        <p className="classification-error classification-control--wide" role="alert">
          视觉分类未能保存或读取；请检查上游发布与选择后重试。
        </p>
      ) : null}
      <div className="narrative-form__actions classification-control--wide">
        <button
          className="primary-button"
          disabled={!upstreamReady || loading || saving || terms.length === 0}
          type="submit"
        >
          {saving ? '确认中' : current === null ? '确认首版视觉分类' : '创建新视觉分类版本'}
        </button>
      </div>
    </form>
  );
}

function VisualTermSelect({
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

function VisualMultiTermSelect({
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
      <span>{label}</span>
      <select
        multiple
        onChange={(event) =>
          onChange([...event.currentTarget.selectedOptions].map((option) => option.value))
        }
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

function emptyVisualClassification(): VisualClassificationSelection {
  return {
    motionStyleTermIds: [],
    paletteMoodTermIds: [],
    realismLevelTermId: 'nos.visual.realism.unspecified',
    renderTechniqueTermIds: [],
    styleFamilyTermIds: [],
    visualMediumTermId: 'nos.visual.medium.unspecified',
  };
}

function shortId(value: string | null): string {
  return value === null ? '未发布' : value.slice(0, 8);
}

function formatTimestamp(value: string): string {
  return value.slice(0, 16).replace('T', ' ');
}
