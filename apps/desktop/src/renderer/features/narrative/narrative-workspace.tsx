import { BookOpen, FileText, GitBranch, RotateCcw, ShieldCheck, Tags } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';

import {
  CORE_CREATIVE_VOCABULARY_RELEASE_ID,
  type ArtifactRecord,
  type ClassificationDimensionId,
  type ClassificationTermDefinition,
  type CreativeClassificationSnapshot,
  type NarrativeClassificationSelection,
  type NarrativeClassificationScopeSnapshot,
  type NarrativeMode,
  type NarrativeOntologySnapshot,
  type NarrativeOverview,
} from '@narrativeos/contracts';

import { StoryBiblePanel } from './story-bible-panel';
import { VisualClassificationEditor } from './visual-classification-editor';
import { VisualBibleEditor } from './visual-bible-editor';
import { DirectingKnowledgePanel } from './directing-knowledge-panel';
import { DirectingWorkspacePanel } from './directing-workspace-panel';
import { ShotWorkspacePanel } from './shot-workspace-panel';
import { StoryboardWorkspacePanel } from './storyboard-workspace-panel';
import { StoryboardReleasePanel } from './storyboard-release-panel';

interface NarrativeWorkspaceProps {
  readonly projectId: string;
}

type Phase = 'error' | 'initializing' | 'loading' | 'ready' | 'registering';

