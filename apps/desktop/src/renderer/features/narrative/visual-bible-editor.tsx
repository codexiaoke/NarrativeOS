import { BookImage, Link2, PackageCheck, Plus, RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';

import type {
  VisualBibleDraft,
  VisualBibleVersion,
  VisualBibleWorkspace,
  VisualLookDraft,
  VisualSubjectKind,
} from '@narrativeos/contracts';

interface VisualBibleEditorProps {
  readonly projectId: string;
}

export function VisualBibleEditor({ projectId }: VisualBibleEditorProps) {
  const [workspace, setWorkspace] = useState<VisualBibleWorkspace | null>(null);
  const [draft, setDraft] = useState<VisualBibleDraft | null>(null);
  const [sceneKey, setSceneKey] = useState('');
  const [continuityLookId, setContinuityLookId] = useState('');
  const [worldStart, setWorldStart] = useState(0);
  const [worldEnd, setWorldEnd] = useState(20);
  const [changeReason, setChangeReason] = useState('保持场内造型连续。');
  const [reason, setReason] = useState('保存视觉圣经草稿。');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async (): Promise<void> => {
    try {
      const next = await window.narrativeOS.production.getVisualBible({
        projectId,
        visualBibleReleaseId: null,
        visualBibleVersionId: null,
      });
      setWorkspace(next);
      const current = next.versions.find(
        (item) => item.visualBibleVersionId === next.currentVersionId,
      );
      const nextDraft = current === undefined ? createEmptyDraft() : versionToDraft(current);
      setDraft(nextDraft);
      const firstBinding = nextDraft.lookBindings[0];
      const firstGroup = nextDraft.continuityGroups[0];
      setContinuityLookId(firstBinding?.visualLookId ?? nextDraft.looks[0]?.visualLookId ?? '');
      setSceneKey(
        firstBinding === undefined
          ? sceneOptionKey(next.scenes[0])
          : sceneOptionKey(firstBinding.sceneRef),
      );
      setWorldStart(firstBinding?.worldRange.startOrdinal ?? 0);
      setWorldEnd(firstBinding?.worldRange.endOrdinal ?? 20);
      setChangeReason(firstGroup?.changeReason ?? '保持场内造型连续。');
      setError('');
    } catch {
      setError('视觉圣经未能读取，请检查上游正式版本。');
    }
  }, [projectId]);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  async function save(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (workspace?.upstream === null || workspace === null || draft === null) return;
    const scene = workspace.scenes.find((item) => sceneOptionKey(item) === sceneKey);
    const look = draft.looks.find((item) => item.visualLookId === continuityLookId);
    if (scene === undefined || look === undefined) {
      setError('请选择用于连续性绑定的 Look 与正式剧本场景。');
      return;
    }
    const currentGroup = draft.continuityGroups[0];
    const currentBinding = draft.lookBindings[0];
    const reusesContinuity =
      currentGroup?.storyEntityId === look.storyEntityId && currentGroup.subjectKind === look.kind;
    const continuityGroupId = reusesContinuity
      ? currentGroup.continuityGroupId
      : crypto.randomUUID();
    const reusesBinding =
      reusesContinuity &&
      currentBinding?.storyEntityId === look.storyEntityId &&
      currentBinding.subjectKind === look.kind;
    const nextDraft: VisualBibleDraft = {
      ...draft,
      continuityGroups: [
        {
          allowDocumentedOverride: false,
          baselineVisualLookId: look.visualLookId,
          changeReason,
          continuityGroupId,
          dimensions: dimensionsFor(look.kind),
          expectedCurrentVersionId: reusesContinuity ? currentGroup.expectedCurrentVersionId : null,
          label: `${look.label} · 连续性`,
          sceneRefs: [{ scriptSceneId: scene.scriptSceneId, version: scene.version }],
          storyEntityId: look.storyEntityId,
          subjectKind: look.kind,
          worldRange: { endOrdinal: worldEnd, startOrdinal: worldStart },
        },
      ],
      lookBindings: [
        {
          continuityGroupId,
          expectedCurrentVersionId: reusesBinding ? currentBinding.expectedCurrentVersionId : null,
          lookBindingId: reusesBinding ? currentBinding.lookBindingId : crypto.randomUUID(),
          overrideReason: null,
          sceneRef: { scriptSceneId: scene.scriptSceneId, version: scene.version },
          storyEntityId: look.storyEntityId,
          subjectKind: look.kind,
          visualLookId: look.visualLookId,
          worldRange: { endOrdinal: worldEnd, startOrdinal: worldStart },
        },
      ],
    };
    setBusy(true);
    try {
      await window.narrativeOS.production.saveVisualBible({
        draft: nextDraft,
        idempotencyKey: crypto.randomUUID(),
        projectId,
        reason,
        scriptReleaseId: workspace.upstream.scriptReleaseId,
        visualClassificationVersionId: workspace.upstream.visualClassificationVersionId,
      });
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '视觉圣经保存失败。');
    } finally {
      setBusy(false);
    }
  }

  async function publish(): Promise<void> {
    if (workspace?.currentVersionId === null || workspace === null) return;
    setBusy(true);
    try {
      await window.narrativeOS.production.publishVisualBible({
        changeSummary: '确认当前视觉圣经用于后续生产。',
        compatibilityDeclaration: '锁定当前 Script Release 与 Visual Classification。',
        expectedCurrentReleaseId: workspace.currentReleaseId,
        idempotencyKey: crypto.randomUUID(),
        projectId,
        visualBibleVersionId: workspace.currentVersionId,
      });
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '视觉圣经发布失败。');
    } finally {
      setBusy(false);
    }
  }

  async function revoke(): Promise<void> {
    if (workspace?.currentReleaseId === null || workspace === null) return;
    setBusy(true);
    try {
      await window.narrativeOS.production.revokeVisualBible({
        idempotencyKey: crypto.randomUUID(),
        projectId,
        reason: '撤销当前视觉圣经发布。',
        visualBibleReleaseId: workspace.currentReleaseId,
      });
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '视觉圣经撤销失败。');
    } finally {
      setBusy(false);
    }
  }

  if (workspace === null || draft === null) {
    return <p className="narrative-empty">正在读取 Visual Bible 工作台。</p>;
  }

  const hasCharacter = draft.looks.some((look) => look.kind === 'character');
  const hasLocation = draft.looks.some((look) => look.kind === 'location');
  const canPublish = workspace.currentVersionId !== null && hasCharacter && hasLocation;

  return (
    <section
      className="classification-panel visual-bible-panel"
      aria-labelledby="visual-bible-title"
    >
      <div className="section-heading classification-panel__heading">
        <div>
          <h3 id="visual-bible-title">Visual Bible · Look 与连续性</h3>
          <p>具体色板、光线、材质、角色/地点/道具造型和场景绑定由 Production 持有。</p>
        </div>
        <span>
          {workspace.currentVersionId === null
            ? '尚无版本'
            : `v${workspace.versions[0]?.version ?? 1}`}
        </span>
      </div>

      {workspace.state === 'blocked' ? (
        <p className="narrative-empty">
          请先发布 Script Release，并确认当前 Visual Classification。
        </p>
      ) : (
        <form className="classification-form" onSubmit={(event) => void save(event)}>
          <StyleEditor draft={draft} onChange={setDraft} />

          <div className="section-heading classification-control--wide">
            <div>
              <h4>Character / Location / Prop Looks</h4>
              <p>Look 只描述视觉实现，不会写回 Story Bible 事实。</p>
            </div>
            <BookImage aria-hidden="true" size={18} />
          </div>
          <div className="visual-bible-actions classification-control--wide">
            {(['character', 'location', 'prop'] as const).map((kind) => (
              <button
                className="secondary-button"
                disabled={!canAddLook(workspace, draft, kind)}
                key={kind}
                onClick={() => setDraft(addLook(workspace, draft, kind))}
                type="button"
              >
                <Plus aria-hidden="true" size={14} /> 添加{kindLabel(kind)} Look
              </button>
            ))}
          </div>
          {draft.looks.map((look) => (
            <LookEditor
              artifacts={workspace.referenceArtifacts}
              key={look.visualLookId}
              look={look}
              onChange={(next) =>
                setDraft({
                  ...draft,
                  looks: draft.looks.map((item) =>
                    item.visualLookId === next.visualLookId ? next : item,
                  ),
                })
              }
              onRemove={() =>
                setDraft({
                  ...draft,
                  looks: draft.looks.filter((item) => item.visualLookId !== look.visualLookId),
                })
              }
            />
          ))}

          <div className="section-heading classification-control--wide">
            <div>
              <h4>最小连续性与精确场景绑定</h4>
              <p>绑定 Script Release 中明确的 Scene Version 和 Story world range。</p>
            </div>
            <Link2 aria-hidden="true" size={18} />
          </div>
          <label className="create-control">
            <span>基准 Look</span>
            <select
              value={continuityLookId}
              onChange={(event) => setContinuityLookId(event.target.value)}
            >
              <option value="">请选择</option>
              {draft.looks.map((look) => (
                <option key={look.visualLookId} value={look.visualLookId}>
                  {kindLabel(look.kind)} · {look.label}
                </option>
              ))}
            </select>
          </label>
          <label className="create-control">
            <span>正式剧本场景</span>
            <select value={sceneKey} onChange={(event) => setSceneKey(event.target.value)}>
              <option value="">请选择</option>
              {workspace.scenes.map((scene) => (
                <option key={sceneOptionKey(scene)} value={sceneOptionKey(scene)}>
                  {scene.order + 1}. {scene.heading} · v{scene.version}
                </option>
              ))}
            </select>
          </label>
          <label className="create-control">
            <span>世界起点</span>
            <input
              min={0}
              onChange={(event) => setWorldStart(event.currentTarget.valueAsNumber)}
              type="number"
              value={worldStart}
            />
          </label>
          <label className="create-control">
            <span>世界终点</span>
            <input
              min={worldStart}
              onChange={(event) => setWorldEnd(event.currentTarget.valueAsNumber)}
              type="number"
              value={worldEnd}
            />
          </label>
          <label className="create-control classification-control--wide">
            <span>连续性理由</span>
            <input
              maxLength={500}
              onChange={(event) => setChangeReason(event.target.value)}
              required
              value={changeReason}
            />
          </label>
          <label className="create-control classification-control--wide">
            <span>版本说明</span>
            <input
              maxLength={500}
              onChange={(event) => setReason(event.target.value)}
              required
              value={reason}
            />
          </label>

          {error === '' ? null : (
            <p className="classification-error classification-control--wide" role="alert">
              {error}
            </p>
          )}
          <div className="narrative-form__actions classification-control--wide visual-bible-actions">
            <button
              className="primary-button"
              disabled={
                busy || draft.looks.length === 0 || sceneKey === '' || continuityLookId === ''
              }
              type="submit"
            >
              {busy
                ? '处理中'
                : workspace.currentVersionId === null
                  ? '保存首版 Visual Bible'
                  : '创建 Visual Bible 新版本'}
            </button>
            <button
              className="secondary-button"
              disabled={busy || !canPublish}
              onClick={() => void publish()}
              type="button"
            >
              <PackageCheck aria-hidden="true" size={15} /> 发布当前版本
            </button>
            <button
              className="secondary-button"
              disabled={busy || workspace.currentReleaseId === null}
              onClick={() => void revoke()}
              type="button"
            >
              <RotateCcw aria-hidden="true" size={15} /> 撤销当前发布
            </button>
          </div>
        </form>
      )}

      {workspace.versions.length === 0 ? null : (
        <details className="classification-history">
          <summary>版本、变化与影响（{workspace.versions.length}）</summary>
          <ol>
            {workspace.versions.map((version) => (
              <li key={version.visualBibleVersionId}>
                <div>
                  <strong>Visual Bible v{version.version}</strong>
                  <span>{version.createdAt.slice(0, 16).replace('T', ' ')}</span>
                </div>
                <p>{version.reason}</p>
                <small>
                  {version.looks.length} Looks · {version.changeSet.changeItems.length} 实际变化 ·{' '}
                  {version.impactAssessment.items.length} 影响范围
                </small>
              </li>
            ))}
          </ol>
        </details>
      )}
      {workspace.releases.length === 0 ? null : (
        <details className="classification-history">
          <summary>发布历史（{workspace.releases.length}）</summary>
          <ol>
            {workspace.releases.map((release) => (
              <li key={release.visualBibleReleaseId}>
                <div>
                  <strong>
                    Release {release.releaseSequence} · {release.lifecycle}
                  </strong>
                  <span>{release.releasedAt.slice(0, 16).replace('T', ' ')}</span>
                </div>
                <p>{release.changeSummary}</p>
                <small>manifest {release.manifestHash.slice(0, 12)}</small>
              </li>
            ))}
          </ol>
        </details>
      )}
    </section>
  );
}

