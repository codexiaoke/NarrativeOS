# TASK-0027 以正式 Delivery Classification 收口项目交付模型

状态：Completed

## 1. Goal

彻底删除运行时 `ProjectBaseline.contentType` 与兼容投影，让项目创建、持久化、公共协议和创作分类快照只使用正式 `DeliveryClassificationVersion`。

## 2. Source requirements

- RPD 章节或需求 ID：项目创建、生产基线、创作分类与交付目标；
- Accepted ADR：ADR-0003、ADR-0004、ADR-0005、ADR-0015；
- 模块文档：`docs/modules/workspace-project.md`、`docs/modules/creative-classification-foundation.md`；
- 关联 Issue/Task：TASK-0019、TASK-0025、TASK-0026；用户确认项目尚未上线，不需要旧 `contentType` 兼容。

## 3. Context

TASK-0026 为遵守当时的 ADR-0014，保留了七值 `ProjectContentType` 并在 CreativeClassificationSnapshot 中提供只读映射。项目仍处研究阶段，没有真实用户兼容需求。ADR-0015 已取代 ADR-0014，要求删除双模型，以 Workspace & Project 拥有的正式 DeliveryClassificationVersion 作为唯一交付事实。

### 3.1 上游设计就绪检查

- [x] Delivery Content Form 与 Narrative Era/Genre/Setting、Visual Medium 保持正交；
- [x] DeliveryClassificationVersion 的事实所有者和唯一写入者是 Workspace & Project；
- [x] Content Form 使用稳定 namespaced Term ID，正式版本锁定 `nos.core.creative:v1`；
- [x] Delivery Current 由项目 Binding 表达；多 Variant 属于后续切片，当前只有项目默认；
- [x] 明确不兼容旧公共协议；已提交 migration 不修改，新 migration 把旧 Content Form 重置为 `unspecified`；
- [x] Delivery 变化将影响实现结构、时长、Storyboard、Timeline、Prompt 和 QC，但本切片仅建立 v1，不自动改写下游；
- [x] 破坏性架构变化已由 Accepted ADR-0015 批准，并由本 Task Spec 限定实现范围。

## 4. In scope

- 删除 `ProjectContentType`、`ProjectBaseline`、contentType compatibility mapping 和相关公共字段；
- 新增严格 `DeliveryClassificationSelection` / `DeliveryClassificationVersion` 契约，Content Form 只接受核心 Delivery Term；
- 项目创建直接提交 Delivery Selection，并返回锁定 Vocabulary Release 的 v1；
- Workspace 创建意图、Project 当前 Binding、Audit 和 Outbox 使用正式 Delivery 版本身份；
- 新 Workspace/Project migration 重建旧运行时表，不修改已提交 migration；
- 已有研究项目的旧 Content Form 统一重置为 `nos.delivery.form.unspecified`，其余正交设置保留；
- CreativeClassificationSnapshot 直接组合正式 Delivery Version；
- 项目创建 UI、分类档案、Main/Preload、打包 smoke 和相关测试切换到新契约；
- 升级 Kernel 协议版本并同步架构/模块文档。

## 5. Out of scope

- Delivery 分类更新 Command、版本 Diff、ChangeSet 和 ImpactAssessment；
- 多 Delivery Variant、受众/内容等级、发布规格或 DeliveryPreset；
- VisualClassificationVersion；
- 将权利/隐私字段迁入独立 Governance 上下文；
- 兼容旧 Renderer、旧 Kernel、旧 Payload 或恢复旧 `contentType` 选择；
- 修改、压缩或重写 `0001`–`0006` migration 和既有 Git 历史。

## 6. Architecture constraints

- DeliveryClassificationVersion 是 Content Form 唯一事实，禁止同时保留旧枚举或映射；
- Vocabulary Release 和 Content Form Term 必须以复合外键锁定；
- Renderer 只提交稳定 Term ID，Main/Preload/Kernel 双边运行时校验；
- Project 当前 Delivery Binding 必须通过项目所有权复合外键约束；
- 迁移不读取旧 `content_type` 的值决定新 Term，不推断 Narrative 或 Visual；
- 旧研究项目升级前仍创建项目外备份；
- Classification Snapshot 保持跨上下文只读，不能成为可写 Aggregate。

## 7. Acceptance criteria

