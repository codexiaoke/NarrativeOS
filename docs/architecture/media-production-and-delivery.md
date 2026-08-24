# 视觉、分镜、音频、后期与交付架构

状态：Accepted

本文定义剧本发布后如何形成视觉圣经、分镜、镜头素材、配音、剪辑时间线和最终交付物。它细化 ADR-0004、ADR-0005、ADR-0007、ADR-0009 与 ADR-0012，并遵守 `modular-content-production-system.md` 的 Release 和影响模型。导演知识、规则评估与经验学习详见 `directing-knowledge-and-learning.md`；镜头合同、连续性、工作台和工作流编排详见 `storyboard-shot-continuity-and-workflows.md`。

## 1. 身份模型

同一概念在不同制作阶段具有不同身份，禁止用一个万能 Scene/Asset/Clip 代替。

```text
Narrative ScriptSceneVersion
  -> Production ShotSequenceVersion
       -> ShotPlanVersion
            -> TakeCandidate / Adopted ShotAssetVersion
                 -> Post-production TimelineClipVersion
```

| 对象 | 含义 | 拥有者 |
|---|---|---|
| `ScriptScene/Version` | 剧情场景与不可变文本/结构 | Narrative |
| `ShotSequence/Version` | 某剧本场景的一次生产拆镜 | Production Storyboard |
| `ShotSequenceItem` | 某 ShotPlan 在 Sequence 中的一次有序使用 | Production Storyboard |
| `Shot/ShotPlanVersion` | 稳定镜头身份与一次机位/时长/动作设计 | Production Storyboard |
| `StoryboardPanel/Version` | 镜头内一个关键视觉时刻及其规划 Artifact 绑定 | Production Storyboard |
| `TakeCandidate` | 对某 ShotPlan 的一次生成/拍摄候选 | Production Media |
| `SequenceTakeCandidate` | 一个不可安全拆成独立 Shot 的多镜头/完整片段候选 | Production Media |
| `ShotAssetVersion` | 被采用且通过业务 QA 的镜头素材版本 | Production Media |
| `TimelineClip/Version` | 在时间线某区间对素材的使用、裁切和效果 | Production Post |

同一 Shot 可以有多个 Take 和 ShotAssetVersion；同一 ShotAssetVersion 可以被多个 TimelineClip 引用。剪辑 Clip 不复制 Shot 或 Scene 事实。

## 2. 视觉开发

### 2.1 叙事语义与视觉实现

Narrative 拥有剧情必须成立的：

- `CharacterAppearanceState`；
- `LocationState`；
- `PropState`；
- 世界时间、分支、伤势、伪装、服装意图和必要空间条件。

Production Visual Development 拥有：

- `VisualClassificationVersion`；
- `VisualStyleBible/Version`；
- `CharacterLook/Version`；
- `LocationLook/Version`；
- `PropLook/Version`；
- `LookBinding`、参考图、设计说明和生成 Provenance。

角色声音同样分层：Narrative 的 `CharacterVoiceIntent` 表达年龄感、语言/口音、说话习惯、语速、情绪倾向、标准读音和禁止模仿；Production Audio 的 `VoiceProfileVersion` 保存演员/模型、音色参数、样本、授权和技术适配。

VisualClassificationVersion 表达真人/2D/3D/插画动效等视觉媒介和高层风格分类；VisualStyleBible 表达具体颜色、材质、光照、线条和设计规则。改变视觉媒介不改写 Narrative Truth，但会对 VisualBible、Storyboard、模型/Workflow、Asset 和 QC 产生影响。分类规则见 `creative-classification-system.md`。

### 2.2 连续性组

`ContinuityGroup` 表达一组必须视觉或听觉一致的使用范围：

- 对象 Stable ID；
- 适用 Canon/Branch/WorldTime/Scene/Shot 范围；
- 基准 Look/Voice/Location/Prop Version；
- 允许覆盖和必须一致的维度；
- 变化原因，如换装、受伤、天气、年龄或剧情阶段。

