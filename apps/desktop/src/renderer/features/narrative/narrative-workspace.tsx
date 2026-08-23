import { BookOpen, FileText, GitBranch, RotateCcw, ShieldCheck } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';

import type { ArtifactRecord, NarrativeMode, NarrativeOverview } from '@narrativeos/contracts';

interface NarrativeWorkspaceProps {
  readonly projectId: string;
}

type Phase = 'error' | 'initializing' | 'loading' | 'ready' | 'registering';

export function NarrativeWorkspace({ projectId }: NarrativeWorkspaceProps) {
  const [phase, setPhase] = useState<Phase>('loading');
  const [overview, setOverview] = useState<NarrativeOverview | null>(null);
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
      const [nextOverview, nextArtifacts] = await Promise.all([
        window.narrativeOS.narrative.getOverview(projectId),
        window.narrativeOS.artifacts.list(projectId, 'active'),
      ]);
      const documents = nextArtifacts.filter(isDocumentArtifact);
      setOverview(nextOverview);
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

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  async function initialize(event: FormEvent): Promise<void> {
    event.preventDefault();
    setPhase('initializing');
    try {
      setOverview(
        await window.narrativeOS.narrative.initialize({
          idempotencyKey: crypto.randomUUID(),
          logline,
          mode,
          projectId,
          title,
        }),
      );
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
            <strong>{overview.currentStoryBaseline.ontologyVersionKey}</strong>
          </div>
          <span>{overview.sourceCanons.length} 个 Source Canon</span>
        </article>
      </div>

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
