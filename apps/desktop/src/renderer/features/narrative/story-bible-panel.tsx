import { Network, Plus, Search } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';

import type {
  NarrativeOverview,
  StoryEntityVersion,
  StoryGraphBaseline,
  WorldStateSnapshot,
} from '@narrativeos/contracts';

import { CognitionPanel } from './cognition-panel';
import { PlotPlanPanel } from './plot-plan-panel';
import { ReleasePanel } from './release-panel';
import { StructuredScriptPanel } from './structured-script-panel';

interface StoryBiblePanelProps {
  readonly overview: NarrativeOverview;
  readonly projectId: string;
}

type EntityTypeId = StoryEntityVersion['entityTypeId'];
type RelationId = 'nos.rel.located_at' | 'nos.rel.member_of' | 'nos.rel.possesses';

const ENTITY_TYPES: readonly { readonly id: EntityTypeId; readonly label: string }[] = [
  { id: 'nos.core.character', label: '角色' },
  { id: 'nos.core.location', label: '地点' },
  { id: 'nos.core.organization', label: '组织' },
  { id: 'nos.core.prop', label: '道具' },
  { id: 'nos.core.concept', label: '概念' },
  { id: 'nos.core.world_rule', label: '世界规则' },
];

const RELATIONS: readonly {
  readonly domain: readonly EntityTypeId[];
  readonly id: RelationId;
  readonly label: string;
  readonly range: readonly EntityTypeId[];
}[] = [
  {
    domain: ['nos.core.character', 'nos.core.prop'],
    id: 'nos.rel.located_at',
    label: '位于',
    range: ['nos.core.location'],
  },
  {
    domain: ['nos.core.character'],
    id: 'nos.rel.member_of',
    label: '隶属于',
    range: ['nos.core.organization'],
  },
  {
    domain: ['nos.core.character', 'nos.core.organization'],
    id: 'nos.rel.possesses',
    label: '持有',
    range: ['nos.core.prop'],
  },
];