export function NarrativeWorkspace({ projectId }: NarrativeWorkspaceProps) {
  const [phase, setPhase] = useState<Phase>('loading');
  const [overview, setOverview] = useState<NarrativeOverview | null>(null);
  const [ontology, setOntology] = useState<NarrativeOntologySnapshot | null>(null);
  const [classification, setClassification] = useState<CreativeClassificationSnapshot | null>(null);
  const [artifacts, setArtifacts] = useState<readonly ArtifactRecord[]>([]);
  const [mode, setMode] = useState<NarrativeMode>('original');
  const [title, setTitle] = useState('');
  const [logline, setLogline] = useState('');
  const [selectedArtifactId, setSelectedArtifactId] = useState('');
  const [registrationTitle, setRegistrationTitle] = useState('');
  const [documentType, setDocumentType] = useState<'novel' | 'reference' | 'screenplay'>('novel');
  const [realizationType, setRealizationType] = useState<'prose' | 'screenplay'>('screenplay');

  const load = useCallback(async (): Promise<void> => {
    setPhase('loading');
    try {
      const [nextOverview, nextOntology, nextArtifacts, nextClassification] = await Promise.all([
        window.narrativeOS.narrative.getOverview(projectId),
        window.narrativeOS.narrative.getOntology(projectId),
        window.narrativeOS.artifacts.list(projectId, 'active'),
        window.narrativeOS.creativeClassification.getSnapshot(projectId),
      ]);
      const documents = nextArtifacts.filter(isDocumentArtifact);
      setOverview(nextOverview);
      setOntology(nextOntology);
      setClassification(nextClassification);
      setArtifacts(documents);
      setSelectedArtifactId((current) =>
        documents.some((artifact) => artifact.artifactId === current)
          ? current
          : (documents[0]?.artifactId ?? ''),
      );
      setPhase('ready');
    } catch {
      setPhase('error');
    }
  }, [projectId]);

  const refreshClassification = useCallback(async (): Promise<void> => {
    setClassification(await window.narrativeOS.creativeClassification.getSnapshot(projectId));
  }, [projectId]);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  async function initialize(event: FormEvent): Promise<void> {
    event.preventDefault();
    setPhase('initializing');
    try {
      const nextOverview = await window.narrativeOS.narrative.initialize({
        idempotencyKey: crypto.randomUUID(),
        logline,
        mode,
        projectId,
        title,
      });
      const [nextOntology, nextClassification] = await Promise.all([
        window.narrativeOS.narrative.getOntology(projectId),
        window.narrativeOS.creativeClassification.getSnapshot(projectId),
      ]);
      setOverview(nextOverview);
      setOntology(nextOntology);
      setClassification(nextClassification);
      setPhase('ready');
    } catch {
      setPhase('error');
    }
  }

  async function register(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (overview === null || selectedArtifactId === '') return;
    setPhase('registering');
    try {
      const nextOverview =
        overview.mode === 'adaptation'
          ? await window.narrativeOS.narrative.registerSourceDocument({
              artifactId: selectedArtifactId,
              idempotencyKey: crypto.randomUUID(),
              projectId,
              sourceDocumentType: documentType,
              title: registrationTitle,
            })
          : await window.narrativeOS.narrative.registerTargetRealization({
              artifactId: selectedArtifactId,
              idempotencyKey: crypto.randomUUID(),
              projectId,
              realizationType,
              title: registrationTitle,
            });
      setOverview(nextOverview);
      setClassification(await window.narrativeOS.creativeClassification.getSnapshot(projectId));
      setRegistrationTitle('');
      setPhase('ready');
    } catch {
      setPhase('error');
    }
  }

  if (phase === 'loading') {
    return <NarrativeState text="正在读取故事正典与版本。" />;
  }

  if (phase === 'error') {
    return (
      <div className="narrative-state narrative-state--error" role="alert">
        <p>故事工作台暂时不可用，请重试。</p>
        <button className="secondary-button" onClick={() => void load()} type="button">
          <RotateCcw aria-hidden="true" size={14} />
          重新加载
        </button>
      </div>
    );
  }

  if (overview === null) {
    return (
      <section className="narrative-workspace" aria-labelledby="narrative-title">
        <header className="narrative-workspace__header">
          <div>
            <h2 id="narrative-title">故事与剧本</h2>
            <p>先建立格式中立的故事基线，再登记来源或成稿。</p>
          </div>
        </header>
        <form
          className="narrative-form narrative-form--initialize"
          onSubmit={(event) => void initialize(event)}
        >
          <div className="narrative-mode" aria-label="创作模式">
            <button
              aria-pressed={mode === 'original'}
              onClick={() => setMode('original')}
              type="button"
            >
              原创
              <small>直接建立 Target Canon</small>
            </button>
            <button
              aria-pressed={mode === 'adaptation'}
              onClick={() => setMode('adaptation')}
              type="button"
            >
              改编
              <small>来源进入独立 Source Canon</small>
            </button>
          </div>
          <label className="create-control">
            <span>故事标题</span>
            <input
              maxLength={120}
              onChange={(event) => setTitle(event.target.value)}
              required
              value={title}
            />
          </label>
          <label className="create-control narrative-control--wide">
            <span>一句话设计</span>
            <textarea
              maxLength={500}
              onChange={(event) => setLogline(event.target.value)}
              required
              value={logline}
            />
          </label>
          <div className="narrative-form__actions">
            <button className="primary-button" disabled={phase === 'initializing'} type="submit">
              {phase === 'initializing' ? '初始化中' : '建立故事基线'}
            </button>
          </div>
        </form>
      </section>
    );
  }

  const isAdaptation = overview.mode === 'adaptation';
  const versions = isAdaptation ? overview.sources : overview.realizations;

  return (
    <section className="narrative-workspace" aria-labelledby="narrative-title">
      <header className="narrative-workspace__header">
        <div>
          <h2 id="narrative-title">{overview.currentStoryDesign.title}</h2>
          <p>{overview.currentStoryDesign.logline}</p>
        </div>
        <span className="narrative-mode-badge">{isAdaptation ? '改编模式' : '原创模式'}</span>
      </header>

      <div className="narrative-boundary" role="note">
        <ShieldCheck aria-hidden="true" size={18} />
        <div>
          <strong>{isAdaptation ? '来源正典与目标正典保持隔离' : '实现版本归属目标正典'}</strong>
          <p>
            {isAdaptation
              ? '登记来源只会创建 Source Canon，不会自动改写目标故事基线。'
              : '每个成稿版本都锁定当前 Story Baseline，素材文件本身不充当故事事实。'}
          </p>
        </div>
      </div>

      <div className="narrative-summary-grid">
        <article className="narrative-summary-card">
          <GitBranch aria-hidden="true" size={18} />
          <div>
            <small>Target Canon</small>
            <strong>{overview.targetCanon.label}</strong>
          </div>
          <span>基线 v{overview.currentStoryBaseline.version}</span>
        </article>
        <article className="narrative-summary-card">
          <BookOpen aria-hidden="true" size={18} />
          <div>
            <small>本体锁定</small>
            <strong>
              {ontology?.state === 'ready'
                ? ontology.release.ontologyReleaseId
                : overview.currentStoryBaseline.ontologyVersionKey}
            </strong>
          </div>
          <span>
            {ontology?.state === 'ready'
              ? `${ontology.release.types.length} 类型 · ${ontology.release.relations.length} 关系`
              : '等待本体绑定'}
          </span>
        </article>
      </div>

      {classification === null ? null : (
        <ClassificationPanel
          onSaved={refreshClassification}
          projectId={projectId}
          snapshot={classification}
        />
      )}

      <VisualBibleEditor projectId={projectId} />

      <DirectingKnowledgePanel projectId={projectId} />

      <DirectingWorkspacePanel projectId={projectId} />

      <ShotWorkspacePanel projectId={projectId} />

      <StoryboardWorkspacePanel projectId={projectId} />

      <StoryboardReleasePanel projectId={projectId} />

      <StoryBiblePanel overview={overview} projectId={projectId} />

      <form className="narrative-form" onSubmit={(event) => void register(event)}>
        <div className="section-heading narrative-form__heading">
          <h3>{isAdaptation ? '登记来源文档' : '登记目标实现'}</h3>
          <span>仅显示活动文档素材</span>
        </div>
        {artifacts.length === 0 ? (
          <p className="narrative-empty">暂无可用的 TXT、Markdown 或 PDF。请先到素材页导入文档。</p>
        ) : (
          <>
            <label className="create-control narrative-control--wide">
              <span>文档素材</span>
              <select
                value={selectedArtifactId}
                onChange={(event) => setSelectedArtifactId(event.target.value)}
              >
                {artifacts.map((artifact) => (
                  <option key={artifact.artifactId} value={artifact.artifactId}>
                    {artifact.displayName}
                  </option>
                ))}
              </select>
            </label>
            <label className="create-control">
              <span>版本标题</span>
              <input
                maxLength={120}
                onChange={(event) => setRegistrationTitle(event.target.value)}
                required
                value={registrationTitle}
              />
            </label>
            <label className="create-control">
              <span>{isAdaptation ? '来源类型' : '实现类型'}</span>
              {isAdaptation ? (
                <select
                  value={documentType}
                  onChange={(event) => setDocumentType(event.target.value as typeof documentType)}
                >
                  <option value="novel">小说</option>
                  <option value="screenplay">剧本</option>
                  <option value="reference">参考资料</option>
                </select>
              ) : (
                <select
                  value={realizationType}
                  onChange={(event) =>
                    setRealizationType(event.target.value as typeof realizationType)
                  }
                >
                  <option value="screenplay">剧本</option>
                  <option value="prose">散文 / 小说</option>
                </select>
              )}
            </label>
            <div className="narrative-form__actions">
              <button className="primary-button" disabled={phase === 'registering'} type="submit">
                {phase === 'registering' ? '登记中' : '登记不可变版本'}
              </button>
            </div>
          </>
        )}
      </form>

      <section
        className="narrative-versions"
        aria-label={isAdaptation ? '来源版本' : '目标实现版本'}
      >
        <div className="section-heading">
          <h3>{isAdaptation ? '来源版本' : '目标实现版本'}</h3>
          <span>{versions.length} 个</span>
        </div>
        {versions.length === 0 ? (
          <p className="narrative-empty">尚未登记文档版本。</p>
        ) : (
          versions.map((version) => (
            <article
              className="narrative-version-card"
              key={
                'sourceDocumentVersionId' in version
                  ? version.sourceDocumentVersionId
                  : version.narrativeRealizationVersionId
              }
            >
              <FileText aria-hidden="true" size={17} />
              <div>
                <strong>{version.title}</strong>
                <small>
                  {version.artifact.displayName} · v{version.version}
                </small>
              </div>
              <span>
                {'sourceDocumentType' in version
                  ? sourceTypeLabel(version.sourceDocumentType)
                  : realizationTypeLabel(version.realizationType)}
              </span>
            </article>
          ))
        )}
      </section>
    </section>
  );
}

