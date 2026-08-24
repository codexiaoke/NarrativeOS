# 模块化内容生产系统

状态：Accepted

本文定义 NarrativeOS 从立项到交付的产品模块、事实所有权、不可变交付、状态机和变更影响模型。它细化 ADR-0004、ADR-0005、ADR-0009、ADR-0010 与 ADR-0012。媒体对象和生成迭代分别见 `media-production-and-delivery.md` 与 `generative-iteration-and-review.md`。

## 1. 核心原则

NarrativeOS 是一个系统解决方案，不是一个包含所有数据和逻辑的万能编辑器。

1. **界面可组合，写入有唯一拥有者**：页面可以聚合多个模块的 Query；每个正式 Command 只进入一个拥有模块。
2. **领域边界稳定，内部模块可演进**：继续使用八个 Bounded Context；产品工作区和 Production 子模块不自动成为新上下文或服务。
3. **交接使用不可变 Release**：下游锁定明确版本清单，不读取上游“最新”。
4. **候选不等于事实**：AI、生成器、导入器和下游模块只提交 Proposal/Candidate；采用后才产生正式 Version。
5. **变化通过影响分析传播**：不级联修改或删除下游；保存影响证据和需要重做的最小范围。
6. **大文件与业务身份分离**：Artifact Store 拥有字节，业务模块拥有其语义、版本和采用关系。
7. **进程不等于模块**：Kernel 内模块化单体是默认；模型、FFmpeg、ComfyUI 和远端 Provider 才进入隔离执行器。

## 2. 端到端模块图

```text
立项与交付目标 ───────┐
来源与权利 ───────────┼──► 故事与剧本 ──► 视觉开发 ──► 分镜与镜头
                      │                         │             │
                      └── policy/snapshot ─────┴─────────────┤
                                                            ▼
                                                       素材生产
                                                            │
剧本对白 ───────────────────────────────────────────────► 配音与音频
                                                            │
                          素材生产 + 音频 + 分镜 ───────────► 剪辑与后期
                                                            │
                                                            ▼
                                                       质检与交付
                                                            │
                                                            ▼
                                                       发布与反馈
```

资源库、Prompt/Agent、DurableOperation、Artifact、权限/审批、审计、派生索引和影响分析是横向平台能力，不接管上图各模块的业务事实。

## 3. 产品工作区与 Bounded Context 映射

| 产品工作区/内部模块 | 所属上下文 | 拥有的事实 | 主要输入 | 主要输出 |
|---|---|---|---|---|
| 立项与交付目标 | Workspace & Project | `DeliveryBrief`、DeliveryClassificationVersion、Delivery Variant、平台/时长/比例/语言/质量/隐私目标 | Project Proposal | `DeliveryBriefRelease` |
| 来源与权利 | Rights & Governance + Narrative | Rights 拥有授权/策略；Narrative 拥有 SourceWork/Source Canon | 来源 Artifact、授权证据 | `SourcePackageSnapshot`、`PolicyDecisionSnapshot` |
| 故事与剧本 | Narrative | NarrativeClassificationVersion、Story Bible、认知/披露、剧情契约、剧本/小说实现、DialogueLine/Interaction、ScriptPerformanceBeat | DeliveryBrief、Source、Policy | `ScriptRelease` |
| 视觉开发 | Production | VisualClassificationVersion、StyleBible、Character/Location/Prop Look、LookBinding | ScriptRelease、Library Release | `VisualBibleRelease` |
| 导演设计、分镜与镜头 | Production | DirectingProfile、戏剧分析、Staging、Coverage、ShotSequence/Item、ShotPlan、StoryboardPanel、Continuity、WorkflowBinding、剪辑/声音意图、规则评估、Previs/Animatic | ScriptRelease、VisualBibleRelease、导演知识与 Workflow Release | `StoryboardRelease` |
| 素材生产 | Production + Execution | Production 拥有生成意图、Candidate/Adoption；Execution 拥有 RenderJob/技术执行 | Storyboard、VisualBible、Policy | `ProductionAssetRelease` |
| 配音与音频 | Production + Execution | DialoguePerformancePlan、VoiceProfile、Voice/ConversationTake、Music/SFX、AudioCue、采用关系 | Script、Storyboard、Policy | `AudioRelease` |
| 剪辑与后期 | Production | EditTimeline、ClipBinding、字幕、混音、调色/特效意图 | Storyboard、Assets、Audio | `MasterTimelineRelease` |
| 质检与交付 | Distribution & Intelligence | QC Run、Export、Deliverable/Version、交付清单 | Timeline、Policy、DeliveryBrief | `DeliverableRelease` |
| 发布与反馈 | Distribution & Intelligence | Publication、ChannelVersion、Feedback、MetricDefinition | DeliverableRelease | Insights/Proposal |

