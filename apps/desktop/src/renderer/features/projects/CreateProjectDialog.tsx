import { normalizeProjectCreativeBrief, projectCreativeBriefSchema } from '@narrativeos/contracts';
import {
  ProjectCreativeBriefFields,
  ProjectCreativeBriefSummary,
} from './ProjectCreativeBriefFields';
import { useEffect, useRef, useState, type FormEvent } from 'react';

import type { DeliveryClassificationSelection, ProjectCreateRequest } from '@narrativeos/contracts';

import {
  aspectRatioLabels,
  contentFormLabels,
  languageLabels,
  platformLabels,
  privacyLabels,
  qualityLabels,
  rightsLabels,
} from './project-presentation';

export type ProjectCreationDraft = Omit<ProjectCreateRequest['payload'], 'idempotencyKey'>;

interface CreateProjectDialogProps {
  readonly creating: boolean;
  readonly error: string | null;
  readonly onCancel: () => void;
  readonly onCreate: (draft: ProjectCreationDraft) => void;
}

const steps = ['项目目标', '内容规格', '创作简报', '生产与隐私'] as const;

const defaultDeliveryClassification: DeliveryClassificationSelection = {
  aspectRatio: '9:16',
  contentFormTermId: 'nos.delivery.form.dynamic_comic',
  language: 'zh-CN',
  primaryPlatform: 'douyin',
  privacy: 'cloud-allowed',
  quality: 'standard',
  rights: 'original',
  structure: {
    kind: 'series',
    targetEpisodeCount: 24,
    targetEpisodeDurationSeconds: 90,
  },
};

