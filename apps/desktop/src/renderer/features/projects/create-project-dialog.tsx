import {
  ArchiveRestore,
  BookOpenText,
  Copy,
  FilePlus2,
  FileText,
  LayoutTemplate,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';

import type { ProjectBaseline, ProjectCreateRequest } from '@narrativeos/contracts';

import {
  aspectRatioLabels,
  contentTypeLabels,
  languageLabels,
  platformLabels,
  privacyLabels,
  qualityLabels,
  rightsLabels,
} from './project-presentation';

export type ProjectCreationDraft = Omit<ProjectCreateRequest['payload'], 'idempotencyKey'>;

interface CreateProjectDialogProps {
  readonly creating: boolean;
  readonly onCancel: () => void;
  readonly onCreate: (draft: ProjectCreationDraft) => void;
}

const steps = ['创建方式', '项目目标', '生产基线'] as const;
const sourceOptions = [
  {
    description: '从基础配置开始',
    icon: FilePlus2,
    label: '空白项目',
    ready: true,
  },
  { description: '从小说提取', icon: BookOpenText, label: '导入小说', ready: false },
  { description: '从剧本解析', icon: FileText, label: '导入剧本', ready: false },
  { description: '使用预设流程', icon: LayoutTemplate, label: '项目模板', ready: false },
  { description: '恢复项目包', icon: ArchiveRestore, label: '恢复备份', ready: false },
  { description: '复用已有配置', icon: Copy, label: '复制项目', ready: false },
] as const;

const defaultBaseline: ProjectBaseline = {
  aspectRatio: '9:16',
  contentType: 'dynamic-comic',
  language: 'zh-CN',
  primaryPlatform: 'douyin',
  privacy: 'local-only',
  quality: 'standard',
  rights: 'original',
  structure: {
    kind: 'series',
    targetEpisodeCount: 24,
    targetEpisodeDurationSeconds: 90,
  },
};

export function CreateProjectDialog({ creating, onCancel, onCreate }: CreateProjectDialogProps) {
  const [step, setStep] = useState(0);
  const [name, setName] = useState('');
  const [baseline, setBaseline] = useState<ProjectBaseline>(defaultBaseline);

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();

    if (step < steps.length - 1) {
      setStep((current) => current + 1);
      return;
    }

    onCreate({ baseline, creationSource: 'blank', name: name.trim() });
  }

  return (
    <div className="dialog-backdrop">
      <section
        aria-labelledby="create-project-title"
        aria-modal="true"
        className="create-project-dialog"
        role="dialog"
      >
        <header className="create-project-dialog__header">
          <div>
            <span>新建项目</span>
            <h2 id="create-project-title">{steps[step]}</h2>
          </div>
          <span className="create-project-dialog__count">{step + 1} / 3</span>
        </header>

        <ol className="create-steps" aria-label="创建进度">
          {steps.map((label, index) => (
            <li className={index <= step ? 'is-active' : ''} key={label}>
              <span>{index + 1}</span>
              {label}
            </li>
          ))}
        </ol>

        <form onSubmit={submit}>
          <div className="create-project-dialog__body">
            {step === 0 ? <SourceStep /> : null}
            {step === 1 ? (
              <TargetStep
                baseline={baseline}
                name={name}
                onBaselineChange={setBaseline}
                onNameChange={setName}
              />
            ) : null}
            {step === 2 ? (
              <BaselineStep baseline={baseline} onBaselineChange={setBaseline} />
            ) : null}
          </div>

          <footer className="create-project-dialog__actions">
            <button
              className="secondary-button"
              onClick={step === 0 ? onCancel : () => setStep((current) => current - 1)}
              type="button"
            >
              {step === 0 ? '取消' : '上一步'}
            </button>
            <button className="primary-button" disabled={creating} type="submit">
              {step === steps.length - 1 ? '创建项目' : '下一步'}
            </button>
          </footer>
        </form>
      </section>
    </div>
  );
}

