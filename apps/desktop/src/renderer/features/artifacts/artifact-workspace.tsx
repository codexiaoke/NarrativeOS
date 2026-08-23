import {
  File,
  FileAudio,
  FileImage,
  FileText,
  FileVideo,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import { useCallback, useEffect, useState, type ComponentType } from 'react';

import type { ArtifactRecord } from '@narrativeos/contracts';

interface ArtifactWorkspaceProps {
  readonly projectId: string;
}

type ArtifactWorkspaceState =
  | { readonly kind: 'error'; readonly items: readonly ArtifactRecord[] }
  | { readonly kind: 'importing'; readonly items: readonly ArtifactRecord[] }
  | { readonly kind: 'loading'; readonly items: readonly ArtifactRecord[] }
  | { readonly kind: 'ready'; readonly items: readonly ArtifactRecord[] };

export function ArtifactWorkspace({ projectId }: ArtifactWorkspaceProps) {
  const [state, setState] = useState<ArtifactWorkspaceState>({ items: [], kind: 'loading' });
  const [selectedId, setSelectedId] = useState<string>();

  const load = useCallback(async (): Promise<void> => {
    setState((current) => ({ items: current.items, kind: 'loading' }));
    try {
      const items = await window.narrativeOS.artifacts.list(projectId, 'all');
      setState({ items, kind: 'ready' });
      setSelectedId((current) =>
        current !== undefined && items.some((item) => item.artifactId === current)
          ? current
          : items[0]?.artifactId,
      );
    } catch {
      setState((current) => ({ items: current.items, kind: 'error' }));
    }
  }, [projectId]);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  async function importArtifact(): Promise<void> {
    try {
      const grant = await window.narrativeOS.artifacts.selectFile();
      if (grant === undefined) return;
      setState((current) => ({ items: current.items, kind: 'importing' }));
      const artifact = await window.narrativeOS.artifacts.import(
        projectId,
        grant.grantId,
        crypto.randomUUID(),
      );
      setState((current) => ({
        items: [
          artifact,
          ...current.items.filter((item) => item.artifactId !== artifact.artifactId),
        ],
        kind: 'ready',
      }));
      setSelectedId(artifact.artifactId);
    } catch {
      setState((current) => ({ items: current.items, kind: 'error' }));
    }
  }

  async function changeState(artifact: ArtifactRecord): Promise<void> {
    try {
      const updated =
        artifact.state === 'active'
          ? await window.narrativeOS.artifacts.trash(
              projectId,
              artifact.artifactId,
              crypto.randomUUID(),
            )
          : await window.narrativeOS.artifacts.restore(
              projectId,
              artifact.artifactId,
              crypto.randomUUID(),
            );
      setState((current) => ({
        items: current.items.map((item) =>
          item.artifactId === updated.artifactId ? updated : item,
        ),
        kind: 'ready',
      }));
    } catch {
      setState((current) => ({ items: current.items, kind: 'error' }));
    }
  }

  const active = state.items.filter((item) => item.state === 'active');
  const trashed = state.items.filter((item) => item.state === 'trashed');
  const selected = state.items.find((item) => item.artifactId === selectedId);

  return (
    <section className="artifact-workspace" aria-labelledby="artifact-workspace-title">
      <header className="artifact-workspace__header">
        <div>
          <h2 id="artifact-workspace-title">素材</h2>
          <p>文件会复制到当前项目，并按内容哈希安全保存。</p>
        </div>
        <button
          className="primary-button"
          disabled={state.kind === 'importing'}
          onClick={() => void importArtifact()}
          type="button"
        >
          <Upload aria-hidden="true" size={15} />
          {state.kind === 'importing' ? '导入中' : '导入素材'}
        </button>
      </header>

      {state.kind === 'loading' && state.items.length === 0 ? (
        <div className="artifact-state" role="status">
          <span className="project-state-panel__spinner" aria-hidden="true" />
          <p>正在读取项目素材。</p>
        </div>
      ) : null}

      {state.kind === 'error' ? (
        <div className="artifact-state artifact-state--error" role="alert">
          <p>素材暂时不可用，请重试。</p>
          <button className="secondary-button" onClick={() => void load()} type="button">
            <RotateCcw aria-hidden="true" size={14} />
            重新加载
          </button>
        </div>
      ) : null}

      {state.kind !== 'loading' || state.items.length > 0 ? (
        <div className="artifact-workspace__grid">
          <div className="artifact-collections">
            <ArtifactCollection
              emptyText="还没有素材。选择本地文件即可开始。"
              items={active}
              onChangeState={changeState}
              onSelect={setSelectedId}
              selectedId={selectedId}
              title="项目素材"
            />
            {trashed.length > 0 ? (
              <ArtifactCollection
                items={trashed}
                onChangeState={changeState}
                onSelect={setSelectedId}
                selectedId={selectedId}
                title="已移除"
              />
            ) : null}
          </div>
          <ArtifactMetadata artifact={selected} />
        </div>
      ) : null}
    </section>
  );
}

function ArtifactCollection(props: {
  readonly emptyText?: string;
  readonly items: readonly ArtifactRecord[];
  readonly onChangeState: (artifact: ArtifactRecord) => Promise<void>;
  readonly onSelect: (artifactId: string) => void;
  readonly selectedId: string | undefined;
  readonly title: string;
}) {
  return (
    <section className="artifact-collection" aria-label={props.title}>
      <div className="section-heading">
        <h3>{props.title}</h3>
        <span>{props.items.length} 个</span>
      </div>
      {props.items.length === 0 ? (
        <p className="artifact-collection__empty">{props.emptyText}</p>
      ) : (
        <div className="artifact-list">
          {props.items.map((artifact) => {
            const Icon = iconForMediaType(artifact.mediaType);
            return (
              <article
                className={`artifact-card${props.selectedId === artifact.artifactId ? ' is-selected' : ''}`}
                key={artifact.artifactId}
              >
                <button
                  className="artifact-card__select"
                  onClick={() => props.onSelect(artifact.artifactId)}
                  type="button"
                >
                  <span className="artifact-card__icon" aria-hidden="true">
                    <Icon size={18} />
                  </span>
                  <span className="artifact-card__copy">
                    <strong>{artifact.displayName}</strong>
                    <small>
                      {formatMediaType(artifact.mediaType)} · {formatBytes(artifact.byteSize)}
                    </small>
                  </span>
                </button>
                <button
                  aria-label={
                    artifact.state === 'active'
                      ? `移除${artifact.displayName}`
                      : `恢复${artifact.displayName}`
                  }
                  className="artifact-card__action"
                  onClick={() => void props.onChangeState(artifact)}
                  type="button"
                >
                  {artifact.state === 'active' ? (
                    <Trash2 aria-hidden="true" size={15} />
                  ) : (
                    <RotateCcw aria-hidden="true" size={15} />
                  )}
                </button>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

function ArtifactMetadata({ artifact }: { readonly artifact: ArtifactRecord | undefined }) {
  if (artifact === undefined) {
    return (
      <aside className="artifact-metadata">
        <p>选择素材查看技术信息。</p>
      </aside>
    );
  }

  return (
    <aside className="artifact-metadata" aria-label="素材技术信息">
      <h3>技术信息</h3>
      <dl>
        <div>
          <dt>名称</dt>
          <dd>{artifact.displayName}</dd>
        </div>
        <div>
          <dt>媒体类型</dt>
          <dd>{artifact.mediaType}</dd>
        </div>
        <div>
          <dt>大小</dt>
          <dd>{formatBytes(artifact.byteSize)}</dd>
        </div>
        <div>
          <dt>状态</dt>
          <dd>{artifact.state === 'active' ? '可用' : '已移除'}</dd>
        </div>
        <div>
          <dt>SHA-256</dt>
          <dd className="artifact-metadata__hash">{artifact.sha256}</dd>
        </div>
        <div>
          <dt>导入时间</dt>
          <dd>
            {new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' }).format(
              new Date(artifact.importedAt),
            )}
          </dd>
        </div>
      </dl>
    </aside>
  );
}

function iconForMediaType(mediaType: string): ComponentType<{ readonly size?: number }> {
  if (mediaType.startsWith('image/')) return FileImage;
  if (mediaType.startsWith('video/')) return FileVideo;
  if (mediaType.startsWith('audio/')) return FileAudio;
  if (mediaType.startsWith('text/') || mediaType === 'application/pdf') return FileText;
  return File;
}

function formatMediaType(mediaType: string): string {
  if (mediaType.startsWith('image/')) return '图片';
  if (mediaType.startsWith('video/')) return '视频';
  if (mediaType.startsWith('audio/')) return '音频';
  if (mediaType === 'application/pdf') return 'PDF';
  return '文本';
}

function formatBytes(byteSize: number): string {
  if (byteSize < 1024) return `${byteSize} B`;
  if (byteSize < 1024 * 1024) return `${(byteSize / 1024).toFixed(1)} KB`;
  return `${(byteSize / (1024 * 1024)).toFixed(1)} MB`;
}
