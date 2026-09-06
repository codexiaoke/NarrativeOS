import { useEffect, useRef, useState } from 'react';
import type {
  EpisodeScreenplayDocumentContent,
  ScreenplayVersion,
  ScreenplayWorkspaceBridge,
  SeriesCreativeDocumentContext,
} from '@narrativeos/contracts';
import { screenplaySceneTextLines } from '../../../shared/screenplay-text';
import { diffScreenplayLines } from './screenplay-diff';
import css from './ScreenplayWorkspace.module.css';

export function ScreenplayVersions({
  context,
  bridge,
  onSaved,
}: {
  readonly context: SeriesCreativeDocumentContext;
  readonly bridge: ScreenplayWorkspaceBridge;
  readonly onSaved: () => void;
}) {
  const [episodeNumber, setEpisodeNumber] = useState(
    context.screenplays[0]?.current.content.episodeNumber ?? 1,
  );
  const [selectedId, setSelectedId] = useState('');
  const [loaded, setLoaded] = useState<ScreenplayVersion | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const command = useRef({ intent: '', key: '' });
  const current = context.screenplays.find(
    (item) => item.current.content.episodeNumber === episodeNumber,
  );
  const versions = context.screenplayVersions
    .filter((item) => item.episodeNumber === episodeNumber)
    .toSorted((a, b) => b.versionNumber - a.versionNumber);
  const versionId = versions.some((item) => item.versionId === selectedId)
    ? selectedId
    : (versions[1]?.versionId ?? versions[0]?.versionId);
  const version = loaded?.versionId === versionId ? loaded : null;
  const projectId = context.project.projectId;
  useEffect(() => {
    if (!versionId) return;
    let active = true;
    void bridge
      .readVersion({ projectId, episodeNumber, versionId })
      .then((result) => {
        if (active) {
          setLoaded(result);
          setError(null);
        }
      })
      .catch((failure) => {
        if (active) setError(failure instanceof Error ? failure.message : '无法读取这个版本。');
      });
    return () => {
      active = false;
    };
  }, [bridge, projectId, episodeNumber, versionId]);
  if (!current) return <p className={css.muted}>当前项目还没有正式剧本版本。</p>;
  const names = new Map(
    context.characters?.current.content.characters.map((item) => [item.characterKey, item.name]),
  );
  const restore = async () => {
    if (!version || saving) return;
    const input = {
      projectId,
      episodeNumber,
      versionId: version.versionId,
      expectedCurrentVersionId: current.current.versionId,
    };
    const intent = JSON.stringify(input);
    if (command.current.intent !== intent) command.current = { intent, key: crypto.randomUUID() };
    setSaving(true);
    setError(null);
    setNotice('');
    try {
      const result = await bridge.restoreVersion({ ...input, idempotencyKey: command.current.key });
      setNotice(
        result.changed
          ? `已恢复为新版本 v${result.document.current.versionNumber}。`
          : '正文和引用设定均未变化，已保留当前版本。',
      );
      onSaved();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '恢复失败，请重试。');
    } finally {
      setSaving(false);
    }
  };
  return (
    <section className={css.versions} aria-label="剧本版本对比">
      <div className={css.versionSelectors}>
        <label>
          分集
          <select
            aria-label="选择分集"
            value={episodeNumber}
            disabled={saving}
            onChange={(event) => {
              setEpisodeNumber(Number(event.target.value));
              setSelectedId('');
              setError(null);
              setNotice('');
            }}
          >
            {context.screenplays.map((item) => (
              <option key={item.documentId} value={item.current.content.episodeNumber}>
                第 {item.current.content.episodeNumber} 集 · {item.current.content.title}
              </option>
            ))}
          </select>
        </label>
        <label>
          历史版本
          <select
            aria-label="比较版本"
            value={versionId ?? ''}
            disabled={saving}
            onChange={(event) => {
              setSelectedId(event.target.value);
              setError(null);
              setNotice('');
            }}
          >
            {versions.map((item) => (
              <option key={item.versionId} value={item.versionId}>
                v{item.versionNumber} · {new Date(item.createdAt).toLocaleString('zh-CN')}
              </option>
            ))}
          </select>
        </label>
      </div>
      {error && (
        <p className={css.error} role="alert">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {version ? (
        <>
          <div className={css.versionSummary}>
            <strong>
              v{version.versionNumber} → 当前 v{current.current.versionNumber}
            </strong>
            <p>{version.changeSummary}</p>
            <small>红色为旧版文字，绿色为当前新增文字。恢复会保留全部历史，生成一个新版本。</small>
          </div>
          <button
            className={css.restoreButton}
            type="button"
            disabled={
              saving ||
              version.versionId === current.current.versionId ||
              current.current.content.status === 'frozen'
            }
            onClick={() => void restore()}
          >
            {saving ? '正在恢复…' : `恢复到 v${version.versionNumber} 的内容`}
          </button>
          {(JSON.stringify(version.dependencies) !== JSON.stringify(current.current.dependencies) ||
            version.content.knowledgeRevisionId !==
              current.current.content.knowledgeRevisionId) && (
            <p className={css.muted}>
              两个版本引用的设定不同，恢复后请查看质量检查中的设定变更提示。
            </p>
          )}
          <ScreenplayVersionDiff
            before={version.content}
            after={current.current.content}
            names={names}
          />
        </>
      ) : (
        !error && <p role="status">正在读取版本…</p>
      )}
    </section>
  );
}

export function ScreenplayVersionDiff({
  before,
  after,
  names,
}: {
  readonly before: EpisodeScreenplayDocumentContent;
  readonly after: EpisodeScreenplayDocumentContent;
  readonly names: ReadonlyMap<string, string>;
}) {
  const [showUnchanged, setShowUnchanged] = useState(false);
  const metadata = (content: EpisodeScreenplayDocumentContent) => [
    `标题：${content.title}`,
    `第 ${content.seasonNumber} 季 · 第 ${content.episodeNumber} 集 · ${content.targetDurationSeconds} 秒`,
    `本集目标：${content.episodeObjective}`,
    `观众期待：${content.audiencePromise}`,
    `进入状态：${content.entryState}`,
    `退出状态：${content.exitState}`,
    `留下的问题：${content.nextQuestion}`,
    `状态：${content.status === 'frozen' ? '已锁定' : '正式'}`,
  ];
  const keys = [
    ...new Set([
      ...after.scenes.map((scene) => scene.sceneKey),
      ...before.scenes.map((scene) => scene.sceneKey),
    ]),
  ];
  const sections = [
    {
      key: 'episode',
      title: '本集设计',
      lines: diffScreenplayLines(metadata(before), metadata(after)),
    },
    ...keys.map((key) => {
      const oldScene = before.scenes.find((scene) => scene.sceneKey === key),
        newScene = after.scenes.find((scene) => scene.sceneKey === key);
      const oldIndex = before.scenes.findIndex((scene) => scene.sceneKey === key),
        newIndex = after.scenes.findIndex((scene) => scene.sceneKey === key);
      const associationsChanged =
        JSON.stringify(oldScene?.storylineEventKeys) !==
        JSON.stringify(newScene?.storylineEventKeys);
      return {
        key,
        title: newScene?.heading ?? oldScene!.heading,
        lines: diffScreenplayLines(
          oldScene
            ? [
                `场次：${oldIndex + 1}`,
                `关联故事事件：${oldScene.storylineEventKeys.length} 项${associationsChanged ? '（原版关联）' : ''}`,
                ...screenplaySceneTextLines(oldScene, names, true),
              ]
            : [],
          newScene
            ? [
                `场次：${newIndex + 1}`,
                `关联故事事件：${newScene.storylineEventKeys.length} 项${associationsChanged ? '（当前关联）' : ''}`,
                ...screenplaySceneTextLines(newScene, names, true),
              ]
            : [],
        ),
      };
    }),
  ].filter((section) => section.lines.some((line) => line.kind !== 'same'));
  return (
    <div className={css.diff}>
      {sections.length > 0 && (
        <label className={css.muted}>
          <input
            type="checkbox"
            checked={showUnchanged}
            onChange={(event) => setShowUnchanged(event.target.checked)}
          />{' '}
          显示未改动的内容
        </label>
      )}
      {sections.length === 0 ? (
        <p className={css.muted}>两个版本的剧本文字与分场设计一致。</p>
      ) : (
        sections.map((section) => (
          <details key={section.key} open>
            <summary>{section.title}</summary>
            {section.lines.map((line, index) =>
              line.kind === 'same' &&
              !showUnchanged &&
              section.lines[index - 1]?.kind !== 'added' &&
              section.lines[index - 1]?.kind !== 'removed' &&
              section.lines[index + 1]?.kind !== 'added' &&
              section.lines[index + 1]?.kind !== 'removed' ? null : line.kind === 'same' ? (
                <p className={css.diffSame} key={index}>
                  {line.text}
                </p>
              ) : (
                <p
                  className={line.kind === 'removed' ? css.diffRemoved : css.diffAdded}
                  key={index}
                >
                  <span aria-label={line.kind === 'removed' ? '旧版' : '当前'}>
                    {line.kind === 'removed' ? '−' : '+'}
                  </span>
                  {line.text}
                </p>
              ),
            )}
          </details>
        ))
      )}
    </div>
  );
}
