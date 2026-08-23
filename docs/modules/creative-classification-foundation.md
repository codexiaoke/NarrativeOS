# 创作分类基础

状态：Accepted

本文记录 ADR-0014 建立、ADR-0015 收口后的创作分类基础。当前实现提供内置 P0 词汇、正式 DeliveryClassificationVersion、Source/Target Narrative 分类版本、变更影响和最小 UI；Visual 分类版本与 Prompt/Release 锁版仍属于后续任务。

## 1. 当前职责

- 发布并锁定 `nos.core.creative:v1` Vocabulary Release；
- 以稳定 namespaced Term ID 表达 Delivery Content Form、Story Era、World Mode、Genre、Setting、Tone 和 Visual Medium；
- 由 Workspace & Project 创建并拥有锁定 Vocabulary Release 的正式 `DeliveryClassificationVersion`；
- 按 CanonScope 创建不可变 `NarrativeClassificationVersion`，Source Canon 与 Target Canon 独立维护当前绑定；
- 用户直接确认后形成 `accepted / user-confirmed` 正式版本；AI、Preset 和自动分类尚未接入，未来只能先形成 Proposal；
- 分类变化创建 `ClassificationChangeSet` 与 `ImpactAssessment`，只记录实际维度和最小复核范围；
- 通过“创作分类档案”展示正式 Delivery 版本、Narrative 分类和 Visual `not_configured` 状态。

## 2. 所有权与组合查询

```text
Workspace & Project
  -> DeliveryClassificationVersion / Current Binding（可写）

Narrative CanonScope
  -> NarrativeClassificationVersion / Current Binding（可写）

Production Visual Development
  -> not_configured（本切片不写）

Kernel Query Composer
  -> CreativeClassificationSnapshot（只读、带 hash）
```

`creativeClassification.getSnapshot` 只组合公开结果，不建立跨上下文可写 Aggregate。`narrative.setClassification` 是唯一分类写命令；Renderer、Main、Preload、Agent 或插件不能直接写表。

## 3. Vocabulary Release

内置 Release 包含 ADR-0014 P0 的七个维度。每个 Term Definition 持久化：

- 稳定 `termId`、`dimensionId`、`canonicalKey` 和拥有上下文；
- 中文 label、description、aliases；
- status、broader 和 replacement 关系；
- Vocabulary Release、Schema Version 和内容哈希。

启动和读取时验证严格 DTO、内容哈希与无环 taxonomy。已发布 v1 是 migration 的不可变输入；后续词汇新增、重命名、弃用或 replacement 必须使用新 Release 和新 migration，不能修改 v1。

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

本切片不直接修改 Story Bible、Prompt、Asset 或 Release 新鲜度，也不会因为版本号变化全量 stale。真实 `VersionDependency` 消费在后续下游切片实现。

## 6. Schema 与迁移

Project migration `0006_project_creative_classification` 新增：

- Vocabulary Release、Term identity/version、broader 和 replacement 表；
- Narrative 分类 version、secondary genre、setting、tone 和 current binding；
- ChangeSet/change item、ImpactAssessment/impact item；
- 独立幂等回执、Audit 和 Outbox。

打开 `0005` 项目时，Kernel 先在项目包外创建 `before-0006_project_creative_classification` 一致性备份，再新增 Schema 和内置词汇。`0007_project_delivery_classification` 随后建立正式 Delivery Version、当前 Binding、Audit 和 Outbox。旧研究期 Content Form 明确重置为 `nos.delivery.form.unspecified`，不会映射或推断 Narrative/Visual；迁移前创建 `before-0007_project_delivery_classification` 外部备份。

## 7. UI 与协议

- `creativeClassification.getSnapshot`：返回正式 Delivery Version、Vocabulary Release、Source/Target 当前分类、Visual `not_configured` 和组合 hash；
- `narrative.setClassification`：创建正式 Narrative 分类版本并返回 ChangeSet/ImpactAssessment；
- 项目创建向导仍只采集 Delivery 信息；
- 故事工作台明确显示“目标故事”与“原作来源”，允许分别选择时代、世界、主/辅助题材、场域和基调；
- UI 明示 `dynamic_comic` Delivery Term 不会暗推 2D、动漫风格、时代或题材。

正式 Delivery 契约是协议 v4 的破坏性变化；Main、Preload 与 Kernel 双边严格校验，不保留旧 Payload、别名或兼容投影。

## 8. 后续边界

- Workspace & Project：Delivery 更新 Command、ChangeSet/ImpactAssessment、Delivery Variant 和设置拆分；
- Production：`VisualClassificationVersion`、VisualBible 和媒介/风格 UI；
- Narrative：StoryDesignVersion 锁定 Target 分类、Source 自动分类 Proposal/证据；
- Prompt/Execution：ContextSnapshot、CompiledPrompt、GenerationRun 和 Release 锁定；
- 平台：真实 VersionDependency、下游 stale/review 投影、Vocabulary 升级和项目自定义 Term。