### 3.1 内部模块隔离

Production 内部至少按以下模块组织：

```text
production/
├── visual-development
├── storyboard
├── media-production
├── audio-production
└── post-production
```

它们可以共享同一 Project DB 和 Unit of Work 基础设施，但每个模块拥有自己的 Application API、Repository、表前缀/Schema 约定、Command、Query 和事件。禁止通过共享 Repository 或跨模块 SQL 绕过公开能力。

只有出现独立权限、资源、部署、团队或复用需求并有测量证据时，才把内部模块提取为包、进程或服务。

## 4. Release 模型

Release 是“某阶段可供下游消费的一组不可变版本清单”，不是内容本身，也不是压缩文件。

### 4.1 通用 Release Envelope

每种 Release 使用类型化 Payload，并共享以下稳定语义：

- `releaseId`、`projectId`、`ownerModule`、`releaseSequence`；
- `schemaVersion`、`manifestHash`；
- `upstreamReleaseRefs[]`；
- `policyDecisionSnapshotRefs[]`；
- `createdBy/At`、`approvedBy/At`、`releasedBy/At`；
- `provenance`、变更摘要和兼容声明。

具体版本引用只存在于每类 Release 自己的类型化 Payload。不得用通用 `itemVersionRefs[]` 或无 Schema 的 `metadata: Record<string, unknown>` 代替业务角色明确的引用。

### 4.2 内容 Version、Release 与 Artifact

```text
Stable Identity
  └── Immutable Content Version
        ├── optional ArtifactRef
        └── included in one or more Release manifests
```

- Stable Identity 表示用户认知中的同一对象；
- Version 表示该对象一次不可变业务内容；
- Release 表示一个阶段交给下游的锁版集合；
- ArtifactRef 只表示文件字节；
- 相同 Version 可进入多个 Release；发布不会复制或转移对象所有权。

### 4.3 阶段 Release

| Release | 必备内容 |
|---|---|
| `DeliveryBriefRelease` | DeliveryClassificationVersion、内容形态、平台、结构/时长、比例、语言、质量、隐私、预算和交付规格 |
| `SourcePackageSnapshot` | SourceDocumentVersion、Source Canon、来源证据与权利引用 |
| `ScriptRelease` | NarrativeBaseline、NarrativeClassificationVersion、Script/RealizationVersion、Scene/Beat/Action/DialogueLine/Interaction/PerformanceBeat Version、认知/披露与连续性报告 |
| `VisualBibleRelease` | VisualClassificationVersion、StyleBibleVersion、Character/Location/Prop LookVersion、适用的叙事状态和连续性组 |
| `StoryboardRelease` | DirectingProfile、DramaticAnalysis、Staging/Coverage、ShotSequence/Item/ShotPlan、StoryboardPanel、Continuity、Editorial/Sound Intent、Timing/Animatic/Previs、规则报告、Workflow Binding 与上游绑定 |
| `ProductionAssetRelease` | 已采用 Shot AssetVersion、Take、技术规格、QA 和血缘 |
| `AudioRelease` | 锁定 DialoguePerformancePlan、已采用 Voice/ConversationTake、Music/SFX Version、Cue、混音前规格和发音词典版本 |
| `MasterTimelineRelease` | TimelineVersion、轨道/Clip/字幕/混音/调色绑定和时间基准 |
| `DeliverableRelease` | DeliverableVersion、导出配置、QC 报告、授权清单和内容哈希 |

### 4.4 Release 状态机

```text
draft -> in_review -> released -> superseded
                \-> rejected
released ---------------------> revoked
```