function ClassificationPanel({
  onSaved,
  projectId,
  snapshot,
}: {
  readonly onSaved: () => Promise<void>;
  readonly projectId: string;
  readonly snapshot: CreativeClassificationSnapshot;
}) {
  const scopes = snapshot.narrative.state === 'ready' ? snapshot.narrative.scopes : [];
  const [selectedScopeId, setSelectedScopeId] = useState(
    scopes.find((scope) => scope.canonScope.kind === 'target')?.canonScope.canonScopeId ?? '',
  );
  const selectedScope =
    scopes.find((scope) => scope.canonScope.canonScopeId === selectedScopeId) ?? scopes[0];

  const terms = snapshot.vocabularyRelease.terms;
  const termLabel = (termId: string): string =>
    terms.find((term) => term.termId === termId)?.label ?? termId;
  const deliveryLabel = termLabel(snapshot.delivery.contentFormTermId);

  return (
    <section className="classification-panel" aria-labelledby="classification-title">
      <div className="section-heading classification-panel__heading">
        <div>
          <h3 id="classification-title">创作分类档案</h3>
          <p>交付、Source / Target 故事与视觉实现分别归属，并由各自命令确认。</p>
        </div>
        <span>{snapshot.vocabularyRelease.vocabularyReleaseId}</span>
      </div>

      <div className="classification-context-grid">
        <article>
          <small>项目 · 交付形态</small>
          <strong>{deliveryLabel}</strong>
          <span>正式 Delivery v{snapshot.delivery.version}，不推断时代、题材或视觉媒介</span>
        </article>
        <article>
          <small>Production · 视觉实现</small>
          <strong>
            {snapshot.visual.state === 'ready'
              ? `正式 Visual v${snapshot.visual.currentClassification.version}`
              : '尚未配置'}
          </strong>
          <span>
            {snapshot.visual.state === 'ready'
              ? termLabelFromVisual(snapshot)
              : '动态漫画等交付值不会暗推 2D 或动漫风格'}
          </span>
        </article>
      </div>

      {selectedScope === undefined ? (
        <p className="narrative-empty">请先建立故事正典，再配置故事分类。</p>
      ) : (
        <ClassificationEditor
          key={`${selectedScope.canonScope.canonScopeId}:${selectedScope.currentClassification?.narrativeClassificationVersionId ?? 'new'}`}
          onSaved={onSaved}
          onScopeChange={setSelectedScopeId}
          projectId={projectId}
          scopes={scopes}
          selectedScope={selectedScope}
          terms={terms}
        />
      )}

      <VisualClassificationEditor
        key={
          snapshot.visual.state === 'ready'
            ? snapshot.visual.currentClassification.visualClassificationVersionId
            : 'visual-new'
        }
        onSaved={onSaved}
        projectId={projectId}
        snapshot={snapshot}
      />
    </section>
  );
}

