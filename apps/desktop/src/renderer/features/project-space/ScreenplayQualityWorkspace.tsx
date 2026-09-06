import { useEffect, useState, type ReactNode } from 'react';
import type {
  ScreenplayReviewIssue,
  ScreenplaySavedReview,
  ScreenplayWorkspaceBridge,
  SeriesCreativeDocumentContext,
} from '@narrativeos/contracts';
import { ScreenplayTextEditor } from './ScreenplayTextEditor';
import css from './ScreenplayWorkspace.module.css';

type Repair = {
  episodeNumber: number | null;
  sceneKey?: string;
  elementIndex?: number;
  quote?: string;
  instruction: string;
};
export function ScreenplayQualityWorkspace({
  context,
  bridge,
  onSaved,
  children,
}: {
  readonly context: SeriesCreativeDocumentContext;
  readonly bridge: ScreenplayWorkspaceBridge;
  readonly onSaved: () => void;
  readonly children: ReactNode;
}) {
  const [loaded, setLoaded] = useState<{
    context: SeriesCreativeDocumentContext;
    reviews: ScreenplaySavedReview[];
  } | null>(null);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [repair, setRepair] = useState<Repair | null>(null);
  const [limit, setLimit] = useState(12);
  useEffect(() => {
    let active = true;
    void bridge
      .getReviews(context.project.projectId)
      .then((items) => {
        if (active) {
          setLoaded({ context, reviews: items });
          setError(null);
        }
      })
      .catch((failure) => {
        if (active) setError(failure instanceof Error ? failure.message : '无法读取审读结果。');
      });
    return () => {
      active = false;
    };
  }, [bridge, context, revision]);
  const currentReviews = (loaded?.context === context ? loaded.reviews : []).filter((review) =>
    context.screenplays.some((item) => item.current.versionId === review.screenplayVersionId),
  );
  const openIssue = (
    review: ScreenplaySavedReview,
    issue: ScreenplayReviewIssue,
    location?: ScreenplayReviewIssue['locations'][number],
  ) => {
    setRepair({
      episodeNumber: review.episodeNumber,
      ...(location ?? {}),
      instruction: `针对这条审读意见修改选段，保留已确认事实和人物意图；不要扩写无关部分：${issue.message}`,
    });
  };
  return (
    <div className={css.quality}>
      <header>
        <h3>审读与修订</h3>
        <p className={css.muted}>
          先核对意见和原文，再预览改写。采用后会生成新版本，旧审读不会算作新稿的结论。
        </p>
      </header>
      {repair && (
        <section className={css.repairPanel} aria-label="问题修复预览">
          <div className={css.toolbar}>
            <strong>定位原文并修复</strong>
            <button type="button" onClick={() => setRepair(null)}>
              关闭修复
            </button>
          </div>
          <p>{repair.instruction}</p>
          <ScreenplayIssueRepair
            key={JSON.stringify(repair)}
            context={context}
            bridge={bridge}
            repair={repair}
            onSaved={() => {
              setRepair(null);
              onSaved();
            }}
          />
        </section>
      )}
      <section>
        <div className={css.toolbar}>
          <h4>AI 审读</h4>
          <button type="button" onClick={() => setRevision((value) => value + 1)}>
            刷新审读结果
          </button>
        </div>
        <small className={css.muted}>读取已保存的结果，不调用模型。</small>
        {error && (
          <p className={css.error} role="alert">
            {error}
          </p>
        )}
        {currentReviews.length === 0 && (
          <p className={css.muted}>
            当前版本暂无 AI 审读。可以在对话中要求审读本集，完成后在这里查看。
          </p>
        )}
        {currentReviews.map((review) => (
          <article className={css.reviewCard} key={review.reviewId}>
            <strong>
              第 {review.episodeNumber} 集 · {review.accepted ? '审读通过' : '需要修订'}
            </strong>
            <p className={css.muted}>
              {review.modelId} · {new Date(review.createdAt).toLocaleString('zh-CN')}
            </p>
            <div className={css.scores}>
              {Object.entries(review.scores).map(([key, value]) => (
                <span key={key}>
                  {
                    (
                      {
                        dramaticDrive: '戏剧推进',
                        characterVoice: '人物声线',
                        causality: '因果',
                        endingPayoff: '结局兑现',
                        pacing: '节奏',
                        specificity: '具体性',
                      } as Record<string, string>
                    )[key]
                  }
                  <strong>{value} / 5</strong>
                </span>
              ))}
            </div>
            {review.issues.map((issue, index) => (
              <div className={css.reviewIssue} key={index}>
                <small>
                  {issue.severity === 'blocking'
                    ? '需修复'
                    : issue.severity === 'uncertainty'
                      ? '待核实，不自动退稿'
                      : '可选润色'}
                </small>
                <p>{issue.message}</p>
                <div className={css.toolbar}>
                  {issue.locations.length ? (
                    issue.locations.map((location, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => openIssue(review, issue, location)}
                      >
                        定位原文 {i + 1}
                      </button>
                    ))
                  ) : (
                    <button type="button" onClick={() => openIssue(review, issue)}>
                      选择原文并修复
                    </button>
                  )}
                </div>
              </div>
            ))}
            {review.issues.length === 0 && <p>本次审读没有提出修改意见。</p>}
          </article>
        ))}
      </section>
      <section>
        <h4>结构与连续性检查 · {context.screenplayQuality.findings.length} 项</h4>
        {context.screenplayQuality.findings.slice(0, limit).map((finding, index) => (
          <article className={css.reviewCard} key={index}>
            <small>
              {finding.severity} ·{' '}
              {finding.episodeNumber === null ? '全剧' : `第 ${finding.episodeNumber} 集`}
            </small>
            <strong>{finding.message}</strong>
            <p>{finding.evidence}</p>
            <p className={css.muted}>{finding.recommendation}</p>
            <button
              type="button"
              disabled={context.screenplays.length === 0}
              onClick={() =>
                setRepair({
                  episodeNumber: finding.episodeNumber,
                  ...(finding.sceneKey ? { sceneKey: finding.sceneKey } : {}),
                  instruction: `${finding.message}。${finding.recommendation}`,
                })
              }
            >
              定位与修复
            </button>
          </article>
        ))}
        {context.screenplayQuality.findings.length > limit && (
          <button type="button" onClick={() => setLimit((value) => value + 12)}>
            显示后面的检查项…
          </button>
        )}
      </section>
      <details>
        <summary>查看完整检查与连续性账</summary>
        {children}
      </details>
    </div>
  );
}

