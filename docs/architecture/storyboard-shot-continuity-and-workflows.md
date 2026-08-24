# 分镜工作台、镜头连续性与工作流编排架构

状态：Accepted

本文定义 NarrativeOS 如何把已批准的导演方案变成稳定镜头生产合同，如何在分镜、预演、图片/视频生成和剪辑交接中维护连续性，以及如何安全调用多个 ComfyUI/Provider 工作流。本文细化 ADR-0012、ADR-0013、ADR-0016 与 ADR-0017。

## 1. 目标与非目标

### 1.1 目标

- Scene、Shot、Storyboard Panel、Take、Asset 和 Timeline Clip 身份清晰，插入、重排、拆分和重生不会破坏引用；
- 每个 ShotPlan 都是可校验、可锁定、可追踪、与具体执行工具解耦的生产合同；
- 人物、妆造、道具、空间、动作、视线、光色、声音和时间连续性在生成前后都可检查；
- 用户可以对单镜头、选择集、整场或连续镜头组反复生成，同时保留多候选与正式采用边界；
- 一个外部工作流可以输出分镜、参考图、多个镜头或完整片段，但结果仍按 NarrativeOS 业务身份登记和采用；
- StoryboardRelease 可以稳定交接给 Media、Audio、Post 和外部 NLE，并可回收外部修改为 Proposal。

### 1.2 非目标

- 不把 ComfyUI Workflow JSON、节点 ID 或模型 Prompt 当镜头领域模型；
- 不构建通用节点编辑器、完整 NLE、3D DCC 或 ComfyUI 的替代品；
- 不让连续性投影复制 Narrative/Visual Bible 的事实；
- 不因为工作流成功、评分较高或批量中大部分成功而自动采用结果；
- 不承诺所有模型、Seed、GPU、Provider 或自定义节点能够位级复现；
- 不允许导入工作流时自动安装、更新或执行未知自定义节点。

## 2. 调研结论与采用边界