LookBinding 必须引用 `scriptSceneVersionRef` 或更精确 ShotPlanVersionRef，不保存模糊 `sceneRef`。上游语义状态变化后执行影响评估，视觉候选不能反写 Narrative。

### 2.3 早期视觉内容

视觉开发可以生成：定妆候选、三视图、场景概念、道具设计、风格板和关键剧情帧。它们用于设计与约束验证，不自动成为正式分镜或最终镜头。

故事工作台可通过组合 Query 展示这些内容；编辑和采用仍路由到 Visual Development。

## 3. 分镜与镜头设计

分镜不是从 Scene 文本直接生成图片。Production Storyboard 先引用锁定 ScriptRelease、Story Context、VisualBible、DeliveryBrief 与导演知识 Release，依次建立 `SceneDramaticAnalysisVersion`、`StagingPlanVersion`、`CoveragePlanVersion`，再形成 ShotSequence/ShotPlan、剪辑与声音意图。这样镜头能够追溯人物目标、Beat、观众披露、场面调度、高潮义务和可剪辑性。

### 3.1 ShotPlan

ShotPlanVersion 至少表达：

- 锁定 `scriptSceneVersionRef` 和 Scene/Beat/DialogueLine Anchor；
- 镜头目的、剧情信息和情绪目标；
- 景别、机位、镜头/主体运动、构图和视线；
- 角色、LookBinding、LocationLook、PropLook；
- 预计时长、帧率/比例目标和转场意图；
- 入镜/出镜状态、动作连续性和轴线；
- 音频/对白 Cue 引用；
- 生成允许变化和禁止变化；
- 权利/Policy Snapshot 和上游版本。

ShotPlan 还必须引用服务的 DramaticAnalysis、Staging 与 Coverage 版本，声明注意目标、替代覆盖和选择该镜头的导演理由。通用电影惯例以分级规则诊断或建议；软规则允许记录 `IntentionalDeviationVersion`，权利、安全和技术硬约束不得绕过。

Camera taxonomy、构图词汇和 Adapter 参数分离。领域层保存稳定语义，具体 ComfyUI 节点、Provider 参数和模型 Prompt 由 CompiledPrompt/ExecutableWorkflow 处理。

### 3.2 分镜状态

StoryboardPanel 是 ShotPlan 内一个关键时刻的稳定身份；PanelVersion 保存时刻、构图/动作状态和视觉规划 Artifact 绑定，不等于 Shot 或 ShotAsset。一个连续 Shot 可以包含多个 Panel。StoryboardRelease 可以包含低保真草图、AI 概念帧或人工图；下游不得假定其满足最终分辨率、角色一致性或商业授权。

Blocking Previs、Camera Previs、Animatic 和 Techvis 分别验证走位空间、摄影机方案、镜头节奏和技术实现。它们以及能一次输出分镜到片段的 ComfyUI 工作流都只产生 Candidate/Artifact；正式 ShotPlan、规则评估、业务 QA、采用和 StoryboardRelease 仍由 NarrativeOS 拥有。

### 3.3 可拍性反馈

分镜模块检查空间、动作、时长和制作可行性。发现剧本问题时提交 `ScriptChangeProposal`；若可在镜头层解决，只创建新的 ShotPlanVersion。它不能创建第二个剧情 Scene 或修改 DialogueLine。

## 4. 素材生产

### 4.1 业务意图与技术执行

```text
Production GenerationIntent
  -> CompiledPrompt + OperationInputSnapshot
  -> Execution RenderJob / DurableOperation
  -> validated OperationOutput
  -> Production TakeCandidate
  -> creative/technical QA
  -> Adoption
  -> ShotAssetVersion
```

Execution 的 `succeeded` 只说明执行和技术输出校验成功。只有 Production 创建 Candidate、完成业务 QA 并采用后才形成 ShotAssetVersion。

### 4.2 生成方式