function SourceStep() {
  return (
    <fieldset className="create-fieldset">
      <legend>选择创建方式</legend>
      <p>首版支持空白项目，导入与复用能力将逐步开放。</p>
      <div className="source-option-grid">
        {sourceOptions.map((option) => {
          const Icon = option.icon;

          return (
            <button
              aria-pressed={option.ready}
              className={`source-option${option.ready ? ' is-selected' : ''}`}
              disabled={!option.ready}
              key={option.label}
              type="button"
            >
              <Icon aria-hidden="true" size={19} />
              <span>
                <strong>{option.label}</strong>
                <small>{option.ready ? option.description : '即将支持'}</small>
              </span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

function TargetStep({
  baseline,
  name,
  onBaselineChange,
  onNameChange,
}: {
  readonly baseline: ProjectBaseline;
  readonly name: string;
  readonly onBaselineChange: (baseline: ProjectBaseline) => void;
  readonly onNameChange: (name: string) => void;
}) {
  return (
    <fieldset className="create-fieldset">
      <legend>明确项目目标</legend>
      <p>这些信息用于建立项目默认生产配置。</p>
      <div className="create-form-grid">
        <label className="create-control create-control--wide" htmlFor="project-name">
          <span>项目名称</span>
          <input
            autoFocus
            id="project-name"
            maxLength={80}
            onChange={(event) => onNameChange(event.target.value)}
            placeholder="例如：星海计划"
            required
            value={name}
          />
        </label>
        <SelectControl
          id="project-content-type"
          label="内容形态"
          onChange={(contentType) => onBaselineChange({ ...baseline, contentType })}
          options={contentTypeLabels}
          value={baseline.contentType}
        />
        <SelectControl
          id="project-platform"
          label="主平台"
          onChange={(primaryPlatform) => onBaselineChange({ ...baseline, primaryPlatform })}
          options={platformLabels}
          value={baseline.primaryPlatform}
        />
        <SelectControl
          id="project-language"
          label="主要语言"
          onChange={(language) => onBaselineChange({ ...baseline, language })}
          options={languageLabels}
          value={baseline.language}
        />
      </div>
    </fieldset>
  );
}

function BaselineStep({
  baseline,
  onBaselineChange,
}: {
  readonly baseline: ProjectBaseline;
  readonly onBaselineChange: (baseline: ProjectBaseline) => void;
}) {
  const structure = baseline.structure;

  return (
    <fieldset className="create-fieldset">
      <legend>设定生产基线</legend>
      <p>后续生成与导出将以此为默认约束。</p>
      <div className="create-form-grid">
        <SelectControl
          id="project-aspect-ratio"
          label="主画幅"
          onChange={(aspectRatio) => onBaselineChange({ ...baseline, aspectRatio })}
          options={aspectRatioLabels}
          value={baseline.aspectRatio}
        />
        <div className="create-control">
          <span>作品结构</span>
          <div className="segmented-control" role="group" aria-label="作品结构">
            <button
              aria-pressed={structure.kind === 'single'}
              onClick={() =>
                onBaselineChange({
                  ...baseline,
                  structure: { kind: 'single', targetDurationSeconds: 180 },
                })
              }
              type="button"
            >
              单篇
            </button>
            <button
              aria-pressed={structure.kind === 'series'}
              onClick={() =>
                onBaselineChange({
                  ...baseline,
                  structure: {
                    kind: 'series',
                    targetEpisodeCount: 24,
                    targetEpisodeDurationSeconds: 90,
                  },
                })
              }
              type="button"
            >
              系列
            </button>
          </div>
        </div>

        {structure.kind === 'single' ? (
          <NumberControl
            id="project-duration"
            label="目标时长（秒）"
            max={14_400}
            min={15}
            onChange={(targetDurationSeconds) =>
              onBaselineChange({
                ...baseline,
                structure: { kind: 'single', targetDurationSeconds },
              })
            }
            value={structure.targetDurationSeconds}
          />
        ) : (
          <>
            <NumberControl
              id="project-episode-count"
              label="目标集数"
              max={1_000}
              min={1}
              onChange={(targetEpisodeCount) =>
                onBaselineChange({
                  ...baseline,
                  structure: { ...structure, targetEpisodeCount },
                })
              }
              value={structure.targetEpisodeCount}
            />
            <NumberControl
              id="project-episode-duration"
              label="单集时长（秒）"
              max={3_600}
              min={15}
              onChange={(targetEpisodeDurationSeconds) =>
                onBaselineChange({
                  ...baseline,
                  structure: { ...structure, targetEpisodeDurationSeconds },
                })
              }
              value={structure.targetEpisodeDurationSeconds}
            />
          </>
        )}

        <SelectControl
          id="project-quality"
          label="质量档位"
          onChange={(quality) => onBaselineChange({ ...baseline, quality })}
          options={qualityLabels}
          value={baseline.quality}
        />
        <SelectControl
          id="project-privacy"
          label="隐私策略"
          onChange={(privacy) => onBaselineChange({ ...baseline, privacy })}
          options={privacyLabels}
          value={baseline.privacy}
        />
        <SelectControl
          id="project-rights"
          label="权利声明"
          onChange={(rights) => onBaselineChange({ ...baseline, rights })}
          options={rightsLabels}
          value={baseline.rights}
        />
      </div>
    </fieldset>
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
    <label className="create-control" htmlFor={id}>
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
    <label className="create-control" htmlFor={id}>
      <span>{label}</span>
      <input
        id={id}
        inputMode="numeric"
        max={max}
        min={min}
        onChange={(event) => onChange(event.currentTarget.valueAsNumber)}
        required
        type="number"
        value={value}
      />
    </label>
  );
}