function StyleEditor({
  draft,
  onChange,
}: {
  readonly draft: VisualBibleDraft;
  readonly onChange: (draft: VisualBibleDraft) => void;
}) {
  const style = draft.styleBible;
  const update = (patch: Partial<typeof style>) =>
    onChange({ ...draft, styleBible: { ...style, ...patch } });
  return (
    <>
      <div className="section-heading classification-control--wide">
        <div>
          <h4>Style Bible</h4>
          <p>命名色板和构图、光线、线条、材质规则。</p>
        </div>
      </div>
      <label className="create-control">
        <span>主色名称</span>
        <input
          onChange={(event) =>
            update({
              palette: [
                {
                  hex: style.palette[0]?.hex ?? '#243447',
                  name: event.target.value,
                  usage: style.palette[0]?.usage ?? '主色',
                },
              ],
            })
          }
          required
          value={style.palette[0]?.name ?? ''}
        />
      </label>
      <label className="create-control">
        <span>主色色值</span>
        <input
          onChange={(event) =>
            update({
              palette: [
                {
                  hex: event.target.value.toUpperCase(),
                  name: style.palette[0]?.name ?? '主色',
                  usage: style.palette[0]?.usage ?? '主色',
                },
              ],
            })
          }
          pattern="#[0-9A-Fa-f]{6}"
          required
          value={style.palette[0]?.hex ?? '#243447'}
        />
      </label>
      <TextList
        label="构图原则"
        value={style.compositionPrinciples}
        onChange={(value) => update({ compositionPrinciples: value })}
      />
      <TextList
        label="光线原则"
        value={style.lightingPrinciples}
        onChange={(value) => update({ lightingPrinciples: value })}
      />
      <TextList
        label="线条与形状"
        value={style.lineAndShapePrinciples}
        onChange={(value) => update({ lineAndShapePrinciples: value })}
      />
      <TextList
        label="材质原则"
        value={style.materialPrinciples}
        onChange={(value) => update({ materialPrinciples: value })}
      />
      <TextList
        label="禁止项"
        value={style.negativeConstraints}
        onChange={(value) => update({ negativeConstraints: value })}
      />
    </>
  );
}