export function CreateProjectDialog({
  creating,
  error,
  onCancel,
  onCreate,
}: CreateProjectDialogProps) {
  const [step, setStep] = useState(0);
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (body.current !== null) body.current.scrollTop = 0;
  }, [step]);
  const [name, setName] = useState('');
  const [creativeBrief, setCreativeBrief] = useState(() => projectCreativeBriefSchema.parse({}));
  const [deliveryClassification, setDeliveryClassification] =
    useState<DeliveryClassificationSelection>(defaultDeliveryClassification);

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !creating) onCancel();
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [creating, onCancel]);

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (step < steps.length - 1) {
      setStep((current) => current + 1);
      return;
    }
    const normalizedBrief = normalizeProjectCreativeBrief(creativeBrief);
    onCreate({
      ...(normalizedBrief === undefined ? {} : { creativeBrief: normalizedBrief }),
      creationSource: 'blank',
      deliveryClassification,
      name: name.trim(),
    });
  }

  return (
    <div className="project-dialog-backdrop">
      <section
        aria-labelledby="create-project-kicker create-project-title"
        aria-modal="true"
        className="create-project-dialog"
        role="dialog"
      >
        <header className="create-project-dialog__header">
          <div>
            <span id="create-project-kicker">新建项目</span>
            <h2 id="create-project-title">{steps[step]}</h2>
          </div>
          <span className="create-project-dialog__count">
            {step + 1} / {steps.length}
          </span>
        </header>

        <ol aria-label="创建进度" className="create-project-steps">
          {steps.map((label, index) => (
            <li className={index <= step ? 'is-active' : ''} key={label}>
              <span>{index + 1}</span>
              {label}
            </li>
          ))}
        </ol>

        <form onSubmit={submit}>
          <div className="create-project-dialog__body" ref={body}>
            {step === 0 && (
              <fieldset className="create-project-fieldset">
                <legend>告诉 NarrativeOS 要创建什么</legend>
                <p>项目目标会成为故事、剧本与分镜的统一生产基线。</p>
                <div className="create-project-grid">
                  <label
                    className="create-project-control create-project-control--wide"
                    htmlFor="project-name"
                  >
                    <span>项目名称</span>
                    <input
                      autoFocus
                      id="project-name"
                      maxLength={80}
                      onChange={(event) => setName(event.target.value)}
                      placeholder="例如：雾城来信"
                      required
                      value={name}
                    />
                  </label>
                  <SelectControl
                    id="project-content-form"
                    label="内容形态"
                    onChange={(contentFormTermId) =>
                      setDeliveryClassification((current) => ({ ...current, contentFormTermId }))
                    }
                    options={contentFormLabels}
                    value={deliveryClassification.contentFormTermId}
                  />
                  <SelectControl
                    id="project-platform"
                    label="主发布平台"
                    onChange={(primaryPlatform) =>
                      setDeliveryClassification((current) => ({ ...current, primaryPlatform }))
                    }
                    options={platformLabels}
                    value={deliveryClassification.primaryPlatform}
                  />
                  <SelectControl
                    id="project-language"
                    label="主要语言"
                    onChange={(language) =>
                      setDeliveryClassification((current) => ({ ...current, language }))
                    }
                    options={languageLabels}
                    value={deliveryClassification.language}
                  />
                </div>
              </fieldset>
            )}

            {step === 1 && (
              <fieldset className="create-project-fieldset">
                <legend>设定成片规格</legend>
                <p>系统会用这些数字检查故事覆盖、分集剧本和最终分镜是否完整。</p>
                <div className="create-project-grid">
                  <SelectControl
                    id="project-aspect-ratio"
                    label="主画幅"
                    onChange={(aspectRatio) =>
                      setDeliveryClassification((current) => ({ ...current, aspectRatio }))
                    }
                    options={aspectRatioLabels}
                    value={deliveryClassification.aspectRatio}
                  />
                  <div className="create-project-control">
                    <span>作品结构</span>
                    <div aria-label="作品结构" className="create-project-segmented" role="group">
                      <button
                        aria-pressed={deliveryClassification.structure.kind === 'single'}
                        onClick={() =>
                          setDeliveryClassification((current) => ({
                            ...current,
                            structure:
                              current.structure.kind === 'single'
                                ? current.structure
                                : { kind: 'single', targetDurationSeconds: 180 },
                          }))
                        }
                        type="button"
                      >
                        单篇
                      </button>
                      <button
                        aria-pressed={deliveryClassification.structure.kind === 'series'}
                        onClick={() =>
                          setDeliveryClassification((current) => ({
                            ...current,
                            structure:
                              current.structure.kind === 'series'
                                ? current.structure
                                : {
                                    kind: 'series',
                                    targetEpisodeCount: 24,
                                    targetEpisodeDurationSeconds: 90,
                                  },
                          }))
                        }
                        type="button"
                      >
                        系列
                      </button>
                    </div>
                  </div>
                  {deliveryClassification.structure.kind === 'single' ? (
                    <NumberControl
                      id="project-duration"
                      label="目标时长（秒）"
                      max={14_400}
                      min={15}
                      onChange={(targetDurationSeconds) =>
                        setDeliveryClassification((current) => ({
                          ...current,
                          structure: { kind: 'single', targetDurationSeconds },
                        }))
                      }
                      value={deliveryClassification.structure.targetDurationSeconds}
                    />
                  ) : (
                    <>
                      <NumberControl
                        id="project-episode-count"
                        label="目标集数"
                        max={1_000}
                        min={1}
                        onChange={(targetEpisodeCount) =>
                          setDeliveryClassification((current) => ({
                            ...current,
                            structure:
                              current.structure.kind === 'series'
                                ? { ...current.structure, targetEpisodeCount }
                                : current.structure,
                          }))
                        }
                        value={deliveryClassification.structure.targetEpisodeCount}
                      />
                      <NumberControl
                        id="project-episode-duration"
                        label="单集时长（秒）"
                        max={3_600}
                        min={15}
                        onChange={(targetEpisodeDurationSeconds) =>
                          setDeliveryClassification((current) => ({
                            ...current,
                            structure:
                              current.structure.kind === 'series'
                                ? { ...current.structure, targetEpisodeDurationSeconds }
                                : current.structure,
                          }))
                        }
                        value={deliveryClassification.structure.targetEpisodeDurationSeconds}
                      />
                    </>
                  )}
                </div>
              </fieldset>
            )}

            {step === 2 && (
              <div>
                <p className="project-brief-hint">
                  以下全部选填，可直接下一步。保存后，AI
                  会参考这些要求创作；你也可以在项目空间随时编辑。
                </p>
                <ProjectCreativeBriefFields
                  value={creativeBrief}
                  onChange={setCreativeBrief}
                  disabled={creating}
                />
              </div>
            )}
            {step === 3 && (
              <fieldset className="create-project-fieldset">
                <legend>确认生产与数据策略</legend>
                <p>当前默认模型运行在云端；选择“仅限本地”后，云端生成会被阻止。</p>
                <div className="create-project-grid">
                  <SelectControl
                    id="project-quality"
                    label="质量档位"
                    onChange={(quality) =>
                      setDeliveryClassification((current) => ({ ...current, quality }))
                    }
                    options={qualityLabels}
                    value={deliveryClassification.quality}
                  />
                  <SelectControl
                    id="project-privacy"
                    label="隐私策略"
                    onChange={(privacy) =>
                      setDeliveryClassification((current) => ({ ...current, privacy }))
                    }
                    options={privacyLabels}
                    value={deliveryClassification.privacy}
                  />
                  <SelectControl
                    id="project-rights"
                    label="权利声明"
                    onChange={(rights) =>
                      setDeliveryClassification((current) => ({ ...current, rights }))
                    }
                    options={rightsLabels}
                    value={deliveryClassification.rights}
                  />
                  <div className="create-project-summary" aria-label="项目创建摘要">
                    <strong>{name.trim()}</strong>
                    <span>
                      {deliveryClassification.structure.kind === 'series'
                        ? `${deliveryClassification.structure.targetEpisodeCount} 集 · 每集 ${deliveryClassification.structure.targetEpisodeDurationSeconds} 秒`
                        : `单篇 · ${deliveryClassification.structure.targetDurationSeconds} 秒`}
                    </span>
                    <span>{privacyLabels[deliveryClassification.privacy]}</span>
                    <ProjectCreativeBriefSummary value={creativeBrief} />
                  </div>
                </div>
              </fieldset>
            )}
            {error !== null && (
              <div className="create-project-error" role="alert">
                {error}
              </div>
            )}
          </div>

          <footer className="create-project-dialog__actions">
            <button
              className="create-project-button create-project-button--secondary"
              disabled={creating}
              onClick={step === 0 ? onCancel : () => setStep((current) => current - 1)}
              type="button"
            >
              {step === 0 ? '取消' : '上一步'}
            </button>
            <button
              className="create-project-button create-project-button--primary"
              disabled={creating || name.trim() === ''}
              type="submit"
            >
              {creating ? '正在创建…' : step === steps.length - 1 ? '创建项目' : '下一步'}
            </button>
          </footer>
        </form>
      </section>
    </div>
  );
}

