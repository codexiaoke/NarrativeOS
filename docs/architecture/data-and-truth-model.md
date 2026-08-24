# 数据、事实真源与派生模型

状态：Accepted

本页规定结构化事实、文件、运行时状态和派生索引如何分工。目标是保证项目可归档、可迁移、可恢复和可审计，同时允许搜索、知识图谱、向量检索和 Agent 快速演进。

## 1. 存储拓扑

```text
NarrativeOS Workspace
├── workspace.sqlite                 工作区索引、偏好、CredentialRef、Workspace Operation
├── projects/
│   └── <project-id>.nosproj/
│       ├── project.sqlite           项目正式结构化事实
│       ├── artifacts/
│       │   ├── objects/sha256/      内容寻址大文件和不可变快照
│       │   └── staging/             未接纳临时文件，不作为事实
│       ├── indexes/                 可删除重建的 FTS/Graph/Vector 数据
│       └── manifest.json            最小格式/兼容信息，不复制项目业务事实
└── models/                          工作区共享模型缓存，可清理/重建
```

实际相对路径和目录名可在实现 ADR 中细化，但职责不能混淆。项目移动时，数据库和 Artifact Store 必须保持自包含；共享 Artifact 通过 `store_id + artifact_id` 抽象，不能写死绝对路径。

## 2. 数据分类

| 分类 | 示例 | 持久化与恢复策略 |
|---|---|---|
| 正式领域事实 | Story Assertion、Shot Version、Approval、Operation | SQLite 约束、事务、迁移、审计 |
| 不可变内容 | 图片、视频、CompiledPrompt、ContextSnapshot、大日志 | Artifact Store 内容哈希 + DB 引用 |
| 外部镜像 | Provider Job 状态、远端 ID、费用 | DB 保存最后观测与对账信息，不冒充外部权威 |
| 派生投影 | FTS、Graph Projection、Embedding、缩略图 | 带 source version，可删除并重建 |
| 运行时状态 | React Store、LangGraph Checkpoint、Worker 心跳 | 有界保留，可恢复/对账，不作为业务真源 |
| 凭据 | API Key、OAuth Token | OS Keychain；DB 仅保存 CredentialRef 与非敏感元数据 |
| 临时数据 | 上传分片、下载中间文件、未校验输出 | Staging + TTL + 启动清理/恢复 |

Artifact、Asset 和 Candidate 必须区分：

- 平台 `ArtifactRecord/ArtifactRef` 只描述二进制完整性和存储，不包含业务采用语义；
- Narrative、Production、Distribution 等上下文分别拥有引用 ArtifactRef 的语义对象；
- Execution 的成功结果是技术校验后的 OperationOutput，不自动创建 AssetCandidate；
- Production 独立登记 AssetCandidate、执行 QA，并通过 Adoption 形成新的或被采用的 AssetVersion；
- LibraryItem/Release 只拥有跨项目目录、授权和锁版引用，不接管原语义对象。

## 3. 身份、版本与血缘

不建立包含 `id/name/status/metadata` 的全局 `BaseEntity`。每个上下文根据不变量定义 Aggregate；只有真正跨域稳定的值对象（如 ArtifactRef、Money、TraceId）才能共享。

版本化对象至少区分：

- 稳定身份：用户认知中的同一资产、角色、场景或模板；
- 不可变版本：一次可复现内容与结构；
- Release/Snapshot：跨项目、跨上下文或长任务使用的锁定集合；
- Provenance：来源、生成方式、父版本、Agent/用户、模型、Prompt、时间和审批；
- Adoption：候选何时、为何被哪个业务对象采用。

内容哈希用于去重、完整性和缓存，不替代业务身份。相同字节可能有不同授权或业务语义；不同编码也可能表达同一创作资产。

跨阶段 `Release` 是不可变类型化 manifest，锁定 item Version、上游 Release、Policy Snapshot、Schema 和 manifest hash；它不复制内容、不转移对象所有权，也不以自由 JSON 取代领域 Payload。工作对象评审状态、Candidate 状态、Release 状态和依赖新鲜度使用不同状态机。

VersionDependency、ChangeSet 和 ImpactAssessment 的正式记录用于审计采用和兼容决策；邻接/反向影响图是可重建投影。不得因为上游 Release Sequence 改变就全量标记下游，必须根据实际引用和范围选择器评估。