function LookEditor({
  artifacts,
  look,
  onChange,
  onRemove,
}: {
  readonly artifacts: VisualBibleWorkspace['referenceArtifacts'];
  readonly look: VisualLookDraft;
  readonly onChange: (look: VisualLookDraft) => void;
  readonly onRemove: () => void;
}) {
  const referenceId = look.referenceArtifacts[0]?.artifactId ?? '';
  return (
    <fieldset className="classification-control--wide visual-look-card">
      <legend>{kindLabel(look.kind)} Look</legend>
      <label className="create-control">
        <span>名称</span>
        <input
          onChange={(event) => onChange({ ...look, label: event.target.value })}
          required
          value={look.label}
        />
      </label>
      <label className="create-control">
        <span>设计意图</span>
        <input
          onChange={(event) => onChange({ ...look, designIntent: event.target.value })}
          required
          value={look.designIntent}
        />
      </label>
      <label className="create-control">
        <span>轮廓</span>
        <input
          onChange={(event) => onChange({ ...look, silhouette: event.target.value })}
          required
          value={look.silhouette}
        />
      </label>
      <label className="create-control">
        <span>参考图</span>
        <select
          value={referenceId}
          onChange={(event) =>
            onChange({
              ...look,
              referenceArtifacts:
                event.target.value === ''
                  ? []
                  : [
                      {
                        artifactId: event.target.value,
                        rightsBasis: 'project-declared',
                        role: 'identity',
                      },
                    ],
            })
          }
        >
          <option value="">无</option>
          {artifacts.map((artifact) => (
            <option key={artifact.artifactId} value={artifact.artifactId}>
              {artifact.displayName}
            </option>
          ))}
        </select>
      </label>
      {look.kind === 'character' ? (
        <>
          <label className="create-control">
            <span>妆发</span>
            <input
              onChange={(event) => onChange({ ...look, hair: event.target.value })}
              required
              value={look.hair}
            />
          </label>
          <TextList
            label="服装"
            value={look.wardrobe}
            onChange={(wardrobe) => onChange({ ...look, wardrobe })}
          />
        </>
      ) : null}
      {look.kind === 'location' ? (
        <>
          <label className="create-control">
            <span>建筑</span>
            <input
              onChange={(event) => onChange({ ...look, architecture: event.target.value })}
              required
              value={look.architecture}
            />
          </label>
          <label className="create-control">
            <span>空间布局</span>
            <input
              onChange={(event) => onChange({ ...look, spatialLayout: event.target.value })}
              required
              value={look.spatialLayout}
            />
          </label>
        </>
      ) : null}
      {look.kind === 'prop' ? (
        <>
          <label className="create-control">
            <span>形态</span>
            <input
              onChange={(event) => onChange({ ...look, form: event.target.value })}
              required
              value={look.form}
            />
          </label>
          <label className="create-control">
            <span>功能</span>
            <input
              onChange={(event) => onChange({ ...look, function: event.target.value })}
              required
              value={look.function}
            />
          </label>
        </>
      ) : null}
      <button className="secondary-button" onClick={onRemove} type="button">
        移除 Look
      </button>
    </fieldset>
  );
}