- `released` 后 manifest 和 payload 不可修改；
- 新内容通过新的 Release Sequence 替代旧 Release；
- `superseded` 保留历史且仍可复现旧下游；
- `revoked` 用于权利、安全或完整性问题，不物理删除；
- 下游开始任务时锁定 Release ID，不允许只保存“当前 Release”。

## 5. 状态语义分离

不同对象不能共用一组含糊状态。

### 5.1 工作对象评审状态

```text
draft -> proposed -> in_review -> approved
                    \-> changes_requested -> draft
                    \-> rejected
approved -> archived
```

这是用户工作流状态，不表示是否已进入 Release，也不表示下游是否需要重做。

### 5.2 Candidate 状态

```text
created -> validating -> qa_passed -> adopted
                         \-> qa_failed
created/qa_passed -----------------> rejected | archived
```

`adopted` 创建或选择一个新的业务 Version/Adoption 关系。一个 Candidate 最多被同一采用槽位采用一次，但其 Artifact 可以被其他业务对象显式复用。

### 5.3 依赖新鲜度

```text
current | stale | blocked | unknown
```

新鲜度是 `DependencyAssessment` 的派生结论，不是对旧 Version 或 Release 的原地修改。旧 Release 永远忠实描述当时锁定的内容；系统只是说明它相对某个新上游版本是否仍可使用。

## 6. 依赖与影响分析

### 6.1 VersionDependency

任何下游采用或 Release 必须登记实际使用的上游版本：

- `upstreamVersionRef`、`downstreamUsageRef`；
- `dependencyKind`：`structural`、`semantic`、`visual`、`timing`、`audio`、`rights`、`technical`；
- `selector`：使用全部对象还是某个字段/区间；
- `compatibilityPolicyVersion`；
- `createdFrom`：编译、采用、人工绑定或导入。

影响图由这些正式依赖构建，是可重建投影。投影丢失时可从 Release、CompiledPrompt、Adoption、Timeline Binding 和 Version 引用重建。

### 6.2 ChangeSet

上游采用新 Version 时，拥有模块产生类型化 `ChangeSet`：

- 被新增、修改、删除或重定向的稳定身份；
- 变化类别和字段路径；
- 世界时间、话语位置、场景/对白/帧区间；
- 是否破坏结构、视觉、时间、声音、权利或技术兼容；
- old/new VersionRef 与证据。

ChangeSet 是事实差异，不包含“所有下游必须怎么做”的跨域决策。

### 6.3 ImpactAssessment

下游拥有模块使用自己的兼容规则评估：

- `unaffected`：依赖选择器未命中；
- `compatible`：命中但无需重做；
- `review_required`：需要人工确认；
- `regeneration_required`：必须生成或编辑新候选；
- `blocked`：权利、安全或必要前置不满足。

ImpactAssessment 保存规则版本、理由、证据和评估时间。规则升级可重新评估，但不能重写旧评估历史。

### 6.4 最小影响示例

| 上游变化 | 默认影响 |
|---|---|
| 单句对白文本变化 | 对应 VoiceTake、SubtitleCue、口型和引用该句的 Timeline Clip |
| 对白打断/重叠/继续或 PerformanceBeat 变化 | 关系端点和 continuation 链命中的 Animatic Timing、Voice/ConversationTake、字幕、口型、Reaction Coverage 与 Timeline；不默认命中无关场景 |
| 角色伤势时间变化 | 命中该故事时间范围的 LookBinding、StoryboardFrame 和 Shot Asset |
| 地点空间结构变化 | 对应 Scene 的 ShotPlan、Storyboard 和已生成镜头；不影响无关场景 |
| Shot 时长变化 | Timeline、Music/SFX Cue 和字幕区间；不修改 ScriptRelease |
| 权利撤销 | 所有实际使用该来源/资产的 Release/Deliverable 进入 blocked/review |
| 结局结构变化 | 被 ChangeSet 命中的后半段 Plot/Scene、伏笔义务及其下游；不默认重做前半段 |

禁止仅以“上游 Release ID 改了”就把整个项目标为 stale。

## 7. Proposal 与反向协作

下游不能直接改写上游事实：

```text
Storyboard 发现动作不可拍
  -> ScriptChangeProposal
  -> Narrative 审核/修改/发布新 ScriptRelease
  -> Storyboard 执行 ImpactAssessment
```

