# 领域地图与上下文所有权

状态：Accepted

本页定义业务事实属于哪个上下文，以及上下文如何协作。它不是 UI 菜单映射：一个页面可以组合多个 Query，但一次正式写操作必须有唯一拥有者。

## 1. 上下文地图

```text
Workspace & Project
       │ scope / lifecycle
       ├────────► Market & Portfolio ── proposal ──► Narrative
       │                    │                         │
       │                    └── rights request ──────┤
       ├────────► Rights & Governance ◄──────────────┤
       │                    │ policy/approval         │
       │                    ▼                         ▼
       ├────────► Library ────────────────► Production
       │             │ released resources             │ candidates
       │             └───────────────► Execution ◄────┘
       │                                      │ adopted outputs
       └────────► Distribution & Intelligence ◄───────┘
                              │ feedback/metrics
                              └──► 各上下文的只读洞察或显式命令
```

箭头表示公开契约、事件或提案，不表示跨表访问。

## 2. 上下文职责

### Workspace & Project

- 拥有：Workspace、Project、项目生命周期、当前版本兼容性、项目级设置、DeliveryClassificationVersion、Delivery Variant 和存储位置；
- 不拥有：故事内容、素材版本、执行状态和发布结果；
- 对外：项目范围、生命周期事件、打开/关闭和迁移能力。

### Market & Portfolio

- 拥有：市场研究、来源、题材、机会、作品组合、立项候选和决策理由；
- 输出：经审核的 Project Proposal、研究证据引用和市场假设；
- 不直接创建 Story Bible 正式事实，也不把网页文本当已验证事实。

### Rights & Governance

- 拥有：权利对象、授权条款、地域/渠道/时间限制、敏感数据分类、审批和审计；
- 输出：可执行 Policy Decision、Approval、Usage Constraint；
- 其他上下文只保存被锁定的策略版本或决策引用，不能复制规则并自行解释。

### Narrative

- 拥有：格式中立的叙事设计、Source/Target NarrativeClassificationVersion、来源/目标正典、Story Bible、角色、世界观、地点、事件、关系、世界时间/话语顺序、分支、改编决策、角色认知、观众披露、剧情结构契约、小说/剧本等 Narrative Realization、`ScriptScene/ScriptSceneVersion`、DialogueLine/Interaction、ScriptPerformanceBeat、Story Assertion、本体版本、来源证据和剧情要求的 `CharacterAppearanceState`；
- 输出：指定故事时间、分支和审核状态下的不可变 Story Context Snapshot；
- 不拥有：实际妆发服装方案、角色参考图、分镜生成参数、RenderJob、模板目录或发布渠道指标。

### Production

- 拥有：VisualClassificationVersion、分镜、ShotSequence/Item、Shot/ShotPlan、StoryboardPanel、生产规划、PromptSet/Instance/CompiledPrompt、项目 `Asset/AssetVersion/AssetCandidate/Adoption`、`CharacterLook/CharacterLookVersion/LookBinding`、视觉/音频意图；Storyboard 子模块额外拥有项目 `DirectingProfileVersion`、戏剧分析、场面调度、Coverage、连续性 State/Obligation/Report、ShotWorkflowBinding、镜头/剪辑/声音规划、规则评估和有意偏离；Audio 子模块拥有 DialoguePerformancePlan、Voice/ConversationTake、音频 Cue、QA、采用和 AudioRelease；
- 输入：锁定的剧本版本、Story Context Snapshot、Library Release、Policy Decision；
- 输出：不可变执行输入和被采用的生产资产关系；
- Production 接收 Execution 输出后先登记为 Candidate，不能自动改写 Story Bible 或 Library Release。

Production 的 ShotSequence/Shot 引用锁定的 `ScriptSceneVersion`；它们是生产拆解，不创建第二个 Scene 身份。契约禁止模糊的 `sceneRef`，统一使用 Narrative 的 `scriptSceneVersionRef`。

Production 的 LookBinding 同样引用锁定的 `scriptSceneVersionRef` 和 Narrative 的 `CharacterAppearanceState` 快照。故事外观事实变化时，Narrative 只发出影响信息；Production 将相关 Look/Shot 标为过期并重新采用，不能用视觉候选反写 Story Bible。

Production 在上下文内部划分 Visual Development、Storyboard、Media Production、Audio Production 和 Post Production 模块。它们分别拥有 Look/Style、导演分析与 ShotPlan/Storyboard、Take/Asset Adoption、Voice/Audio 和 EditTimeline/Clip 事实；共享 Production 上下文不授权跨模块 SQL、共享 Repository 或万能 Asset/Scene。各阶段通过 `VisualBibleRelease`、`StoryboardRelease`、`ProductionAssetRelease`、`AudioRelease` 和 `MasterTimelineRelease` 交接。Storyboard 的导演规则只读取 Library 锁定 Release；发现故事问题时提交 Proposal，不能改写 Narrative。

连续对白同样遵守此边界：Narrative ScriptRelease 拥有文字、说话者、顺序、Interaction、continuation 和 PerformanceBeat；Storyboard/Audio 只能编译镜头覆盖、Scratch Timing、精确声音计划和候选。SSML、ComfyUI Workflow、TTS 输出、波形和 Timeline 都不能成为第二 DialogueFlow 真源。

### Execution

