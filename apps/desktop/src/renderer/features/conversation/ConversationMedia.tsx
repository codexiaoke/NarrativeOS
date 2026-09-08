import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { MediaGenerationWorkspace } from '@narrativeos/contracts';
import type { ProjectSpaceBridge } from '../project-space/project-space-model';
import { useLiveMediaWorkspace } from '../project-space/use-live-media-workspace';
import { GeneratedMediaPreview } from '../project-space/ProjectSpacePanel';
import { conversationMediaJobs, type ConversationMediaItem } from './conversation-media';
import css from './ConversationMedia.module.css';

const MediaContext = createContext<{
  bridge: ProjectSpaceBridge;
  projectId: string;
  workspace: MediaGenerationWorkspace | undefined;
} | null>(null);

export function ConversationMediaProvider({
  bridge,
  projectId,
  enabled,
  children,
}: {
  bridge: ProjectSpaceBridge;
  projectId: string | null;
  enabled: boolean;
  children: ReactNode;
}) {
  const { current } = useLiveMediaWorkspace(
    enabled ? bridge : undefined,
    projectId ?? undefined,
    undefined,
  );
  return (
    <MediaContext.Provider
      value={projectId === null ? null : { bridge, projectId, workspace: current }}
    >
      {children}
    </MediaContext.Provider>
  );
}

function VisibleMedia({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined' || ref.current === null) return;
    const observer = new IntersectionObserver(
      ([entry]) => setVisible(entry?.isIntersecting ?? false),
      { rootMargin: '200px' },
    );
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={ref} className={css.preview}>
      {visible ? children : <span>媒体预览</span>}
    </div>
  );
}

export function ConversationMediaResults({ items }: { items: readonly ConversationMediaItem[] }) {
  const context = useContext(MediaContext);
  const [limit, setLimit] = useState(6);
  if (context?.workspace === undefined || context.workspace.projectId !== context.projectId)
    return null;
  const jobs = conversationMediaJobs(items, context.workspace);
  const results = jobs.flatMap((job) => job.candidates.map((candidate) => ({ candidate, job })));
  const pendingJobs = jobs.filter((job) => job.candidates.length === 0);
  if (jobs.length === 0) return null;
  return (
    <section aria-label="本轮图片与视频" className={css.results}>
      {pendingJobs.map((job) => (
        <div className={css.status} role="status" key={job.id}>
          <strong>{job.role}</strong>
          <span>
            {job.status === 'failed'
              ? '生成失败，可在对话中让 Agent 重试'
              : job.status === 'canceled'
                ? '已取消'
                : job.status === 'completed'
                  ? '任务已结束，未返回媒体'
                  : '正在生成，完成后会显示在这里…'}
          </span>
        </div>
      ))}
      <div className={css.grid}>
        {results.slice(0, limit).map(({ candidate, job }, index) => {
          const name =
            typeof job.contextSnapshot.characterName === 'string'
              ? `${job.contextSnapshot.characterName} · `
              : '';
          const label = `${name}${job.role} · 候选 ${index + 1}`;
          return (
            <figure className={css.card} key={candidate.id}>
              <VisibleMedia>
                <GeneratedMediaPreview
                  artifactId={candidate.artifactId}
                  bridge={context.bridge}
                  expectedSha256={candidate.sha256}
                  label={label}
                  mediaKind={candidate.mediaKind}
                  projectId={context.projectId}
                />
              </VisibleMedia>
              <figcaption>
                <strong>{label}</strong>
                <span>
                  {candidate.status === 'adopted'
                    ? '已采用'
                    : candidate.status === 'pending'
                      ? '待选择 · 可直接告诉 Agent 采用或修改'
                      : '未采用'}
                </span>
              </figcaption>
            </figure>
          );
        })}
      </div>
      {results.length > limit && (
        <button type="button" onClick={() => setLimit((value) => value + 6)}>
          显示更多（还有 {results.length - limit} 项）
        </button>
      )}
    </section>
  );
}