创作分类不是自由 JSON metadata：Workspace、Narrative 和 Production 分别拥有 Delivery、Narrative 和 Visual Classification Version，并锁定稳定 namespaced Term 与 Vocabulary Release。显示标签、别名和本地化不替代 Term ID；分类变化不自动创建 StoryAssertion、角色、事件或 Look。详细规则见 `creative-classification-system.md` 和 ADR-0014。

电影术语、导演规则、项目导演实现和经验学习同样不能混成 Prompt metadata：Library 发布不可变 CinematicVocabulary/DirectingRulePack/DirectorEvalSuite Release；Production Storyboard 保存项目 DirectingProfile、分析/计划、评估与有意偏离；Distribution & Intelligence 保存受授权的 Episode、Dataset、LearningRun 和 Proposal。学习输出不得成为事实写入旁路，详细规则见 `directing-knowledge-and-learning.md` 和 ADR-0016。

TASK-0038 已实现首个知识纵向切片：Workspace Library 表保存不可变 CinematicVocabulary/RulePack Release，项目表只保存显式 `DirectingKnowledgeBindingVersion`、current 与审计记录。确定性规则预览读取白名单结构化事实且不持久化为 Story/Production 事实；正式 DirectingProfile、RuleEvaluationReport 与 IntentionalDeviation 仍由 Production Storyboard 拥有。

## 4. Narrative Graph 与本体

Story Bible 的正式真源是显式领域对象和 `StoryAssertion`，而不是图数据库。Assertion 必须保留：

- 主体、谓词、客体/值和本体定义版本；
- 故事有效时间、分支/时间线；
- 系统记录时间和被替代/撤销关系；
- 来源证据、创建者、审核状态、置信度和权限范围。

图投影从这些事实构建，为路径、邻域、冲突和影响分析服务。核心本体、类型扩展、项目扩展和工作区扩展均版本化；修改本体不会静默改写既有事实。SQLite 是首期事实和图查询承载，`GraphQueryPort` 隔离未来 Neo4j/RDF 等实现。

叙事顺序必须区分 `worldTime`（虚构世界真实时间）、`discoursePosition`（观众接收顺序）、`recordedAt`（系统记录时间）和 `branchId/realityFrame`（分支、梦境、幻觉或不可靠叙述范围）。World State、Temporal Event、Causal、Epistemic 和 Dramatic Obligation Graph 都是同一正式事实的逻辑视图或派生投影，不建立第二个图真源。

原创和改编共用格式中立叙事核心。导入作品形成独立 Source Canon；版本化 Adaptation Plan 形成一个或多个 Target Canon。一次正式生成锁定 `NarrativeBaseline`，不在运行中隐式追随最新设计、正典、本体或父稿。具体模型见 `narrative-design-and-memory.md` 和 ADR-0010。

## 5. Prompt、Context 与 Agent 数据

- Prompt Template、Fragment、Skill、AgentPreset 使用数据库 Registry 和不可变版本；
- Markdown/JSON 是内置种子、导入导出和 Git 评审载体，不是动态运行时真源；
- `CompiledPrompt` 锁定模板、变量、故事快照、素材、策略、模型和 Adapter 版本；
- `ContextSnapshot` 锁定证据、过滤、故事时间、权限、Token/费用预算和截断原因；
- `AgentRun` 记录意图、版本、Tool 调用、审批和结果采用；Checkpoint 只帮助运行时恢复；
- 检索结果和模型输出默认不可信，只有经 Proposal/Command 才能进入正式事实。

角色认知与观众披露属于 Narrative 正式事实，不是 Prompt 中临时推断的文本。Context Compiler 使用包含正典、baseline、分支、世界时间、话语位置、POV 和观众范围的 `NarrativeCursor` 查询这些事实；写作模型只能收到当前允许的信息与披露窗口。

导演规则评估与学习运行同样锁定输入 Snapshot/Release。`CreativeDecisionEpisode` 必须记录完整候选曝光集、顺序、策略、混杂因素和理由；采用率/保留率只是弱偏好信号。`bge-small-zh-v1.5` 向量仅用于本地文本检索，位于 `indexes/`，删除后从权威文本和版本重建。

