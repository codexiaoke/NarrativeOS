import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { MediaGenerationWorkspace } from '@narrativeos/contracts';
import type { ProjectSpaceBridge } from '../project-space/project-space-model';
import { useLiveMediaWorkspace } from '../project-space/use-live-media-workspace';
import { CharacterMediaActions } from '../project-space/CharacterMediaActions';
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
  refresh: () => Promise<void>;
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
  const { current, refresh } = useLiveMediaWorkspace(
    enabled ? bridge : undefined,
    projectId ?? undefined,
    undefined,
  );
  return (
    <MediaContext.Provider
      value={projectId === null ? null : { bridge, projectId, workspace: current, refresh }}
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
                ? '候选待选择'
                : '未采用'}
          </span>
          {job.targetType === 'character' && (
            <CharacterMediaActions
              bridge={context.bridge}
              projectId={context.projectId}
              character={
                typeof job.contextSnapshot.characterName === 'string'
                  ? job.contextSnapshot.characterName
                  : job.targetId
              }
              role={job.role}
              job={job}
              candidate={candidate}
              onRefresh={context.refresh}
            />
          )}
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
        {jobs.slice(0, limit).map((job) => (
          <section
            className={css.task}
            data-job-id={job.id}
            key={job.id}
            aria-label={`${job.role}生成任务`}
          >
            <div className={css.status} role="status">
              <strong>
                {typeof job.contextSnapshot.characterName === 'string'
                  ? `${job.contextSnapshot.characterName} · `
                  : ''}
                {job.role}
              </strong>
              <span>
                {(
                  {
                    created: '已创建',
                    queued: '排队中',
                    submitted: '已提交',
                    running: '正在生成',
                    collecting: '正在保存图片',
                    completed: '生成完成，请检查后选择采用',
                    failed: '本次生成未完成，可以重试',
                    canceled: '已取消',
                    canceling: '正在取消',
                    reconnect_required: '正在等待恢复连接',
                    unknown: '正在核对任务状态',
                  } as Record<string, string>
                )[job.status] ?? '后台处理中'}
              </span>
              {!['completed', 'failed', 'canceled'].includes(job.status) && (
                <small>后台自动更新，可继续聊天</small>
              )}
            </div>
            {job.candidates.length === 0 &&
              !['completed', 'failed', 'canceled'].includes(job.status) && (
                <div className={css.taskSkeleton} aria-hidden="true">
                  <span className={css.pendingPicture} />
                </div>
              )}
            <ConversationCandidateCards
              entries={job.candidates.map((candidate) => ({ candidate, job }))}
            />
            <details className={css.prompt}>
              <summary>查看本次生成要求</summary>
              <p>{job.effectivePositivePrompt}</p>
              {job.effectiveNegativePrompt && <p>排除内容：{job.effectiveNegativePrompt}</p>}
            </details>
            {job.targetType === 'character' && job.status !== 'completed' && (
              <CharacterMediaActions
                bridge={context.bridge}
                projectId={context.projectId}
                character={
                  typeof job.contextSnapshot.characterName === 'string'
                    ? job.contextSnapshot.characterName
                    : job.targetId
                }
                role={job.role}
                job={job}
                onRefresh={context.refresh}
              />
            )}
          </section>
        ))}
      </div>
      {jobs.length > limit && (
        <button type="button" onClick={() => setLimit((value) => value + 6)}>
          显示更多（还有 {jobs.length - limit} 项）
        </button>
      )}
    </section>
  );
}

export function ConversationMediaTask({ item }: { readonly item: ConversationMediaItem }) {
  const context = useContext(MediaContext);
  const jobs =
    context?.workspace === undefined ? [] : conversationMediaJobs([item], context.workspace);
  if (jobs.length > 0) return <ConversationMediaResults items={[item]} />;
  if (item.status === 'running' || context?.workspace === undefined)
    return <ConversationMediaPending item={{ ...item, status: 'running' }} />;
  return (
    <div className={css.status} role="status">
      <strong>暂未读取到生成任务</strong>
      <span>可以刷新任务记录，或在对话中继续检查。</span>
      <button type="button" onClick={() => void context.refresh().catch(() => undefined)}>
        刷新任务
      </button>
    </div>
  );
}