系统通过 Capability/Workflow Port 支持文本到图像、参考图生成、图像编辑、文本/图像到视频、首尾帧视频、视频延展、局部重绘、口型/动作驱动和人工素材导入。核心领域不依赖任何具体模型或节点图。

每个 Capability 声明：输入/输出媒体、最大尺寸/时长、参考数量、Seed/确定性能力、控制维度、资源需求、许可、隐私、成本和取消能力。Workflow/Model 变化不改写已锁定 Operation。

Production 先从 ShotPlan 编译 `CapabilityRequirementVersion`，再由 Execution 对 WorkflowProfile 做 Policy、能力、环境和预算硬过滤及可解释排序。领域参数映射到 Profile 的逻辑槽；只有 Adapter 解析 ComfyUI 节点 ID。批量独立镜头使用 Child Operation；耦合多镜头使用 ResultBundle/OutputAllocationManifest，无法安全拆分时登记 SequenceTakeCandidate。详细规则见 `storyboard-shot-continuity-and-workflows.md` 和 ADR-0017。

### 4.3 QA

技术 QA：文件可解码、媒体类型、尺寸、帧率、时长、音轨、哈希、黑帧/静音和资源限制。

业务 QA：角色/场景/道具一致性、动作/视线/轴线、文本/Logo、剧情禁项、内容政策和 ShotPlan 满足度。

自动 QA 产生 Finding 和分数；硬失败阻止采用，软问题允许用户带理由采用。原始输出仍保留为 Candidate/Artifact，按保留策略归档或清理。

## 5. 配音与音频

连续对白的正式文字、说话者、顺序、打断/重叠/继续和有叙事意义的表演节拍由 Narrative Structured Script 拥有；本节只定义 Production Audio 如何编译、生成、采用和发布。完整模型见 `continuous-dialogue-and-performance.md` 与 ADR-0018。

### 5.1 稳定 DialogueLine 与 DialogueFlow

DialogueLine 使用稳定身份和不可变版本，表示一名说话者的一次连续发声单元，至少包含：说话者、文本、语言、发音 Anchor、世界/话语位置、情绪/表达意图、声音呈现意图、时间目标和来源 Scene/Beat。被打断后继续使用新的 DialogueLine，并以 continuation 引用连接，避免使用不稳定字符偏移。

普通接话沿用 Script element order；只有 overlap/same-start、interruption/chorus 等非默认互动保存 DialogueInteraction。pause、silence、breath、hesitation、nonverbal vocalization 和 reaction 使用 ScriptPerformanceBeat。它们与 DialogueLine 随同一 StructuredScriptVersion/ScriptRelease 发布；DialogueFlow 只是可重建投影，不拥有独立 current 指针。

修改文字、说话者、语言、意图、Interaction、continuation 或 PerformanceBeat 创建新 StructuredScriptVersion。影响按稳定 ID/关系端点/continuation 链计算，不因 ScriptRelease ID 变化全量重做。

### 5.2 DialoguePerformancePlan、VoiceProfile 与 VoiceTake

- VoiceProfileVersion 锁定角色、演员/模型、声音样本 ArtifactRef、参数、许可和适用范围；
- DialoguePerformancePlanVersion 锁定 ScriptRelease/DialogueFlow、可选 StoryboardRelease、VoiceProfile、发音词典、精确 frame/sample、重叠、轨道、把手、Room Tone、允许调整和编译器版本；
- VoiceTakeCandidate 锁定 DialogueLineVersion、DialoguePerformancePlanVersion、VoiceProfileVersion、PronunciationLexiconVersion、前后只读上下文、情绪/节奏和模型/执行 Provenance；
- ConversationTakeCandidate 锁定多人 Exchange；只有 OutputAllocationManifest 能可靠映射每行/说话者/区间时才允许局部采用，否则整体不可分；
- AdoptedVoiceTake 创建正式 VoiceTakeVersion；
- 真人录音和 TTS 使用同一候选/采用语义，但保留不同 Provenance 与授权。