export function StoryBiblePanel({ overview, projectId }: StoryBiblePanelProps) {
  const [baseline, setBaseline] = useState<StoryGraphBaseline>(() => ({
    canonScopeId: overview.currentStoryBaseline.canonScopeId,
    createdAt: overview.currentStoryBaseline.createdAt,
    factChangeSetId: null,
    mainBranchId: overview.currentStoryBaseline.mainBranchId,
    mainRealityFrameId: overview.currentStoryBaseline.mainRealityFrameId,
    ontologyReleaseId: 'core:narrative:v1',
    parentStoryBaselineId: null,
    storyBaselineId: overview.currentStoryBaseline.storyBaselineId,
    storyDesignVersionId: overview.currentStoryBaseline.storyDesignVersionId,
    version: overview.currentStoryBaseline.version,
  }));
  const [worldState, setWorldState] = useState<WorldStateSnapshot | null>(null);
  const [worldOrdinal, setWorldOrdinal] = useState(0);
  const [status, setStatus] = useState<'error' | 'idle' | 'working'>('idle');
  const [entityTypeId, setEntityTypeId] = useState<EntityTypeId>('nos.core.character');
  const [displayName, setDisplayName] = useState('');
  const [description, setDescription] = useState('');
  const [relationId, setRelationId] = useState<RelationId>('nos.rel.located_at');
  const [subjectId, setSubjectId] = useState('');
  const [objectId, setObjectId] = useState('');
  const [startOrdinal, setStartOrdinal] = useState(0);
  const [endOrdinal, setEndOrdinal] = useState('');
  const queryRevision = useRef(0);

  const queryWorldState = useCallback(
    async (selectedBaseline: StoryGraphBaseline, ordinal: number): Promise<void> => {
      const revision = queryRevision.current + 1;
      queryRevision.current = revision;
      const snapshot = await window.narrativeOS.narrative.getWorldState({
        branchId: selectedBaseline.mainBranchId,
        canonScopeId: selectedBaseline.canonScopeId,
        entityIds: [],
        projectId,
        realityFrameId: selectedBaseline.mainRealityFrameId,
        reviewScope: 'accepted',
        storyBaselineId: selectedBaseline.storyBaselineId,
        worldOrdinal: ordinal,
      });
      if (queryRevision.current === revision) setWorldState(snapshot);
    },
    [projectId],
  );

  useEffect(() => {
    void queryWorldState(baseline, 0).catch(() => setStatus('error'));
  }, [baseline, queryWorldState]);

  const entities = useMemo(() => worldState?.entities ?? [], [worldState]);
  const relation = RELATIONS.find((item) => item.id === relationId) ?? RELATIONS[0];
  const subjects = useMemo(
    () => entities.filter((entity) => relation?.domain.includes(entity.entityTypeId)),
    [entities, relation],
  );
  const objects = useMemo(
    () => entities.filter((entity) => relation?.range.includes(entity.entityTypeId)),
    [entities, relation],
  );

  const selectedSubjectId = subjects.some((entity) => entity.storyEntityId === subjectId)
    ? subjectId
    : (subjects[0]?.storyEntityId ?? '');
  const selectedObjectId = objects.some((entity) => entity.storyEntityId === objectId)
    ? objectId
    : (objects[0]?.storyEntityId ?? '');

  async function createEntity(event: FormEvent): Promise<void> {
    event.preventDefault();
    setStatus('working');
    try {
      const result = await window.narrativeOS.narrative.createStoryEntity({
        aliases: [],
        canonScopeId: baseline.canonScopeId,
        description,
        displayName,
        entityTypeId,
        expectedStoryBaselineId: baseline.storyBaselineId,
        idempotencyKey: crypto.randomUUID(),
        projectId,
        reason: `创建 Story Entity：${displayName}`,
      });
      setBaseline(result.baseline);
      setDisplayName('');
      setDescription('');
      setStatus('idle');
    } catch {
      setStatus('error');
    }
  }

  async function createRelation(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (selectedSubjectId === '' || selectedObjectId === '') return;
    setStatus('working');
    try {
      const result = await window.narrativeOS.narrative.assertStoryFact({
        assertion: {
          object: { kind: 'entity', storyEntityId: selectedObjectId },
          predicateDefinitionId: relationId,
          predicateKind: 'relation',
        },
        assertionKind: 'author_decision',
        branchId: baseline.mainBranchId,
        canonScopeId: baseline.canonScopeId,
        confidence: 1,
        discourseRange: null,
        evidence: [{ kind: 'author_decision', note: '用户在 Story Bible 中确认。' }],
        expectedStoryBaselineId: baseline.storyBaselineId,
        idempotencyKey: crypto.randomUUID(),
        projectId,
        realityFrameId: baseline.mainRealityFrameId,
        reason: '确认 Story Entity 关系。',
        subject: { kind: 'entity', storyEntityId: selectedSubjectId },
        supersedesAssertionId: null,
        worldRange: {
          endOrdinal: endOrdinal === '' ? null : Number(endOrdinal),
          startOrdinal,
        },
      });
      setBaseline(result.baseline);
      setStatus('idle');
    } catch {
      setStatus('error');
    }
  }

  async function inspectWorld(event: FormEvent): Promise<void> {
    event.preventDefault();
    setStatus('working');
    try {
      await queryWorldState(baseline, worldOrdinal);
      setStatus('idle');
    } catch {
      setStatus('error');
    }
  }

  const entityName = (storyEntityId: string): string =>
    entities.find((entity) => entity.storyEntityId === storyEntityId)?.displayName ?? '未知实体';

  return (
    <section className="story-bible" aria-labelledby="story-bible-title">
      <div className="section-heading story-bible__heading">
        <div>
          <h3 id="story-bible-title">Story Bible · 时态知识图谱</h3>
          <p>正式事实锁定 Canon、基线、分支、现实帧与世界序位。</p>
        </div>
        <span>基线 v{baseline.version}</span>
      </div>

      {status === 'error' ? (
        <p className="story-bible__error" role="alert">
          Story Bible 操作失败；请检查实体类型、关系或时间范围后重试。
        </p>
      ) : null}

      <div className="story-bible__editors">
        <form className="story-bible__form" onSubmit={(event) => void createEntity(event)}>
          <div className="section-heading">
            <h4>创建实体</h4>
            <Plus aria-hidden="true" size={16} />
          </div>
          <label className="create-control">
            <span>实体类型</span>
            <select
              onChange={(event) => setEntityTypeId(event.target.value as EntityTypeId)}
              value={entityTypeId}
            >
              {ENTITY_TYPES.map((type) => (
                <option key={type.id} value={type.id}>
                  {type.label}
                </option>
              ))}
            </select>
          </label>
          <label className="create-control">
            <span>名称</span>
            <input
              maxLength={120}
              onChange={(event) => setDisplayName(event.target.value)}
              required
              value={displayName}
            />
          </label>
          <label className="create-control story-bible__wide">
            <span>描述</span>
            <input
              maxLength={2_000}
              onChange={(event) => setDescription(event.target.value)}
              value={description}
            />
          </label>
          <button className="primary-button" disabled={status === 'working'} type="submit">
            确认并创建
          </button>
        </form>

        <form className="story-bible__form" onSubmit={(event) => void createRelation(event)}>
          <div className="section-heading">
            <h4>确认时态关系</h4>
            <Network aria-hidden="true" size={16} />
          </div>
          <label className="create-control">
            <span>关系</span>
            <select
              onChange={(event) => setRelationId(event.target.value as RelationId)}
              value={relationId}
            >
              {RELATIONS.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <label className="create-control">
            <span>主体</span>
            <select
              onChange={(event) => setSubjectId(event.target.value)}
              value={selectedSubjectId}
            >
              <option value="">请选择</option>
              {subjects.map((entity) => (
                <option key={entity.storyEntityId} value={entity.storyEntityId}>
                  {entity.displayName}
                </option>
              ))}
            </select>
          </label>
          <label className="create-control">
            <span>对象</span>
            <select onChange={(event) => setObjectId(event.target.value)} value={selectedObjectId}>
              <option value="">请选择</option>
              {objects.map((entity) => (
                <option key={entity.storyEntityId} value={entity.storyEntityId}>
                  {entity.displayName}
                </option>
              ))}
            </select>
          </label>
          <label className="create-control">
            <span>世界开始序位</span>
            <input
              min={0}
              onChange={(event) => setStartOrdinal(Number(event.target.value))}
              required
              type="number"
              value={startOrdinal}
            />
          </label>
          <label className="create-control">
            <span>世界结束序位（可空）</span>
            <input
              min={startOrdinal + 1}
              onChange={(event) => setEndOrdinal(event.target.value)}
              type="number"
              value={endOrdinal}
            />
          </label>
          <button
            className="primary-button"
            disabled={status === 'working' || selectedSubjectId === '' || selectedObjectId === ''}
            type="submit"
          >
            确认正式事实
          </button>
        </form>
      </div>

      <form className="story-bible__query" onSubmit={(event) => void inspectWorld(event)}>
        <label className="create-control">
          <span>查看世界序位</span>
          <input
            min={0}
            onChange={(event) => setWorldOrdinal(Number(event.target.value))}
            type="number"
            value={worldOrdinal}
          />
        </label>
        <button className="secondary-button" disabled={status === 'working'} type="submit">
          <Search aria-hidden="true" size={15} />
          查询世界状态
        </button>
        <span>
          {entities.length} 实体 · {worldState?.assertions.length ?? 0} 事实 ·{' '}
          {worldState?.conflicts.length ?? 0} 冲突集
        </span>
      </form>

      <div className="story-bible__state" aria-live="polite">
        {entities.length === 0 ? (
          <p className="narrative-empty">当前基线尚无 Story Entity。</p>
        ) : (
          entities.map((entity) => (
            <article key={entity.storyEntityId}>
              <small>{ENTITY_TYPES.find((type) => type.id === entity.entityTypeId)?.label}</small>
              <strong>{entity.displayName}</strong>
              <span>{entity.description || '暂无描述'}</span>
            </article>
          ))
        )}
        {worldState?.assertions.map((assertion) => (
          <article className="story-bible__fact" key={assertion.assertionId}>
            <small>世界序位 {assertion.worldRange.startOrdinal} 起</small>
            <strong>
              {entityName(
                assertion.subject.kind === 'entity'
                  ? assertion.subject.storyEntityId
                  : assertion.subject.storyEventId,
              )}{' '}
              {RELATIONS.find((item) => item.id === assertion.predicateDefinitionId)?.label ??
                assertion.predicateDefinitionId}
            </strong>
            <span>
              {'object' in assertion && assertion.object.kind === 'entity'
                ? entityName(assertion.object.storyEntityId)
                : '标量事实'}
            </span>
          </article>
        ))}
      </div>
      <CognitionPanel
        baseline={baseline}
        entities={entities}
        onBaselineChange={setBaseline}
        projectId={projectId}
      />
      <PlotPlanPanel baseline={baseline} entities={entities} projectId={projectId} />
      <StructuredScriptPanel baseline={baseline} entities={entities} projectId={projectId} />
      <ReleasePanel projectId={projectId} />
    </section>
  );
}
