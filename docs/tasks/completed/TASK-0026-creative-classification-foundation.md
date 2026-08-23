# TASK-0026 实现创作分类基础纵向切片

状态：Done

## 1. Goal

在不改变现有 `ProjectBaseline.contentType` 语义的前提下，交付可运行的核心词汇、Source/Target Narrative 分类版本、兼容映射、变更影响追踪和最小分类 UI。

## 2. Source requirements

- RPD 章节或需求 ID：项目基线、故事设计、改编、视觉和 Prompt 分类需求；
- Accepted ADR：ADR-0003、ADR-0004、ADR-0005、ADR-0010、ADR-0012、ADR-0013、ADR-0014；
- 模块文档：`docs/modules/workspace-project.md`、`docs/modules/narrative-foundation.md`；
- 架构文档：`docs/architecture/creative-classification-system.md`、`narrative-design-and-memory.md`、`narrative-ontology-and-contracts.md`、`modular-content-production-system.md`；
- 关联 Issue/Task：TASK-0019、TASK-0023、TASK-0025；基础设计 Commit `dbed504`、`83e8aae`、`6ec2eab`。

## 3. Context

现有 `ProjectBaseline.contentType` 已在 Workspace 创建意图、Project 设置快照、公共协议和 UI 中稳定表达交付形态，但尚未映射到受控 Content Form Term。Narrative 已实现独立 Source Canon 与 Target Canon，但没有 Vocabulary Release、NarrativeClassificationVersion、分类当前绑定或变更影响记录。若继续在 `contentType` 中加入时代、题材、场域或视觉媒介，将违反 ADR-0014 并产生错误互斥。

## 4. In scope

- 内置不可变 P0 Vocabulary Release、稳定 namespaced Term ID、维度、标签、别名、状态、层级和 replacement 契约；
- `ProjectContentType` 到 Delivery Content Form Term 的一对一只读兼容映射，不推断 Narrative 或 Visual 分类；
- 按 CanonScope 创建不可变 NarrativeClassificationVersion，并维护每个 Source/Target Canon 的独立当前绑定；
- Story Era、World Mode、Primary/Secondary Genre、Setting 和 Tone 的运行时与领域校验；
- 用户直接确认分类的 Command、分类概览 Query、幂等、乐观并发、Audit、Outbox、ClassificationChangeSet 和 ImpactAssessment；
- 新 Project migration、旧项目升级备份和迁移验证；
- “故事与剧本”工作台中的最小 Source/Target 分类编辑与版本/影响展示；
- 在 AI 开发流程与 Task Spec 模板中固化上游设计就绪检查；
- 更新受影响模块文档和后续切片边界。

## 5. Out of scope

- 完整 DeliveryClassificationVersion、Delivery Variant 编辑或 Workspace 设置更新；
- VisualClassificationVersion、VisualBible、Production 分类写入和视觉分类 UI；
- CreativePreset、题材包、项目自定义词汇、AI ClassificationProposal 或自动采用；
- Prompt、GenerationRun、ScriptRelease 或其他 Release 的真实锁版；
- 自动修改 Story Bible、StoryDesign、角色、世界规则、视觉事实或下游资产；
- 通用词汇治理后台、第三方分类映射和完整行业词库。

## 6. Architecture constraints

- `contentType` 继续只表达 Delivery Content Form，保留七个旧值和原协议语义；
- Narrative 分类由 Narrative 拥有，并以 CanonScope 隔离 Source 与 Target；
- 内置 Term 使用稳定 namespaced ID，正式分类锁定不可变 Vocabulary Release；
- 分类只影响后续模板、Prompt、检索、诊断和设计约束，不写入 Story Bible 事实；
- 用户命令可以直接形成正式版本；Preset/AI 若以后接入只能先形成 Proposal；
- 分类变化创建类型化 ChangeSet 与 ImpactAssessment，不以新版本号自动全量 stale；
- Renderer 只通过具名 Preload 能力调用 Kernel Command/Query；
- 已提交 migration 不修改，新 Schema 使用严格递增 migration 与项目外备份。

### 上游设计就绪检查

- [x] 用户概念已拆成 Delivery Content Form、Narrative Story Era / World Mode / Genre / Setting / Tone、Visual Medium 等正交维度，没有建立混合枚举；
- [x] 事实所有者分别为 Workspace & Project、Narrative、Production Visual Development；本切片只写 Narrative 所有的版本；
- [x] 核心 Term 使用 namespaced 稳定 `termId`，正式版本锁定不可变 Vocabulary Release；
- [x] Source Canon、Target Canon 和未来 Visual Current 需要隔离；当前以 CanonScope 分别绑定；
- [x] `contentType` 保持七个旧值，通过只读兼容映射接入，旧项目由新 migration + 项目外备份升级；
- [x] Prompt、AI、记忆、媒体生产与下游资产影响由 ChangeSet / ImpactAssessment 显式记录，不自动写事实；
- [x] 重大多上下文决策已由 ADR-0014 接受，本实现先由 TASK-0026 限定垂直切片。

## 7. Acceptance criteria

