import { CheckCircle2, PackageCheck, RefreshCw, ShieldAlert } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';

import type {
  DeliveryBriefReleaseCollection,
  DialogueFlowSnapshot,
  ProjectAspectRatio,
  ScriptReleaseCollection,
  StructuredScriptVersion,
} from '@narrativeos/contracts';

interface ReleasePanelProps {
  readonly projectId: string;
}

interface ReleasePanelData {
  readonly aspectRatio: ProjectAspectRatio;
  readonly delivery: DeliveryBriefReleaseCollection;
  readonly scripts: ScriptReleaseCollection;
  readonly structuredScript: StructuredScriptVersion | null;
}

const EMPTY_DELIVERY: DeliveryBriefReleaseCollection = {
  currentReleaseId: null,
  items: [],
  projectId: '00000000-0000-4000-8000-000000000000',
  state: 'empty',
};

const EMPTY_SCRIPT: ScriptReleaseCollection = {
  currentReleaseId: null,
  impactAssessments: [],
  items: [],
  projectId: '00000000-0000-4000-8000-000000000000',
  state: 'empty',
};

export function ReleasePanel({ projectId }: ReleasePanelProps) {
  const [delivery, setDelivery] = useState<DeliveryBriefReleaseCollection>({
    ...EMPTY_DELIVERY,
    projectId,
  });
  const [scripts, setScripts] = useState<ScriptReleaseCollection>({
    ...EMPTY_SCRIPT,
    projectId,
  });
  const [structuredScript, setStructuredScript] = useState<StructuredScriptVersion | null>(null);
  const [aspectRatio, setAspectRatio] = useState<ProjectAspectRatio>('16:9');
  const [dialogueFlow, setDialogueFlow] = useState<DialogueFlowSnapshot | null>(null);
  const [budgetYuan, setBudgetYuan] = useState('1000');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await fetchReleasePanelData(projectId);
      setError(false);
      setAspectRatio(data.aspectRatio);
      setDelivery(data.delivery);
      setScripts(data.scripts);
      setStructuredScript(data.structuredScript);
      setDialogueFlow(null);
    } catch {
      setError(true);
    }
  }, [projectId]);

  useEffect(() => {
    let active = true;
    void fetchReleasePanelData(projectId).then(
      (data) => {
        if (!active) return;
        setError(false);
        setAspectRatio(data.aspectRatio);
        setDelivery(data.delivery);
        setScripts(data.scripts);
        setStructuredScript(data.structuredScript);
        setDialogueFlow(null);
      },
      () => {
        if (active) setError(true);
      },
    );
    return () => {
      active = false;
    };
  }, [projectId]);

  const currentDelivery = useMemo(
    () => delivery.items.find((item) => item.deliveryBriefReleaseId === delivery.currentReleaseId),
    [delivery],
  );
  const currentScriptRelease = useMemo(
    () => scripts.items.find((item) => item.scriptReleaseId === scripts.currentReleaseId),
    [scripts],
  );
  const latestImpact = scripts.impactAssessments[0] ?? null;

  async function run(action: () => Promise<unknown>): Promise<void> {
    setBusy(true);
    setError(false);
    try {
      await action();
      await load();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  function publishDeliveryBrief(): Promise<void> {
    const maximumCostMinorUnits = Math.round(Number(budgetYuan) * 100);
    const resolution = defaultResolution(aspectRatio);
    return run(() =>
      window.narrativeOS.projects.publishDeliveryBrief({
        budget: {
          cloudExecutionRequiresApproval: true,
          currency: 'CNY',
          maximumCostMinorUnits:
            Number.isSafeInteger(maximumCostMinorUnits) && maximumCostMinorUnits >= 0
              ? maximumCostMinorUnits
              : null,
        },
        changeSummary:
          currentDelivery === undefined ? '锁定首版交付约束。' : '发布新的交付约束版本。',
        compatibilityDeclaration: '由用户确认；下游 Script Release 需要显式影响评估。',
        deliverySpecification: {
          audioCodec: 'aac',
          audioSampleRateHz: 48_000,
          channelLayout: 'stereo',
          colorSpace: 'rec709',
          container: 'mp4',
          frameRate: { denominator: 1_001, numerator: 24_000 },
          heightPixels: resolution.height,
          videoCodec: 'h264',
          widthPixels: resolution.width,
        },
        expectedCurrentDeliveryBriefReleaseId: currentDelivery?.deliveryBriefReleaseId ?? null,
        idempotencyKey: crypto.randomUUID(),
        projectId,
      }),
    );
  }

  function publishScriptRelease(): Promise<void> {
    if (currentDelivery === undefined || structuredScript === null) return Promise.resolve();
    return run(() =>
      window.narrativeOS.narrative.publishScriptRelease({
        changeSummary:
          currentScriptRelease === undefined ? '锁定首版结构化剧本。' : '发布新的剧本锁定版本。',
        compatibilityDeclaration: '当前剧本诊断通过并锁定到当前交付简报。',
        deliveryBriefReleaseId: currentDelivery.deliveryBriefReleaseId,
        expectedCurrentScriptReleaseId: currentScriptRelease?.scriptReleaseId ?? null,
        idempotencyKey: crypto.randomUUID(),
        projectId,
        reason: '交接视觉开发。',
        structuredScriptVersionId: structuredScript.structuredScriptVersionId,
      }),
    );
  }

  function assessImpact(): Promise<void> {
    if (currentDelivery === undefined || currentScriptRelease === undefined) {
      return Promise.resolve();
    }
    return run(() =>
      window.narrativeOS.narrative.assessScriptReleaseImpact({
        candidateDeliveryBriefReleaseId: currentDelivery.deliveryBriefReleaseId,
        idempotencyKey: crypto.randomUUID(),
        projectId,
        scriptReleaseId: currentScriptRelease.scriptReleaseId,
      }),
    );
  }

  async function inspectDialogueFlow(): Promise<void> {
    if (currentScriptRelease === undefined) return;
    setBusy(true);
    setError(false);
    try {
      setDialogueFlow(
        await window.narrativeOS.narrative.getDialogueFlow({
          projectId,
          scriptReleaseId: currentScriptRelease.scriptReleaseId,
          scriptSceneId: null,
        }),
      );
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="story-bible release-panel" aria-labelledby="release-panel-title">
      <div className="section-heading story-bible__heading">
        <div>
          <h3 id="release-panel-title">发布中心 · 交付与剧本锁定</h3>
          <p>交付简报属于项目，剧本发布属于 Narrative；两者以显式依赖和影响评估连接。</p>
        </div>
        <button
          className="secondary-button"
          disabled={busy}
          onClick={() => void load()}
          type="button"
        >
          <RefreshCw aria-hidden="true" size={15} /> 刷新
        </button>
      </div>

      {error ? (
        <p className="story-bible__error" role="alert">
          发布操作失败；请先确认目标分类、权利状态、剧情计划和剧本诊断均已就绪。
        </p>
      ) : null}

      <div className="story-bible__editors release-panel__editors">
        <article className="story-bible__form release-panel__card">
          <div className="section-heading">
            <div>
              <h4>Delivery Brief Release</h4>
              <p>
                {currentDelivery === undefined
                  ? '尚未发布'
                  : `当前 v${currentDelivery.releaseSequence}`}
              </p>
            </div>
            <PackageCheck aria-hidden="true" size={18} />
          </div>
          <label className="create-control">
            <span>预算上限（人民币元）</span>
            <input
              min="0"
              onChange={(event) => setBudgetYuan(event.target.value)}
              step="1"
              type="number"
              value={budgetYuan}
            />
          </label>
          <p>
            预设：{aspectRatio} · 24,000/1,001 fps · Rec.709 · H.264/AAC；发布时从项目读取权威分类。
          </p>
          <button disabled={busy} onClick={() => void publishDeliveryBrief()} type="button">
            {currentDelivery === undefined ? '发布交付简报 v1' : '发布新版交付简报'}
          </button>
          {currentDelivery !== undefined ? (
            <button
              className="secondary-button"
              disabled={busy}
              onClick={() =>
                void run(() =>
                  window.narrativeOS.projects.revokeDeliveryBrief({
                    deliveryBriefReleaseId: currentDelivery.deliveryBriefReleaseId,
                    idempotencyKey: crypto.randomUUID(),
                    projectId,
                    reason: '用户在发布中心撤销。',
                  }),
                )
              }
              type="button"
            >
              撤销当前交付简报
            </button>
          ) : null}
        </article>

        <article className="story-bible__form release-panel__card">
          <div className="section-heading">
            <div>
              <h4>Script Release</h4>
              <p>
                {currentScriptRelease === undefined
                  ? '尚未锁定'
                  : `当前 v${currentScriptRelease.releaseSequence} · ${currentScriptRelease.dependencies.length} 项依赖 · ${currentScriptRelease.scriptReleaseChangeSet.changeItems.length} 项变更`}
              </p>
            </div>
            <CheckCircle2 aria-hidden="true" size={18} />
          </div>
          <p>
            {structuredScript === null
              ? '请先保存结构化剧本。'
              : `待发布 StructuredScript v${structuredScript.version} · ${structuredScript.scenes.length + structuredScript.scriptBeats.length + structuredScript.actionBlocks.length + structuredScript.dialogueLines.length} 个成员`}
          </p>
          <button
            disabled={busy || currentDelivery === undefined || structuredScript === null}
            onClick={() => void publishScriptRelease()}
            type="button"
          >
            {currentScriptRelease === undefined
              ? '锁定 Script Release v1'
              : '锁定新版 Script Release'}
          </button>
          <button
            className="secondary-button"
            disabled={busy || currentDelivery === undefined || currentScriptRelease === undefined}
            onClick={() => void assessImpact()}
            type="button"
          >
            评估当前交付影响
          </button>
          <button
            className="secondary-button"
            disabled={busy || currentScriptRelease === undefined}
            onClick={() => void inspectDialogueFlow()}
            type="button"
          >
            查看锁定 Dialogue Flow
          </button>
          {currentScriptRelease !== undefined ? (
            <button
              className="secondary-button"
              disabled={busy}
              onClick={() =>
                void run(() =>
                  window.narrativeOS.narrative.revokeScriptRelease({
                    idempotencyKey: crypto.randomUUID(),
                    projectId,
                    reason: '用户在发布中心撤销。',
                    scriptReleaseId: currentScriptRelease.scriptReleaseId,
                  }),
                )
              }
              type="button"
            >
              撤销当前 Script Release
            </button>
          ) : null}
        </article>
      </div>

      <div className="story-bible__state release-panel__state" aria-live="polite">
        <article>
          <strong>交付历史</strong>
          <span>{delivery.items.length} 个不可变版本</span>
          <small>{currentDelivery?.manifestHash.slice(0, 12) ?? '等待首发'}</small>
        </article>
        <article>
          <strong>剧本历史</strong>
          <span>{scripts.items.length} 个不可变版本</span>
          <small>{currentScriptRelease?.manifestHash.slice(0, 12) ?? '等待锁定'}</small>
        </article>
        <article>
          <strong>最新影响</strong>
          <span>{latestImpact?.overallResult ?? '尚未评估'}</span>
          <small>{latestImpact?.freshness ?? 'unknown'}</small>
        </article>
        <article>
          <strong>Dialogue Flow</strong>
          <span>
            {dialogueFlow === null
              ? currentScriptRelease?.dialogueFlowLock == null
                ? '尚未锁定'
                : '已锁定，等待查看'
              : `${dialogueFlow.scenes.length} 场 · ${dialogueFlow.scenes.reduce(
                  (total, scene) => total + scene.orderedElements.length,
                  0,
                )} 个顺序元素`}
          </span>
          <small>
            {dialogueFlow?.contentHash.slice(0, 12) ??
              currentScriptRelease?.dialogueFlowLock?.contentHash.slice(0, 12) ??
              '无 Flow hash'}
          </small>
        </article>
        {latestImpact?.freshness === 'blocked' ? <ShieldAlert aria-label="存在阻断影响" /> : null}
      </div>
    </section>
  );
}

function defaultResolution(aspectRatio: ProjectAspectRatio): {
  readonly height: number;
  readonly width: number;
} {
  if (aspectRatio === '9:16') return { height: 1_920, width: 1_080 };
  if (aspectRatio === '1:1') return { height: 1_080, width: 1_080 };
  if (aspectRatio === '4:3') return { height: 1_080, width: 1_440 };
  return { height: 1_080, width: 1_920 };
}

async function fetchReleasePanelData(projectId: string): Promise<ReleasePanelData> {
  const [project, delivery, scripts, structuredScripts] = await Promise.all([
    window.narrativeOS.projects.open(projectId),
    window.narrativeOS.projects.getDeliveryBriefs({
      deliveryBriefReleaseId: null,
      projectId,
    }),
    window.narrativeOS.narrative.getScriptReleases({ projectId, scriptReleaseId: null }),
    window.narrativeOS.narrative.getStructuredScript({
      narrativeRealizationId: null,
      projectId,
      structuredScriptVersionId: null,
    }),
  ]);
  return {
    aspectRatio: project.deliveryClassification.aspectRatio,
    delivery,
    scripts,
    structuredScript: structuredScripts.items[0] ?? null,
  };
}
