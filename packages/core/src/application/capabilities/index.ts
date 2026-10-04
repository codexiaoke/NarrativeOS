import { VersionsListInputSchema, VersionsListOutputSchema, VersionsCompareInputSchema, VersionsCompareOutputSchema } from '@narrativeos/contracts/versions';
import { inputError } from './input-error.js';
import { BusinessError, Value, type Static, type TObject } from '@narrativeos/contracts/common';
import { ProjectCreateInputSchema, ProjectCreateOutputSchema, ProjectListInputSchema, ProjectListOutputSchema, ProjectOpenInputSchema, ProjectOpenSchema } from '@narrativeos/contracts/projects';
import { DecisionEvaluateInputSchema, DecisionReadInputSchema, DecisionOutputSchema, ResearchClaimCheckInputSchema, ResearchClaimCheckOutputSchema } from '@narrativeos/contracts/decisions';
import type { Application, ExecutionContext } from '../create-application.js';
import { authorize } from '../access/authorize.js';
import { ChangesCommitInputSchema, ChangesCommitOutputSchema, ContentReadInputSchema, ContentReadOutputSchema, ImpactInputSchema, ImpactOutputSchema } from '@narrativeos/contracts/changes';
import { GraphReadInputSchema, GraphReadOutputSchema } from '@narrativeos/contracts/changes';
import { ScriptOutlineInputSchema, ScriptOutlineOutputSchema } from '@narrativeos/contracts/script';
import { ContinuityReportInputSchema, ContinuityReportOutputSchema, ContinuityPairCheckInputSchema, ContinuityPairCheckOutputSchema } from '@narrativeos/contracts/continuity';
import { OntologyUpgradePreviewInputSchema, OntologyUpgradePreviewOutputSchema } from '@narrativeos/contracts/ontology';
import { AssetLibraryReadInputSchema, AssetLibraryReadOutputSchema, AssetLibraryReuseObjectSchema, AssetLibraryReuseOutputSchema } from '@narrativeos/contracts/library';
import { MediaReadInputSchema, MediaReadOutputSchema, LookSaveInputSchema, RequirementSaveInputSchema,
  ImagePromptSaveInputSchema, AssetImportInputSchema, AssetAdoptInputSchema, AssetReviewInputSchema, MediaWriteOutputSchema,
  ImagePreviewInputSchema, ImagePreviewOutputSchema } from '@narrativeos/contracts/media';
import { StudioReadInputSchema, StudioReadOutputSchema, VisualSubjectSaveInputSchema, VisualPromptSaveInputSchema,
  VisualImportInputSchema, VisualAdoptInputSchema, VisualReviewInputSchema, StudioWriteOutputSchema } from '@narrativeos/contracts/studio';
import { ProductionReadInputSchema, ProductionReadOutputSchema, ShotSaveInputSchema, SpatialLayoutSaveInputSchema, VideoPromptSaveInputSchema,
  WorkflowRegisterInputSchema, VideoPlanSaveInputSchema, VideoJobSubmitInputSchema, VideoJobCancelInputSchema,
  VideoJobRetryInputSchema, VideoFeedbackSaveInputSchema, VideoAdoptInputSchema, SequenceSaveInputSchema,
  ReferenceMediaImportInputSchema, ProductionWriteOutputSchema, WorkflowCheckInputSchema, WorkflowCheckOutputSchema } from '@narrativeos/contracts/production';