- [x] 旧七种 `ProjectContentType` 一对一映射到 `nos.delivery.form.*`，`dynamic-comic` 不产生 Visual Medium、Era、Genre 或 Setting；
- [x] 内置 Vocabulary Release 能以严格契约读取，Term ID、维度和 Release 锁定可验证，核心 taxonomy 无环；
- [x] Target Canon 和每个 Source Canon 可分别保存和读取当前 Narrative 分类，互不覆盖；
- [x] “原作古代/奇幻”和“目标当代/现实/都市商战”可在同一改编项目中同时存在；
- [x] Primary Genre 至多一个，Secondary 去重且不与 Primary 重复，Term 维度错配和未知 Term 被拒绝；
- [x] 相同幂等键重放相同意图不重复写入，不同意图冲突；过期 `expectedCurrentVersionId` 被拒绝；
- [x] 分类更新生成不可变新版本、ChangeSet、最小范围 ImpactAssessment、Audit 和 Outbox；
- [x] 旧 `0005` 项目升级到新 migration 时保留 contentType/Narrative 数据并创建项目外一致性备份；
- [x] UI 清楚标明目标故事与原作来源，支持正式确认、显示版本和影响，不展示或推断未配置 Visual 分类；
- [x] 公共请求/响应严格运行时校验，Renderer/Main/Preload/Kernel 均使用具名操作；
- [x] AI 流程在核心概念未完成正交维度、所有权、版本、source/target/current、迁移兼容和下游影响检查时阻止直接落 Schema/公共 contract。

## 8. Allowed changes

- 允许修改：`apps/kernel`、`apps/desktop`、`packages/contracts`、相关测试和 `docs/`；
- 允许新增：分类领域/契约文件、新 migration 内容、测试和样式；
- 允许更新：Kernel 协议联合、Main/Preload 具名能力、Narrative Overview 和模块文档。

## 9. Forbidden changes

- 不允许修改：已有 migration SQL、RPD、`.codegraph/`、`NarrativeOS_功能需求明细.md` 和无关功能；
- 不允许引入：新生产依赖、万能 ProjectType、自由字符串替代核心 Term、跨上下文可写 Aggregate、分类自动事实生成、自动 Visual 推断或跳过验证。

## 10. Validation

- 单元测试：Vocabulary、Term 维度、taxonomy、contentType 映射和 Narrative 分类领域规则；
- 契约/集成测试：严格 Zod contract、Kernel Command/Query、真实 SQLite、幂等/并发、Source/Target 隔离、Audit/Outbox、旧库迁移与备份；
- 类型与静态检查：受影响包 typecheck、全仓 lint、Prettier、`git diff --check`；
- 构建或冒烟测试：受影响包构建与现有 Electron smoke；
- 人工验收：旧动态漫画不推断视觉；古代原作改现代都市目标；目标分类 UI 编辑和版本影响展示。

## 11. Data, security and migration

- 数据变更：新增 `0006_project_creative_classification`，包含内置 Vocabulary、Narrative 分类版本/绑定、命令回执、ChangeSet、ImpactAssessment、Audit 和 Outbox；迁移前创建项目外备份；
- 权限/隐私影响：分类沿用 Project 访问边界；响应不包含正文、路径、SQL 或内部数据库行；
- 回退方案：代码 Commit 可回退；已迁移数据库保留新增表且旧代码不会读取，禁止修改或逆写历史 migration。

## 12. Open questions

- 完整 Delivery/Visual 分类版本、Prompt/Release 锁版和下游 stale 执行在后续 Task 中实现；
- StoryDesignVersion 对 Target ClassificationVersion 的不可变引用随 StoryDesign 编辑切片实现，本任务只建立 Canon 当前分类绑定和依赖影响记录。

## 13. Completion evidence

- 修改摘要：新增 `nos.core.creative:v1`、严格公共契约、`0006_project_creative_classification`、按 CanonScope 隔离的 Narrative 分类版本/绑定、ChangeSet/ImpactAssessment/Audit/Outbox、Delivery 兼容快照、具名 IPC/Preload 能力与“创作分类档案”UI；同步固化上游设计就绪门禁和模块说明；
- 验收映射：契约/领域单测证明词汇、维度和旧值映射；真实 SQLite 集成测试证明 Source/Target 共存、版本、幂等、并发、影响、审计、外键完整性与 `0005 -> 0006` 备份迁移；Renderer/Main/Preload 测试和打包态 smoke 证明端到端具名链路；
- 执行的验证及结果：`pnpm exec prettier --check apps packages docs` 通过；`pnpm typecheck` 通过；`pnpm lint` 通过；`pnpm test` 通过（18 files / 80 tests）；`pnpm package` 通过；`pnpm smoke` 通过，打包应用成功写入分类并由 Snapshot 读回；`git diff --check` 通过；
- 未执行验证和原因：全仓 `pnpm format:check` 会包含用户明确要求不修改的未跟踪 `NarrativeOS_功能需求明细.md`，该文件当前不符合 Prettier；已对全部受影响的 `apps/`、`packages/`、`docs/` 执行等价格式检查并通过；
- 已知限制：正式 DeliveryClassificationVersion、VisualClassificationVersion、AI/预设 Proposal、Prompt/Release 锁版、真实下游 stale 投影按本 Task 的 Out of scope 留给后续切片；打包仍输出既有 Vite `inlineDynamicImports` deprecated warning，不影响结果；
- Commit：`f64a90a`、`b81b730`、`caf917c`、`66d6be5`、`24f8c80`。