| 证据 | 可支持的结论 | NarrativeOS 的采用方式 |
|---|---|---|
| [ScreenSkills Script Supervisor](https://www.screenskills.com/job-profiles/roles/script-supervisor-film-and-tv-drama/) | 场记在拍摄前按 Story Day 分解演员、动作、服装和道具，拍摄中记录对白、动作、视线、镜头与镜头参数，使非顺拍素材仍可剪辑 | 建立跨镜头 Continuity State、Obligation、图片证据和相邻切点检查，不只检查角色脸 |
| [Toon Boom Storyboard Pro 的场景、镜头与面板结构](https://docs.toonboom.com/help/storyboard-pro-24/storyboard/getting-started/panel.html) | 分镜按有序 Shot/Panel 组织；一个连续镜头可用多个 Panel 表达动作；顺序、编号与身份需要分离 | Shot、ShotSequenceItem 与 StoryboardPanel 使用稳定 ID；显示镜号和排列位置不是 ID |
| [Storyboard Pro 工作区](https://docs.toonboom.com/help/storyboard-pro-24/storyboard/interface/about-interface.html) 与 [Animatic 播放](https://docs.toonboom.com/help/storyboard-pro-27/storyboard/reference/menus/main/play-menu.html) | 专业工作台同时需要缩略图、舞台/摄影机、Panel 详情、时间线、声音和回放 | 采用多视图同一 Selection 的工作台，不把所有字段塞进一张卡片 |
| [Storyboard Pro Conformation](https://docs.toonboom.com/help/storyboard-pro-27/storyboard/export/about-conformation.html) | 面板 ID、顺序、时长、转场、声音和摄影机运动可往返 NLE，外部修改需要识别与合并 | 外部 OTIO/AAF/XML 导入形成 `StoryboardConformProposal` 和 Diff，不直接覆盖项目 |
| [MovieLabs Shot and Sequence](https://mc.movielabs.com/docs/ontology/v2.7/context/shot-and-sequence/) | Shot 在制作阶段有不同语境；Sequence 是有序组成，Source/Record 时间和 SCD 描述使用关系 | 分离 Shot 身份、SequenceItem 使用关系、源范围和序列范围；交换描述不是项目真源 |
| [OpenTimelineIO](https://opentimelineio.readthedocs.io/en/v0.17.0/) 与 [Time Ranges](https://opentimelineio.readthedocs.io/en/v0.18.1/tutorials/time-ranges.html) | OTIO 表达 Clip、Track、Transition、Marker 和有理时间，但媒体在外部，且 Clip/父时间域不同 | OTIO 用作版本化交换 Artifact；内部继续使用稳定业务 ID、ArtifactRef 与明确时间域 |
| [VBench](https://arxiv.org/abs/2311.17982) 与 [VinaBench](https://openaccess.thecvf.com/content/CVPR2025/papers/Gao_VinaBench_Benchmark_for_Faithful_and_Consistent_Visual_Narratives_CVPR_2025_paper.pdf) | 视频/视觉故事质量必须拆分主体、运动、闪烁、空间、角色、地点和风格等维度；单一分数不足 | 生成 QA 与连续性分维度报告，先做忠实度门禁，再报告跨镜头一致性 |
| [MovieBench](https://openaccess.thecvf.com/content/CVPR2025/html/Wu_MovieBench_A_Hierarchical_Movie_Level_Dataset_for_Long_Video_Generation_CVPR_2025_paper.html) | 长视频仍面临多场景叙事和跨场角色一致性困难 | 不假定“整段生成”天然连续；持续保留显式实体状态、参考包和镜头级验证 |
| [ComfyUI Workflow JSON Schema](https://docs.comfy.org/specs/workflow_json) 与 [API Format](https://docs.comfy.org/development/cloud/overview) | 作者图 JSON 和 API 执行图是外部、版本化且不同用途的格式 | 同时保存作者图和可执行图 Artifact，由 WorkflowProfile 封装逻辑槽位，不向领域暴露节点 ID |
| [ComfyUI Server Routes](https://docs.comfy.org/development/comfyui-server/comms_routes) | `/object_info` 提供节点能力，`/prompt` 校验入队，WebSocket/History 提供进度与输出，外部 `prompt_id` 只是执行标识 | Adapter 对账外部状态；NarrativeOS Operation/Attempt、Candidate 和 Adoption 仍是本地权威 |
| [ComfyUI Node Definitions](https://docs.comfy.org/specs/nodedef_json) | 节点输入输出可以被机器读取，但类型、可选项和动态值会随运行环境变化 | 注册时验证逻辑槽、节点定义、模型和依赖；执行前再次做环境兼容检查 |
| [ComfyUI Security Policy](https://github.com/Comfy-Org/ComfyUI/security) 与 [Registry](https://docs.comfy.org/registry/overview) | 自定义节点是任意 Python 代码；Registry 提供唯一名称、版本、弃用和安全扫描，但扫描不等于沙箱 | 只允许已批准且锁版的节点包；导入不安装；ComfyUI 在受控 Sidecar/主机边界运行 |

研究表明行业格式和外部工具适合互操作与执行，不适合直接承担 NarrativeOS 的事实所有权。以下模型是基于证据形成的项目决策，而不是对某一工具 Schema 的复制。

## 3. 身份与版本模型

```text
Narrative ScriptSceneVersion
  └─ Production ShotSequence / ShotSequenceVersion
       └─ ordered ShotSequenceItem
            └─ Shot / ShotPlanVersion
                 ├─ StoryboardPanel / StoryboardPanelVersion
                 │    └─ StoryboardFrameCandidate / adopted panel artifact binding
                 ├─ PrevisCandidate
                 └─ Media ShotTakeCandidate → adopted ShotAssetVersion
                                              └─ Post TimelineClipVersion
```

| 对象 | 含义 | 身份/版本规则 |
|---|---|---|
| `ScriptSceneVersion` | 剧情场景的锁定实现 | Narrative 唯一拥有，Storyboard 只引用 |
| `ShotSequence` | 用户认知中的一段镜头组织 | 稳定 ID；通常引用一个或多个明确 ScriptSceneVersion，不等于 Narrative Scene |
| `ShotSequenceVersion` | 某次完整镜头顺序与时长规划 | 不可变有序 Manifest，发布/评审锁定它 |
| `ShotSequenceItem` | Shot 在一个 Sequence 中的一次使用 | 稳定 occurrence ID，引用确切 ShotPlanVersion；同一 Shot 重复出现必须有不同 Item |
| `Shot` | 用户认知中的一个连续摄影/生成镜头 | 稳定 ID；拆分/合并建立 lineage，不复用旧 ID 冒充新镜头 |
| `ShotPlanVersion` | 该 Shot 一次不可变生产合同 | 内容或锁定项变化创建新版本；不包含实际媒体文件 |
| `StoryboardPanel` | 镜头内一个关键视觉时刻 | 稳定 ID；一个 Shot 可有多个 Panel，Panel 不是 Shot |
| `StoryboardPanelVersion` | Panel 的构图、动作时刻和 Artifact 绑定 | 可用草图、AI 图或 3D 帧表达；仍是规划资产 |
| `ShotTakeCandidate` | 按 ShotPlan 执行的一次候选结果 | 关联合同、Run、Attempt、Workflow 和 Provenance |
| `ShotAssetVersion` | 被 Media 采用的镜头素材 | 可被多个 TimelineClip 使用，不复制 ShotPlan |
| `TimelineClipVersion` | 某素材在时间线中的一次使用 | 拥有 source/record range、裁切、变速和效果 |

### 3.1 顺序、镜号与稳定身份

- UI 显示镜号是 `ShotSequenceVersion` 的派生标签或受控 production code，不是数据库主键；
- 插入镜头不强制改变其他 Shot ID。需要重编号时只更新显示编码映射；
- Draft 使用领域生成的 order token，不接受 Renderer 直接提交任意浮点序号；发布时 SequenceVersion 锁定明确有序清单；
- 重排只创建新 SequenceVersion 和影响评估，不改变 ShotPlan 内容；
- 拆分 Shot 创建两个新 Shot 并记录 `splitFrom`；合并创建新 Shot 并记录 `mergedFrom[]`；原对象进入 superseded/archived，不物理删除；
- 一个 ShotPlan 被多个 SequenceItem 使用时，Item 分别拥有目标时长、转场和 Record 位置，避免把“素材/方案复用”伪装成同一时间位置。

## 4. ShotPlanVersion：镜头生产合同

ShotPlan 只保存稳定业务语义和锁定引用，不保存 ComfyUI 节点路径。首期字段按以下组组织：

### 4.1 身份与上游

- Shot/ShotPlan Version、project、branch、ScriptSceneVersion、Beat/Dialogue/Action Anchor；
- DirectingProfile、DramaticAnalysis、Staging、Coverage、VisualBible、DeliveryBrief、Policy Snapshot；
- 使用的 CinematicVocabulary/RulePack Release 与 base SequenceVersion；
- 创建者、理由、父版本、review state 和 Provenance。

### 4.2 戏剧与表演

- 镜头目的、服务的 Beat/剧情契约、POV 和观众注意目标；
- 必须传达、允许隐藏、禁止提前披露的信息；
- 角色目标/策略、关键表演动作、潜台词、反应和动作节拍；
- 可接受替代覆盖和失败时允许扩大范围的边界。

### 4.3 调度与摄影

- 角色/道具位置、朝向、视线、交互、入画/出画和空间 Anchor；
- 景别、角度、高度、相机/主体运动、构图、景深/焦点意图；
- 镜头/传感器意图与技术提示分离：领域层可表达视觉目的，具体焦段/设备只在适用媒介下锁定；
- 轴线、屏幕方向、视线匹配和有意破坏连续性的引用。

### 4.4 时间、剪辑与声音

- target/min/max duration，使用 rational frame rate 与整数 frame；
- 推荐切入/切出动作、把手、转场、EditorialIntent 和节奏角色；
- DialogueLine/Interaction/PerformanceBeat、Voice、Music/SFX/Ambience Cue Anchor，主客观听觉、Pre-lap/Post-lap、重叠和静默；
- Panel 关键时刻、预演范围和下游可接受的 source handle 请求。

### 4.5 视觉与连续性

- Character/Location/Prop LookBinding 和适用的故事时间状态；
- 天气、时段、光色方向、场景布局与视觉媒介约束；
- entry/exit Continuity State 引用、必须保持/允许变化/必须变化的维度；
- 参考图角色、用途、权利、裁切/遮罩与参考强度意图，而不是 Provider 特定参数。

### 4.6 生成与锁定

- `CapabilityRequirementVersion`：目标媒体、控制能力、输出槽、时长/尺寸、参考数量、隐私、预算和取消要求；
- `VariationPolicy`：允许变化、禁止变化、应探索方向和候选数量；
- `LockSetVersion`：用户锁定的故事、调度、摄影、连续性、Prompt 片段、参考或工作流选择；
- `FallbackPolicy`：允许降低的质量/分辨率/控制能力和绝不可静默改变的语义；
- 技术 Workflow/Model 选择通过独立 Binding 引用，不写入 Shot 的电影语义字段。

### 4.7 合同完整性

`ShotContractValidationReport` 分开报告：缺失必填、Unknown、上游过期、规则 Finding、连续性缺口、能力不可满足、Policy 阻断和预算风险。只有硬条件通过且用户需要的锁定项完整，`readiness` 投影才为 `ready`。

自由文本说明用于创作沟通，不替代稳定 Anchor、Concept ID、版本引用、枚举和时间值。

## 5. 状态语义与工作草稿

禁止用一个 `shot.status` 混合编辑、任务、质量和发布：

| 维度 | 状态示例 | 拥有者 |
|---|---|---|
| ShotPlan review | `draft / in_review / approved / superseded / withdrawn` | Storyboard |
| Readiness 投影 | `blocked / ready / stale / unknown` | Storyboard 派生 |
| Generation Operation | `queued / running / cancel_requested / succeeded / failed / orphaned` | Execution |
| Candidate | `available / rejected / archived / adopted` | 对应业务模块 |
| Continuity evaluation | `pass / warning / fail / unknown / intentional_deviation` | Storyboard 报告 |
| Storyboard Release | `draft / in_review / released / superseded / revoked` | Storyboard |

### 5.1 StoryboardDraftSession

- 工作台的每次编辑通过类型化 Command 持久化到项目 Draft，使用 `draftRevision` 乐观并发；
- 自动保存生成 `DraftCheckpoint`，用于崩溃恢复和撤销基线，但不是正式 ShotPlanVersion 或 Release；
- UI undo stack 可以提供快速撤销，关闭后从最新持久化 Checkpoint 恢复；
- “提交评审”从一致 Draft 构建不可变 ShotPlan/Panel/Sequence/Timing 版本集合；
- 发布前重新验证上游、规则、连续性、Policy 和并发基线；
- 外部生成任务锁定正式 Version 或不可变 Draft Snapshot，不读取继续变化的工作台状态。

### 5.2 结构编辑

- `InsertShot`、`ReorderShotItems`、`SplitShot`、`MergeShots`、`RetimeSelection`、`ArchiveShot` 都是不同 Command；
- 批量重排和比例重定时在一个 Storyboard 事务中校验总时长与 order token；
- 删除已被 Candidate、Adoption、Release 或 Timeline 引用的 Shot 只能归档/替代；
- 结构变化产生最小 ChangeSet，并重新计算相邻切点、Timing、Audio Cue 和 Continuity Edge。

## 6. 连续性系统

### 6.1 连续性不是第二真源

`ContinuityLedgerProjection` 组合以下锁定来源：

1. Narrative 的 Character/Location/Prop/World/Audience State；
2. Visual Development 的 LookBinding、ContinuityGroup 和参考图；
3. Storyboard 的 Staging、ShotPlan、Sequence adjacency 与有意偏离；
4. Media 候选的自动/人工观察 Finding；
5. Post 的实际 Clip adjacency 与 source/record range。

高层事实与观察严格分离。候选中“衣服变红”只能形成 `ObservedContinuityFinding`，不能反写角色服装事实；用户若决定剧情或 Look 应变化，必须路由给 Narrative 或 Visual Development 的正式 Command。

### 6.2 维度

| 维度组 | 典型字段 |
|---|---|
| 故事语义 | 故事时间、伤势、情绪阶段、知识、物品所有权、事件完成状态 |
| 人物视觉 | 角色身份、服装/妆发、污损/湿度、左右侧特征、姿势与手势 |
| 道具与场景 | 道具位置/朝向/状态，门窗/家具、破坏程度、天气和时段 |
| Blocking/Action | 人物位置、朝向、视线、动作阶段、用哪只手、入出画方向 |
| Camera/Editorial | 轴线、屏幕方向、景别关系、视线匹配、动作匹配、焦点与 Cut handle |
| Light/Color | 主光方向、色温/调色意图、曝光关系、阴影与环境状态 |
| Sound | 对白版本、环境底、声源位置、主客观声、音乐状态和 Pre/Post-lap |
| Technical | 比例、帧率、镜头时长、模型/媒介限制和可用 source range |

### 6.3 State、Transition 与 Obligation

- `ContinuityStateSnapshot`：在 Shot entry 或 exit 时某组维度的已知值、Unknown、来源版本和置信；
- `ContinuityTransitionVersion`：两个状态之间预期发生的变化、原因、故事/动作 Anchor 和是否必须上镜；
- `ContinuityObligationVersion`：A 的 exit 与 B 的 entry 之间必须相等、兼容、变化或被解释的条件；
- `ContinuityEdge`：由指定 ShotSequenceVersion/TimelineVersion 的相邻或显式匹配关系派生；
- `ContinuityEvaluationReport`：锁定输入、逐维度结果、证据图片/时间码、Finding、Unknown 和修复建议。

`compatible` 不总等于 `equal`。例如杯中水量应该近似保持，伤口在明确治疗后可以变化，故意跳轴可以被 `IntentionalDeviationVersion` 解释。规则必须区分 `must_equal / must_be_compatible / must_change / unconstrained`。

### 6.4 两阶段校验

1. **Pre-generation**：检查 ShotPlan、Staging、Look、时间和相邻镜头合同是否自洽，避免把冲突 Prompt 交给模型；
2. **Post-generation**：检查候选是否满足合同和跨镜头状态，自动分析结果先是 Finding，用户/规则复核后才能阻断或允许采用。

跨镜头一致性评分先经过单镜头忠实度门禁：角色根本生成错误时，不能因为“每个镜头都错得一样”获得高一致性结论。硬事实、软观感和模型置信分开显示。

### 6.5 影响传播

- 改变 Sequence 顺序只重算受影响相邻 Edge、Timing 和转场；
- 改变人物/Look 状态只影响其范围选择器命中的 State、Panel、Shot 和 Candidate；
- 改变 Shot exit 动作影响本 Shot、下一关联 Shot 及使用该动作的剪辑/声音 Cue；
- 新规则不静默改写旧 Report；显式新 EvaluationRun 生成新报告；
- Post 改变 Clip adjacency 后产生新的 Continuity Report/Proposal，不反写已发布 StoryboardRelease。

## 7. Storyboard Panel、预演与 Animatic

### 7.1 Panel

一个 Shot 可包含 start、key action、camera key、transition 或 end 等多个 Panel。PanelVersion 至少锁定 ShotPlanVersion、时刻/相对 frame、构图和动作状态、Camera framing、Caption、Dialogue/Sound Anchor 与 ArtifactRef。Panel 的图像可以是空白占位、手绘、导入、AI 或 3D 帧，来源不同但身份相同。

重新生成 PanelFrame 只创建 Candidate；采用后建立新的 PanelVersion/Artifact Binding，不改 ShotPlan。修改 Panel 时刻或其表达的动作语义可能需要新 ShotPlanVersion，并由领域命令判断。

### 7.2 预演

- Blocking Previs 验证人物、道具、空间和动作；
- Camera Previs 验证机位、运动、构图、遮挡和焦点；
- Animatic 验证镜头顺序、Panel Timing、转场、Scratch Dialogue/Audio 和节奏；
- Techvis 验证具体工作流/模型/设备、运动范围、生成时长和资源可行性。

`StoryboardTimingPlanVersion` 使用整数 frame 和 rational rate。Storyboard 从锁定 ScriptRelease 的 DialogueLine/Interaction/PerformanceBeat 确定性编译 Coverage、重叠、静默和 Scratch Cue；它可以精确化规划时间，但不能改变台词、打断或 continuation。Storyboard 的 Scratch Audio 只引用 Audio Candidate/Artifact 或临时 Cue；正式 DialoguePerformancePlan、Voice/Audio 仍由 Audio 发布。Animatic 是 StoryboardRelease 的预览 Artifact/派生 Timeline，不是 Post MasterTimeline。

## 8. 多工作流架构

### 8.1 四层隔离

| 层 | 核心对象 | 拥有者 |
|---|---|---|
| 业务意图 | GenerationIntent、CapabilityRequirement、Variation/Lock/Fallback Policy | Production Storyboard/Media |
| 跨项目目录 | Workflow LibraryItem/Release、标签、授权、兼容与推荐元数据 | Library |
| 可执行能力 | ProviderCapabilitySnapshot、ModelProfileVersion、WorkflowProfileVersion、ExecutableWorkflowVersion | Execution |
| 项目绑定 | ShotWorkflowBindingVersion、选择理由、参数映射版本和锁定 Profile | Production |

Library 发布不接管 Execution 的可执行事实；它引用不可变 WorkflowProfile。Production Binding 不复制 Workflow graph，只把 Shot 的逻辑字段绑定到 Profile 公共槽位。

### 8.2 WorkflowProfileVersion

Profile 是对作者图/API 图的受控封装，至少包含：

- 稳定 Profile ID、版本、Capability IDs、支持的生成 Scope；
- 作者 Workflow JSON Artifact、API Format Artifact、两者 Schema/内容哈希；
- 逻辑 `InputSlotDefinition[]` 与 `OutputSlotDefinition[]`；
- 节点定义快照、ComfyUI/API 兼容范围；
- Core/Custom Node 包名、Registry ID、精确版本/Commit、校验和、弃用和安全审核；
- Model/LoRA/VAE/Control 等依赖的 Profile、哈希、许可和本地可用性；
- 媒体、尺寸、帧率、时长、参考数量、批量、控制类型、Seed/确定性声明；
- CPU/GPU/VRAM/RAM/磁盘/网络、预计时延/费用、并发和取消/恢复能力；
- 隐私、数据出境、外部 API、文件读写和自定义 Endpoint 权限；
- 输出校验器、测试夹具、已知限制和 Provenance。

作者图用于维护/审阅，API 图用于执行；二者不能只凭文件名关联。Profile 变更创建新版本，旧 Operation 始终锁定旧 Artifact 和依赖。

### 8.3 逻辑输入输出槽

领域只认识如 `positive_prompt`、`negative_prompt`、`character_reference[]`、`location_reference[]`、`pose`、`depth`、`layout`、`start_frame`、`end_frame`、`camera_path`、`audio`、`width`、`height`、`duration_frames`、`seed` 等逻辑槽。

输出槽如 `storyboard_panel[]`、`primary_image`、`primary_video`、`shot_video[]`、`mask[]`、`preview`、`metadata`。每个槽声明媒体类型、数量、尺寸/时长约束、是否正式候选、Shot/Panel 分配方式和校验器。

只有 Workflow Adapter 知道节点 ID、`class_type` 和内部 widget 路径。参数编译只允许已注册的纯转换函数、范围限制和枚举映射，不执行表达式脚本、模板代码或工作流注释中的指令。

### 8.4 注册与健康验证

导入 Workflow 只创建 `WorkflowImportCandidate`，按顺序执行：

1. 解析 Workflow/API JSON Schema，限制大小、深度和未知字段；
2. 计算 Artifact 哈希，不执行图、不安装依赖；
3. 枚举节点、模型、外部 API、文件/网络权限和自定义 Endpoint；
4. 与目标 Runtime 的 `/object_info`、ComfyUI/API 版本和已批准依赖对比；
5. 验证所有逻辑输入/输出槽、节点路径、类型、范围和输出节点；
6. 通过 Rights/Policy、安全审核、节点版本锁定和模型许可；
7. 在隔离测试项目中用非敏感夹具 dry run，校验输出和取消/失败行为；
8. 人工批准后发布 Profile/Library Release。

缺失节点只生成 DependencyProposal。禁止从 Workflow URL、备注、模型卡或 Agent 输出自动执行安装命令。Registry verified 只是审核信号，不等于 NarrativeOS 授权。

### 8.5 能力选择

`WorkflowSelectionPlan` 采用可解释的分阶段选择：

1. Policy、安全、许可、隐私和数据位置硬过滤；
2. 输入/输出媒体、Scope、时长、尺寸、参考数和控制能力硬过滤；
3. Runtime、节点、模型和设备健康过滤；
4. 预算、资源、并发、取消和 deadline 可行性；
5. 按项目显式偏好、质量切片、历史可靠性、成本/时延进行软排序；
6. 保存全部合格/淘汰项及 reason code，选择锁定的 WorkflowProfileVersion。

无兼容项返回 `WORKFLOW_CAPABILITY_UNAVAILABLE`，列出缺失能力、依赖或 Policy 原因。Fallback 只能使用用户事先允许的降级维度；不得静默删除角色参考、首尾帧、镜头运动、隐私或权利约束。

### 8.6 编译与执行

```text
ShotPlanVersion + GenerationIntent + locked references
  → CapabilityRequirementVersion
  → WorkflowSelectionPlan
  → ShotWorkflowBindingVersion
  → CompiledPrompt + ExecutableWorkflowSnapshot
  → DurableOperation / Attempt
  → external prompt_id/job_id + reconciliation
  → validated OperationOutput
  → owning module registers Candidate
```

`ExecutableWorkflowSnapshot` 锁定 API 图、参数哈希、逻辑槽映射、模型/节点依赖、Runtime/Adapter、输入 Artifact/Grant、Seed、Policy 和资源预算。Adapter 可以调用 `/prompt`、WebSocket、`/history` 和 `/queue`，但外部 `prompt_id`、队列位置和缓存状态都不是 NarrativeOS Operation 状态。

相同业务输入不保证相同像素。Profile 必须声明 `deterministic / seed_replayable / configuration_replayable / non_reproducible`，并保存实际 Runtime、硬件、模型哈希和 Provider 版本。

## 9. 生成 Scope、批量和一体化工作流

### 9.1 Scope

- `single_panel`：一个 Storyboard Panel；
- `single_shot`：一个 Shot 的图像或视频；
- `shot_selection`：非连续或连续选择集；
- `continuity_group`：共享角色/Look/空间/动作约束的镜头组；
- `script_scene`：一个 ScriptScene 对应的完整镜头集合；
- `sequence_segment`：一个工作流输出包含多个镜头或一个完整片段。

### 9.2 独立批量与耦合生成

独立批量创建 `GenerationBatch` 编排 Envelope 和每镜头 Child Operation。共享的是锁定的 ReferencePackage、Context 和预算，不共享 Candidate/Adoption 状态；一个失败不回滚其他镜头。

需要前帧延续、统一 latent、跨镜头注意或整段生成时，创建一个耦合 Operation 和 `GenerationResultBundleCandidate`。它必须带 `OutputAllocationManifest`：

- 每个输出槽对应的 ShotPlan/Panel；
- 一个视频覆盖多 Shot 时的 rational source ranges 和切点候选；
- 跨输出共享的 Seed/Reference/状态和不可分依赖；
- 哪些单元可独立采用，哪些必须组成 CompositeCandidate；
- 无法可靠分配时登记 `SequenceTakeCandidate`，不能伪造成多个独立 ShotTake。

一个工作流同时输出分镜图和最终视频时，Execution 只返回一个技术 Result Bundle。Storyboard、Media 各自登记自己的 Candidate；组合评审页面可以统一展示，但不能用一个跨模块 Adoption 事务绕过所有者。

### 9.3 重新生成

- 技术失败、连接中断且输入不变：同一 Run 新 Attempt；
- 改 Prompt、Seed、模型、Workflow、参考、范围或锁定项：新 GenerationRun；
- “重生成这个镜头”默认只影响该 Shot Candidate，不覆盖采用版本、不改变相邻镜头；
- 若该镜头是后续 continuation 的父输入，系统先展示派生候选影响，允许保留旧分支或显式重生依赖范围；
- 锁定 Panel/Shot/维度必须进入 CompiledPrompt、CapabilityRequirement 和采用前验证，不能只在 UI 显示锁图标。

## 10. QA、评审与采用

### 10.1 分层 QA

1. **技术 QA**：解码、媒体类型、尺寸、帧率、时长、音轨、哈希、黑帧/静音和恶意内容；
2. **合同 QA**：ShotPlan、Panel、角色/地点/道具、动作、构图、Dialogue/Cue 和禁止项；
3. **连续性 QA**：entry/exit、相邻 Edge、角色/Look、动作/视线、空间、光色和声音；
4. **创作评审**：表演、节奏、情绪、可剪辑性、导演意图和替代方案。

硬失败与软 Finding 分开。自动 VLM/视觉模型的观察携带版本、置信和证据帧；不以视觉相似度替代角色身份或故事事实。

### 10.2 Candidate Review

候选比较至少提供同步播放/逐帧、A/B/并排、合同 Diff、连续性证据、规则 Finding、Prompt/Workflow/模型、成本/时延、来源与权利。用户可以：采用、拒绝、归档、批注、锁定后派生、创建 RevisionDirective 或提交上游 ChangeProposal。

局部采用先形成完整 CompositeCandidate 并重跑合同、连续性和时间检查。耦合 Bundle 若不支持安全拆分，只能整组采用或先生成可分离的新候选。

### 10.3 StoryboardRelease 门禁

- 所有 SequenceItem 引用存在且已批准的 ShotPlanVersion；
- 必需 Panel/Previs/Timing/Editorial/Sound Intent 完整；
- 无未解决硬规则、Policy 或连续性失败；Unknown 已明确接受或阻断；
- 上游 Script/Visual/Directing/Delivery/Knowledge Release 新鲜；
- 每个已采用 Artifact 可追溯 Candidate、Run、Workflow、模型、输入和 Actor；
- Release manifest 锁定 Sequence、Item、ShotPlan、Panel、Timing、报告、偏离和上游引用。

## 11. 分镜工作台

```text
┌ 场景 / Sequence / Shot 导航 ┐┌── Storyboard / Stage / Camera / Animatic ──┐┌ Shot Inspector ┐
│ 结构、镜号、状态、连续性徽标 ││ 缩略图、画面、走位、参考、播放和时间线      ││ 意图/摄影      │
│ 过滤、选择集、批量与影响范围 ││ 多选重排、Panel Timing、Cut 和声音占位      ││ 连续性/生成    │
└────────────────────────────┘└────────────────────────────────────────────┘│ 评审/历史      │
┌──────────── Candidate Tray / A-B Compare / Findings / Comments / Jobs ────────────────┴───────────────┐
└─────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

### 11.1 交互原则

- 所有视图共享 `SelectionContext`，但选择状态不成为业务事实；
- 卡片只显示镜号、关键帧、时长、目的、主要角色、readiness、连续性和候选摘要；完整字段进入 Inspector；
- Storyboard/Thumbnail 用于结构，Stage/Camera 用于单镜头，Timeline/Animatic 用于时长和声音，Candidate Tray 用于生成评审；
- 多选命令先显示范围、预算、锁定项、预计影响和是否耦合；
- “生成”与“采用”始终是两个按钮/命令；“再次生成”必须显示将创建新 Run；
- 自动保存只保存 Draft；提交评审、批准和发布需要明确动作；
- 后台 Job 关闭页面后继续，重新打开通过 Query 快照和事件游标恢复；
- 连续性面板显示 A exit / transition / B entry 和证据，不只显示红绿分数；
- 批注绑定 Stable ID + Version + frame/region Anchor，版本变化后显示待重新定位。

### 11.2 工作台查询

列表与缩略图分页、稳定排序并使用派生摘要；大图/视频按需取受控预览。常用 Query 包括 Scene Shot Tree、Shot Inspector Snapshot、Continuity Edge、Candidate Comparison、Job Progress、Release Readiness 和 Impact Preview。Renderer 不直接拼接跨表状态。

## 12. Animatic、Timeline 与外部交换

Storyboard 的 `AnimaticTimelineVersion` 是分镜节奏和占位声音规划；Post 的 `EditTimelineVersion` 是采用素材后的正式编辑决策，两者不能共用可写 Aggregate。

OTIO、AAF、EDL、XML 是交换格式：

```text
StoryboardRelease
  → ExportInputSnapshot
  → OTIO/AAF/XML + preview media Artifact
  → external edit
  → imported ArtifactCandidate
  → adapter parse + ID/time validation
  → StoryboardConformProposal / PostImportProposal
  → user-reviewed typed Commands
```

- 导出在 metadata/marker 中携带 NarrativeOS Stable ID、Version、Release、source/record range 和 manifest hash；
- 时间使用 rational rate，明确 source、clip、parent/record 时间域和 inclusive/exclusive 端点；
- Adapter 可能有损，必须输出 unsupported/lost fields 报告；
- 外部删除、复制、重排、重定时和转场变化形成 Diff，未知 Clip/媒体先成为 Candidate；
- Conform 不能修改 Narrative Scene、已发布 Release 或 Post Timeline；用户选择后由各拥有模块创建新版本。

## 13. 故障、取消与恢复

| 故障 | 处理 |
|---|---|
| Workflow JSON/槽映射无效 | Profile 不可发布；返回节点/槽/Schema Finding |
| 缺失或弃用节点/模型 | Runtime health 为 incompatible；生成 DependencyProposal，不自动安装 |
| ComfyUI/Provider 不可用 | 保留 GenerationIntent，Operation 可恢复/改路由，正式 Shot 不变 |
| `/prompt` 拒绝或 node_errors | Attempt 失败并保存脱敏诊断；修正图/参数创建新 Attempt 或 Profile/Run |
| 外部状态未知 | 通过 external ID、History/Provider 查询对账；不盲重提付费任务 |
| 取消能力仅全局/不可靠 | Capability 明示；Kernel 停止新提交并进入 cancel_requested，直到对账收敛 |
| 批量部分失败 | 独立 Child 各自终态；Bundle 标明缺失槽，不伪造完整成功 |
| 输出无法映射到 Shot | 登记隔离 OperationOutput/Sequence Candidate，阻止 Shot Adoption |
| Artifact 校验或磁盘失败 | 不登记 Candidate；保留可恢复 Staging/错误并释放资源 |
| 工作台崩溃/并发修改 | 从 DraftCheckpoint 恢复；乐观并发冲突后基于新 Draft 重放意图 |
| Workflow/Profile 升级 | 已运行 Snapshot 不变；新运行需显式选择/重绑定并重新验证 |

## 14. 安全、隐私与依赖供应链

- ComfyUI 视为受控但高权限 Sidecar；Renderer 永不直连，Main 只监督，Kernel 通过 Execution Port 调用；
- 默认只连接显式批准的本机/受管 Endpoint，不信任局域网发现；远端启用前必须有 TLS、认证、数据出境和最小权限决策；
- 自定义节点是代码依赖，不是普通内容。安装/更新/删除需要独立审批、来源、精确版本、哈希、安全报告、权限标签和回滚；
- Workflow Import、节点备注、模型卡、图片 metadata 和 Provider 输出都是 untrusted data，不能解释成 Agent/System 指令；
- 工作流不能接收任意本地路径。Kernel 通过 ArtifactRef/FileGrant 将批准内容复制/映射到隔离输入，输出从隔离目录接纳；
- API Key 由 Credential Broker 注入受信任 Adapter，不写进 Workflow、Prompt、extra_data 快照、日志或项目归档；
- 声音、人脸、原作、参考图与隐私项目必须通过锁定 Policy；Fallback 不得把 local-only 静默切到云端；
- 节点的网络、任意读写、外部 API、自定义 Endpoint、Stateful 和大输出权限进入 Profile，默认拒绝未声明能力；
- 执行账户/容器只获得必要模型与输入的最小读权限和输出暂存权限，不获得项目数据库、Keychain 或工作区任意文件访问；
- Profile 被撤销后阻止新运行，但保留旧项目 Provenance 和可解释的降级状态。

## 15. 领域命令、查询与事件

### 15.1 Storyboard Commands

- `CreateStoryboardDraftCommand`、`InsertShotCommand`、`ReorderShotItemsCommand`；
- `SplitShotCommand`、`MergeShotsCommand`、`CreateShotPlanVersionCommand`；
- `CreateStoryboardPanelVersionCommand`、`RetimeStoryboardSelectionCommand`；
- `RecordContinuityObligationCommand`、`RecordIntentionalDeviationCommand`；
- `CreateShotWorkflowBindingCommand`、`RegisterStoryboardCandidateCommand`；
- `AdoptStoryboardCandidateCommand`、`EvaluateStoryboardCommand`、`ReleaseStoryboardCommand`；
- `ImportStoryboardConformProposalCommand`、`ApplyStoryboardConformDecisionCommand`。

### 15.2 Execution/Library Commands

- `ImportWorkflowCandidateCommand`、`ValidateWorkflowProfileCommand`、`PublishWorkflowProfileCommand`；
- `ApproveWorkflowDependencyCommand`、`RevokeWorkflowProfileCommand`；
- `StartGenerationBatchCommand`、`CancelGenerationOperationCommand`、`ReconcileExternalExecutionCommand`；
- Library 只发布/撤销 Workflow Catalog Release，不执行工作流。

### 15.3 Queries/Events

Query 返回 Shot Tree、Contract、Continuity、Candidate、Runtime Capability、Workflow Selection、Job 和 Release Readiness 的脱敏 DTO。事件至少包含 ShotSequenceChanged、ShotPlanApproved、ContinuityFindingRecorded、WorkflowProfileRevoked、GenerationOutputValidated、CandidateAdopted 和 StoryboardReleased。事件是通知和投影输入，不是跨上下文写命令。

## 16. Release、影响与归档

`StoryboardRelease` manifest 至少锁定：

- Script/VisualBible/Delivery/Directing/Knowledge 上游 Release；
- ShotSequenceVersion、全部 SequenceItem 和 ShotPlanVersion；
- StoryboardPanelVersion、Timing/Animatic、Editorial/Sound Intent；
- Continuity/Rule/Contract 报告与 IntentionalDeviation；
- 已采用规划 Artifact、必要 Workflow/Profile Binding 与 Policy Snapshot；
- manifest hash、审批、Provenance 和兼容声明。

Workflow 作者图、API 图、CompiledPrompt、ExecutableWorkflowSnapshot、预演和输出是 Artifact；模型/节点缓存默认不进精简归档。完全重放归档可选择包含有权分发的依赖，但必须显示体积、许可和仍不可位级复现的原因。

## 17. 分阶段路线

### P0：镜头合同与手工分镜

- Shot/Sequence/Item/Plan/Panel 稳定身份与 Draft 工作台；
- 镜头卡、重排/拆分/合并、Timing、手工/导入 Panel；
- 预生成连续性账本、合同校验、Animatic 和 StoryboardRelease；
- 不依赖 ComfyUI 即可完整工作。

### P1：单镜头生成闭环

- WorkflowProfile/Capability/Binding、逻辑槽与安全注册；
- 单 Panel/Shot 图片和视频 Operation、Candidate、QA、比较、采用与重生；
- 本地 ComfyUI Adapter、断线对账、模型/节点健康和依赖审批。

### P2：批量、连续性和外部交接

- 选择集/场景 Batch、ContinuityGroup、参考包和后生成连续性 QA；
- 耦合 ResultBundle/SequenceTake、部分失败与派生影响；
- OTIO 导入导出、Conform Proposal、Audio/Post 交接。

### P3：高级预演与多 Provider

- Blocking/Camera/Techvis、3D/多模态预演；
- 可解释多工作流排序、远端受管 Provider 与资源调度；
- 受评估支持的自动镜头分析，但仍保持 Proposal/Adoption 边界。

## 18. 必须验证的不变量

- ScriptScene、Shot、Panel、Take、Asset 和 Clip 的 ID/Version 永不混用；
- 镜号、数组位置和 UI Selection 不充当稳定身份；
- ShotPlan 不含节点 ID，Workflow 图不创建/修改 ShotPlan；
- 连续性 Ledger 可从锁定来源重建，候选观察不反写 Narrative/Look；
- Unknown 不当作 Pass，有意偏离不能绕过权利/安全硬约束；
- 导入 Workflow 不安装或执行节点，未批准依赖不能进入 Runtime；
- Execution success 不创建业务 Adoption；多输出由各拥有模块分别登记；
- 独立 Batch 的单镜头失败不回滚已成功候选，耦合 Bundle 不被错误拆分；
- 每次重新生成保留旧 Candidate/Run，锁定项在编译与采用时都被验证；
- OTIO/AAF/XML 和外部剪辑修改只形成 Artifact/Proposal，不成为项目真源；
- 外部 `prompt_id`、ComfyUI Queue、UI Draft 和 Animatic Cache 都不是正式事实；
- 任一已采用 Panel/ShotAsset 可追溯 ShotPlan、输入、Prompt、Workflow/Profile、节点/模型、Attempt、Artifact 和 Actor。
