# 创作分类基础

状态：Accepted

本文记录 ADR-0014 建立、ADR-0015 收口后的创作分类基础。当前实现提供正式 DeliveryClassificationVersion、Source/Target NarrativeClassificationVersion、Production-owned VisualClassificationVersion、各自的不可变词汇 Release、变更影响，以及故事创作设定和视觉开发工作台。Brief Analyst 已能基于锁定词汇提出 Target Narrative Classification 候选；Visual Bible 锁版仍属于后续任务。

## 1. 当前职责

- 发布并锁定 `nos.core.creative:v1` 与独立的 `nos.core.visual:v1` Vocabulary Release；
- 以稳定 namespaced Term ID 表达 Delivery Content Form、Story Era、World Mode、Genre、Setting、Tone，以及六个 Production-owned Visual 维度；
- 由 Workspace & Project 创建并拥有锁定 Vocabulary Release 的正式 `DeliveryClassificationVersion`；
- 按 CanonScope 创建不可变 `NarrativeClassificationVersion`，Source Canon 与 Target Canon 独立维护当前绑定；
- 用户直接确认，或显式采用 Brief Analyst 候选后，形成 `accepted / user-confirmed` 正式版本；AI 输出始终先保持 Candidate 身份；
- 分类变化创建 `ClassificationChangeSet` 与 `ImpactAssessment`，只记录实际维度和最小复核范围；
- 用户基于当前 DeliveryBriefRelease 与 ScriptRelease 显式确认不可变 VisualClassificationVersion，并保存两项实际依赖；
- 通过“创作分类档案”展示正式 Delivery、Narrative 和 Visual 当前/历史版本；未确认 Visual 时显式返回 `not_configured`。

## 2. 所有权与组合查询

```text
Workspace & Project
  -> DeliveryClassificationVersion / Current Binding（可写）

Narrative CanonScope
  -> NarrativeClassificationVersion / Current Binding（可写）

Production Visual Development
  -> VisualClassificationVersion / Current Binding（可写）

Kernel Query Composer
  -> CreativeClassificationSnapshot（只读、带 hash）
```

`creativeClassification.getSnapshot` 只组合公开结果，不建立跨上下文可写 Aggregate。`narrative.setClassification` 与 `production.setVisualClassification` 分别是所属上下文的正式写命令；Renderer、Main、Preload、Agent 或插件不能直接写表。

## 3. Vocabulary Release

`nos.core.creative:v1` 保留 Delivery/Narrative 和历史 Visual Medium 词汇；`nos.core.visual:v1` 由 Production 独立发布 Visual Medium、Style Family、Render Technique、Motion Style、Realism Level 与 Palette Mood 六维词汇。每个 Term Definition 持久化：

- 稳定 `termId`、`dimensionId`、`canonicalKey` 和拥有上下文；
- 中文 label、description、aliases；
- status、broader 和 replacement 关系；
- Vocabulary Release、Schema Version 和内容哈希。

启动和读取时验证严格 DTO、内容哈希与无环 taxonomy。两个已发布 v1 都是 migration 的不可变输入；后续词汇新增、重命名、弃用或 replacement 必须使用新 Release 和新 migration，不能修改 v1。Delivery 的 `dynamic_comic` 或 `animation` 不推断任何 Visual Term。

## 4. Narrative 分类写入

命令 `narrative.setClassification` 包含：

- Project、CanonScope 和锁定 Vocabulary Release；
- Story Era、World Mode、至多一个 Primary Genre、去重 Secondary Genre、Setting 和 Tone；
- `expectedCurrentVersionId` 乐观并发条件；
- 幂等键和确认理由。

领域层在事务前验证 Term 已发布且属于正确维度；数据库事务再次验证 CanonScope 所有权与当前版本。相同幂等键和相同规范化意图返回原始结果版本；复用键提交不同意图、错维度 Term、重复题材、无实际变化或过期版本均返回稳定错误。

Source Work 登记后获得独立 Source Canon，因此“古代奇幻原作”和“当代现实都市目标改编”可以在同一 NarrativeProject 中同时存在，任何一方更新都不会覆盖另一方。

## 5. ChangeSet 与 ImpactAssessment

每个正式版本保存旧/新分类版本、实际变化维度和 old/new Term 集。影响规则当前只产生可追溯复核记录：

