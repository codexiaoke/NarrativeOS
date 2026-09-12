import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  deliveryClassificationSelectionSchema,
  projectSettingsPatchSchema,
  type DeliveryClassificationSelection,
  type ProjectSettings,
  type ProjectDetails,
  type ProjectUpdateSettingsRequest,
  type ProjectUpdateSettingsResult,
} from '@narrativeos/contracts';
import {
  aspectRatioLabels,
  contentFormLabels,
  languageLabels,
  platformLabels,
  privacyLabels,
  qualityLabels,
  rightsLabels,
} from './project-presentation';

export interface ProjectSettingsBridge {
  getSettings(projectId: string): Promise<ProjectSettings>;
  updateSettings(
    input: ProjectUpdateSettingsRequest['payload'],
  ): Promise<ProjectUpdateSettingsResult>;
}
const selections = [
  ['contentFormTermId', '内容形态', contentFormLabels],
  ['primaryPlatform', '主要平台', platformLabels],
  ['language', '语言', languageLabels],
  ['aspectRatio', '画幅比例', aspectRatioLabels],
  ['quality', '质量目标', qualityLabels],
  ['privacy', '隐私模式', privacyLabels],
  ['rights', '权利状态', rightsLabels],
] as const;
export function ProjectSettingsCard({
  bridge,
  projectId,
  contentRevision = 0,
  onSaved,
}: {
  readonly bridge: ProjectSettingsBridge;
  readonly projectId: string;
  readonly contentRevision?: number;
  readonly onSaved: (project: ProjectDetails) => void;
}) {
  const [current, setCurrent] = useState<ProjectSettings>();
  const [draft, setDraft] = useState<{
    name: string;
    deliveryClassification: DeliveryClassificationSelection;
  }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const pending = useRef<{
    fingerprint: string;
    input: ProjectUpdateSettingsRequest['payload'];
  } | null>(null);
  const generation = useRef(0);
  const getSettings = bridge.getSettings;
  useEffect(() => {
    if (draft !== undefined) return;
    let active = true;
    const request = ++generation.current;
    void getSettings(projectId).then(
      (value) => {
        if (active && request === generation.current) {
          setCurrent(value);
          setError(null);
        }
      },
      (failure) => {
        if (active && request === generation.current)
          setError(failure instanceof Error ? failure.message : '读取失败');
      },
    );
    return () => {
      active = false;
      generation.current += 1;
    };
  }, [getSettings, projectId, contentRevision, reload, draft]);
  async function edit() {
    generation.current += 1;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const value = await bridge.getSettings(projectId);
      setCurrent(value);
      setDraft({ name: value.project.name, deliveryClassification: selection(value) });
      pending.current = null;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '读取失败');
    } finally {
      setBusy(false);
    }
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!current || !draft || busy) return;
    const original = selection(current);
    const delivery = Object.fromEntries(
      Object.entries(draft.deliveryClassification).filter(
        ([key, value]) =>
          JSON.stringify(value) !== JSON.stringify(original[key as keyof typeof original]),
      ),
    );
    const parsed = projectSettingsPatchSchema.safeParse({
      ...(draft.name.trim() === current.project.name ? {} : { name: draft.name }),
      ...(Object.keys(delivery).length ? { deliveryClassification: delivery } : {}),
    });
    if (!parsed.success) {
      setError('请检查项目名称和规格，至少修改一项后保存。');
      return;
    }
    const base = {
      projectId,
      patch: parsed.data,
      expectedRevision: current.revision,
      expectedCreativeBriefRevision: current.project.creativeBrief?.revision ?? 0,
      expectedDeliveryClassificationVersionId:
        current.project.deliveryClassification.deliveryClassificationVersionId,
    };
    const fingerprint = JSON.stringify(base);
    if (pending.current?.fingerprint !== fingerprint)
      pending.current = { fingerprint, input: { ...base, idempotencyKey: crypto.randomUUID() } };
    setBusy(true);
    setError(null);
    try {
      const result = await bridge.updateSettings(pending.current.input);
      setCurrent(result);
      setDraft(undefined);
      setNotice(result.notice);
      onSaved(result.project);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '保存失败，请重试');
    } finally {
      setBusy(false);
    }
  }
  const values = draft?.deliveryClassification ?? (current ? selection(current) : undefined);
  return (
    <section aria-label="项目基础信息" className="project-brief-card">
      <header>
        <h3>基础信息</h3>
        {!draft && (
          <button
            type="button"
            className="create-project-button create-project-button--secondary"
            disabled={busy}
            onClick={() => {
              void edit();
            }}
          >
            编辑基础信息
          </button>
        )}
      </header>
      <p className="project-brief-hint">
        修改规格后，后续创作将使用新规格。已有故事、剧本和发布版本保留，需要另行核对或调整。
      </p>
      {error && (
        <div role="alert" className="create-project-error">
          {error}
          {error.includes('CONFLICT') && <p>请取消编辑后重新读取最新资料，再应用你的修改。</p>}
          {!draft && (
            <button type="button" onClick={() => setReload((n) => n + 1)}>
              重新读取
            </button>
          )}
        </div>
      )}
      {notice && (
        <p role="status" className="project-brief-hint">
          {notice}
        </p>
      )}
      {draft && values ? (
        <form
          onSubmit={(event) => {
            void save(event);
          }}
        >
          <fieldset className="create-project-fieldset" disabled={busy}>
            <legend>项目名称与规格</legend>
            <div className="create-project-grid">
              <label className="create-project-control create-project-control--wide">
                <span>项目名称</span>
                <input
                  required
                  maxLength={80}
                  value={draft.name}
                  onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                />
              </label>
              {selections.map(([key, label, options]) => (
                <label className="create-project-control" key={key}>
                  <span>{label}</span>
                  <select
                    value={values[key]}
                    onChange={(event) =>
                      setDraft({
                        ...draft,
                        deliveryClassification: { ...values, [key]: event.target.value },
                      })
                    }
                  >
                    {Object.entries(options).map(([value, text]) => (
                      <option key={value} value={value}>
                        {text}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              <label className="create-project-control">
                <span>作品结构</span>
                <select
                  value={values.structure.kind}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      deliveryClassification: {
                        ...values,
                        structure:
                          event.target.value === 'single'
                            ? {
                                kind: 'single',
                                targetDurationSeconds:
                                  values.structure.kind === 'series'
                                    ? values.structure.targetEpisodeDurationSeconds
                                    : 60,
                              }
                            : {
                                kind: 'series',
                                targetEpisodeCount: 1,
                                targetEpisodeDurationSeconds:
                                  values.structure.kind === 'single'
                                    ? Math.min(3600, values.structure.targetDurationSeconds)
                                    : 90,
                              },
                      },
                    })
                  }
                >
                  <option value="series">系列</option>
                  <option value="single">单部</option>
                </select>
              </label>
              {values.structure.kind === 'series' ? (
                <>
                  <label className="create-project-control">
                    <span>目标集数</span>
                    <input
                      type="number"
                      required
                      min={1}
                      max={1000}
                      value={values.structure.targetEpisodeCount}
                      onChange={(event) => {
                        if (values.structure.kind === 'series')
                          setDraft({
                            ...draft,
                            deliveryClassification: {
                              ...values,
                              structure: {
                                ...values.structure,
                                targetEpisodeCount: Number(event.target.value),
                              },
                            },
                          });
                      }}
                    />
                  </label>
                  <label className="create-project-control">
                    <span>每集时长（秒）</span>
                    <input
                      type="number"
                      required
                      min={15}
                      max={3600}
                      value={values.structure.targetEpisodeDurationSeconds}
                      onChange={(event) => {
                        if (values.structure.kind === 'series')
                          setDraft({
                            ...draft,
                            deliveryClassification: {
                              ...values,
                              structure: {
                                ...values.structure,
                                targetEpisodeDurationSeconds: Number(event.target.value),
                              },
                            },
                          });
                      }}
                    />
                  </label>
                </>
              ) : (
                <label className="create-project-control">
                  <span>总时长（秒）</span>
                  <input
                    type="number"
                    required
                    min={15}
                    max={14400}
                    value={values.structure.targetDurationSeconds}
                    onChange={(event) =>
                      setDraft({
                        ...draft,
                        deliveryClassification: {
                          ...values,
                          structure: {
                            kind: 'single',
                            targetDurationSeconds: Number(event.target.value),
                          },
                        },
                      })
                    }
                  />
                </label>
              )}
            </div>
          </fieldset>
          <div className="project-brief-actions">
            <button
              className="create-project-button create-project-button--primary"
              disabled={busy}
              type="submit"
            >
              {busy ? '正在保存…' : '保存基础信息'}
            </button>
            <button
              className="create-project-button create-project-button--secondary"
              disabled={busy}
              type="button"
              onClick={() => {
                setDraft(undefined);
                setError(null);
                setReload((n) => n + 1);
              }}
            >
              取消编辑
            </button>
          </div>
        </form>
      ) : current && values ? (
        <dl className="project-brief-summary">
          <div>
            <dt>项目名称</dt>
            <dd>{current.project.name}</dd>
          </div>
          {selections.map(([key, label, options]) => (
            <div key={key}>
              <dt>{label}</dt>
              <dd>{(options as Readonly<Record<string, string>>)[values[key]]}</dd>
            </div>
          ))}
          <div>
            <dt>作品结构</dt>
            <dd>
              {values.structure.kind === 'series'
                ? `${values.structure.targetEpisodeCount} 集 · 每集 ${values.structure.targetEpisodeDurationSeconds} 秒`
                : `单部 · ${values.structure.targetDurationSeconds} 秒`}
            </dd>
          </div>
        </dl>
      ) : (
        <p>正在读取基础信息…</p>
      )}
    </section>
  );
}
function selection(current: ProjectSettings): DeliveryClassificationSelection {
  return deliveryClassificationSelectionSchema.parse(
    Object.fromEntries(
      Object.keys(deliveryClassificationSelectionSchema.shape).map((key) => [
        key,
        current.project.deliveryClassification[
          key as keyof typeof current.project.deliveryClassification
        ],
      ]),
    ),
  );
}