镜头连续性账本是从 Narrative State、Visual Look、Staging、ShotPlan、候选观察和 Timeline adjacency 构建的可重建投影；数据库中的 State/Obligation/Report 锁定来源和证据，但不复制原上下文的可写事实。ComfyUI 作者图、API 图、CompiledPrompt 与 ExecutableWorkflowSnapshot 作为不可变 Artifact；WorkflowProfile、逻辑槽、依赖/权限清单和项目 Binding 是结构化版本。外部 `prompt_id`、队列、History 与缓存只保存为 Attempt 对账镜像。

## 6. 文件接纳与一致性

文件进入正式 Artifact Store 的顺序：

```text
FileGrant / external output
  -> staging write
  -> fsync
  -> size/hash/media/security validation
  -> atomic rename into content-addressed location
  -> short DB transaction links ArtifactRef and provenance
```

失败时保留可识别的 Staging 记录或安全清理，不产生指向缺失文件的正式引用。删除使用引用检查、回收站/保留期和对账；不能用数据库级联直接删除仍被版本、任务或发布引用的文件。

## 7. 事务、Outbox 与 Saga

- 单个 Aggregate 或经评审的小边界使用一个短 SQLite 事务；
- 领域事实、Audit 和 Outbox 在同一数据库事务提交；
- 网络、模型、Sidecar、大文件复制和媒体探测不占用写事务；
- 跨 workspace/project 数据库、文件系统或外部 Provider 使用 DurableOperation/Saga；
- 补偿表达新的业务事实，不通过回滚历史掩盖已经发生的外部副作用；
- 所有消费者具备幂等键、重复投递和乱序策略。

## 8. 查询与派生索引

- 常规列表和精确查询使用 Kysely/SQLite 索引、分页和稳定排序；
- 全文检索使用 SQLite FTS，保存 source ID/version 并可重建；
- Graph Projection 面向关系遍历和冲突分析，不直接被业务 Command 修改；
- Vector Retrieval 仅做候选召回，结果必须回到有权限和来源的正式记录；
- 缩略图、代理媒体、波形和缓存均有来源哈希、生成版本和清理策略；
- 索引落后不能阻止正式事实写入，但 UI 必须能标识 `stale/rebuilding`；
- 组合 Read Model 和 Impact Projection 可跨模块聚合只读摘要，但正式写入仍进入事实拥有模块。

默认本地向量方案由 ADR-0011 约束：`bge-small-zh-v1.5` 的版本化 EmbeddingProfile、`VectorIndexPort` 后的 `sqlite-vec` Adapter，以及项目 `indexes/` 下独立可重建的向量数据库。精确状态、FTS、图/因果查询和向量召回经融合与时态/权限过滤后才能进入 ContextSnapshot；T0 硬事实和 T1 当前义务不能只依靠相似度召回。

媒体时间线锁定有理帧率、整数帧/音频 sample、色彩和声道布局；浮点秒不能作为唯一持久化时间真源。Timeline、交换文件、预览和 Deliverable 大内容进入 Artifact Store，数据库保存结构、稳定引用、时间范围、哈希和血缘。

连续对白的 DialogueLine、Interaction、continuation 和 ScriptPerformanceBeat 属于 Narrative StructuredScriptVersion/ScriptRelease 的规范结构；`DialogueFlowProjection` 是可重建索引。Storyboard Scratch Cue、DialoguePerformancePlan、词/音素 Alignment、LipSync 和 Timeline 区间是锁定上游后的 Production 派生事实，各自由拥有模块版本化。SSML、Fountain/FDX、DAPT、OTIO/AAF/XML、ADM/BW64 与 ComfyUI 输出均为 Artifact/交换或执行产物，不成为剧本或音频采用真源。

## 9. 备份、迁移与兼容

- `workspace.sqlite` 与每个 `project.sqlite` 使用独立、全仓唯一且不可变的迁移序列；
- Kysely 提供类型化查询，显式 SQL migration 是 Schema 权威，不依赖自动同步；
- 项目备份锁定数据库一致性点并生成 Artifact 清单和哈希；
- 恢复默认创建副本，覆盖和降级必须显式确认；
- 新版本无法安全降级时，旧版本只读打开或明确拒绝写入；
- 迁移、Artifact 修复、索引重建和外部对账都有耐久进度与可恢复错误。
