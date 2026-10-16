import { ScriptReader } from './script-reader';
import type { ProjectPage } from '@/app/navigation';
import { Icon } from '@/components/ui/icon';
import { CreativeReviewPanel } from '../review/creative-review-panel';
import { DevelopmentPanel } from '../development/development-panel';
import { DevelopmentRecord } from '../development/development-record';
import { VersionReader } from './version-reader';
import { CharacterAssets } from './character-assets';
import { StudioAssets } from './studio-assets';
import { AssetLibrary } from './asset-library';
import { VoiceIdentities } from './voice-identities';
import { ProductionPanel } from './production-panel';
import { SeriesPanel, SeriesRecord, SharedBibleReader, type SeriesType } from '../series';
import type { IPBibleData } from '@narrativeos/contracts/series';
import { ScriptPanel, ContinuityPanel } from '../script';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ContentReadOutputSchema, GraphReadOutputSchema, type ContentReadOutput, type GraphReadOutput, type EntityRecord, type ClaimRecord } from '@narrativeos/contracts/changes';
import { ProjectOpenSchema, type ProjectOpen } from '@narrativeos/contracts/projects';
import { api } from '../../lib/api-client';
import { entityLabels, entityTitle, sourceLink } from './reader-model';
import { Button } from '@/components/ui/button';
import { ContentFilter } from '@/components/ui/content-filter';
import { Dialog } from 'radix-ui';
const errorMessage = (error: unknown) => error instanceof Error ? error.message : '暂时无法读取作品，请稍后重试。';
const statusLabels = { draft: '草稿', proposed: '待确认', adopted: '已采用', rejected: '已否决' };
const perspectiveLabels = { world: '作品事实', belief: '人物认知', hypothesis: '假设', rumor: '传闻', dream: '梦境' };
const readingOrder = ['AdaptationPlan', 'DevelopmentProposal', 'IPBible', 'Season', 'StoryPlan', 'Episode', 'Scene', 'Character', 'Location', 'Plotline', 'Event', 'OpenQuestion', 'UserDecision', 'CreativeIntent', 'Source'];
const readingRank = (type: string) => { const rank = readingOrder.indexOf(type); return rank < 0 ? readingOrder.length : rank; };
type Selection = { ref: string; revision: string };
export function ProjectReader({ project, view, onNavigate }: { project: ProjectOpen; view: ProjectPage; onNavigate(page: ProjectPage): void }) {
  const [content, setContent] = useState<ContentReadOutput>();
  const [developmentVersion, setDevelopmentVersion] = useState<{ revision: string; ontologyVersion: string }>();
  const [graph, setGraph] = useState<GraphReadOutput>();
  const [archiveFilter, setArchiveFilter] = useState('all');
  const [filter, setFilter] = useState('all');
  const [readingTab, setReadingTab] = useState('script');
  const [assetKind, setAssetKind] = useState('all');
  const [selection, setSelection] = useState<Selection>();
  const [assetCharacterRef, setAssetCharacterRef] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [seriesSelection, setSeriesSelection] = useState<{ scopeRef: string; type: SeriesType }>();
  const [scriptSelection, setScriptSelection] = useState<{ scopeRef: string; ref: string }>();
  const [busy, setBusy] = useState(true);
  const [paging, setPaging] = useState(false);
  const [error, setError] = useState('');
  const [updatedAt, setUpdatedAt] = useState('');
  const controller = useRef<AbortController | null>(null);
  const scopeRef = project.scope.scopeRef;
  useEffect(() => {
    const current = new AbortController(); controller.current = current;
    setBusy(true); setError(''); setContent(undefined); setGraph(undefined); setSelection(undefined);
    void (async () => {
      const opened = await api('/api/projects/open', { projectRef: project.project.projectRef, branchRef: project.scope.branchRef }, ProjectOpenSchema, current.signal);
      const revision = opened.scope.revision;
      const [data, claims] = await Promise.all([
        api('/api/context/read', { scopeRef, revision }, ContentReadOutputSchema, current.signal),
        api('/api/graph/query', { scopeRef, revision }, GraphReadOutputSchema, current.signal),
      ]);
      if (current.signal.aborted) return;
      setContent(data); setGraph(claims); setDevelopmentVersion({ revision: data.revision, ontologyVersion: data.ontology.version }); setUpdatedAt(new Date().toLocaleTimeString('zh-CN'));
    })().catch(e => { if (!current.signal.aborted) setError(errorMessage(e)); }).finally(() => { if (!current.signal.aborted) setBusy(false); });
    return () => { current.abort(); };
  }, [project.project.projectRef, project.scope.branchRef, scopeRef, refreshKey]);
  useEffect(() => {
    if (['production', 'sequences'].includes(view) || !content?.nextCursor) return;
    const request = new AbortController();
    setPaging(true);
    void (async () => {
      let collected = content;
      while (collected.nextCursor) {
        const page = await api('/api/context/read', { scopeRef, revision: collected.revision, after: collected.nextCursor }, ContentReadOutputSchema, request.signal);
        collected = { ...page, entities: [...collected.entities, ...page.entities], references: [...collected.references, ...page.references], reviewRefs: [...new Set([...collected.reviewRefs, ...page.reviewRefs])] };
      }
      if (!request.signal.aborted) setContent(collected);
    })().catch(e => { if (!request.signal.aborted) setError(errorMessage(e)); }).finally(() => { if (!request.signal.aborted) setPaging(false); });
    return () => { request.abort(); setPaging(false); };
  }, [view, content?.revision, scopeRef, refreshKey]);
  async function more(kind: 'entities' | 'claims') {
    if (!content || !graph || !controller.current) return;
    const current = controller.current; setBusy(true); setError('');
    try {
      if (kind === 'entities' && content.nextCursor) {
        const data = await api('/api/context/read', { scopeRef, revision: content.revision, after: content.nextCursor }, ContentReadOutputSchema, current.signal);
        if (!current.signal.aborted) setContent({ ...data, entities: [...content.entities, ...data.entities], references: [...content.references, ...data.references] });
      } else if (kind === 'claims' && graph.nextCursor) {
        const data = await api('/api/graph/query', { scopeRef, revision: graph.revision, after: graph.nextCursor }, GraphReadOutputSchema, current.signal);
        if (!current.signal.aborted) setGraph({ ...data, claims: [...graph.claims, ...data.claims], references: [...graph.references, ...data.references], reviewRefs: [...graph.reviewRefs, ...data.reviewRefs] });
      }
    } catch (e) { if (!current.signal.aborted) setError(errorMessage(e)); }
    finally { if (!current.signal.aborted) setBusy(false); }
  }
  const openRef = (ref: string, revision = content?.revision) => { if (revision) setSelection({ ref, revision }); };
  const known = new Map([...(content?.references ?? []), ...(graph?.references ?? [])].map(e => [e.entityRef, e.title]));
  for (const entity of content?.entities ?? []) known.set(entity.entityRef, entityTitle(entity));
  const reference = (ref: string, label?: string, revision?: string) => <button type="button" className="break-all text-left underline underline-offset-4" onClick={() => openRef(ref, revision)}>{label ?? (known.get(ref) ?? '查看关联记录')}</button>;
  const worldTypes = ['Character', 'Location', 'Plotline', 'Event', 'CharacterState', 'StoryThread'];
  const filtered = content?.entities.filter(e => worldTypes.includes(e.payload.entityType) && (filter === 'all' || e.payload.entityType === filter)) ?? [];
  if (filter === 'all') filtered.sort((a, b) => readingRank(a.payload.entityType) - readingRank(b.payload.entityType));
  const categoryCounts = new Map<string, number>();
  for (const entity of content?.entities ?? []) categoryCounts.set(entity.payload.entityType, (categoryCounts.get(entity.payload.entityType) ?? 0) + 1);
  const categories = Object.entries(entityLabels).filter(([value]) => worldTypes.includes(value) && (categoryCounts.has(value) || value === filter));
  const characters = content?.entities.filter(e => e.payload.entityType === 'Character') ?? [];
  const assetCharacter = characters.find(e => e.entityRef === assetCharacterRef) ?? characters[0];
  const renderEntity = (entity: EntityRecord) => <EntityCard key={entity.entityRef} entity={entity} stale={content?.reviewRefs.includes(entity.entityRef) ?? false} reference={reference} />;
  const labels: Record<ProjectPage, string> = { overview: '作品概览', reading: '故事与剧本', world: '人物与世界', assets: '素材', production: '视频制作', sequences: '剪辑与成片' };
  const descriptions: Record<ProjectPage, string> = { overview: '故事、设定与制作，在这里接续。', reading: '把注意力留给故事。', world: '人物、地点与故事中的关系。', assets: '查看原图，比较候选，选定适合的画面。', production: '预览生成结果，记录反馈与选择采用。', sequences: '安排片段，预览连接，导出成片。' };
  return <section aria-label={`${project.project.name} · ${labels[view]}`} className="reader-view view-enter space-y-6">
    <div className="view-heading"><div><h1>{view === 'overview' ? project.project.name : labels[view]}</h1><p className="view-description">{descriptions[view]}</p></div><Button variant="outline" disabled={busy || paging} onClick={() => setRefreshKey(k => k + 1)}>刷新</Button></div>
    {error && <div role="alert" className="status-error">{error}<Button variant="ghost" onClick={() => setRefreshKey(k => k + 1)}>重试</Button></div>}
    {busy && !content && !['production', 'sequences'].includes(view) && <p role="status" className="text-sm text-muted-foreground">正在读取作品…</p>}
    {(view === 'production' || view === 'sequences') && <ProductionPanel key={`${scopeRef}:${refreshKey}:${view}`} scopeRef={scopeRef} mode={view} initialJobRef={new URLSearchParams(location.search).get('job') ?? undefined} />}
    {content && graph && <>
      {view === 'overview' && <>
        <div className="overview-intro"><span className="library-eyebrow">已保存的故事</span>{content.entities.find(entity => entity.payload.entityType === 'StoryPlan') ? renderEntity(content.entities.find(entity => entity.payload.entityType === 'StoryPlan')!) : <><h2>{project.project.name}</h2><p>从故事与剧本继续阅读，或进入制作查看已经保存的画面。</p></>}</div>
        <div className="overview-links">{(['reading', 'world', 'assets', 'production'] as const).map(target => <button type="button" key={target} onClick={() => onNavigate(target)}><Icon name={target === 'reading' ? 'reading' : target === 'world' ? 'world' : target === 'assets' ? 'assets' : 'production'} /><strong>{labels[target]}</strong><span>{descriptions[target]}</span><Icon name="arrow" /></button>)}</div>
        <div className="overview-notes"><section><h2>已确定的方向</h2>{content.entities.filter(entity => entity.payload.entityType === 'CreativeIntent' || entity.payload.entityType === 'UserDecision').map(renderEntity)}{!content.entities.some(entity => ['CreativeIntent', 'UserDecision'].includes(entity.payload.entityType)) && <p className="text-sm text-muted-foreground">还没有单独保存方向记录。</p>}</section><section><h2>待讨论的问题</h2>{content.entities.filter(entity => entity.payload.entityType === 'OpenQuestion' && entity.payload.data.status !== 'resolved').map(renderEntity)}{!content.entities.some(entity => entity.payload.entityType === 'OpenQuestion' && entity.payload.data.status !== 'resolved') && <p className="text-sm text-muted-foreground">{content.nextCursor ? '正在读取其余问题记录…' : '当前没有未完成的问题记录。'}</p>}</section></div>
      </>}
      {view === 'reading' && <>
        <ContentFilter label="故事与剧本内容" value={readingTab} onChange={setReadingTab} options={[{ value: 'script', label: '剧本正文' }, { value: 'outline', label: '故事与系列设定' }, { value: 'development', label: '改编与研发' }]} />
        {readingTab === 'script' && <><ScriptReader entities={content.entities} renderEntity={renderEntity} /><details className="workspace-disclosure"><summary>管理分集与场次</summary><ScriptPanel key={scopeRef} scopeRef={scopeRef} revision={content.revision} ontologyVersion={content.ontology.version} selected={scriptSelection?.scopeRef === scopeRef ? scriptSelection.ref : 'unassigned'} onSelectEpisode={ref => setScriptSelection({ scopeRef, ref })} onChanged={() => setRefreshKey(key => key + 1)} onReadScene={openRef} /></details></>}
        {readingTab === 'outline' && <><div className="reader-entity-list">{content.entities.filter(entity => ['StoryPlan', 'IPBible', 'Season', 'Episode'].includes(entity.payload.entityType)).map(renderEntity)}</div><SeriesPanel key={`series:${scopeRef}`} scopeRef={scopeRef} revision={content.revision} ontologyVersion={content.ontology.version} selectedType={seriesSelection?.scopeRef === scopeRef ? seriesSelection.type : 'IPBible'} onSelectType={type => setSeriesSelection({ scopeRef, type })} onChanged={() => setRefreshKey(key => key + 1)} onRead={openRef} /></>}
        {readingTab === 'development' && developmentVersion && <DevelopmentPanel key={`development:${scopeRef}`} scopeRef={scopeRef} revision={developmentVersion.revision} ontologyVersion={developmentVersion.ontologyVersion} onChanged={() => setRefreshKey(key => key + 1)} onRead={openRef} />}
        <details className="workspace-disclosure"><summary>审读、连续性与修改影响</summary><CreativeReviewPanel scopeRef={scopeRef} content={content} onRead={openRef} /><ContinuityPanel key={`continuity:${scopeRef}`} scopeRef={scopeRef} revision={content.revision} onRead={openRef} onChanged={() => setRefreshKey(key => key + 1)} /></details>
      </>}
      {view === 'world' && <><ContentFilter label="查看设定类型" value={filter} onChange={setFilter} options={[{ value: 'all', label: '全部设定' }, ...categories.map(([value, label]) => ({ value, label, count: categoryCounts.get(value) ?? 0 }))]} /><div className="world-grid">{filtered.map(renderEntity)}</div>{!filtered.length && <div className="workspace-empty"><Icon name="world" /><h2>让故事中的世界逐渐清晰</h2><p>保存人物、地点与关系后，会在这里分类展示。</p></div>}</>}
      {view === 'assets' && <div className="space-y-5">
        <details className="workspace-disclosure"><summary>跨作品素材库</summary><AssetLibrary key={`${scopeRef}:${refreshKey}`} scopeRef={scopeRef} entities={content.entities} onChanged={() => setRefreshKey(key => key + 1)} /></details>
        <details className="workspace-disclosure"><summary>人物声线</summary><VoiceIdentities key={`voices:${scopeRef}:${refreshKey}`} scopeRef={scopeRef} entities={content.entities} /></details>
        {busy && content.nextCursor && <p role="status" className="text-sm text-muted-foreground">正在加载人物…</p>}
        <ContentFilter label="查看素材类型" value={assetKind} onChange={setAssetKind} sticky options={[
          { value: 'all', label: '全部' }, { value: 'characters', label: '人物', count: characters.length },
          { value: 'prop', label: '道具' }, { value: 'scene', label: '场景' }, { value: 'storyboard', label: '分镜图' },
        ]} />
        {(assetKind === 'all' || assetKind === 'characters') && (assetCharacter?.payload.entityType === 'Character'
          ? <div className="space-y-3">
              {characters.length > 1 && <ContentFilter label="选择人物" value={assetCharacter.entityRef} onChange={setAssetCharacterRef} scrollable options={characters.map(row => ({ value: row.entityRef, label: row.payload.entityType === 'Character' ? row.payload.data.name : '' }))} />}
              <CharacterAssets key={`${assetCharacter.entityRef}:${refreshKey}`} scopeRef={scopeRef} characterRef={assetCharacter.entityRef} characterName={assetCharacter.payload.data.name} />
            </div>
          : <p className="text-sm text-muted-foreground">还没有人物素材。</p>)}
        <div hidden={assetKind === 'characters'}><StudioAssets key={refreshKey} scopeRef={scopeRef} kindFilter={assetKind === 'characters' ? 'all' : assetKind} /></div>
      </div>}

      {content.nextCursor && !['production', 'sequences'].includes(view) && <p role="status" className="text-sm text-muted-foreground">{paging ? '正在读取其余内容…' : <Button variant="outline" onClick={() => void more('entities')}>继续加载内容</Button>}</p>}
      {['overview', 'reading', 'world'].includes(view) && <>
      {!!content.reviewRefs.length && <p role="status" className="status-warning">有 {content.reviewRefs.length} 项记录的关联来源已变化，需要重新核对。</p>}
      <details className="workspace-disclosure"><summary>全部保存内容与来源</summary><ContentFilter label="查找保存内容" value={archiveFilter} onChange={setArchiveFilter} options={[{ value: 'all', label: '全部' }, ...Object.entries(entityLabels).filter(([value]) => categoryCounts.has(value)).map(([value, label]) => ({ value, label }))]} /><div className="reader-entity-list">{content.entities.filter(entity => archiveFilter === 'all' || entity.payload.entityType === archiveFilter).map(renderEntity)}</div></details>
      <details className="reader-disclosure"><summary className="cursor-pointer font-medium">事实与关联 · {graph.total} 条</summary><p className="my-3 text-sm text-muted-foreground">人物认知、传闻和假设单独标明，不自动等同于作品事实。</p>
        <div className="space-y-4">{graph.claims.map(record => <ClaimCard key={record.claimRef} record={record} stale={content.reviewRefs.includes(record.claimRef)} reference={reference} />)}</div>
        {!graph.total && <p className="text-sm text-muted-foreground">尚未保存关联断言。正文仍可作为草稿继续讨论。</p>}
        {graph.nextCursor && <Button variant="outline" className="mt-4" disabled={busy} onClick={() => void more('claims')}>继续加载关联</Button>}
      </details>
      <details className="reader-disclosure"><summary className="cursor-pointer font-medium">保存历史与版本比较</summary>
        <VersionReader key={`${scopeRef}:${content.revision}`} scopeRef={scopeRef} revision={content.revision}
          renderEntity={(entity, revision, stale) => <EntityCard entity={entity} stale={stale} reference={(ref, label, sourceRevision) => reference(ref, label ?? (revision === content.revision ? undefined : '查看当时关联记录'), sourceRevision ?? revision)} />}
          renderClaim={(record, revision, stale) => <ClaimCard record={record} stale={stale} reference={(ref, label, sourceRevision) => reference(ref, label ?? (revision === content.revision ? undefined : '查看当时关联记录'), sourceRevision ?? revision)} />} />
      </details>
      <details className="text-sm text-muted-foreground"><summary className="cursor-pointer">保存记录信息</summary><dl className="mt-2 space-y-1 break-all"><div>内容版本：{content.revision}</div><div>本体版本：{content.ontology.namespace} / {content.ontology.version}</div></dl></details>

      <p className="reader-updated text-xs text-muted-foreground">读取于 {updatedAt} · 已读取 {content.entities.length} / {content.total} 项内容</p>
      </>}
      {selection && <ReferenceReader scopeRef={scopeRef} selection={selection} currentRevision={content.revision} onClose={() => setSelection(undefined)} onSelect={openRef} />}
    </>}
  </section>;
}
type ReferenceRenderer = (ref: string, label?: string, revision?: string) => ReactNode;
function EntityCard({ entity, stale, reference }: { entity: EntityRecord; stale: boolean; reference: ReferenceRenderer }) {
  const payload = entity.payload;
  const [shared, setShared] = useState<NonNullable<IPBibleData['sharedBible']>>();
  const checkedSource = (ref: string) => (entity.contextVersions ?? entity.confirmation?.evidenceVersions)?.find(e => e.entityRef === ref)?.recordRevision;
  return <article className="story-entry" data-kind={payload.entityType}><header className="story-entry-heading"><p className="story-entry-kind">{entityLabels[payload.entityType]}</p><h2 className="story-entry-title">{entityTitle(entity)}</h2></header><div className="story-entry-body space-y-3 break-words">
    {stale && <p role="status" className="text-sm font-medium text-amber-300">关联来源已变化，请在 AI 客户端结合原话审读。</p>}
    <DevelopmentRecord record={entity} reference={reference} />
    {payload.entityType === 'StoryPlan' && <><Text label="一句话故事" value={payload.data.premise} /><Text label="故事概要" value={payload.data.synopsis} /></>}
    {['IPBible', 'Season', 'Episode', 'CharacterState', 'StoryThread'].includes(payload.entityType) && <SeriesRecord record={entity} reference={reference} onShared={setShared} />}
    {shared && <SharedBibleReader link={shared} onClose={() => setShared(undefined)} />}
    {payload.entityType === 'Character' && <><Text label="人物设定" value={payload.data.description} /><Text label="想要什么" value={payload.data.motivation} /></>}
    {(payload.entityType === 'Location' || payload.entityType === 'Plotline' || payload.entityType === 'Event') && <Text value={payload.data.description} />}
    {payload.entityType === 'Event' && <>{payload.data.locationRef && <p className="text-sm">地点：{reference(payload.data.locationRef)}</p>}{payload.data.plotlineRef && <p className="text-sm">剧情线：{reference(payload.data.plotlineRef)}</p>}<Text label="时间" value={payload.data.timeLabel} /></>}
    {(payload.entityType === 'Event' || payload.entityType === 'Plotline') && !!payload.data.characterRefs?.length && <p className="text-sm">涉及人物：{payload.data.characterRefs.map(ref => <span className="mr-3 inline-block" key={ref}>{reference(ref)}</span>)}</p>}
    {payload.entityType === 'Scene' && <>
      {payload.data.episodeRef && <p className="text-sm">所属分集：{reference(payload.data.episodeRef)}{payload.data.orderInEpisode != null && ` · 第${payload.data.orderInEpisode}场`}</p>}
      {payload.data.locationRef && <p className="text-sm">地点：{reference(payload.data.locationRef)}</p>}
      <Text label="时间" value={payload.data.timeLabel} />
      {!!payload.data.characterRefs?.length && <p className="text-sm">出场人物：{payload.data.characterRefs.map(ref => <span className="mr-3 inline-block" key={ref}>{reference(ref)}</span>)}</p>}
      {!!payload.data.eventRefs?.length && <p className="text-sm">关联事件：{payload.data.eventRefs.map(ref => <span className="mr-3 inline-block" key={ref}>{reference(ref)}</span>)}</p>}
      {payload.data.blocks?.length ? <ol aria-label="场次行动与对白" className="scene-beat-list">{payload.data.blocks.map((block, index) => <li key={block.blockRef} className={`scene-beat${block.kind === 'dialogue' ? ' scene-beat-dialogue' : ''}`}>
        <p className="mb-2 text-xs text-muted-foreground">第 {index + 1} 段 · {block.kind === 'action' ? '行动' : '对白'}</p>
        {block.kind === 'dialogue' && <p className="mb-2 font-medium">{block.speakerRef ? reference(block.speakerRef) : '说话人待定'}{block.delivery && <span className="ml-2 font-normal text-muted-foreground">（{block.delivery}）</span>}</p>}
        <Text value={block.text} />
        {block.kind === 'action' && !!block.characterRefs?.length && <p className="mt-2 text-sm text-muted-foreground">涉及人物：{block.characterRefs.map(ref => <span className="mr-3 inline-block" key={ref}>{reference(ref)}</span>)}</p>}
      </li>)}</ol> : <Text value={payload.data.body} empty="这场戏还在构思中，尚未保存正文。" />}
    </>}
    {payload.entityType === 'CreativeIntent' && <Text value={payload.data.text} />}
    {payload.entityType === 'UserDecision' && <><Text value={payload.data.text} /><p className="text-sm">原话依据：{reference(payload.data.sourceRef)}{checkedSource(payload.data.sourceRef) && <> · {reference(payload.data.sourceRef, '查看确认时原话', checkedSource(payload.data.sourceRef))}</>}</p>{payload.data.contextRefs?.map(ref => <p key={ref} className="text-sm">对话上下文：{reference(ref)}{checkedSource(ref) && <> · {reference(ref, '查看确认时上下文', checkedSource(ref))}</>}</p>)}<p className="text-xs text-muted-foreground">{stale ? '这条决定尚无有效的原话核对结果。' : '已核对这条决定与所记录的用户原话是否一致。'}</p></>}
    {payload.entityType === 'OpenQuestion' && <><p className="text-sm">{payload.data.status === 'open' ? '还未决定' : payload.data.status === 'pending' || stale ? '已有答案，待核对' : '已记录结论'}</p>{payload.data.options?.length ? <ul className="list-disc space-y-1 pl-5">{payload.data.options.map((option, index) => <li key={index}>{option}</li>)}</ul> : null}<Text label={payload.data.status === 'resolved' && !stale ? '结论' : '待核对的答案'} value={payload.data.resolution} />{payload.data.decisionRef && <p className="text-sm">依据：{reference(payload.data.decisionRef)}</p>}</>}
    {payload.entityType === 'Source' && <><p className="text-sm text-muted-foreground">{({ web: '外部资料', user: '用户原话', inference: '推断 · 未经证实', document: '导入原文' })[payload.data.kind]}</p><blockquote className="whitespace-pre-wrap border-l-2 pl-4 leading-7">{payload.data.excerpt}</blockquote><Text label="原文位置" value={payload.data.locator} />{sourceLink(payload.data.url) && <a className="block break-all text-sm underline" href={sourceLink(payload.data.url)} target="_blank" rel="noopener noreferrer">打开原始资料</a>}{payload.data.accessedAt && <p className="text-xs text-muted-foreground">读取于 {payload.data.accessedAt}</p>}</>}
    {!['Source', 'UserDecision', 'OpenQuestion', 'CreativeIntent'].includes(payload.entityType) && <p className="story-entry-meta text-xs text-muted-foreground">{entity.coverage === 'unlinked' ? '相关事实待补充' : '已关联事实'}</p>}
  </div></article>;
}
function Text({ value, label, empty }: { value?: string | undefined; label?: string; empty?: string }) {
  if (!value) return empty ? <p className="text-sm text-muted-foreground">{empty}</p> : null;
  return <div>{label && <p className="mb-1 text-sm font-medium">{label}</p>}<p className="whitespace-pre-wrap leading-7">{value}</p></div>;
}
function ClaimCard({ record, stale, reference }: { record: ClaimRecord; stale: boolean; reference: ReferenceRenderer }) {
  const claim = record.claim;
  return <article className="claim-entry space-y-2 text-sm">
    <p className={stale ? 'font-medium text-amber-300' : 'text-muted-foreground'}>{record.origin ? record.origin.kind === 'scene_structure' ? '场次结构关联' : '对象结构关联' : statusLabels[claim.status]}{stale && ' · 需要重新核对'}{!record.origin && <> · {perspectiveLabels[claim.perspective.kind]}</>}</p>
    <p className="whitespace-pre-wrap leading-6">{claim.text}</p>
    <p>主体：{reference(claim.subjectRef)}{claim.object.kind === 'reference' && <> · 关联：{reference(claim.object.entityRef)}</>}</p>
    {claim.object.kind === 'text' && claim.object.value !== claim.text && <p className="text-muted-foreground">记录值：{claim.object.value}</p>}
    {claim.perspective.characterRef && <p>认知者：{reference(claim.perspective.characterRef)}</p>}
    {claim.narrativeScope.sceneRef && <p>所属场次：{reference(claim.narrativeScope.sceneRef)}</p>}
    {claim.narrativeScope.eventRef && <p>所属事件：{reference(claim.narrativeScope.eventRef)}</p>}
    {claim.narrativeScope.timeLabel && <p>叙事时间：{claim.narrativeScope.timeLabel}</p>}
    {claim.evidenceRefs.length > 0 && <ul className="space-y-1">{claim.evidenceRefs.map((ref, index) => { const version = record.evidenceVersions.find(e => e.entityRef === ref)?.recordRevision; return <li key={ref}>依据 {index + 1}：{reference(ref)}{version && <> · {reference(ref, '查看当时来源', version)}</>}</li>; })}</ul>}
    {!claim.evidenceRefs.length && <p className="text-muted-foreground">{record.origin ? '依据对象中显式填写的引用生成；不代表故事事实或文学质量已通过审读。' : '尚无来源依据。'}</p>}
  </article>;
}
function ReferenceReader({ scopeRef, selection, currentRevision, onClose, onSelect }: { scopeRef: string; selection: Selection; currentRevision: string; onClose(): void; onSelect(ref: string, revision?: string): void }) {
  const [entity, setEntity] = useState<EntityRecord>(); const [names, setNames] = useState(new Map<string, string>()); const [stale, setStale] = useState(false); const [error, setError] = useState('');
  useEffect(() => {
    const request = new AbortController(); setEntity(undefined); setError('');
    void api('/api/context/read', { scopeRef, revision: selection.revision, entityRef: selection.ref }, ContentReadOutputSchema, request.signal)
      .then(data => { if (!request.signal.aborted) { setEntity(data.entities[0]); setNames(new Map(data.references.map(r => [r.entityRef, r.title]))); setStale(data.reviewRefs.includes(selection.ref)); } }).catch(e => { if (!request.signal.aborted) setError(errorMessage(e)); });
    return () => { request.abort(); };
  }, [scopeRef, selection.ref, selection.revision]);
  return <Dialog.Root open onOpenChange={open => { if (!open) onClose(); }}><Dialog.Portal>
    <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
    <Dialog.Content className="fixed left-1/2 top-1/2 z-50 max-h-[90dvh] w-[calc(100%-2rem)] max-w-3xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl bg-background p-5 shadow-lg">
      <div className="mb-4 flex items-center justify-between gap-3"><Dialog.Title className="font-medium">关联记录</Dialog.Title><Dialog.Close asChild><Button variant="outline">关闭</Button></Dialog.Close></div>
      <Dialog.Description className="mb-4 text-sm text-muted-foreground">{selection.revision === currentRevision ? '本次读取的关联记录' : '当时保存的来源版本 · 可能与当前内容不同'}</Dialog.Description>
      {error && <p role="alert">{error}</p>}{!entity && !error && <p role="status">正在读取关联记录…</p>}
      {entity && <EntityCard entity={entity} stale={stale} reference={(ref, label, revision) => <button className="underline" onClick={() => onSelect(ref, revision ?? selection.revision)}>{label ?? names.get(ref) ?? '查看关联记录'}</button>} />}
    </Dialog.Content>
  </Dialog.Portal></Dialog.Root>;
}
