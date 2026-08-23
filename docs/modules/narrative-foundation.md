# 格式中立 Narrative 基础

状态：Accepted

本页记录 ADR-0006、ADR-0010 与 ADR-0011 的 Narrative 基础纵向切片。当前实现建立故事身份、正典范围、不可变版本血缘和项目锁定的内置 Ontology Release；不进行正文解析、事实提取、知识图谱投影或向量检索。

## 1. 当前职责

- 显式初始化 `original` 或 `adaptation` NarrativeProject；
- 创建唯一 Target Canon、StoryDesignVersion 1、空事实 StoryBaseline 1、默认主分支和显式 `core:narrative:v1` Ontology Binding；
- 改编项目把活动 TXT、Markdown 或 PDF 登记为 SourceWork、独立 Source Canon 和 SourceDocumentVersion；
- 原创项目把活动文档登记为 Target Canon 下的 screenplay/prose NarrativeRealizationVersion，并锁定当前 StoryBaseline；
- 通过有界 Overview 查询恢复模式、正典范围、设计、基线、来源和实现版本；
- 按 Source/Target Canon 独立维护当前 NarrativeClassificationVersion，并锁定 `nos.core.creative:v1`；
- 分类正式变更保存 ChangeSet、ImpactAssessment、Audit 和 Outbox，不自动写入 Story Bible；
- 发布不可变 `core:narrative:v1` Type/Field/Relation Definition，以稳定 namespaced ID、domain/range、逆关系、基数、时间性、冲突策略和内容哈希约束后续事实写入；
- `StoryBaseline`、`NarrativeProject` 和当前 `ProjectOntologyBinding` 必须解析到同一 Release，读取时校验引用图和内容完整性；
- 为每个写命令保存幂等意图，并在同一 SQLite 短事务写正式状态、Audit 与 Outbox。

改编项目当前不能登记目标实现，因为 `AdaptationPlanVersion` 尚未进入实现范围。来源文档不会自动成为 Target Canon，也不会自动生成角色、事实、章节或情节。

## 2. 上下文边界

```text
Renderer 故事与剧本页面
  -> Preload narrative.initialize/getOverview/getOntology/registerSourceDocument/registerTargetRealization
  -> Main 具名 IPC
  -> Production Kernel Command/Query Bus
  -> NarrativeService
     -> Artifact 公开 Application API（只解析活动、无路径 ArtifactRef）
     -> Narrative Repository -> Project DB
```

- Narrative 不读取 Artifact 表、对象 Store 或相对路径；
- Artifact 仍拥有文件技术生命周期，Narrative 只保存登记时的不可变技术快照；
- Renderer 不接收正文、绝对/相对路径、数据库行或通用 IPC；
- 已登记版本可继续引用后来被移除的 Artifact，但被移除 Artifact 不能用于新登记；
- 相同字节或哈希不等于同一个 SourceWork 或 NarrativeRealization，业务身份始终使用独立 UUID。

## 3. 持久化模型

Project DB 迁移 `0005_project_format_neutral_narrative` 新增：

- `narrative_projects`：项目级 Narrative 身份、原创/改编模式和当前版本指针；
- `canon_scopes`：互相隔离的 `source/target` 正典范围；
- `story_design_versions` 与 `story_baselines`：不可变设计和故事基线；首个基线只表达空事实锁定范围；
- `source_works` 与 `source_document_versions`：来源业务身份、独立 Source Canon 和 ArtifactRef 快照；
- `narrative_realizations` 与 `narrative_realization_versions`：格式中立实现身份、版本和锁定的 StoryBaseline；
- `narrative_commands`：命令、意图指纹和幂等键；
- `narrative_audit_log` 与 `narrative_outbox`：`NarrativeInitialized`、`SourceDocumentRegistered`、`TargetRealizationRegistered` 事件。

版本快照仅保存 `artifactId/storeId/sha256/byteSize/mediaType/displayName`，不保存路径或正文。列表按创建时间倒序和稳定 ID 排序，上限 100。

