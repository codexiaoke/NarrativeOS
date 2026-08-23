import { Brain, Eye, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';

import type {
  AudienceDisclosureSnapshot,
  CharacterKnowledgeSnapshot,
  PropositionVersion,
  StoryEntityVersion,
  StoryGraphBaseline,
} from '@narrativeos/contracts';

interface CognitionPanelProps {
  readonly baseline: StoryGraphBaseline;
  readonly entities: readonly StoryEntityVersion[];
  readonly onBaselineChange: (baseline: StoryGraphBaseline) => void;
  readonly projectId: string;
}

type RelationId = 'nos.rel.located_at' | 'nos.rel.member_of' | 'nos.rel.possesses';
type EpistemicStance =
  'believes' | 'denies' | 'forgotten' | 'knows' | 'misinformed' | 'suspects' | 'unknown';
type DisclosureState = 'disconfirmed' | 'hidden' | 'hinted' | 'partial' | 'revealed';

const RELATIONS: readonly {
  readonly domain: StoryEntityVersion['entityTypeId'];
  readonly id: RelationId;
  readonly label: string;
  readonly range: StoryEntityVersion['entityTypeId'];
}[] = [
  {
    domain: 'nos.core.character',
    id: 'nos.rel.located_at',
    label: '位于',
    range: 'nos.core.location',
  },
  {
    domain: 'nos.core.character',
    id: 'nos.rel.member_of',
    label: '隶属于',
    range: 'nos.core.organization',
  },
  {
    domain: 'nos.core.character',
    id: 'nos.rel.possesses',
    label: '持有',
    range: 'nos.core.prop',
  },
];

const STANCES: readonly { readonly id: EpistemicStance; readonly label: string }[] = [
  { id: 'unknown', label: '未知' },
  { id: 'suspects', label: '怀疑' },
  { id: 'believes', label: '相信' },
  { id: 'knows', label: '知道' },
  { id: 'denies', label: '否认' },
  { id: 'misinformed', label: '被误导' },
  { id: 'forgotten', label: '已遗忘' },
];

const DISCLOSURES: readonly { readonly id: DisclosureState; readonly label: string }[] = [
  { id: 'hidden', label: '隐藏' },
  { id: 'hinted', label: '已暗示' },
  { id: 'partial', label: '部分披露' },
  { id: 'revealed', label: '已揭示' },
  { id: 'disconfirmed', label: '已证伪' },
];

export function CognitionPanel({
  baseline,
  entities,
  onBaselineChange,
  projectId,
}: CognitionPanelProps) {
  const [relationId, setRelationId] = useState<RelationId>('nos.rel.located_at');
  const [subjectId, setSubjectId] = useState('');
  const [objectId, setObjectId] = useState('');
  const [expression, setExpression] = useState('');
  const [propositions, setPropositions] = useState<readonly PropositionVersion[]>([]);
  const [propositionId, setPropositionId] = useState('');
  const [characterId, setCharacterId] = useState('');
  const [stance, setStance] = useState<EpistemicStance>('unknown');
  const [disclosure, setDisclosure] = useState<DisclosureState>('hidden');
  const [worldOrdinal, setWorldOrdinal] = useState(0);
  const [discourseOrdinal, setDiscourseOrdinal] = useState(0);
  const [knowledge, setKnowledge] = useState<CharacterKnowledgeSnapshot | null>(null);
  const [audience, setAudience] = useState<AudienceDisclosureSnapshot | null>(null);
  const [status, setStatus] = useState<'error' | 'idle' | 'working'>('idle');
  const loadRevision = useRef(0);

  const relation = RELATIONS.find((item) => item.id === relationId) ?? RELATIONS[0];
  const subjects = useMemo(
    () => entities.filter((entity) => entity.entityTypeId === relation?.domain),
    [entities, relation],
  );
  const objects = useMemo(
    () => entities.filter((entity) => entity.entityTypeId === relation?.range),
    [entities, relation],
  );
  const characters = useMemo(
    () => entities.filter((entity) => entity.entityTypeId === 'nos.core.character'),
    [entities],
  );
  const selectedSubjectId = subjects.some((entity) => entity.storyEntityId === subjectId)
    ? subjectId
    : (subjects[0]?.storyEntityId ?? '');
  const selectedObjectId = objects.some((entity) => entity.storyEntityId === objectId)
    ? objectId
    : (objects[0]?.storyEntityId ?? '');
  const selectedCharacterId = characters.some((entity) => entity.storyEntityId === characterId)
    ? characterId
    : (characters[0]?.storyEntityId ?? '');
  const selectedPropositionId = propositions.some(
    (proposition) => proposition.propositionId === propositionId,
  )
    ? propositionId
    : (propositions[0]?.propositionId ?? '');

  useEffect(() => {
    const revision = loadRevision.current + 1;
    loadRevision.current = revision;
    void window.narrativeOS.narrative
      .getAudienceDisclosure({
        audienceScope: 'general',
        branchId: baseline.mainBranchId,
        canonScopeId: baseline.canonScopeId,
        discourseOrdinal: 0,
        projectId,
        propositionIds: [],
        realityFrameId: baseline.mainRealityFrameId,
        reviewScope: 'accepted',
        storyBaselineId: baseline.storyBaselineId,
      })
      .then((snapshot) => {
        if (loadRevision.current === revision) setPropositions(snapshot.propositions);
      })
      .catch(() => setStatus('error'));
  }, [baseline, projectId]);

  async function createProposition(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (selectedSubjectId === '' || selectedObjectId === '') return;
    setStatus('working');
    try {
      const result = await window.narrativeOS.narrative.createProposition({
        canonicalExpression: expression,
        canonScopeId: baseline.canonScopeId,
        claim: {
          object: { kind: 'entity', storyEntityId: selectedObjectId },
          predicateDefinitionId: relationId,
          predicateKind: 'relation',
          subject: { kind: 'entity', storyEntityId: selectedSubjectId },
        },
        evidence: [{ kind: 'author_decision', note: '用户在认知与披露面板确认。' }],
        expectedStoryBaselineId: baseline.storyBaselineId,
        idempotencyKey: crypto.randomUUID(),
        projectId,
        reason: '创建可被角色相信或向观众披露的命题。',
      });
      if (result.changedProposition !== null) {
        setPropositions((current) => [...current, result.changedProposition!]);
        setPropositionId(result.changedProposition.propositionId);
      }
      onBaselineChange(result.baseline);
      setExpression('');
      setStatus('idle');
    } catch {
      setStatus('error');
    }
  }

  async function setCharacterState(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (selectedCharacterId === '' || selectedPropositionId === '') return;
    setStatus('working');
    try {
      const result = await window.narrativeOS.narrative.setCharacterEpistemicState({
        branchId: baseline.mainBranchId,
        canonScopeId: baseline.canonScopeId,
        cause: { kind: 'author_decision', note: '用户明确确认角色立场。' },
        confidence: 1,
        evidence: [{ kind: 'author_decision', note: 'Story Bible 人工确认。' }],
        expectedStoryBaselineId: baseline.storyBaselineId,
        holderCharacterId: selectedCharacterId,
        idempotencyKey: crypto.randomUUID(),
        projectId,
        propositionId: selectedPropositionId,
        realityFrameId: baseline.mainRealityFrameId,
        reason: '确认角色对命题的一阶认知状态。',
        stance,
        supersedesEpistemicStateId: null,
        worldRange: { endOrdinal: null, startOrdinal: worldOrdinal },
      });
      onBaselineChange(result.baseline);
      setStatus('idle');
    } catch {
      setStatus('error');
    }
  }

  async function setAudienceState(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (selectedPropositionId === '') return;
    setStatus('working');
    try {
      const result = await window.narrativeOS.narrative.setAudienceDisclosureState({
        audienceScope: 'general',
        branchId: baseline.mainBranchId,
        canonScopeId: baseline.canonScopeId,
        disclosureState: disclosure,
        discourseRange: { endOrdinal: null, startOrdinal: discourseOrdinal },
        evidence: [{ kind: 'author_decision', note: '用户确认 general audience 的披露状态。' }],
        expectedStoryBaselineId: baseline.storyBaselineId,
        idempotencyKey: crypto.randomUUID(),
        projectId,
        propositionId: selectedPropositionId,
        realityFrameId: baseline.mainRealityFrameId,
        reason: '确认观众披露状态。',
        source: { kind: 'author_decision', note: '用户确认叙事披露位置。' },
        supersedesDisclosureStateId: null,
      });
      onBaselineChange(result.baseline);
      setStatus('idle');
    } catch {
      setStatus('error');
    }
  }

  async function inspect(event: FormEvent): Promise<void> {
    event.preventDefault();
    setStatus('working');
    try {
      const [nextKnowledge, nextAudience] = await Promise.all([
        window.narrativeOS.narrative.getCharacterKnowledge({
          branchId: baseline.mainBranchId,
          canonScopeId: baseline.canonScopeId,
          characterIds: selectedCharacterId === '' ? [] : [selectedCharacterId],
          projectId,
          propositionIds: selectedPropositionId === '' ? [] : [selectedPropositionId],
          realityFrameId: baseline.mainRealityFrameId,
          reviewScope: 'accepted',
          storyBaselineId: baseline.storyBaselineId,
          worldOrdinal,
        }),
        window.narrativeOS.narrative.getAudienceDisclosure({
          audienceScope: 'general',
          branchId: baseline.mainBranchId,
          canonScopeId: baseline.canonScopeId,
          discourseOrdinal,
          projectId,
          propositionIds: selectedPropositionId === '' ? [] : [selectedPropositionId],
          realityFrameId: baseline.mainRealityFrameId,
          reviewScope: 'accepted',
          storyBaselineId: baseline.storyBaselineId,
        }),
      ]);
      setKnowledge(nextKnowledge);
      setAudience(nextAudience);
      setPropositions(nextAudience.propositions);
      setStatus('idle');
    } catch {
      setStatus('error');
    }
  }

  return (
    <section className="story-bible cognition-panel" aria-labelledby="cognition-panel-title">
      <div className="section-heading story-bible__heading">
        <div>
          <h3 id="cognition-panel-title">角色认知 · 观众披露</h3>
          <p>命题不等于世界事实；角色使用世界时间，观众使用话语时间，两者不会自动推断。</p>
        </div>
        <span>人工确认</span>
      </div>

      {status === 'error' ? (
        <p className="story-bible__error" role="alert">
          认知操作失败；请检查是否存在重叠状态，或先创建需要的角色、对象和命题。
        </p>
      ) : null}

      <div className="story-bible__editors cognition-panel__editors">
        <form className="story-bible__form" onSubmit={(event) => void createProposition(event)}>
          <div className="section-heading">
            <h4>创建 Proposition</h4>
            <Brain aria-hidden="true" size={16} />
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
          <EntitySelect
            label="主体"
            onChange={setSubjectId}
            options={subjects}
            value={selectedSubjectId}
          />
          <EntitySelect
            label="对象"
            onChange={setObjectId}
            options={objects}
            value={selectedObjectId}
          />
          <label className="create-control story-bible__wide">
            <span>规范表达</span>
            <input
              maxLength={500}
              onChange={(event) => setExpression(event.target.value)}
              required
              value={expression}
            />
          </label>
          <button
            className="primary-button"
            disabled={status === 'working' || selectedSubjectId === '' || selectedObjectId === ''}
            type="submit"
          >
            创建命题（非事实）
          </button>
        </form>

        <form className="story-bible__form" onSubmit={(event) => void setCharacterState(event)}>
          <div className="section-heading">
            <h4>确认角色立场</h4>
            <Brain aria-hidden="true" size={16} />
          </div>
          <EntitySelect
            label="角色"
            onChange={setCharacterId}
            options={characters}
            value={selectedCharacterId}
          />
          <PropositionSelect
            onChange={setPropositionId}
            propositions={propositions}
            value={selectedPropositionId}
          />
          <label className="create-control">
            <span>立场</span>
            <select
              onChange={(event) => setStance(event.target.value as EpistemicStance)}
              value={stance}
            >
              {STANCES.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <OrdinalInput label="世界开始序位" onChange={setWorldOrdinal} value={worldOrdinal} />
          <button
            className="primary-button"
            disabled={
              status === 'working' || selectedCharacterId === '' || selectedPropositionId === ''
            }
            type="submit"
          >
            确认角色状态
          </button>
        </form>

        <form className="story-bible__form" onSubmit={(event) => void setAudienceState(event)}>
          <div className="section-heading">
            <h4>确认 general audience</h4>
            <Eye aria-hidden="true" size={16} />
          </div>
          <PropositionSelect
            onChange={setPropositionId}
            propositions={propositions}
            value={selectedPropositionId}
          />
          <label className="create-control">
            <span>披露状态</span>
            <select
              onChange={(event) => setDisclosure(event.target.value as DisclosureState)}
              value={disclosure}
            >
              {DISCLOSURES.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <OrdinalInput
            label="话语开始序位"
            onChange={setDiscourseOrdinal}
            value={discourseOrdinal}
          />
          <button
            className="primary-button"
            disabled={status === 'working' || selectedPropositionId === ''}
            type="submit"
          >
            确认观众状态
          </button>
        </form>
      </div>

      <form
        className="story-bible__query cognition-panel__query"
        onSubmit={(event) => void inspect(event)}
      >
        <OrdinalInput label="角色世界序位" onChange={setWorldOrdinal} value={worldOrdinal} />
        <OrdinalInput
          label="观众话语序位"
          onChange={setDiscourseOrdinal}
          value={discourseOrdinal}
        />
        <button className="secondary-button" disabled={status === 'working'} type="submit">
          <Search aria-hidden="true" size={15} />
          双时间查询
        </button>
      </form>

      <div className="story-bible__state cognition-panel__state" aria-live="polite">
        <article>
          <small>角色认知 · world {worldOrdinal}</small>
          <strong>{knowledge?.states.length ?? 0} 个明确状态</strong>
          <span>
            {knowledge?.states
              .map((state) => STANCES.find((item) => item.id === state.stance)?.label)
              .join('、') || '未记录，不从世界事实推断'}
          </span>
        </article>
        <article>
          <small>观众披露 · discourse {discourseOrdinal}</small>
          <strong>{audience?.states.length ?? 0} 个明确状态</strong>
          <span>
            {audience?.states
              .map((state) => DISCLOSURES.find((item) => item.id === state.disclosureState)?.label)
              .join('、') || '未记录，不从角色认知推断'}
          </span>
        </article>
      </div>
    </section>
  );
}

function EntitySelect(props: {
  readonly label: string;
  readonly onChange: (value: string) => void;
  readonly options: readonly StoryEntityVersion[];
  readonly value: string;
}) {
  return (
    <label className="create-control">
      <span>{props.label}</span>
      <select onChange={(event) => props.onChange(event.target.value)} value={props.value}>
        <option value="">请选择</option>
        {props.options.map((entity) => (
          <option key={entity.storyEntityId} value={entity.storyEntityId}>
            {entity.displayName}
          </option>
        ))}
      </select>
    </label>
  );
}

function PropositionSelect(props: {
  readonly onChange: (value: string) => void;
  readonly propositions: readonly PropositionVersion[];
  readonly value: string;
}) {
  return (
    <label className="create-control story-bible__wide">
      <span>命题</span>
      <select onChange={(event) => props.onChange(event.target.value)} value={props.value}>
        <option value="">请选择</option>
        {props.propositions.map((proposition) => (
          <option key={proposition.propositionId} value={proposition.propositionId}>
            {proposition.canonicalExpression}
          </option>
        ))}
      </select>
    </label>
  );
}

function OrdinalInput(props: {
  readonly label: string;
  readonly onChange: (value: number) => void;
  readonly value: number;
}) {
  return (
    <label className="create-control">
      <span>{props.label}</span>
      <input
        min={0}
        onChange={(event) => props.onChange(Number(event.target.value))}
        required
        type="number"
        value={props.value}
      />
    </label>
  );
}