function TextList({
  label,
  onChange,
  value,
}: {
  readonly label: string;
  readonly onChange: (value: string[]) => void;
  readonly value: readonly string[];
}) {
  return (
    <label className="create-control">
      <span>{label}</span>
      <input
        onChange={(event) =>
          onChange(
            event.target.value
              .split('\n')
              .map((item) => item.trim())
              .filter(Boolean),
          )
        }
        required
        value={value.join('\n')}
      />
    </label>
  );
}

function createEmptyDraft(): VisualBibleDraft {
  return {
    continuityGroups: [],
    expectedCurrentVersionId: null,
    lookBindings: [],
    looks: [],
    styleBible: {
      compositionPrinciples: ['主体与负空间形成清晰关系。'],
      expectedCurrentVersionId: null,
      lightingPrinciples: ['光线方向服务叙事焦点。'],
      lineAndShapePrinciples: ['轮廓保持可识别。'],
      materialPrinciples: ['材质响应统一的光照规则。'],
      negativeConstraints: ['禁止无理由改变既定视觉身份。'],
      palette: [{ hex: '#243447', name: '主色', usage: '全局主色' }],
      visualStyleBibleId: crypto.randomUUID(),
    },
    visualBibleId: crypto.randomUUID(),
  };
}

function addLook(
  workspace: VisualBibleWorkspace,
  draft: VisualBibleDraft,
  kind: VisualSubjectKind,
): VisualBibleDraft {
  const subject = workspace.subjects.find(
    (item) =>
      item.subjectKind === kind &&
      !draft.looks.some((look) => look.storyEntityId === item.storyEntityId),
  );
  if (subject === undefined) return draft;
  const common = {
    colorPalette: [{ hex: '#6A7780', name: '基础色', usage: '主体主色' }],
    designIntent: `${subject.displayName} 的生产视觉实现。`,
    expectedCurrentVersionId: null,
    label: `${subject.displayName} 基础 Look`,
    materialNotes: ['明确主要材质'],
    negativeConstraints: ['禁止无理由偏离视觉身份'],
    referenceArtifacts: [],
    silhouette: '保持清晰可识别的轮廓。',
    storyEntityId: subject.storyEntityId,
    visualLookId: crypto.randomUUID(),
  };
  const look: VisualLookDraft =
    kind === 'character'
      ? {
          ...common,
          accessories: [],
          hair: '明确发型与状态。',
          kind,
          makeup: '明确妆容与肤质。',
          wardrobe: ['基础服装'],
        }
      : kind === 'location'
        ? {
            ...common,
            architecture: '明确建筑语言。',
            kind,
            lighting: '明确主光方向。',
            setDressing: ['关键陈设'],
            spatialLayout: '明确入口、出口和主体位置。',
            weather: '明确天气与空气状态。',
          }
        : {
            ...common,
            condition: '明确新旧与损耗状态。',
            form: '明确形态与比例。',
            function: '明确剧情和使用功能。',
            kind,
            markings: [],
          };
  return { ...draft, looks: [...draft.looks, look] };
}

