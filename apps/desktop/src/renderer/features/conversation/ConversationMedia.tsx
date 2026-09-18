import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { MediaGenerationWorkspace } from '@narrativeos/contracts';
import type { ProjectSpaceBridge } from '../project-space/project-space-model';
import { useLiveMediaWorkspace } from '../project-space/use-live-media-workspace';
import { GeneratedMediaPreview } from '../project-space/ProjectSpacePanel';
import {
  conversationMediaJobs,
  conversationMediaCrops,
  conversationMediaPending,
  conversationMediaPresentation,
  conversationMediaReference,
  type ConversationMediaCandidateEntry,
  type ConversationMediaItem,
} from './conversation-media';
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

function ConversationCandidateCards({
  entries,
}: {
  readonly entries: readonly ConversationMediaCandidateEntry[];
}) {
  const context = useContext(MediaContext);
  if (context?.workspace === undefined || context.workspace.projectId !== context.projectId)
    return null;
  return entries.map(({ candidate, job }) => {
    const name =
      typeof job.contextSnapshot.characterName === 'string'
        ? `${job.contextSnapshot.characterName} · `
        : '';
    const reference = conversationMediaReference(job, context.workspace!);
    const label = `${name}${job.role} · 候选 ${candidate.ordinal + 1}`;
    return (
      <figure className={css.card} key={candidate.id}>
        <div className={reference === null ? undefined : css.comparison}>
          {reference !== null && (
            <div>
              <span className={css.comparisonLabel}>{reference.label}</span>
              <VisibleMedia>
                <GeneratedMediaPreview
                  artifactId={reference.artifactId}
                  bridge={context.bridge}
                  expectedSha256={reference.sha256}
                  label={reference.label}
                  mediaKind="image"
                  projectId={context.projectId}
                />
              </VisibleMedia>
            </div>
          )}
          <div>
            {reference !== null && <span className={css.comparisonLabel}>生成候选</span>}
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
          </div>
        </div>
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
  });
}

export function ConversationMediaPresentation({ item }: { item: ConversationMediaItem }) {
  const context = useContext(MediaContext);
  if (context?.workspace === undefined || context.workspace.projectId !== context.projectId)
    return null;
  const presentation = conversationMediaPresentation(item, context.workspace);
  if (presentation === null) return null;
  return (
    <section aria-label={presentation.title ?? 'AI 展示的图片与视频'} className={css.results}>
      {presentation.title !== null && (
        <strong className={css.presentationTitle}>{presentation.title}</strong>
      )}
      <div className={css.grid}>
        <ConversationCandidateCards entries={presentation.entries} />
      </div>
    </section>
  );
}

export function ConversationMediaPending({ item }: { item: ConversationMediaItem }) {
  const pending = conversationMediaPending(item);
  if (pending === null) return null;
  return (
    <section
      aria-busy="true"
      aria-label={pending.title}
      aria-live="polite"
      className={css.pending}
      role="status"
    >
      <div aria-hidden="true" className={css.pendingVisual}>
        <span className={css.pendingPicture} />
        <span className={css.pendingLine} />
        <span className={css.pendingLineShort} />
      </div>
      <div className={css.pendingCopy}>
        <span>{pending.status}</span>
        <strong>{pending.title}</strong>
        <small>{pending.detail}</small>
      </div>
    </section>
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
  const comparedReferences = new Set(
    jobs
      .filter((job) => job.candidates.length > 0)
      .map((job) => conversationMediaReference(job, context.workspace!)?.artifactId),
  );
  const crops = conversationMediaCrops(items).filter(
    (crop) => !comparedReferences.has(crop.artifactId),
  );
  if (jobs.length === 0 && crops.length === 0) return null;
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
        {crops.map((crop) => (
          <figure className={css.card} key={crop.artifactId}>
            <VisibleMedia>
              <GeneratedMediaPreview
                artifactId={crop.artifactId}
                bridge={context.bridge}
                expectedSha256={crop.sha256}
                label="已准备的裁切参考图"
                mediaKind="image"
                projectId={context.projectId}
              />
            </VisibleMedia>
            <figcaption>
              <strong>已准备的裁切参考图</strong>
              <span>从原图裁切，尚未生成新画面</span>
            </figcaption>
          </figure>
        ))}
        <ConversationCandidateCards entries={results.slice(0, limit)} />
      </div>
      {results.length > limit && (
        <button type="button" onClick={() => setLimit((value) => value + 6)}>
          显示更多（还有 {results.length - limit} 项）
        </button>
      )}
    </section>
  );
}