function SelectControl<T extends string>({
  id,
  label,
  onChange,
  options,
  value,
}: {
  readonly id: string;
  readonly label: string;
  readonly onChange: (value: T) => void;
  readonly options: Readonly<Record<T, string>>;
  readonly value: T;
}) {
  return (
    <label className="create-project-control" htmlFor={id}>
      <span>{label}</span>
      <select id={id} onChange={(event) => onChange(event.target.value as T)} value={value}>
        {(Object.entries(options) as [T, string][]).map(([optionValue, optionLabel]) => (
          <option key={optionValue} value={optionValue}>
            {optionLabel}
          </option>
        ))}
      </select>
    </label>
  );
}

function NumberControl({
  id,
  label,
  max,
  min,
  onChange,
  value,
}: {
  readonly id: string;
  readonly label: string;
  readonly max: number;
  readonly min: number;
  readonly onChange: (value: number) => void;
  readonly value: number;
}) {
  return (
    <label className="create-project-control" htmlFor={id}>
      <span>{label}</span>
      <input
        id={id}
        inputMode="numeric"
        max={max}
        min={min}
        onChange={(event) => {
          if (Number.isFinite(event.currentTarget.valueAsNumber)) {
            onChange(event.currentTarget.valueAsNumber);
          }
        }}
        required
        type="number"
        value={value}
      />
    </label>
  );
}