- [x] 全仓运行时代码、公共 DTO、新 Schema 和 UI 不再存在 `contentType` / `ProjectContentType`；历史 migration、Superseded ADR 和已完成 Task 记录除外；
- [x] 新建项目以 `nos.delivery.form.*` Term 创建唯一 DeliveryClassificationVersion v1，并由 ProjectDetails 和 Snapshot 原样返回；
- [x] Content Form 错维度、未知 Term、旧 `dynamic-comic` 字符串和额外 `contentType` 字段均被严格拒绝；
- [x] 项目创建幂等重放返回同一 Delivery Version，不同 Delivery 意图发生冲突；
- [x] 新 migration 在空库和旧研究库上成功，旧 Content Form 统一变为 `unspecified`，其他设置保留并产生外部备份；
- [x] CreativeClassificationSnapshot 不包含 `source`、`inferredDimensionIds` 或旧值，只包含正式 Delivery Version；
- [x] UI 仍可创建广告、动态漫画、影视预演、互动故事、短剧、故事视频和未确定项目，但提交的是稳定 Term ID；
- [x] `dynamic_comic` 只表达 Delivery Content Form，Narrative/Visual 不被推断或写入；
- [x] 协议版本、Main/Preload/Kernel、Renderer 测试和打包态 smoke 全部使用破坏性新契约。

## 8. Allowed changes

- 允许修改：`packages/contracts`、`apps/kernel`、`apps/desktop`、相关测试和 `docs/`；
- 允许新增：严格递增 Workspace/Project migration、Delivery 领域/持久化辅助类型和迁移测试。

## 9. Forbidden changes

- 不允许修改：已有 migration SQL、已完成 Task 内容、`.codegraph/`、`NarrativeOS_功能需求明细.md` 和无关模块；
- 不允许引入：兼容解析、旧值别名、跨上下文 Delivery 写入、Visual/Narrative 自动推断、新生产依赖或历史重写。

## 10. Validation

- 单元测试：Delivery Selection/Version、Content Form 维度、项目意图规范化与幂等指纹；
- 契约/集成测试：严格 Zod、Workspace/Project 真实 SQLite、空库、旧库 migration、备份、Binding/Audit/Outbox 和 Snapshot；
- 类型与静态检查：全仓 typecheck、lint、受影响路径 Prettier、`git diff --check`；
- 构建或冒烟测试：Electron package 与打包态项目创建/Delivery Snapshot；
- 人工验收：项目向导和创作分类档案只显示稳定 Delivery Term 的中文标签。

## 11. Data, security and migration

- 数据变更：新增 Workspace `0003` 和 Project `0007` migration；重建旧创建意图/项目设置运行时表，旧 Content Form 不映射并重置为 `unspecified`；迁移前沿用项目外备份；
- 权限/隐私影响：None；仍只由 Kernel 在项目范围写入，不新增正文、路径、密钥或外部数据；
- 回退方案：代码可按 Commit 回退；数据库已迁移后不支持旧应用写入，可从 migration backup 恢复研究库副本。

## 12. Open questions

None。Delivery 更新、Variant 和 Governance 字段拆分均已明确留给后续 Task。

## 13. Completion evidence

- 修改摘要：删除运行时和公共协议中的旧 Project Baseline Content Form 模型；新增严格 Delivery Selection/Version 契约、协议 v4、Workspace `0003` 与 Project `0007` migration、当前 Binding/Audit/Outbox、正式 Snapshot 组合和稳定 Term ID 项目向导；旧研究数据升级时只保留正交设置并把 Content Form 重置为 `unspecified`。
- 验收映射：Contract/Domain 测试覆盖旧值、错 Term 和额外字段拒绝；真实 SQLite 集成测试覆盖新建 v1、幂等、所有权约束、v1/v2/v6 升级、外部备份、旧 Content Form 重置与 Audit/Outbox；Renderer/Main/Preload 和打包态 smoke 覆盖协议 v4 与正式 Delivery Snapshot。
- 执行的验证及结果：`pnpm typecheck`、`pnpm lint`、`pnpm test`（18 files / 83 tests）、`pnpm exec prettier --check apps packages docs`、`git diff --check`、`pnpm smoke` 全部通过；smoke 内 Electron Forge production package 成功，并以 `protocolVersion: 4` 完成项目、Artifact、Narrative 和 Classification 流程。首次独立 `pnpm package` 在下载原生依赖时网络超时，随后 smoke 内重试打包成功。
- 未执行验证和原因：无。
- 已知限制：Delivery 更新 Command、ChangeSet/ImpactAssessment、多 Variant、VisualClassificationVersion 和 Governance 字段拆分仍按 Out of scope 留给后续 Task。
- Commit：`a116143`、`42648da`、`3c877ab`、`ba278bc`，以及本 Task 归档提交。