Production 可以在 ScriptRelease 后先生成上下文条件化 Scratch Voice，再在 StoryboardRelease 锁定后编译精确正式计划。若镜头时长不能满足剧本的文字、打断和停顿，返回 Finding/ScriptChangeProposal，不静默删词、顺序化重叠或反写剧本。

ComfyUI、本地/云 TTS、声音转换和真人录音接纳都位于能力驱动 Execution Port 后。SSML、模型参数和节点 ID 是编译/Adapter 产物；Execution success 不自动创建 Candidate、Adoption 或 AudioRelease。

禁止默认克隆真人声音；必须有明确授权和 Policy Decision。敏感声音样本不进入普通 Prompt、日志或跨项目 Library Release。

### 5.3 音乐、音效与 Cue

Production Audio 拥有 DialoguePerformancePlan、MusicCue、SfxCue、AmbienceCue、AudioAssetVersion 和采用关系。Narrative 提供剧本声音/表演意图，Storyboard 提供镜头覆盖、Pre/Post-lap、Scratch Timing 和 Cue Sheet；二者都不拥有正式 VoiceTake。

Cue 使用稳定时间 Anchor：Scene/Beat/Shot/DialogueLine 或 Timeline Timecode，不只保存自由文本“这里放音乐”。音乐与音效的来源、许可、循环/剪辑范围和响度目标进入 AudioRelease。

## 6. 时间、字幕与剪辑

### 6.1 项目时间基准

每个 MasterTimeline 锁定：

- rational frame rate（如 24000/1001，而不是浮点 23.976）；
- 音频 sample rate；
- drop/non-drop timecode；
- 分辨率、像素比例、色彩空间和声道布局；
- Timeline schema/version。

内部时长使用整数帧、整数 sample 或有理数时间，不用浮点秒作为唯一持久化真源。跨时间基准转换必须显式并记录舍入策略。

### 6.2 EditTimeline

EditTimelineVersion 是不可变编辑决策图，包含轨道和 TimelineClipVersion。Clip 至少锁定：

- source Asset/Voice/Music/SFX Version；
- source in/out 与 timeline in/out；
- speed/retime、变换、透明度、音量和效果版本；
- Shot/Dialogue/Subtitle/Cue 关联；
- 转场与合成依赖；
- 权利和使用范围。

大型工程交换文件和渲染预览进入 Artifact Store；数据库保存结构、引用、哈希和可查询摘要。

### 6.3 字幕

SubtitleCue 使用稳定 ID、DialogueLineVersionRef、语言、文本版本、时间区间、样式和人工校对状态。字幕可以从对白提议生成，但人工修改形成独立版本；剧本变化产生 ImpactAssessment，不直接覆盖已校对字幕。

字幕 QA 包括阅读速度、重叠、最短/最长显示、断句、安全区、禁用词和烧录/外挂格式兼容。

### 6.4 撤销与历史

编辑器可维护有界 Command History/Checkpoint 提供快速撤销，但正式保存创建新的 TimelineVersion。UI undo stack 不是项目真源；关闭或崩溃后从最后持久化 Draft/Version 恢复。

## 7. 质检与交付

### 7.1 QC Profile

`QcProfileVersion` 由目标平台、DeliveryBrief、语言、权利和质量等级编译，包含：

- 容器、编码、分辨率、帧率、码率、色彩和音频规格；
- 黑帧、冻结帧、解码、音画同步和响度规则；
- 字幕格式、阅读速度、安全区和语言规则；
- 缺失素材、离线媒体、临时水印和未采用 Candidate 检查；
- 内容政策、权利、来源和模型许可清单；
- 允许警告和必须阻断的 Finding。

QcRun 锁定 MasterTimelineRelease、QcProfileVersion 和所有输入 Version。QC 结果不可因规则升级被静默改写；新规则产生新 Run。

### 7.2 导出

Export 是 DurableOperation。导出前创建不可变 ExportInputSnapshot；FFmpeg/编码器不读取实时 Timeline。技术成功后校验输出，再创建 DeliverableCandidate；Distribution 采用后形成 DeliverableVersion/Release。

