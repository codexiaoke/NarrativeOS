import { useId } from 'react';
import type { ProjectCreativeBrief } from '@narrativeos/contracts';

const sourceLabels: Record<ProjectCreativeBrief['sourceKind'], string> = {
  undecided: '暂未确定',
  original: '从零原创',
  outline: '已有大纲',
  novel: '小说改编',
  script: '已有剧本',
  other: '其他来源',
};
const presentationLabels: Record<ProjectCreativeBrief['presentation'], string> = {
  undecided: '暂未确定',
  'live-action': '真人',
  '2d': '二维动画 / 漫画',
  '3d': '三维动画',
  mixed: '混合表现',
  other: '其他形式',
};

export function ProjectCreativeBriefFields({
  value,
  onChange,
  disabled = false,
}: {
  readonly value: ProjectCreativeBrief;
  readonly onChange: (value: ProjectCreativeBrief) => void;
  readonly disabled?: boolean;
}) {
  const prefix = useId();
  function textField(
    key: Exclude<keyof ProjectCreativeBrief, 'sourceKind' | 'presentation'>,
    label: string,
    placeholder: string,
    maxLength: number,
    multiline = false,
  ) {
    const props = {
      disabled,
      id: `${prefix}-${key}`,
      maxLength,
      onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
        onChange({ ...value, [key]: event.target.value }),
      placeholder,
      value: value[key],
    };
    return (
      <label
        className={`create-project-control${multiline ? ' create-project-control--wide' : ''}`}
        htmlFor={props.id}
      >
        <span>{label}</span>
        {multiline ? <textarea {...props} rows={3} /> : <input {...props} />}
      </label>
    );
  }
  return (
    <div className="project-brief-fields">
      <fieldset className="create-project-fieldset" disabled={disabled}>
        <legend>故事方向</legend>
        <div className="create-project-grid">
          {textField(
            'synopsis',
            '项目简介',
            '故事从哪里开始，主角面对什么问题？有一个点子也可以。',
            4_000,
            true,
          )}
          {textField(
            'creativeGoal',
            '创作目标',
            '希望作品传达什么，带给观众什么感受？',
            2_000,
            true,
          )}
          {textField('genre', '题材', '例如：都市悬疑、家庭、科幻', 200)}
          {textField('tone', '基调', '例如：温暖克制、紧张、轻松幽默', 200)}
          {textField('targetAudience', '目标受众', '例如：喜欢现实题材的成年观众', 500)}
        </div>
      </fieldset>
      <fieldset className="create-project-fieldset" disabled={disabled}>
        <legend>创作来源</legend>
        <div className="create-project-grid">
          <label className="create-project-control" htmlFor={`${prefix}-source`}>
            <span>来源类型</span>
            <select
              id={`${prefix}-source`}
              value={value.sourceKind}
              onChange={(event) =>
                onChange({
                  ...value,
                  sourceKind: event.target.value as ProjectCreativeBrief['sourceKind'],
                })
              }
            >
              {Object.entries(sourceLabels).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {textField(
            'sourceNotes',
            '来源说明 / 已有素材摘要',
            '可以粘贴大纲或概述已有素材。填写链接或文件名不会自动导入原文。',
            4_000,
            true,
          )}
        </div>
      </fieldset>
      <fieldset className="create-project-fieldset" disabled={disabled}>
        <legend>内容要求与表现风格</legend>
        <div className="create-project-grid">
          {textField(
            'requirements',
            '内容要求',
            '必须保留的人物、情节、主题或叙事要求',
            2_000,
            true,
          )}
          {textField('exclusions', '内容禁区', '不希望出现的元素、套路或表达方式', 2_000, true)}
          <label className="create-project-control" htmlFor={`${prefix}-presentation`}>
            <span>表现形式</span>
            <select
              id={`${prefix}-presentation`}
              value={value.presentation}
              onChange={(event) =>
                onChange({
                  ...value,
                  presentation: event.target.value as ProjectCreativeBrief['presentation'],
                })
              }
            >
              {Object.entries(presentationLabels).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {textField(
            'visualStyle',
            '视觉风格',
            '例如：水墨、写实、复古胶片、低饱和色彩',
            1_000,
            true,
          )}
        </div>
      </fieldset>
    </div>
  );
}

export function ProjectCreativeBriefSummary({ value }: { readonly value: ProjectCreativeBrief }) {
  const entries: [string, string][] = [
    ['项目简介', value.synopsis],
    ['创作目标', value.creativeGoal],
    ['题材', value.genre],
    ['基调', value.tone],
    ['目标受众', value.targetAudience],
    ['创作来源', value.sourceKind === 'undecided' ? '' : sourceLabels[value.sourceKind]],
    ['来源说明', value.sourceNotes],
    ['内容要求', value.requirements],
    ['内容禁区', value.exclusions],
    ['表现形式', value.presentation === 'undecided' ? '' : presentationLabels[value.presentation]],
    ['视觉风格', value.visualStyle],
  ];
  const filled = entries.filter(([, text]) => text.trim() !== '');
  return filled.length === 0 ? (
    <p className="project-brief-hint">尚未填写，可随时补充创作方向。</p>
  ) : (
    <dl className="project-brief-summary">
      {filled.map(([label, text]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{text}</dd>
        </div>
      ))}
    </dl>
  );
}