- 拥有：ProviderCapabilitySnapshot、ModelProfileVersion、WorkflowProfileVersion、ExecutableWorkflowVersion、RenderJob、外部执行引用、执行成本和执行语义；Workflow Profile 封装作者图/API 图、逻辑槽、节点/模型依赖、权限、资源和复现声明；
- 不拥有：Prompt 模板语义、镜头业务规则、候选采用关系、跨项目目录和最终发布状态；
- 输出：已校验 `OperationOutput/ArtifactRef`、执行事件和成本/质量观测；Production 通过独立 Command 将输出登记为 AssetCandidate。

Execution 不因导入 Workflow 自动安装节点/模型。自定义节点是代码依赖，必须经来源、版本/哈希、安全权限、人工批准和隔离运行门禁；外部 `prompt_id/job_id` 只用于 Attempt 对账。

### Library

- 拥有：LibraryItem、PromptTemplate、Skill、AgentPreset、CinematicVocabulary、DirectingRulePack、DirectorEvalSuite 的目录、版本、发布、标签、授权和兼容信息；
- 引用：其他上下文发布的 Asset、Workflow、Model 等不可变版本；Library 只拥有其跨项目目录和发布元数据，不接管原业务事实；
- 区分：项目 AssetCandidate、AssetVersion 和 Adoption 属于 Production；显式发布后，Library 只拥有 LibraryItem/Release 元数据和锁版引用；
- 不拥有：当前镜头绑定、项目 Story Fact、正在运行的任务和用户 Keychain 密钥。

### Distribution & Intelligence

- 拥有：Deliverable、Export、Publication、Channel、Campaign、Feedback、业务指标和分析定义；还拥有经授权的 CreativeDecisionEpisode、ProjectDirectingRetrospective、ExperienceDatasetRelease、LearningRun、EvaluationRun 与知识/偏好/排序 Proposal；
- 输入：锁定的已采用版本、授权决策和执行结果；
- 输出：反馈、洞察和学习提案，不能绕过拥有者直接修改故事、生产事实、Library Release 或项目知识 Binding。后台学习技术成功不等于知识发布。

## 3. 平台技术记录与业务记录

- Artifact Store 平台拥有二进制、`ArtifactRecord/ArtifactRef`、哈希、大小、媒体类型和存储位置等技术事实；它不解释文件的故事或生产语义。
- 各上下文拥有引用 ArtifactRef 的业务对象：Narrative 的 SourceDocumentVersion、Production 的 AssetVersion/AssetCandidate、Distribution 的 DeliverableVersion 等。
- Execution 只产生已技术校验的 OperationOutput；Production 的 `RegisterAssetCandidateCommand` 创建 AssetCandidate，`AdoptAssetCandidateCommand` 创建 Adoption/AssetVersion 关系。
- Library 的发布不转移原对象所有权；LibraryItem/Release 指向不可变版本和必要授权快照，未来跨 Store 固化由 Saga 完成。
- Durable Operation Runtime 平台拥有 OperationEnvelope、Attempt、Lease、Dependency 和 Reconciler；发起上下文拥有业务意图、审批规则和结果采用。
- Workspace Scope Operation 保存到 `workspace.sqlite`，Project Scope Operation 保存到对应 `project.sqlite`；跨 Scope 使用父子 Operation/Saga。

## 4. 跨上下文协作规则

按优先顺序选择协作方式：

1. 同一次 Kernel 请求中的公开 Application API：只读或明确的小事务边界；
2. 版本化领域事件 + Outbox：事实已发生后的异步投影和通知；
3. DurableOperation/Saga：涉及文件、外部 Provider、多个数据库或长时间审批；
4. Proposal：AI 或下游上下文建议上游拥有者修改事实；
5. Snapshot/Release 引用：长任务锁定输入，禁止运行时读取“当前值”。

禁止：跨上下文 SQL、共享可变 Entity、直接调用对方内部 Handler、用事件隐藏同步命令、用通用 CRUD 替代业务意图。

## 5. 标识、版本与发布

- 稳定身份与可变版本分离，例如 `asset_id` 与 `asset_version_id`；
- 正式引用面向不可变版本、Release 或 Snapshot；“最新版本”只允许作为查询便利；
- 草稿、候选、审核、发布、废弃和撤销使用显式状态机，不用多个布尔值拼装；
- 跨上下文保存对方 ID、版本和必要快照，不复制对方 Aggregate；
- 删除前查询影响关系，默认软删除/归档；已被任务、版本或发布引用的内容不可静默物理删除。

Release 是由拥有模块发布的不可变类型化版本清单，不是内容 Version 或 Artifact。上游变化产生 ChangeSet；下游根据实际 VersionDependency 和自身兼容规则创建 ImpactAssessment。`stale/blocked/unknown` 是相对指定上游版本的派生依赖状态，不修改旧 Version 或 Release 的历史内容。详细规则见 `../architecture/modular-content-production-system.md`。

## 6. 首批纵向切片顺序

1. Workspace/Project：创建、打开、存储布局和健康诊断；
2. Artifact 平台：FileGrant、校验、内容寻址存储、预览和可恢复删除，不建立通用 Asset 业务表；
3. Narrative：来源文档、核心 Story Bible、本体版本、时态事实和剧本版本；
4. Production：项目 Asset、分镜/镜头、Prompt 模板实例与确定性编译；
5. Execution：单一图片 RenderJob、恢复和校验输出；Production 完成 Candidate、质检与采用闭环；
6. Agent：上下文编译、只读分析、Proposal、审批后 Command；
7. Rights、Market、Distribution：随真实验收场景扩展，而非预建空模块。

顺序用于控制风险，不改变最终领域边界。每个切片都必须同时包含契约、领域规则、持久化、错误、测试、文档和最小 UI。