Deliverable 清单包含：内容哈希、编码信息、时长、语言/字幕/音轨、上游 Release、QC、Policy、来源/授权摘要、导出 Runtime 和时间。

### 7.3 发布

Publication 引用 DeliverableRelease 和 Channel/Profile Version。上传、发布、撤回和状态对账是耐久外部操作；渠道返回的状态不是本地项目唯一真源。

播放和用户反馈形成版本化 Insight/Proposal，不能直接修改 Narrative、Production 或 Deliverable。

## 8. 资产与 Library

项目 Asset/Version/Candidate/Adoption 归 Production；Deliverable 归 Distribution；Artifact 归平台。跨项目复用必须显式发布 LibraryItem/Release：

- 只引用不可变业务版本和 Artifact；
- 锁定授权、兼容模型/工作流和依赖；
- 发布不转移原对象所有权；
- 导入 Library Release 后创建项目绑定或候选，不共享可变对象；
- 被撤销 Release 触发权利/兼容影响，不删除项目历史。

模型缓存、缩略图、代理媒体和波形可删除重建，不当作 AssetVersion。

## 9. 资源调度与故障恢复

- 所有模型、媒体分析、转码、生成、批量 QC、导出和发布使用 DurableOperation；
- Operation 声明 CPU/GPU/VRAM/RAM/磁盘/网络/费用需求和优先级；
- 调度按资源池、设备、模型、项目和 Provider 配额限流；
- UI 流式进度可丢弃中间帧，关键状态持久化；
- 本地模型、ComfyUI、FFmpeg 或 Provider 不可用时保留意图并给出可恢复状态；
- Operation 取消不自动删除已验证 Artifact；是否登记 Candidate 由拥有模块决定；
- 模型缓存丢失可重新下载/导入，项目 Release 仍保持可读，缺失执行依赖明确显示。

## 10. 协作与审批

首期以单机单编辑者为主，但身份和审计保留 ActorRef。未来协作遵循：

- 评论/批注引用稳定 ID + Version + Anchor；
- 审批锁定被评审 Version/Release，内容变化后旧审批不自动继承；
- 角色权限按模块和 Command，而不是按页面；
- 实时草稿冲突解决不跨越采用、Release 和权利门禁；
- 外部审片只获得有期限的最小只读能力和水印版本；
- 远端协作启用前单独决定服务器真源、加密、冲突和离线语义。

## 11. 归档、迁移与恢复

完整项目归档包含：一致性数据库快照、Artifact 清单/哈希、Release 图、迁移版本和必要的 Library/Policy 锁版信息。默认不包含可重建索引、共享模型缓存和外部 Provider 缓存。

提供“精简归档”和“可完全重放归档”：后者可选择包含模型/工作流包，但必须显示体积和许可证，不承诺所有云 Provider 永久可重放。

恢复默认创建副本并验证清单。缺失 Artifact、撤销授权、缺失模型或未知 Schema 时进入明确的 degraded/read-only 状态；不得用占位文件冒充原素材。

## 12. 测试与质量指标

除模块单元/契约/真实 SQLite 测试外，至少覆盖：

- Scene/Shot/Take/Clip 和 Dialogue/Voice/Subtitle 身份不混淆；
- 单句、Look、Location、Shot 时长和权利变化的最小影响范围；
- Candidate QA/Adoption 与 Execution success 分离；
- rational timebase、长时间线累计误差和不同帧率转换；
- 崩溃发生在提交、下载、Artifact 接纳、Candidate 登记、采用、导出各阶段；
- 大项目分页、缩略图/代理重建、数千 Operation 和磁盘不足；
- 人脸/声音/音乐授权、隐私模式和云出境门禁；
- 导出后解码、音画同步、字幕、响度、哈希和上游血缘。

质量指标分开报告技术合格率、业务 QA 通过率、候选采用率、重做范围、资源/费用、连续性问题和人工满意度，不用单一总分掩盖硬失败。
