import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  projectCreativeBriefSchema,
  type ProjectCreativeBriefVersion,
  type ProjectDetails,
  type ProjectSetCreativeBriefRequest,
} from '@narrativeos/contracts';
import {
  ProjectCreativeBriefFields,
  ProjectCreativeBriefSummary,
} from './ProjectCreativeBriefFields';

export interface ProjectCreativeBriefBridge {
  open(projectId: string): Promise<ProjectDetails>;
  setCreativeBrief(
    input: ProjectSetCreativeBriefRequest['payload'],
  ): Promise<ProjectCreativeBriefVersion>;
}

export function ProjectCreativeBriefCard({
  bridge,
  projectId,
  onSaved,
  contentRevision = 0,
}: {
  readonly bridge: ProjectCreativeBriefBridge;
  readonly projectId: string;
  readonly onSaved: () => void;
  readonly contentRevision?: number;
}) {
  const [current, setCurrent] = useState<ProjectCreativeBriefVersion>();
  const [draft, setDraft] = useState(() => projectCreativeBriefSchema.parse({}));
  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [merged, setMerged] = useState(false);
  const requestGeneration = useRef(0);
  const openingEditor = useRef(false);
  const [reload, setReload] = useState(0);
  const pendingCommand = useRef<{ fingerprint: string; key: string } | null>(null);

  useEffect(() => {
    if (editing) return;
    let active = true;

    const load = async () => {
      if (openingEditor.current) return;
      const request = ++requestGeneration.current;
      try {
        const project = await bridge.open(projectId);
        if (active && request === requestGeneration.current) {
          setCurrent(project.creativeBrief);
          setError(null);
          setLoading(false);
        }
      } catch (error) {
        if (active && request === requestGeneration.current) {
          setError(error instanceof Error ? error.message : '创作简报读取失败');
          setLoading(false);
        }
      }
    };
    const onFocus = () => {
      void load();
    };
    void load();
    window.addEventListener('focus', onFocus);
    return () => {
      active = false;
      requestGeneration.current += 1;
      window.removeEventListener('focus', onFocus);
    };
  }, [bridge, projectId, editing, reload, contentRevision]);

  async function edit() {
    openingEditor.current = true;
    const request = ++requestGeneration.current;
    setMerged(false);
    setLoading(true);
    setSaved(false);
    try {
      const project = await bridge.open(projectId);
      if (request !== requestGeneration.current) return;
      setCurrent(project.creativeBrief);
      setDraft(project.creativeBrief?.content ?? projectCreativeBriefSchema.parse({}));
      pendingCommand.current = null;
      setError(null);
      setEditing(true);
    } catch (error) {
      setError(error instanceof Error ? error.message : '创作简报读取失败');
    } finally {
      openingEditor.current = false;
      setLoading(false);
    }
  }

  async function mergeLatest() {
    setLoading(true);
    try {
      const latest = (await bridge.open(projectId)).creativeBrief;
      const base = current?.content ?? projectCreativeBriefSchema.parse({});
      const latestContent = latest?.content ?? projectCreativeBriefSchema.parse({});
      // Rebase only the fields this editor changed; preserve concurrent edits elsewhere.
      setDraft(
        projectCreativeBriefSchema.parse(
          Object.fromEntries(
            Object.entries(draft).map(([key, value]) => [
              key,
              value === base[key as keyof typeof base]
                ? latestContent[key as keyof typeof latestContent]
                : value,
            ]),
          ),
        ),
      );
      setCurrent(latest);
      pendingCommand.current = null;
      setError(null);
      setMerged(true);
    } catch (error) {
      setError(error instanceof Error ? error.message : '读取最新简报失败');
    } finally {
      setLoading(false);
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (saving || loading) return;
    const content = projectCreativeBriefSchema.parse(draft);
    const expectedRevision = current?.revision ?? 0;
    const fingerprint = JSON.stringify({ content, expectedRevision });
    if (pendingCommand.current?.fingerprint !== fingerprint)
      pendingCommand.current = { fingerprint, key: crypto.randomUUID() };
    setSaving(true);
    setError(null);
    try {
      const next = await bridge.setCreativeBrief({
        projectId,
        content,
        expectedRevision,
        idempotencyKey: pendingCommand.current.key,
      });
      setCurrent(next);
      setEditing(false);
      setSaved(true);
      onSaved();
    } catch (error) {
      setError(error instanceof Error ? error.message : '创作简报保存失败，请重试');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-label="项目创作简报" className="project-brief-card">
      <header>
        <h3>创作简报</h3>
        {!editing && (
          <button
            className="create-project-button create-project-button--secondary"
            disabled={loading}
            onClick={() => {
              void edit();
            }}
            type="button"
          >
            {current === undefined ? '补充创作简报' : '编辑创作简报'}
          </button>
        )}
      </header>
      <p className="project-brief-hint">
        AI 创作时会参考这些要求。修改简报不会自动改写已有故事和剧本。
      </p>
      {error !== null && (
        <div role="alert" className="create-project-error">
          {error}
          {!editing && (
            <button
              type="button"
              onClick={() => {
                setLoading(true);
                setReload((value) => value + 1);
              }}
            >
              重新读取
            </button>
          )}
        </div>
      )}
      {editing && error?.includes('CONFLICT') && (
        <div className="project-brief-hint">
          <p>合并会更新你未修改的字段；同一字段有冲突时保留你的草稿。合并后请核对并保存。</p>
          <button
            className="create-project-button create-project-button--secondary"
            disabled={loading || saving}
            onClick={() => {
              void mergeLatest();
            }}
            type="button"
          >
            合并最新简报，保留我的修改
          </button>
        </div>
      )}
      {merged && editing && (
        <p role="status" className="project-brief-hint">
          已合并最新简报，请核对内容后再次保存。
        </p>
      )}
      {saved && (
        <p role="status" className="project-brief-hint">
          已保存，后续创作将读取最新简报。
        </p>
      )}
      {editing ? (
        <form
          onSubmit={(event) => {
            void save(event);
          }}
        >
          <ProjectCreativeBriefFields
            value={draft}
            onChange={setDraft}
            disabled={saving || loading}
          />
          <div className="project-brief-actions">
            <button
              className="create-project-button create-project-button--primary"
              disabled={saving || loading}
              type="submit"
            >
              {saving ? '正在保存…' : '保存创作简报'}
            </button>
            <button
              className="create-project-button create-project-button--secondary"
              disabled={saving || loading}
              onClick={() => {
                setEditing(false);
                setError(null);
              }}
              type="button"
            >
              取消编辑
            </button>
          </div>
        </form>
      ) : loading ? (
        <p className="project-brief-hint">正在读取简报…</p>
      ) : (
        <ProjectCreativeBriefSummary
          value={current?.content ?? projectCreativeBriefSchema.parse({})}
        />
      )}
    </section>
  );
}