Proposal 至少包含：目标拥有模块、目标 Stable ID/Version、建议变更、理由、证据、允许范围、预期影响和提出者。拒绝 Proposal 不删除记录；采用 Proposal 仍通过目标模块自己的 Command 和不变量。

## 8. 组合 UI 与写入路由

“故事与剧本”页面可以显示视觉缩略图、相关分镜、配音状态和下游影响，但这些来自组合 Read Model：

```text
Project Workbench Query
  = Narrative summary
  + Visual Development summary
  + Storyboard summary
  + Audio summary
  + Impact projection
```

点击“修改定妆”发送 Production Visual Development Command；点击“修改台词”发送 Narrative Command。Renderer 不根据当前页面猜测拥有者，不提交通用 `updateEntity`。

### 8.1 项目工作台导航

推荐稳定的一级工作区：

```text
项目与来源
故事与剧本
视觉开发
分镜与镜头
素材生产
配音与音频
剪辑与后期
质检与交付
发布与反馈
```

模块内部默认使用一致的工作区骨架：左侧对象/版本树，中间领域编辑器，右侧 AI/候选/属性面板，底部问题、影响和任务抽屉。具体模块可以替换中间编辑器，但不复制全局任务、版本和审批逻辑。

普通模式隐藏低频技术参数并使用安全默认值；专业模式展示 Prompt、模型、版本、Dependency 和 QC 细节。两种模式调用同一 Command/Query 和领域规则，不建立“简化版”第二业务流程。

### 8.2 跨模块导航

跨模块卡片必须携带 Stable ID、Version/Release 和目标工作区路由。例如从剧本场景打开定妆时，视觉模块收到锁定 `scriptSceneVersionRef`，而不是重新按名称搜索角色。用户返回上游时保留选择上下文，但任何未保存 UI 草稿不能成为下游输入。

## 9. 权利、审批与隐私贯穿链路

- 每次 Release 锁定适用的 PolicyDecisionSnapshot；
- 使用真人肖像、声音、原著、音乐、模型和外部 Provider 时登记具体 Usage；
- Provider、模型、费用、数据出境或授权范围越过已批准快照时重新审批；
- 权利撤销形成新事实和影响评估，不物理删除历史证据；
- 本地项目默认不把原稿、嵌入、Prompt 或媒体发送到云端；
- 导出清单包含每个实际采用资产的来源、授权和生成 Provenance。

## 10. 扩展与维护规则

新增模块或提取服务前必须证明至少一项：

- 具有独立且稳定的不变量与事实所有权；
- 需要独立权限或合规隔离；
- 需要不同资源/故障/部署边界；
- 有跨产品复用价值；
- 当前模块在变更频率、团队或性能上已形成可测量瓶颈。

不得因为 UI 出现一个新页面就创建 Bounded Context，也不得因为两个模块在同一个数据库中就共享表或实体。公共能力优先提取纯 Value Object、Port、Schema 或基础设施，不建立通用业务 `BaseEntity`、万能 Asset、万能 Release 或万能 Workflow。

## 11. 分阶段交付

### P0：可闭环剧本到粗剪

- DeliveryBriefRelease、ScriptRelease；
- VisualBible 的角色/地点最小版本；
- Storyboard 的 Scene-to-Shot 拆解；
- 单镜头 AssetCandidate/Adoption；
- DialogueLine/Interaction/PerformanceBeat-to-DialoguePerformancePlan-to-VoiceTake；
- 最小 Timeline 和字幕；
- Release/VersionDependency/ImpactAssessment；
- 技术 QC 与本地导出。

### P1：专业连续性和生产控制

- Look/Voice/Location 连续性组；
- 多候选局部采用、批量生成和资源调度；
- 音乐、SFX、混音、调色和复杂字幕；
- 权利清单、审批、审片和多语言；
- 质量基准与 A/B 评测。

### P2：协作、发布与规模化

- 多人角色/审批、评论和冲突协调；
- 远端 Worker 与多设备协作；
- 多渠道发布、反馈与效果分析；
- 排期、预算和组合级生产优化。

P0 仍按纵向切片逐步实现，不能一次预建所有空表和空模块。