function canAddLook(
  workspace: VisualBibleWorkspace,
  draft: VisualBibleDraft,
  kind: VisualSubjectKind,
): boolean {
  return workspace.subjects.some(
    (subject) =>
      subject.subjectKind === kind &&
      !draft.looks.some((look) => look.storyEntityId === subject.storyEntityId),
  );
}

function versionToDraft(version: VisualBibleVersion): VisualBibleDraft {
  return {
    continuityGroups: version.continuityGroups.map(
      ({
        baselineVisualLookVersionId: _baseline,
        contentHash: _hash,
        continuityGroupVersionId,
        createdAt: _createdAt,
        createdBy: _createdBy,
        version: _version,
        ...content
      }) => {
        void [_baseline, _hash, _createdAt, _createdBy, _version];
        return { ...content, expectedCurrentVersionId: continuityGroupVersionId };
      },
    ),
    expectedCurrentVersionId: version.visualBibleVersionId,
    lookBindings: version.lookBindings.map(
      ({
        contentHash: _hash,
        continuityGroupVersionId: _group,
        createdAt: _createdAt,
        createdBy: _createdBy,
        lookBindingVersionId,
        narrativeStateRef: _state,
        version: _version,
        visualLookVersionId: _look,
        ...content
      }) => {
        void [_hash, _group, _createdAt, _createdBy, _state, _version, _look];
        return { ...content, expectedCurrentVersionId: lookBindingVersionId };
      },
    ),
    looks: version.looks.map(
      ({
        contentHash: _hash,
        createdAt: _createdAt,
        createdBy: _createdBy,
        referenceArtifacts,
        version: _version,
        visualLookVersionId,
        ...content
      }) => {
        void [_hash, _createdAt, _createdBy, _version];
        return {
          ...content,
          expectedCurrentVersionId: visualLookVersionId,
          referenceArtifacts: referenceArtifacts.map(({ artifactId, rightsBasis, role }) => ({
            artifactId,
            rightsBasis,
            role,
          })),
        };
      },
    ),
    styleBible: (() => {
      const {
        contentHash: _hash,
        createdAt: _createdAt,
        createdBy: _createdBy,
        version: _version,
        visualStyleBibleVersionId,
        ...content
      } = version.styleBible;
      void [_hash, _createdAt, _createdBy, _version];
      return { ...content, expectedCurrentVersionId: visualStyleBibleVersionId };
    })(),
    visualBibleId: version.visualBibleId,
  };
}

function dimensionsFor(
  kind: VisualSubjectKind,
): VisualBibleDraft['continuityGroups'][number]['dimensions'] {
  return kind === 'character'
    ? ['hair', 'makeup', 'wardrobe']
    : kind === 'location'
      ? ['architecture', 'lighting', 'spatial-layout', 'weather']
      : ['condition', 'material', 'shape'];
}

function kindLabel(kind: VisualSubjectKind): string {
  return kind === 'character' ? '角色' : kind === 'location' ? '地点' : '道具';
}

function sceneOptionKey(
  scene: { readonly scriptSceneId: string; readonly version: number } | undefined,
): string {
  return scene === undefined ? '' : `${scene.scriptSceneId}:${scene.version}`;
}