function termLabelFromVisual(snapshot: CreativeClassificationSnapshot): string {
  if (snapshot.visual.state !== 'ready') return '尚未配置';
  const termId = snapshot.visual.currentClassification.selection.visualMediumTermId;
  return (
    snapshot.visual.vocabularyRelease.terms.find((term) => term.termId === termId)?.label ?? termId
  );
}

function ClassificationEditor({
  onSaved,
  onScopeChange,
  projectId,
  scopes,
  selectedScope,
  terms,
}: {
  readonly onSaved: () => Promise<void>;
  readonly onScopeChange: (canonScopeId: string) => void;
  readonly projectId: string;
  readonly scopes: readonly NarrativeClassificationScopeSnapshot[];
  readonly selectedScope: NarrativeClassificationScopeSnapshot;
  readonly terms: readonly ClassificationTermDefinition[];
}) {
  const [selection, setSelection] = useState<NarrativeClassificationSelection>(
    selectedScope.currentClassification?.selection ?? emptyNarrativeClassification(),
  );
  const [reason, setReason] = useState('确认创作分类。');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const termOptions = (
    dimensionId: ClassificationDimensionId,
  ): readonly ClassificationTermDefinition[] =>
    terms.filter((term) => term.dimensionId === dimensionId && term.status === 'published');

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    setSaving(true);
    setSaveError(false);
    try {
      await window.narrativeOS.narrative.setClassification({
        canonScopeId: selectedScope.canonScope.canonScopeId,
        expectedCurrentVersionId:
          selectedScope.currentClassification?.narrativeClassificationVersionId ?? null,
        idempotencyKey: crypto.randomUUID(),
        projectId,
        reason,
        selection,
        vocabularyReleaseId: CORE_CREATIVE_VOCABULARY_RELEASE_ID,
      });
      await onSaved();
    } catch {
      setSaveError(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="classification-form" onSubmit={(event) => void submit(event)}>
      <label className="create-control classification-control--wide">
        <span>分类归属</span>
        <select
          value={selectedScope.canonScope.canonScopeId}
          onChange={(event) => onScopeChange(event.target.value)}
        >
          {scopes.map((scope) => (
            <option key={scope.canonScope.canonScopeId} value={scope.canonScope.canonScopeId}>
              {scope.canonScope.kind === 'target' ? '目标故事' : '原作来源'} ·{' '}
              {scope.canonScope.label}
            </option>
          ))}
        </select>
      </label>
      <TermSelect
        label="故事时代"
        options={termOptions('narrative.story_era')}
        value={selection.storyEraTermId}
        onChange={(storyEraTermId) => setSelection({ ...selection, storyEraTermId })}
      />
      <TermSelect
        label="世界类型"
        options={termOptions('narrative.world_mode')}
        value={selection.worldModeTermId}
        onChange={(worldModeTermId) => setSelection({ ...selection, worldModeTermId })}
      />
      <label className="create-control">
        <span>主题材</span>
        <select
          value={selection.primaryGenreTermId ?? ''}
          onChange={(event) =>
            setSelection({
              ...selection,
              primaryGenreTermId: event.target.value === '' ? null : event.target.value,
              secondaryGenreTermIds: selection.secondaryGenreTermIds.filter(
                (termId) => termId !== event.target.value,
              ),
            })
          }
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
        options={termOptions('narrative.genre').filter(
          (term) => term.termId !== selection.primaryGenreTermId,
        )}
        value={selection.secondaryGenreTermIds}
        onChange={(secondaryGenreTermIds) => setSelection({ ...selection, secondaryGenreTermIds })}
      />
      <MultiTermSelect
        label="叙事场域"
        options={termOptions('narrative.setting')}
        value={selection.settingTermIds}
        onChange={(settingTermIds) => setSelection({ ...selection, settingTermIds })}
      />
      <MultiTermSelect
        label="叙事基调"
        options={termOptions('narrative.tone')}
        value={selection.toneTermIds}
        onChange={(toneTermIds) => setSelection({ ...selection, toneTermIds })}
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
        {selectedScope.currentClassification === null ? (
          <span>尚未配置；确认后创建正式 v1，不会写入 Story Bible 事实。</span>
        ) : (
          <span>
            当前 v{selectedScope.currentClassification.version} · 最近影响{' '}
            {selectedScope.currentClassification.impactAssessment.items.length} 项，其中{' '}
            {
              selectedScope.currentClassification.impactAssessment.items.filter(
                (item) => item.requiresReview,
              ).length
            }{' '}
            项需要复核
          </span>
        )}
      </div>
      {saveError ? (
        <p className="classification-error classification-control--wide" role="alert">
          分类未保存，可能是版本已变化或选择不合法，请刷新后重试。
        </p>
      ) : null}
      <div className="narrative-form__actions classification-control--wide">
        <button className="primary-button" disabled={saving} type="submit">
          {saving ? '确认中' : '确认分类版本'}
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
      <select value={value} onChange={(event) => onChange(event.target.value)}>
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

function NarrativeState({ text }: { readonly text: string }) {
  return (
    <div className="narrative-state" role="status">
      <span className="project-state-panel__spinner" aria-hidden="true" />
      <p>{text}</p>
    </div>
  );
}

function isDocumentArtifact(artifact: ArtifactRecord): boolean {
  return (
    artifact.mediaType === 'application/pdf' ||
    artifact.mediaType === 'text/markdown' ||
    artifact.mediaType === 'text/plain'
  );
}

function sourceTypeLabel(type: 'novel' | 'reference' | 'screenplay'): string {
  return { novel: '小说', reference: '参考资料', screenplay: '剧本' }[type];
}

function realizationTypeLabel(type: 'prose' | 'screenplay'): string {
  return type === 'screenplay' ? '剧本' : '散文 / 小说';
}