import { VoiceIdentityReadInputSchema, VoiceIdentityReadOutputSchema, VoiceIdentitySaveInputSchema, ReferenceMediaReuseInputSchema } from '@narrativeos/contracts/production';
import { GenerationServerReadInputSchema, GenerationServerCatalogSchema } from '@narrativeos/contracts/configuration';
import { TaskReadInputSchema, TaskReadOutputSchema } from '@narrativeos/contracts/tasks';
import { VideoBatchSubmitInputSchema, VideoBatchCancelInputSchema } from '@narrativeos/contracts/production';
import { FilmReadinessInputSchema, FilmReadinessOutputSchema, FilmExportSubmitInputSchema, FilmExportCancelInputSchema, FilmExportRetryInputSchema, FilmExportReadInputSchema, FilmExportReadOutputSchema } from '@narrativeos/contracts/films';
export interface Capability {
  name: string; path: string; description: string; inputSchema: TObject; outputSchema: TObject;
  permission: 'read' | 'write'; readOnly: boolean; idempotent: boolean; external: boolean;
  invoke(input: unknown, context: ExecutionContext): Promise<Record<string, unknown>>;
  readBinary?: (input: unknown, context: ExecutionContext) => Promise<{ bytes: Uint8Array; mimeType: string }>;
}
function define<I extends TObject, O extends TObject>(definition: Omit<Capability, 'invoke' | 'inputSchema' | 'outputSchema' | 'readBinary'> & {
  inputSchema: I; outputSchema: O; run(input: Static<I>, context: ExecutionContext): Static<O> | Promise<Static<O>>;
  readBinary?: (input: Static<I>, context: ExecutionContext) => Promise<{ bytes: Uint8Array; mimeType: string }>;
}): Capability {
  const { run, readBinary, ...metadata } = definition;
  return { ...metadata, async invoke(input, ctx) {
    authorize(ctx, metadata.permission);
    if (!Value.Check(metadata.inputSchema, input)) throw new BusinessError({ code: 'INVALID_INPUT', message: inputError(metadata.inputSchema, input), retryable: false });
    const output = await run(input, ctx);
    if (!Value.Check(metadata.outputSchema, output)) throw new BusinessError({ code: 'INTERNAL_ERROR', message: '服务返回格式异常，请稍后重试。', retryable: true });
    return output as Record<string, unknown>;
  }, ...(readBinary ? { async readBinary(input: unknown, ctx: ExecutionContext) {
    authorize(ctx, metadata.permission);
    if (!Value.Check(metadata.inputSchema, input)) throw new BusinessError({ code: 'INVALID_INPUT', message: inputError(metadata.inputSchema, input), retryable: false });
    return readBinary(input as Static<I>, ctx);
  } } : {}) };
}
export function createCapabilities(application: Application): readonly Capability[] {
  const media = application.media;
  const studio = application.studio;
  const production = application.production;
  const library = application.library;
  const films = production?.films;
  return [
    ...(films ? [
      define({ name: 'film_readiness', path: '/api/films/readiness', description: '检查本机成片渲染工具与中文字幕字体；返回实际工具版本。不代表素材质量或导出已通过。', inputSchema: FilmReadinessInputSchema, outputSchema: FilmReadinessOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: films.filmReadiness }),
      define({ name: 'film_export_read', path: '/api/films/read', description: '读取指定作品的后台成片导出状态、实际成片信息和旧剪辑版本复核提示；读取不开始导出。', inputSchema: FilmExportReadInputSchema, outputSchema: FilmExportReadOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: films.filmExportRead }),
      define({ name: 'film_export_submit', path: '/api/films/submit', description: '将当前已复核剪辑方案和明确画幅、帧率保存为后台导出，format 默认 mp4，也可指定 otio_bundle 剪辑工程。固定时间轴、字幕、图文及真实音轨，立即返回 exportRef；不生成缺失视频，不将声音线索合成音轨。工程含独立轨道、相对素材、SRT、透明文字图层及原文，原声增益已写入 WAV；不是剪辑软件原生标题。文件通过 /api/films/files/:exportRef?scopeRef=... 预览或下载。', inputSchema: FilmExportSubmitInputSchema, outputSchema: ProductionWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: films.filmExportSubmit }),
      define({ name: 'film_export_cancel', path: '/api/films/cancel', description: '取消指定成片导出，保留记录；后台停止本次渲染，不影响视频生成任务或其他导出。', inputSchema: FilmExportCancelInputSchema, outputSchema: ProductionWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: films.filmExportCancel }),
      define({ name: 'film_export_retry', path: '/api/films/retry', description: '为失败或取消的成片创建新导出，保留原尝试。原剪辑已有新版或依赖待复核时先确认并保存，不借旧引用导出新版。', inputSchema: FilmExportRetryInputSchema, outputSchema: ProductionWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: films.filmExportRetry }),
    ] : []),
    define({ name: 'task_read', path: '/api/tasks/read', description: '读取有权限作品与分支的视频生成、成片及剪辑工程任务，按作品、类型、状态、服务器或逐字检索筛选。返回固定版本分页、可取得的真实耗时、取消/重试是否可用及视频采用状态；云端等待与生成未拆分时合并，导出仅记录累计耗时且明确未分步骤。服务器和批次筛选仅返回相应生成任务。读取不触发生成。', inputSchema: TaskReadInputSchema, outputSchema: TaskReadOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: application.taskRead }),
    ...(library ? [
      define({ name: 'asset_library_read', path: '/api/assets/library/read', description: '检索当前连接可读取的所有作品素材，包括人物、场景、道具、分镜图、音视频参考及生成视频。支持类型、作品和文字筛选；分页固定目录版本，目录变化须重新读取。返回候选、采用及复核状态，不进行语义检索或自动采用。', inputSchema: AssetLibraryReadInputSchema, outputSchema: AssetLibraryReadOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: library.assetLibraryRead }),
      define({ name: 'asset_library_reuse', path: '/api/assets/library/reuse', description: '将有读取权限的来源图片复用为目标作品指定用途的新候选，保存来源作品、状态版本与说明。人物须匹配图片用途，场景、道具、分镜须匹配设计类型；来源与目标需要有效版本且不待复核。targetKind=character 时填 requirementRef、expectedMediaRevision；studio 时填 subjectRef、expectedStudioRevision；两组字段不可混用。不自动采用。', inputSchema: AssetLibraryReuseObjectSchema, outputSchema: AssetLibraryReuseOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: library.assetLibraryReuse }),
    ] : []),
    define({ name: 'continuity_report_read', path: '/api/script/continuity/read', description: '按版本、分集或关联对象读取显式断言的连续性报告：覆盖数量、来源失效、待检查断言对和有效 Jev 结论。读取不调用模型；分页固定版本与筛选范围，最多枚举10000对，超出须缩小范围。不代表未关联正文或整剧质量已通过。',
      inputSchema: ContinuityReportInputSchema, outputSchema: ContinuityReportOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: application.continuityReportRead }),
    define({ name: 'continuity_pair_check', path: '/api/script/continuity/check', description: '选择报告中的两条相关显式断言进行有限连续性检查。服务读取真实内容、两条版本及本体；来源过期需先复核，确定性规则可判的本地完成，其余调用配置的 Jev 并保存记录。仅检查，不自动修改或采用设定。',
      inputSchema: ContinuityPairCheckInputSchema, outputSchema: ContinuityPairCheckOutputSchema, permission: 'write', readOnly: false, idempotent: false, external: true, run: application.continuityPairCheck }),
    define({ name: 'script_outline_read', path: '/api/script/outline', description: '按集数分页读取分集目录、外部客户端已存概要、场次数和未分集数量。翻页固定 revision；用 context_read.episodeRef 读取一集的场次，relatedToRef 读取人物或故事线的显式关联，query 逐字检索正文。不自动生成摘要，不把集内顺序当作故事时间。',
      inputSchema: ScriptOutlineInputSchema, outputSchema: ScriptOutlineOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: application.scriptOutlineRead }),
    define({ name: 'ontology_upgrade_preview', path: '/api/ontology/upgrade/preview', description: '只读查看当前作品能否采用服务已安装的新版本体及新增类型、关系。实际升级通过 changes_commit 的独立 ontology_upgrade 操作显式提交，形成新修订；不修改旧快照。',
      inputSchema: OntologyUpgradePreviewInputSchema, outputSchema: OntologyUpgradePreviewOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: application.ontologyUpgradePreview }),
    ...(production ? [
      define({ name: 'video_batch_submit', path: '/api/production/batch/submit', description: '将同一作品1至50项已复核方案原子保存为命名批次，items 中明确 planRef 与 expectedPlanVersion；可为整批或每项指定 serverRef。整批先核对版本、参考与最长15秒限制，失败不提交半批；同一方案不能重复。立即返回批次引用，从 production_read 或 task_read 查看各项，未知结果重试原幂等请求。', inputSchema: VideoBatchSubmitInputSchema, outputSchema: ProductionWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: true, run: production.videoBatchSubmit }),
      define({ name: 'video_batch_cancel', path: '/api/production/batch/cancel', description: '取消一个已保存批次中尚未结束的任务，保留已完成结果和原任务历史。本地队列直接取消，云端只逐项请求定向取消，未知提交仍先对账；不停止其他批次或服务器任务。', inputSchema: VideoBatchCancelInputSchema, outputSchema: ProductionWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: true, run: production.videoBatchCancel }),
      define({ name: 'generation_server_read', path: '/api/production/servers/read', description: '读取已配置算力服务器、启用状态、默认选择和并发上限。供原工作流检查或视频提交显式选择 serverRef；读取不连接云端。配置变化不转移已提交任务，未知提交占用容量并先对账。', inputSchema: GenerationServerReadInputSchema, outputSchema: GenerationServerCatalogSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: (_input, ctx) => production.generationServerRead(ctx) }),
      define({ name: 'voice_identity_read', path: '/api/production/voices/read', description: '读取作品或指定人物的声音身份、版本、真实参考音频引用及人物变更后的复核状态。不生成或分析声音，不把身份保存当作声音质量通过。', inputSchema: VoiceIdentityReadInputSchema, outputSchema: VoiceIdentityReadOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: production.voiceIdentityRead }),
      define({ name: 'voice_identity_save', path: '/api/production/voices/save', description: '为当前人物保存用户或外部客户端确定的声音说明与参考音频；修订保留声音身份引用并新增版本。参考可暂缺；视频执行时只能绑定原工作流已声明的音频槽，显式传 voiceRef 与 assetRef；身份或人物版本变化要求复核依赖方案。', inputSchema: VoiceIdentitySaveInputSchema, outputSchema: ProductionWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: production.voiceIdentitySave }),
      define({ name: 'reference_media_reuse', path: '/api/production/reference/reuse', description: '将可读取作品中的参考音视频，或 sourceCollection=generated 的已复核生成 MP4 复用为目标作品参考。生成来源须同时提供 sourceJobRef 与输出 sourceAssetRef；支持16MB以内 MP4，不自动转码。固定来源目录版本、校验和使用说明；供声音身份或已导入工作流参考槽选择。不改变工作流、不自动采用、绑定或生成。', inputSchema: ReferenceMediaReuseInputSchema, outputSchema: ProductionWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: production.referenceMediaReuse }),
      define({ name: 'production_read', path: '/api/production/read', description: '读取镜头、视频提示词、导入工作流、参考图执行方案和后台视频任务。pacingSummaries 仅统计已保存的可选内容秒点，不评价节奏或质量、不限制生成；未标注区间不代表没有内容。节奏由外部创作 Agent 结合剧情、试读与实片决定。任务状态持续保存在服务中，提交后无需让 AI 等待；网页也会定时刷新。',
        inputSchema: ProductionReadInputSchema, outputSchema: ProductionReadOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: production.productionRead }),
      define({ name: 'workflow_check', path: '/api/production/workflow/check', description: '只读检查已导入工作流对应服务器的节点、固定模型选项、必需输入和节点连线。不安装节点、不下载模型、不修改图、不提交生成。清单检查通过不能证明运行性能或视频质量。',
        inputSchema: WorkflowCheckInputSchema, outputSchema: WorkflowCheckOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: true, run: production.workflowCheck }),
      define({ name: 'shot_save', path: '/api/production/shot/save', description: '基于已保存场次段落设计一个镜头，记录动作、运镜、时长、出场人物以及道具／场景／分镜图的视觉设计引用。修订复用 shotRef；不自动撰写剧本。',
        inputSchema: ShotSaveInputSchema, outputSchema: ProductionWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: production.shotSave }),
      define({ name: 'spatial_layout_save', path: '/api/production/layout/save', description: '为已保存地点记录镜头间必须保持的空间事实，例如床头、枕头、门与人物起始朝向。修订复用 layoutRef；shot_save 用 spatialLayoutRef 绑定当前版本，地点或布局变更会标记镜头及视频方案待复核。',
        inputSchema: SpatialLayoutSaveInputSchema, outputSchema: ProductionWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: production.spatialLayoutSave }),
      define({ name: 'sequence_save', path: '/api/production/sequence/save', description: '保存有序剪辑方案：每段时长、真实视频素材入点、待制作镜头、黑场与声音线索。postProduction 可明确保存定时字幕、文字卡、正式图片叠加、真实音频入点/时长/增益和原声增益；仅绑定本作品有效素材，不生成音轨。后期未提供时保留已有内容，空列表显式清除。保存不会提交生成或导出任务。',
        inputSchema: SequenceSaveInputSchema, outputSchema: ProductionWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: production.sequenceSave }),
      define({ name: 'video_prompt_save', path: '/api/production/prompt/save', description: '保存外部 AI 为具体镜头写的视频执行提示词，绑定镜头版本。改镜头后先复核提示词。',
        inputSchema: VideoPromptSaveInputSchema, outputSchema: ProductionWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: production.videoPromptSave }),
      define({ name: 'reference_media_import', path: '/api/production/reference/import', description: '导入真实 WAV/MP3 音频或 MP4 视频，保存文件哈希、来源与版本。可作为工作流参考，音频也可由用户在剪辑后期显式选择；不会自动替换原声。最多 16 MB，文件通过同名 HTTP API 上传以避免 Base64 进入聊天上下文；HTTP 也执行同一上限。',
        inputSchema: ReferenceMediaImportInputSchema, outputSchema: ProductionWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: true, run: production.referenceMediaImport }),
      define({ name: 'workflow_register', path: '/api/production/workflow/register', description: '导入用户手动提供的 ComfyUI API JSON 文件：fileName 为文件名，apiJson 为未改写的文件原文，source.kind=user。没有合适文件时先与用户确认，不自行寻找、转换、搭建或修改工作流。软件冻结原图，仅绑定已存在的提示词、参考文件及可选时长输入；模型、采样器、节点和连线不变。同一 workflowRef 只允许重映射同一原图，新图须作为另一份用户导入文件。秒数控制使用 durationControl；帧数控制还须 frameRatePort；固定时长用只读 frameRatePort/totalFramesPort 核对，单次生成上限15秒。导演台按实际槽位登记 shotPromptSlots，必要时绑定 shotPromptJoin 和镜像字段，不增删槽位。',
        inputSchema: WorkflowRegisterInputSchema, outputSchema: ProductionWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: true, run: production.workflowRegister }),
      define({ name: 'video_plan_save', path: '/api/production/plan/save', description: '选择用户导入的原始API工作流、提示词与真实参考。单次生成按动作和对白选择片长，最长15秒，不固定15秒，不用慢动作或空等补满，也不把每个剪辑镜头机械地单独生成。可将相邻节拍组织成一次原生多镜头任务：nativeTimeline 按秒绑定已有镜头和切点，连续覆盖 generationDuration，完整提示绑定首镜头；导演台则按实际 shotPromptSlots 绑定 shotPrompts，不混用或改图。pacing.beats 用片段内 startSeconds/durationSeconds 安排 dialogue、action、pause：前两类引用本方案镜头关联的同类 blockRef，对白原文来自剧本；action 写 description 起点与完成结果，pause 写 reason 剧情用途。节奏与片长由外部创作 Agent 根据剧情、动作与对白决定，不按固定秒数或覆盖率判定。秒点可省略、局部标注、重叠或重复引用；只检查记录的引用类型和时间范围是否合法，不因漏标对白、未标注区间或长停顿阻止生成。production_read.pacingSummaries 仅提供时间统计，不替代 Agent 的创作判断与实际声画验收。没有可核对时长或合适工作流时先与用户确认。',
        inputSchema: VideoPlanSaveInputSchema, outputSchema: ProductionWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: production.videoPlanSave }),
      define({ name: 'video_job_submit', path: '/api/production/job/submit', description: '把已复核的视频执行方案持久化为后台任务并立即返回 jobRef；从 production_read 取得 planRef 和 expectedPlanVersion，版本变化时必须重新确认，不能凭旧方案引用误提交新版。无需在聊天中轮询等待；云端多图上传、提交、进度和视频回收由服务进程执行。',
        inputSchema: VideoJobSubmitInputSchema, outputSchema: ProductionWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: true, run: production.videoJobSubmit }),
      define({ name: 'video_job_cancel', path: '/api/production/job/cancel', description: '取消尚未提交云端的任务；已提交时只针对该任务请求云端定向取消，未确认停止前继续核对结果，不误停其他任务。返回后从 production_read 查看真实状态。',
        inputSchema: VideoJobCancelInputSchema, outputSchema: ProductionWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: true, run: production.videoJobCancel }),
      define({ name: 'video_job_retry', path: '/api/production/job/retry', description: '对已失败或已取消的任务创建新尝试，保留原任务记录；如果镜头、提示词、工作流或参考已变化则先复核方案。提交后立即返回新 jobRef。',
        inputSchema: VideoJobRetryInputSchema, outputSchema: ProductionWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: true, run: production.videoJobRetry }),
      define({ name: 'video_feedback_save', path: '/api/production/video/feedback', description: '对已保存的视频候选按时间点记录节奏、动作、人物质感、空间、声音或意外文字等具体问题。保留原片与提示词版本供局部返修；反馈不等于采用。',
        inputSchema: VideoFeedbackSaveInputSchema, outputSchema: ProductionWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: production.videoFeedbackSave }),
      define({ name: 'video_adopt', path: '/api/production/video/adopt', description: '用户明确认可当前方案的一段已保存视频时记录采用及理由。先 production_read 定位 jobRef 并核对原片和反馈；旧版方案或仅有生成成功状态不能自动采用。',
        inputSchema: VideoAdoptInputSchema, outputSchema: ProductionWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: production.videoAdopt }),
    ] : []),
    ...(studio ? [
      define({ name: 'studio_read', path: '/api/studio/read', description: '读取道具、场景、分镜图的设计、提示词、真实候选、采用记录和版本复核状态。先读取现有项目与场次，避免重复建资产。',
        inputSchema: StudioReadInputSchema, outputSchema: StudioReadOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: studio.studioRead }),
      define({ name: 'visual_subject_save', path: '/api/studio/subject/save', description: '保存道具、场景或分镜图设计。道具关联场次及可选段落，场景关联地点，分镜图关联场次和具体段落；修订复用 subjectRef。AI 提案须标明来源，不视为用户采用。',
        inputSchema: VisualSubjectSaveInputSchema, outputSchema: StudioWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: studio.visualSubjectSave }),
      define({ name: 'visual_prompt_save', path: '/api/studio/prompt/save', description: '为一项具体视觉设计保存图片提示词和用途，绑定设计版本。由客户端模型撰写；服务不暗中创作。',
        inputSchema: VisualPromptSaveInputSchema, outputSchema: StudioWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: studio.visualPromptSave }),
      define({ name: 'visual_import', path: '/api/studio/import', description: '导入真实 PNG/JPEG/WebP 图片为道具、场景或分镜图候选；客户端生成时绑定所用 promptRef。可通过同名 HTTP API 上传本机文件的 Base64，避免图片进入聊天上下文。导入不等于采用。',
        inputSchema: VisualImportInputSchema, outputSchema: StudioWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: true, run: studio.visualImport }),
      define({ name: 'visual_adopt', path: '/api/studio/adopt', description: '用户明确认可某张道具、场景或分镜图时采用该候选。须先读取并定位候选；过期图需复核。',
        inputSchema: VisualAdoptInputSchema, outputSchema: StudioWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: studio.visualAdopt }),
      define({ name: 'visual_review', path: '/api/studio/review', description: '在剧本、设计或提示词变化后记录对旧候选的人工复核及理由。仅代表当前版本组合的核对，不自动采用。',
        inputSchema: VisualReviewInputSchema, outputSchema: StudioWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: studio.visualReview }),
    ] : []),
    ...(media ? [
      define({ name: 'asset_context_read', path: '/api/assets/context', description: '读取一位已保存人物的造型、不同用途的图片需求、提示词、真实图片候选、采用记录及需复核原因。revision 是媒体写入基线；人物正文版本另列。用户说“这张可以”时先用候选 ref 定位图片。',
        inputSchema: MediaReadInputSchema, outputSchema: MediaReadOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: media.mediaRead }),
      define({ name: 'character_look_save', path: '/api/assets/look/save', description: '为当前人物保存或修订一套具体造型。首次不传 lookRef；修订复用 lookRef 并形成新版本。内容须来自用户或明确标为 AI 提案，不自动采用旧图。',
        inputSchema: LookSaveInputSchema, outputSchema: MediaWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: media.lookSave }),
      define({ name: 'asset_requirement_save', path: '/api/assets/requirement/save', description: '为某造型按当前制作需要保存具体图片用途：脸部、全身、侧脸、表情、服装或动作姿态；不要求凑齐固定套数。修订复用 requirementRef，关联的旧提示词和候选会显示待复核。',
        inputSchema: RequirementSaveInputSchema, outputSchema: MediaWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: media.requirementSave }),
      define({ name: 'image_prompt_save', path: '/api/assets/prompt/save', description: '保存外部 AI 或用户撰写的图片提示词，绑定具体人物、造型和需求版本。按用途选择头肩、全身或局部细节构图；不同用途不能共用完全相同的正文。生成前读取当前版本。',
        inputSchema: ImagePromptSaveInputSchema, outputSchema: MediaWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: media.imagePromptSave }),
      define({ name: 'asset_import', path: '/api/assets/import', description: '导入真实 PNG/JPEG/WebP 图片字节并生成候选。客户端内置生成结果须关联实际使用的 promptRef；未知模型参数保持空。可通过同名 HTTP API 从本机文件编码上传，避免把整张图放进聊天上下文。导入不等于采用。',
        inputSchema: AssetImportInputSchema, outputSchema: MediaWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: true, run: media.assetImport }),
      define({ name: 'asset_adopt', path: '/api/assets/adopt', description: '用户明确选中某张候选图时，按 requirementRef 和 candidateRef 采用这一用途的具体文件版本。先 asset_context_read 核对候选；人物、造型、需求或提示词改变后的旧候选需要先复核，不能静默采用。',
        inputSchema: AssetAdoptInputSchema, outputSchema: MediaWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: media.assetAdopt }),
      define({ name: 'asset_review', path: '/api/assets/review', description: '用户核对旧候选仍符合当前人物、造型和图片用途后，记录候选在当前版本组合下的人工复核及理由。仅复核，不自动采用；设定再次变化仍需重看。',
        inputSchema: AssetReviewInputSchema, outputSchema: MediaWriteOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: media.assetReview }),
    ] : []),
    ...(media && studio ? [
      define({ name: 'image_preview', path: '/api/images/preview', description: '查看已保存的人物或道具、场景、分镜图候选原图。先从 asset_context_read 或 studio_read 取得 assetRef，kind 选 character 或 studio；MCP 返回可直接查看的图片内容及尺寸，不采用候选。',
        inputSchema: ImagePreviewInputSchema, outputSchema: ImagePreviewOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false,
        run: async (input, ctx) => {
          const { asset } = input.kind === 'character'
            ? await media.mediaFileRead(input.scopeRef, input.assetRef, ctx)
            : await studio.studioFileRead(input.scopeRef, input.assetRef, ctx);
          return { kind: input.kind, assetRef: asset.assetRef, mimeType: asset.mimeType,
            width: asset.width, height: asset.height, sizeBytes: asset.sizeBytes };
        },
        readBinary: async (input, ctx) => {
          const { asset, bytes } = input.kind === 'character'
            ? await media.mediaFileRead(input.scopeRef, input.assetRef, ctx)
            : await studio.studioFileRead(input.scopeRef, input.assetRef, ctx);
          return { bytes, mimeType: asset.mimeType };
        } }),
    ] : []),
    define({ name: 'versions_list', path: '/api/versions/list', description: '读取本分支保存历史及摘要，返回稳定 revision。翻页固定返回的 revision，并以 nextCursor 作为 before；不根据聊天记忆猜旧版本。',
      inputSchema: VersionsListInputSchema, outputSchema: VersionsListOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: application.versionsList }),
    define({ name: 'versions_compare', path: '/api/versions/compare', description: '比较同一分支两个保存版本的对象、断言和检查记录，分页返回前后内容及新增/移除/修改。版本引用来自 versions_list；比较不写入、不自动合并。这是已保存快照间的差异，不是恢复执行预览；历史 reviewRefs/检查结果不能预测恢复后的状态。实际恢复生成新修订、重建引用版本并重新检查，以提交结果为准。',
      inputSchema: VersionsCompareInputSchema, outputSchema: VersionsCompareOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: application.versionsCompare }),
    define({ name: 'graph_query', path: '/api/graph/query', description: '分页读取图谱断言，或按 entityRef 读取其关系与来源引用。context_read 的 claimsTruncated=true 时使用本工具继续读取。翻页沿用 revision 和 nextCursor；reviewRefs 中的断言来源已变化，需重新核对。',
      inputSchema: GraphReadInputSchema, outputSchema: GraphReadOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: application.graphRead }),
    define({ name: 'changes_commit', path: '/api/changes/commit', description: '原子保存增量。只改故事简介时，若目标文字在 StoryPlan.premise，使用 operations:[{action:"entity_update",entityRef:"读取到的引用",changes:{entityType:"StoryPlan",data:{premise:"修改后的完整简介"}}}]；changes 包装不能省略。还需 scopeRef、expectedRevision、idempotencyKey、summary。草稿可不完整；引用使用读取结果的稳定 ID，新对象使用 new:名称 临时引用。常规编辑用 entity_update 的 changes 只提交改变字段；entity_replace 使用 payload 替换整个对象。结构化场次以 blocks 保存行动与对白，局部改段落用 scene_edit；复用当前场次的 blockRef，新段落用 new:名称。场次显式引用同步图谱，结构关联不能直接改写。expectedRevision 来自 context_read；同一次重试复用 idempotencyKey。后端先校验来源、本体、图谱和版本；逐字、独立、明确的讨论范围或“我决定……”原话可由本地规则确认，不调用 Jev。仍需文本核对的改写决定、待定问题结论和采用断言由后端按当前已实现的有限场景调用 Jev；不必为每轮讨论预先调用 decision_evaluate。指代需要通过 contextRefs 引用对话来源。新决定核对不确定或不可用时仍可保存为待核对，问题答案可保存但保持未关闭；返回成功和新 revision 只表示已入库，reviewRefs 指出尚未正式确认的内容。正式采用断言仍须通过依据与连续性检查，不能把待核对决定当作已确认依据；冲突或时间/认知不明时保留待定，显式修订原断言可调整已定设定。不检查未关联正文的全剧连续性。请求被拒绝或提交失败时本次正文变更不入库。恢复整份旧稿时仅提交一个 restore_revision 操作，revision 来自 versions_list；形成新版本并重新校验决定和采用断言，不删除历史。恢复须有用户明确选择。不自动创作、不推进阶段。',
      inputSchema: ChangesCommitInputSchema, outputSchema: ChangesCommitOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: true, run: application.changesCommit }),
    define({ name: 'context_read', path: '/api/context/read', description: '读取同一分支的正文、已确定方向、未知项、来源及相关图谱断言，返回本体、版本及本页关联对象的同版本名称摘要。不把无关联正文当成完整图谱；coverage 显示覆盖范围。reviewRefs 中的决定、问题和断言缺少有效检查或依据已变化，暂不能当作当前正式确认；原话清楚且已保存时，不因此要求用户重复表态。对普通用户只说明作品状态及实际缺项，不展示内部字段或评分。limit 可省略使用默认分页；填写时必须为 1 至 20。翻页时同时沿用 revision 和 nextCursor，避免混合版本。',
      inputSchema: ContentReadInputSchema, outputSchema: ContentReadOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: application.contentRead }),
    define({ name: 'impact_assess', path: '/api/impact/assess', description: '查询修改影响：affected 仅沿本体明确声明的依赖关系传播，包含草稿依赖；evidenceAffected 另列直接引用该对象为依据、需要复核的非拒绝断言。证据引用不自动让主语或后续对象失效，两类结果都不改变事实。truncated 表示依赖遍历有截断；evidenceTruncated 表示直接引用超过200条，可用 graph_query 按相同 entityRef 和返回 revision 分页读取，再按 evidenceRefs 核对。不能因 affected 为空就忽略证据引用。',
      inputSchema: ImpactInputSchema, outputSchema: ImpactOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: application.impactAssess }),
    define({ name: 'project_create', path: '/api/projects/create', description: '创建一个暂定名也可以的项目。一次逻辑创建使用同一 idempotencyKey 重试。不会自动写故事或推进创作阶段。',
      inputSchema: ProjectCreateInputSchema, outputSchema: ProjectCreateOutputSchema, permission: 'write', readOnly: false, idempotent: true, external: false, run: application.projectCreate }),
    define({ name: 'project_list', path: '/api/projects/list', description: '列出当前连接可访问的项目。使用返回的 projectRef 打开项目；limit 可省略使用默认分页，填写时必须为 1 至 50。nextCursor 用作下一页 after。',
      inputSchema: ProjectListInputSchema, outputSchema: ProjectListOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: application.projectList }),
    define({ name: 'project_open', path: '/api/projects/open', description: '用 project_list 或创建结果中的 projectRef 打开项目，得到后续操作的 scopeRef 和 revision。不改变其他客户端的当前项目。',
      inputSchema: ProjectOpenInputSchema, outputSchema: ProjectOpenSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: application.projectOpen }),
    define({ name: 'research_claim_check', path: '/api/research/claim-check', description: '仅当一个会影响本轮创作判断的现实结论与已打开原文之间仍有短句支持关系的疑问时，核对一条 claim 与对应 sourceExcerpt。claim 应是准备告诉用户的完整结论原句，包含普遍性、因果和结果限定；不能只核对窄的资料事实，再在答复中扩大结论。先用本体、图谱、已存事实和资料明确的地点、日期、对象、条件直接判断；不需为每条普通答复调用。此工具不搜索、打开或认证网页，不确认虚构故事的未定地点/日期匹配外部案例；仅测试提供的摘录能否直接支持整句结论。supported 才表示本次 Jev 文本核对通过；needs_review 时缩小结论或保留条件，unavailable 时不要当作通过。只读讨论可用：不写作品、来源或判断记录，也不推进创作阶段；会把所填短句发给已配置的 Jev。',
      inputSchema: ResearchClaimCheckInputSchema, outputSchema: ResearchClaimCheckOutputSchema, permission: 'read', readOnly: true, idempotent: false, external: true, run: application.researchClaimCheck }),
    define({ name: 'decision_evaluate', path: '/api/decisions/evaluate', description: '仅在本体、图谱和确定性规则无法裁定，且当前动作确实需要 Jev 能处理的有限文本判断时调用；已明确的选择、精确读取和普通讨论无需预先调用。支持的场景包括意图、当前步骤的信息充分性/调研需求、证据支持、反馈分类、用户确认、显式断言对的连续性。连续性比较使用有类型的断言、引用名称和本体谓词含义，结果只覆盖这一对；正式采用由共享写入服务重新选取相关对检查。scopeRef/revision 来自 project_open。判断不构成授权，不写正文；uncertain 要核对已有上下文或补充信息，unavailable 要修复配置。会发送所填文本和项目基本信息到已配置 Jev，并保存判断记录。',
      inputSchema: DecisionEvaluateInputSchema, outputSchema: DecisionOutputSchema, permission: 'write', readOnly: false, idempotent: false, external: true, run: application.decisionEvaluate }),
    define({ name: 'decision_read', path: '/api/decisions/read', description: '读取同一 scopeRef 内的判断记录。decisionRef 可来自单独判断或已保存记录的检查引用。isCurrent 表示判断仍针对当前版本或仍绑定未变化的当前依据；即使为 true，uncertain/unavailable 也没有通过。false 表示不能沿用旧判断。sourceRevision 是发起判断时的并发基线，正式保存产生新修订后不可只凭版本号断定检查已过期。若原话和选择已经保存且清楚，低置信度只说明供应商尚未确认，重复要求用户说同一句话不能修复；仅真实缺少会改变结论的内容时追问。需要正式采用时可用已存原话重新核对。面向普通用户不展示置信度、版本号或内部字段。',
      inputSchema: DecisionReadInputSchema, outputSchema: DecisionOutputSchema, permission: 'read', readOnly: true, idempotent: true, external: false, run: application.decisionRead }),
  ].sort((a, b) => a.name.localeCompare(b.name));
}
export function visibleCapabilities(capabilities: readonly Capability[], context: ExecutionContext) {
  return capabilities.filter(item => context.permissions.includes(item.permission) && (item.name !== 'project_create' || context.allowedProjectRefs === null));
}