function ScreenplayIssueRepair({
  context,
  bridge,
  repair,
  onSaved,
}: {
  readonly context: SeriesCreativeDocumentContext;
  readonly bridge: ScreenplayWorkspaceBridge;
  readonly repair: Repair;
  readonly onSaved: () => void;
}) {
  const [sourceContext] = useState(context);
  const scenes = sourceContext.screenplays.flatMap((document) =>
    document.current.content.scenes.map((scene) => ({
      document,
      scene,
      key: `${document.current.content.episodeNumber}:${scene.sceneKey}`,
    })),
  );
  const initialScene = scenes.find(
    (item) =>
      item.scene.sceneKey === repair.sceneKey &&
      item.document.current.content.episodeNumber === repair.episodeNumber,
  );
  const [sceneKey, setSceneKey] = useState(initialScene?.key ?? '');
  const [index, setIndex] = useState(repair.elementIndex ?? -1);
  const selected = scenes.find((item) => item.key === sceneKey);
  const element = selected?.scene.elements[index];
  const text = element?.kind === 'performance' ? element.note : element?.text;
  const quoteStart = repair.quote && text ? text.indexOf(repair.quote) : -1;
  const uniqueQuote = quoteStart >= 0 && text!.indexOf(repair.quote!, quoteStart + 1) < 0;
  return (
    <div className={css.versionSelectors}>
      {selected &&
        !context.screenplays.some(
          (item) => item.current.versionId === selected.document.current.versionId,
        ) && (
          <p className={css.error} role="alert">
            这集已有新版本。已保留当前编辑内容，请关闭修复后重新定位；旧选段无法覆盖新稿。
          </p>
        )}
      <label>
        选择场景
        <select
          aria-label="修复场景"
          value={sceneKey}
          onChange={(event) => {
            setSceneKey(event.target.value);
            setIndex(-1);
          }}
        >
          <option value="">请选择对应的场景</option>
          {scenes.map((item) => (
            <option key={item.key} value={item.key}>
              第 {item.document.current.content.episodeNumber} 集 · {item.scene.heading}
            </option>
          ))}
        </select>
      </label>
      {selected && (
        <label>
          选择段落
          <select
            aria-label="修复段落"
            value={index}
            onChange={(event) => setIndex(Number(event.target.value))}
          >
            <option value={-1}>请选择需要修改的段落</option>
            {selected.scene.elements.map((item, i) => (
              <option key={i} value={i}>
                {i + 1}.{' '}
                {item.kind === 'dialogue' ? '对白' : item.kind === 'action' ? '动作' : '表演'} ·{' '}
                {(item.kind === 'performance' ? item.note : item.text).slice(0, 45)}
              </option>
            ))}
          </select>
        </label>
      )}
      {selected &&
        element &&
        text &&
        (selected.document.current.content.status === 'frozen' ? (
          <p className={css.muted}>这集剧本已锁定。</p>
        ) : (
          <ScreenplayTextEditor
            key={`${selected.key}:${index}:${selected.document.current.versionId}`}
            bridge={bridge}
            onSaved={onSaved}
            maximum={
              element.kind === 'dialogue' ? 2_000 : element.kind === 'action' ? 8_000 : 1_000
            }
            initialInstruction={repair.instruction.slice(0, 2_000)}
            initialSelection={
              uniqueQuote
                ? { startOffset: quoteStart, endOffset: quoteStart + repair.quote!.length }
                : { startOffset: 0, endOffset: text.length }
            }
            target={{
              projectId: context.project.projectId,
              episodeNumber: selected.document.current.content.episodeNumber,
              expectedCurrentVersionId: selected.document.current.versionId,
              sceneKey: selected.scene.sceneKey,
              elementIndex: index,
              expectedText: text,
            }}
          />
        ))}
    </div>
  );
}