迁移 `0006_project_creative_classification` 在不修改 `0005` 的前提下新增内置 Vocabulary、Source/Target Narrative 分类版本/绑定、幂等回执、ChangeSet、ImpactAssessment、Audit 和 Outbox。正式 Delivery 由 Workspace & Project 的 `0007` 迁移拥有；详细组合规则见 `creative-classification-foundation.md`。

迁移 `0008_project_narrative_ontology_release` 发布 `core:narrative:v1`：

- `narrative_ontology_releases` 及 Type/Field/Relation、domain/range 表保存不可变定义和内容哈希；
- `narrative_ontology_binding_versions` 与 `narrative_ontology_bindings` 保存 NarrativeProject 的版本化当前绑定；
- `narrative_ontology_audit_log` 与 `narrative_ontology_outbox` 保存同事务的 `OntologyReleaseBound`；
- 新初始化创建唯一 Binding；已有 NarrativeProject 显式绑定其已声明的 Release；未初始化项目不会生成 NarrativeProject 或 Binding。

Ontology Definition 是允许写入哪些叙事事实的 Schema，不是 Creative Classification Term，也不是项目 Story Bible 事实。Migration seed、运行时查询和完整性测试共用同一 TypeScript 定义源，禁止在已发布 Release 上原地修改标签或语义。

## 4. 公开操作

- `narrative.initialize` Command：建立原创或改编故事基线；
- `narrative.getOverview` Query：未初始化时返回 `null`，初始化后返回完整的有界版本概览；
- `narrative.getOntology` Query：未初始化时返回稳定 `not_initialized`，初始化后返回项目 Binding 和严格、有界、确定排序的 Release Snapshot；
- `narrative.registerSourceDocument` Command：仅允许改编项目登记来源文档；
- `narrative.registerTargetRealization` Command：仅允许原创项目登记目标 screenplay/prose 实现。
- `narrative.setClassification` Command：按 CanonScope 确认不可变 Narrative 分类版本，使用幂等与乐观并发；
- `creativeClassification.getSnapshot` Query：组合正式 Delivery Version、Narrative 分类、Vocabulary 和 Visual 未配置状态。

同一幂等键重放相同意图返回当前稳定 Overview，不重复正式记录或事件；复用该键提交不同意图返回 `CONFLICT`。

## 5. 迁移与恢复

- 旧项目打开时在 Workspace 的项目外备份目录创建 `before-0005_project_format_neutral_narrative` 一致性备份；
- `0007` 项目升级 Ontology Schema 前创建 `before-0008_project_narrative_ontology_release` 外部一致性备份；
- 备份清单包含数据库、项目 Manifest 和已有 Artifact 对象清单；
- 新旧项目都会获得空 Narrative 表，但不会隐式初始化 Narrative；
- Kernel 重启后通过 Project DB 恢复 Overview，React 状态、检索索引和 Artifact 队列都不是真源。

## 6. 后续演进边界

后续任务将分别加入 StoryEntity、StoryAssertion/FactChangeSet、时态图、角色认知、来源解析与 ClassificationProposal、AdaptationPlanVersion、StoryDesign 分类锁版、混合检索以及正文/Scene/Beat 编辑。任何模型抽取或检索结果都必须先保持 Proposal 身份，经明确命令接受后才能进入正式分类或 Target StoryBaseline。

## 7. 验证入口

- Contract 测试覆盖严格命令、Ontology Snapshot 和无路径 ArtifactRef；
- 真实 SQLite 集成测试覆盖原创/改编初始化、幂等、Source/Target 隔离、活动 Artifact 守卫、Ontology Binding/完整性、`0007` 升级备份、不可变版本、审计/Outbox 和重启恢复；
- Main 与 Preload 测试覆盖具名能力和运行时校验；
- Renderer 测试覆盖未初始化、初始化、Ontology Release 计数、活动文档选择、目标实现登记和正典边界提示；
- Packaging smoke 创建原创 Narrative、查询 Ontology、登记 screenplay 实现并重新查询 Overview。