- Era/World：StoryDesign、StoryBaseline、角色、地点、场景、Prompt 和视觉开发 review；
- Genre：剧情/高潮、戏剧义务和 Prompt review；
- Setting：命中的地点、场景、检索和视觉开发 review；
- Tone：Prompt 和音画基调 advisory。
- Visual Medium：Visual Bible、Storyboard、Workflow、Asset 与 QC review；
- Style/Render/Realism：Visual Bible、Prompt、Workflow、Asset 与 QC review；
- Motion：Storyboard、Workflow、Asset 与 QC review；Palette Mood 只产生 Visual Bible、Prompt、Asset 与 QC advisory。

分类命令不直接修改 Story Bible、Prompt、Asset 或 Release 新鲜度，也不会因为版本号变化全量 stale。Visual Version 已保存对两个上游 Release 的实际依赖；TASK-0037 起由下游资产继续锁定这些正式版本。

## 6. Schema 与迁移

Project migration `0006_project_creative_classification` 新增：

- Vocabulary Release、Term identity/version、broader 和 replacement 表；
- Narrative 分类 version、secondary genre、setting、tone 和 current binding；
- ChangeSet/change item、ImpactAssessment/impact item；
- 独立幂等回执、Audit 和 Outbox。

打开 `0005` 项目时，Kernel 先在项目包外创建 `before-0006_project_creative_classification` 一致性备份，再新增 Schema 和内置词汇。`0007_project_delivery_classification` 随后建立正式 Delivery Version、当前 Binding、Audit 和 Outbox。旧研究期 Content Form 明确重置为 `nos.delivery.form.unspecified`，不会映射或推断 Narrative/Visual；迁移前创建 `before-0007_project_delivery_classification` 外部备份。

Project migration `0014_project_visual_classification` 追加独立 Visual Vocabulary、VisualClassification identity/version、六维 selection、当前 Binding、Release dependencies、ChangeSet、ImpactAssessment、Command receipt、Audit 和 Outbox。打开 `0013` 项目前先在项目包外创建 `before-0014_project_visual_classification` 一致性备份；升级后不伪造 Visual 版本。

## 7. UI 与协议

- `creativeClassification.getSnapshot`：返回正式 Delivery Version、Source/Target 当前分类、Visual `not_configured` 或当前 Visual Version/Release，以及组合 hash；
- `narrative.setClassification`：创建正式 Narrative 分类版本并返回 ChangeSet/ImpactAssessment；
- `production.setVisualClassification`：基于当前 DeliveryBriefRelease/ScriptRelease 显式确认六维 Visual Version；
- `production.getVisualClassification`：读取当前/历史 Visual Version、上游依赖、ChangeSet 和 ImpactAssessment；
- 项目创建向导仍只采集 Delivery 信息；
- 故事工作台的创作设定阶段按创作模式、正典边界、故事分类和本体约束组织；只允许编辑当前 Target Canon 的时代、世界、主/辅助题材、场域和基调；
- Brief Analyst 锁定 Delivery 摘要、Source/Target Canon、当前 Target 分类与 Vocabulary Release，输出结构化候选、理由和待确认问题；采用复用 `narrative.setClassification` 的版本、影响和审计语义，拒绝/取消/失败不改变正式分类；
- UI 明示 `dynamic_comic` Delivery Term 不会暗推 2D、动漫风格、时代或题材，并要求用户在上游 Release 就绪后逐维确认。

当前 Creative Brief Conversation 契约将协议提升到 v23；Main、Preload 与 Kernel 双边严格校验，不暴露通用 IPC 或密钥。故事工作台右侧不提供 Provider 表单，只显示持久化 Q&A 消息流和底部输入/发送/停止；Provider 凭据继续由设置页和 Main Credential Broker 管理，项目 `local-only` 策略强制使用本机执行。

## 8. 后续边界

- Workspace & Project：Delivery 更新 Command、ChangeSet/ImpactAssessment、Delivery Variant 和设置拆分；
- Production：VisualBibleRelease、Character/Location/Prop Look、参考 Artifact 和连续性绑定；
- Narrative：StoryDesignVersion 锁定 Target 分类、Source 自动分类 Proposal/证据；
- Prompt/Execution：ContextSnapshot、CompiledPrompt、GenerationRun 和 Release 锁定；
- 平台：真实 VersionDependency、下游 stale/review 投影、Vocabulary 升级和项目自定义 Term。
