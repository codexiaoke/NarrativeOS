import { useEffect, useState } from 'react';
import { Dialog } from 'radix-ui';
import { CraftListOutputSchema, CraftReadOutputSchema, CraftApplyOutputSchema, ExampleCreateOutputSchema,
  type CraftRecord, type CraftListOutput, type LifeAsset, type CraftApplyOutput, type ExampleCreateOutput } from '@narrativeos/contracts/craft';
import { ContentReadOutputSchema, type EntityRecord } from '@narrativeos/contracts/changes';
import { ProductionReadOutputSchema, type ProductionReadOutput } from '@narrativeos/contracts/production';
import { MediaReadOutputSchema } from '@narrativeos/contracts/media';
import { StudioReadOutputSchema } from '@narrativeos/contracts/studio';
import type { Project, ProjectOpen } from '@narrativeos/contracts/projects';
import { api } from '@/lib/api-client';
import { useWriteRecovery } from '@/lib/use-write-recovery';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import './craft-library.css';
type Mutation = { path: string; body: unknown; create: boolean; scopeRef?: string };
const kinds = [['shot','镜头拍法'],['asset-pack','中国生活资产'],['example','完整示例']] as const;
const preview = (entry: Pick<CraftRecord,'entryRef'|'version'>, key: string) => `/api/craft/previews/${encodeURIComponent(entry.entryRef)}/${entry.version}/${encodeURIComponent(key)}`;
const message = (error: unknown) => error instanceof Error ? error.message : '暂时无法读取，请稍后重试。';
export function CraftLibrary({ project, projects, onProjectChange, onApplied, onCreated }: {
  project?: ProjectOpen; projects: Project[]; onProjectChange(ref: string): Promise<void>;
  onApplied(scopeRef: string, revision: string): void; onCreated(project: ProjectOpen): void;
}) {
  const [kind,setKind] = useState<CraftRecord['kind']>('shot'), [query,setQuery] = useState(''), [category,setCategory] = useState('');
  const [catalog,setCatalog] = useState<CraftListOutput>(), [selected,setSelected] = useState<CraftRecord>();
  const [entities,setEntities] = useState<EntityRecord[]>([]), [production,setProduction] = useState<ProductionReadOutput>(), [narrativeRevision,setNarrativeRevision] = useState('');
  const [assetKey,setAssetKey] = useState(''), [target,setTarget] = useState(''), [camera,setCamera] = useState(''), [note,setNote] = useState(''), [name,setName] = useState('');
  const [error,setError] = useState(''), [notice,setNotice] = useState(''), [loading,setLoading] = useState(false), [tick,setTick] = useState(0);
  const writes = useWriteRecovery<Mutation>('craft-library'), locked = writes.busy || !!writes.pending;
  useEffect(() => {
    const controller = new AbortController(); setCatalog(undefined); setLoading(true); setError('');
    void api('/api/craft/list',{kind,...(category?{category}:{}),...(query.trim()?{query:query.trim()}:{}),limit:50},CraftListOutputSchema,controller.signal)
      .then(setCatalog).catch(e=>{if(!controller.signal.aborted)setError(message(e));}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return ()=>controller.abort();
  },[kind,category,query]);
  useEffect(() => {
    setEntities([]);setProduction(undefined);setNarrativeRevision('');setTarget(''); if (!project || !selected || selected.kind === 'example') return;
    const controller = new AbortController(), scopeRef = project.scope.scopeRef;
    void (async () => {
      const all: EntityRecord[] = []; let after: string | undefined, version: string | undefined;
      do { const page = await api('/api/context/read',{scopeRef,...(version?{revision:version}:{}),...(after?{after}:{}),entityTypes:['Character','Location','Scene'],claimsLimit:0,limit:20},ContentReadOutputSchema,controller.signal);
        all.push(...page.entities); version=page.revision;after=page.nextCursor??undefined;
      } while(after);
      const data = await api('/api/production/read',{scopeRef},ProductionReadOutputSchema,controller.signal);
      if(!controller.signal.aborted){setEntities(all);setNarrativeRevision(version!);setProduction(data);}
    })().catch(e=>{if(!controller.signal.aborted)setError(message(e));});
    return ()=>controller.abort();
  },[project?.scope.scopeRef,selected?.entryRef,tick]);
  const pickedAsset: LifeAsset | undefined = selected?.kind === 'asset-pack' ? selected.assets.find(a=>a.assetKey===assetKey) : undefined;
  const targets = entities.filter(e=>e.payload.entityType === (pickedAsset?.kind === 'character' ? 'Character' : pickedAsset?.kind === 'scene' ? 'Location' : 'Scene'));
  const shots = production?.shots.filter(s=>!production.shots.some(other=>other.shotRef===s.shotRef&&other.version>s.version)) ?? [];
  async function inspect(entryRef: string, version: number) {
    try { const {entry}=await api('/api/craft/read',{entryRef,version},CraftReadOutputSchema);setSelected(entry);setAssetKey(entry.kind==='asset-pack'?entry.assets[0]!.assetKey:'');setTarget('');setCamera(entry.kind==='shot'?entry.technique:'');setNote('');setName(entry.name+' · 我的改编');setError('');setNotice(''); }
    catch(e){setError(message(e));}
  }
  async function mutate(request: Mutation) {
    setError('');setNotice('');
    try {
      const result=await writes.run<CraftApplyOutput|ExampleCreateOutput>(request, op=>op.create?api(op.path,op.body,ExampleCreateOutputSchema):api(op.path,op.body,CraftApplyOutputSchema));
      if('project' in result){setSelected(undefined);onCreated({project:result.project,scope:result.scope});}
      else {onApplied(result.scopeRef,result.narrativeRevision);setNotice(selected?.kind==='shot'?'拍法已保存到镜头，相关视频提示可继续调整。':'素材已加入作品候选，可在素材页审看和采用。');setTick(v=>v+1);}
    }catch(e){setError(message(e));}
  }
  async function apply() {
    if(!selected)return;
    const identity={entryRef:selected.entryRef,version:selected.version,idempotencyKey:crypto.randomUUID()};
    if(selected.kind==='example'){await mutate({path:'/api/craft/example/create',body:{...identity,name:name.trim()},create:true});return;}
    if(!project||!narrativeRevision||!target)return;
    const base={...identity,scopeRef:project.scope.scopeRef,expectedNarrativeRevision:narrativeRevision,note:note.trim()||`在网页选择“${selected.name}”。`};
    if(selected.kind==='shot'&&production){await mutate({path:'/api/craft/shot/apply',body:{...base,shotRef:target,expectedProductionRevision:production.revision,camera},create:false});return;}
    if(!pickedAsset)return;
    try {
      const state=pickedAsset.kind==='character'?await api('/api/assets/context',{scopeRef:base.scopeRef,characterRef:target},MediaReadOutputSchema):await api('/api/studio/read',{scopeRef:base.scopeRef},StudioReadOutputSchema);
      await mutate({path:'/api/craft/asset/apply',body:{...base,anchorRef:target,assetKey:pickedAsset.assetKey,expectedAssetRevision:state.revision},create:false});
    }catch(e){setError(message(e));}
  }
  async function more(){if(!catalog?.nextCursor)return;try{const next=await api('/api/craft/list',{kind,...(category?{category}:{}),...(query.trim()?{query:query.trim()}:{}),after:catalog.nextCursor,catalogVersion:catalog.catalogVersion,limit:50},CraftListOutputSchema);setCatalog({...next,entries:[...catalog.entries,...next.entries]});}catch(e){setError(message(e));}}
  const status=<>{error&&<p role="alert" className="status-error">{error}</p>}{notice&&<p role="status" className="status-info">{notice}</p>}{writes.pending&&!writes.busy&&<Button onClick={()=>void mutate(writes.pending!)}>核对并重试</Button>}</>;
  return <section className="craft-workspace">
    <header className="craft-heading"><p>创作参考库</p><h1>从一个动作，走进生活</h1><p>看具体的拍法，选能用的素材，拆开一部完整故事。</p></header>
    {status}
    <div className="craft-toolbar"><div className="craft-tabs" aria-label="创作库类型">{kinds.map(([value,label])=><Button key={value} variant={kind===value?'default':'outline'} aria-pressed={kind===value} onClick={()=>{setKind(value);setCategory('');}}>{label}</Button>)}</div><Input aria-label="搜索创作库" placeholder="搜索饭桌、劳动、县城…" maxLength={200} value={query} onChange={e=>setQuery(e.target.value)}/></div>
    <div className="craft-filters"><Button variant={!category?'secondary':'ghost'} onClick={()=>setCategory('')}>全部</Button>{catalog?.categories.map(c=><Button key={c} variant={category===c?'secondary':'ghost'} onClick={()=>setCategory(c)}>{c}</Button>)}<span>{loading?'正在读取…':`${catalog?.total??0} 项`}</span></div>
    <div className="craft-grid">{catalog?.entries.map((row,i)=><button type="button" className="craft-card" key={row.entryRef} onClick={()=>void inspect(row.entryRef,row.version)}>
      {row.previewAssetKey?<img src={preview(row,row.previewAssetKey)} alt={row.name+'素材预览'} loading="lazy"/>:<div className={'craft-card-art '+row.kind}><span>{row.category}</span><strong>{row.kind==='example'?'完整故事':String(i+1).padStart(2,'0')}</strong><p>{row.tags.slice(0,3).join(' · ')}</p></div>}
      <div className="craft-card-copy"><h2>{row.name}</h2><p>{row.summary}</p><small>{row.kind==='asset-pack'?`${row.assetCount} 张原图`:row.kind==='example'?`${row.shotCount} 个制作片段 · ${row.assetCount} 项素材`:'拍法 · 场面示例 · 替代方案'}</small></div>
    </button>)}</div>
    {!loading&&catalog?.total===0&&<p>没有匹配内容，换个关键词试试。</p>}{catalog?.nextCursor&&<Button onClick={()=>void more()}>加载更多</Button>}
    <Dialog.Root open={!!selected} onOpenChange={open=>{if(!open&&!locked)setSelected(undefined);}}><Dialog.Portal><Dialog.Overlay className="craft-overlay"/><Dialog.Content className="craft-dialog" aria-describedby="craft-summary">
      <Dialog.Title>{selected?.name}</Dialog.Title><Dialog.Description id="craft-summary">{selected?.summary}</Dialog.Description>
      {selected&&<>
        {selected.kind==='shot'&&<div className="craft-sections">{[['怎么拍',selected.technique],['什么时候用',selected.suitable],['具体场面',selected.example],['另一种拍法',selected.alternative],['容易拍偏的地方',selected.avoid]].map(([label,value])=><section key={label}><h3>{label}</h3><p>{value}</p></section>)}</div>}
        {selected.kind==='asset-pack'&&<><div className="craft-assets" aria-label="包内素材">{selected.assets.map(item=><button key={item.assetKey} aria-pressed={assetKey===item.assetKey} onClick={()=>{setAssetKey(item.assetKey);setTarget('');}}><img src={preview(selected,item.assetKey)} alt={item.name}/><span>{item.name}</span></button>)}</div>{pickedAsset&&<section><a href={preview(selected,pickedAsset.assetKey)} target="_blank" rel="noreferrer"><img className="craft-full-image" src={preview(selected,pickedAsset.assetKey)} alt={pickedAsset.name+'完整原图'}/></a><h3>{pickedAsset.name}</h3><p>{pickedAsset.description}</p><p>{pickedAsset.observation}</p><p>{pickedAsset.usage}</p><details><summary>查看图片提示</summary><p>{pickedAsset.prompt}</p></details></section>}</>}
        {selected.kind==='example'&&<div className="craft-sections"><p>{selected.brief}</p><section><h3>人物与完整剧本</h3>{selected.content.map(row=><article className="craft-script" key={row.localRef}><h4>{'name' in row.payload.data?row.payload.data.name:'title' in row.payload.data?row.payload.data.title:''}</h4>{row.payload.entityType==='Scene'?row.payload.data.blocks?.map(block=><p key={block.blockRef} className={block.kind==='dialogue'?'dialogue':''}>{block.kind==='dialogue'?(selected.content.find(person=>person.localRef===block.speakerRef)?.payload.data as {name?:string})?.name+'：':''}{block.text}</p>):<p>{'description' in row.payload.data?row.payload.data.description:'synopsis' in row.payload.data?row.payload.data.synopsis:''}</p>}</article>)}</section><section><h3>镜头与视频内容草稿</h3>{selected.shots.map((shot,i)=><details key={shot.localRef}><summary>{i+1}. {shot.title} · 约{shot.durationSeconds}秒</summary><p>{shot.action}</p><p>{shot.camera}</p><p>{shot.prompt}</p></details>)}</section><section><h3>表演与声音</h3><p>{selected.performance}</p><p>{selected.sound}</p><p>{selected.productionNote}</p></section></div>}
        <details><summary>生活背景与改编</summary><p>{selected.culturalScope}</p><p>{selected.adaptation}</p></details>
        <div className="craft-apply">
          {selected.kind==='example'?<Label>新作品名称<Input maxLength={120} value={name} disabled={locked} onChange={e=>setName(e.target.value)}/></Label>:<>
            <Label>应用到作品<select aria-label="应用到作品" value={project?.project.projectRef??''} disabled={locked} onChange={e=>{if(e.target.value)void onProjectChange(e.target.value).catch(e=>setError(message(e)));}}><option value="">选择作品</option>{(project&&!projects.some(p=>p.projectRef===project.project.projectRef)?[project.project,...projects]:projects).map(p=><option key={p.projectRef} value={p.projectRef}>{p.name}</option>)}</select></Label>
            <Label>{selected.kind==='shot'?'选择镜头':pickedAsset?.kind==='character'?'关联人物':pickedAsset?.kind==='scene'?'关联地点':'关联场次'}<select aria-label="应用对象" value={target} disabled={locked||!narrativeRevision} onChange={e=>{setTarget(e.target.value);if(selected.kind==='shot'){const old=shots.find(s=>s.shotRef===e.target.value);setCamera(old?old.camera+'\n'+selected.technique:selected.technique);}}}><option value="">请选择</option>{selected.kind==='shot'?shots.map(s=><option key={s.shotRef} value={s.shotRef}>{s.title}</option>):targets.map(e=><option key={e.entityRef} value={e.entityRef}>{'name' in e.payload.data?e.payload.data.name:'title' in e.payload.data?e.payload.data.title:e.entityRef}</option>)}</select></Label>
            {project&&narrativeRevision&&!(selected.kind==='shot'?shots:targets).length&&<p>这部作品还没有可关联的对象，请先在作品中保存{selected.kind==='shot'?'镜头':pickedAsset?.kind==='character'?'人物':pickedAsset?.kind==='scene'?'地点':'场次'}。</p>}
            {selected.kind==='shot'&&<Label>本镜头的摄影安排<textarea rows={6} maxLength={2000} value={camera} disabled={locked} onChange={e=>setCamera(e.target.value)}/></Label>}
            <Label>这次怎么用<textarea rows={2} maxLength={2000} value={note} disabled={locked} placeholder="写下本场的用法或需要保留的特点。" onChange={e=>setNote(e.target.value)}/></Label>
          </>}
          {status}<div className="craft-actions"><Button disabled={locked||(selected.kind==='example'?!name.trim():!project||!target||!narrativeRevision||(selected.kind==='shot'&&!camera.trim()))} onClick={()=>void apply()}>{writes.busy?'正在保存…':selected.kind==='example'?'创建独立示例作品':selected.kind==='shot'?'保存到这个镜头':'加入作品素材候选'}</Button><Dialog.Close asChild><Button variant="ghost" disabled={locked}>关闭</Button></Dialog.Close></div>
        </div>
      </>}
    </Dialog.Content></Dialog.Portal></Dialog.Root>
  </section>;
}
