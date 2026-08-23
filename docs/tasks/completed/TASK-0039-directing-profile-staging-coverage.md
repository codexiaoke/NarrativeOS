# TASK-0039 DirectingProfile、戏剧分析、Staging 与 Coverage

状态：Completed

## 1. Goal

交付可在打包态桌面应用中按确切上游 Release 创建、版本化、查询并检查新鲜度的项目导演档案、逐场戏剧分析、场面调度和覆盖计划，为 TASK-0040 的 ShotPlan 提供稳定、可追踪的导演输入。

## 2. Source requirements

- RPD 章节或需求 ID：剧本设计、导演方案、场面调度、覆盖设计、手工分镜；
- Accepted ADR：ADR-0003、ADR-0004、ADR-0005、ADR-0012、ADR-0013、ADR-0016、ADR-0017；
- 架构文档：`directing-knowledge-and-learning.md`、`storyboard-shot-continuity-and-workflows.md`、`data-and-truth-model.md`、`domain-map.md`；
- 关联任务：TASK-0034～TASK-0038；后续由 TASK-0040～TASK-0042 消费。

## 3. Context

当前代码已经提供锁定的 DeliveryBriefRelease、ScriptRelease、VisualBibleRelease、导演知识 Binding、结构化 Scene/Beat/Action/Dialogue，以及 Story Entity/观众披露等上游事实，但 Production Storyboard 尚不存在。TASK-0040 若直接从剧本或 Prompt 生成 ShotPlan，会丢失“为什么这样拍、人物在空间中如何变化、哪些内容必须覆盖”的中间决策和版本血缘。

本任务建立 Production Storyboard 的首个纵向切片。`DirectingProfileVersion` 表达项目级实现原则；`SceneDramaticAnalysisVersion` 只解释确切 Script Scene；`StagingPlanVersion` 只描述人物/道具的空间动作；`CoveragePlanVersion` 只描述为了可剪辑性与信息传达需要看见/听见什么。四者保持独立身份和不可变版本，按确切 Version 引用形成单向依赖链，不复制 Narrative 或 Visual Bible 事实。

### 3.1 Gap analysis

- Structured Script 已提供稳定 Scene/Beat/Action/Dialogue ID 与版本，但没有 Production-owned 导演解释；
- ScriptRelease、VisualBibleRelease、DeliveryBriefRelease 和 DirectingKnowledgeBinding 均可通过公开服务解析；需要组合为 Profile 的确切依赖，不跨上下文读取私有表；
- 当前最高项目迁移为 `0016_project_directing_knowledge`，需追加 `0017_project_directing_plans` 并纳入项目包外迁移备份；
- `@narrativeos/contracts` 当前 Protocol v13，没有四类导演实现 DTO、命令、工作区 Query 或稳定错误映射；
- Kernel 尚无 Production Storyboard 模块；Main/Preload/Renderer 需要具名能力和最小逐场工作台；
- TASK-0038 只提供无副作用规则预览。本任务锁定 RulePack Binding，但不持久化正式 RuleEvaluationReport，也不提前实现 Shot/Panel/Continuity Ledger。

### 3.2 上游设计就绪检查

- [x] 项目导演原则、场景戏剧解释、空间调度和覆盖需求已拆成四个正交版本对象，不使用混合枚举或自由 JSON；
- [x] Production Storyboard 是四类正式版本的唯一所有者和写入者；Narrative、Visual Development、Workspace & Project 与 Library 只通过公开只读服务提供锁定输入；
- [x] 每类对象使用稳定 identity、不可变 Version、parent/current binding 和 expected-current 乐观并发；电影语言词汇继续引用项目锁定的 Vocabulary/RulePack Release；
- [x] 原作/目标/当前无需在 Production 内复制：计划只引用当前目标 ScriptRelease 中确切 Scene Version；上游变化产生 `fresh/stale/blocked` 投影，不覆盖历史；
- [x] 研究阶段不保留旧公共协议兼容，但数据库仍追加迁移、迁移前备份、历史版本保留和可回退代码提交，不修改既有 migration；
- [x] 这些版本可被 Prompt、AI Candidate、规则、检索、ShotPlan 和连续性消费，但当前只允许用户显式创建正式版本；AI 不写正式事实，Coverage 不自动生成 Shot；
- [x] ADR-0016/0017 已固定事实所有权、版本链和 ShotPlan 消费边界，无需新增 ADR。

## 4. In scope

- `DirectingProfileVersion`：项目 POV/观众关系、表演/节奏/视觉/声音原则、允许/禁止电影术语、连续性策略，以及确切 Delivery/Script/VisualBible/Knowledge Release 依赖；
- `SceneDramaticAnalysisVersion`：逐场目标、冲突、策略、价值变化、转折、POV、观众信息、表演动作、潜台词、必须保留/禁止提前披露项，并锚定 Scene/Beat/Dialogue；
- `StagingPlanVersion`：逐场空间 Anchor、人物/道具位置、朝向、视线、出入口、交互和按 Beat/Action 锚定的 Movement；
- `CoveragePlanVersion`：Master/Single/Two-shot/Insert/Reaction/POV/Other 等覆盖单元，锚定 Beat/Action/Dialogue，表达目的、必需性、替代策略和连续性保护；
- 四类 create-version Command、一个组合 `getDirectingWorkspace` Query、严格运行时校验、幂等、expected-current、ChangeSet/ImpactAssessment、Audit/Outbox；
- `0017_project_directing_plans` migration、Repository/Application、公开上游解析、Protocol v14、Main/Preload/Renderer 最小工作台和 packaged smoke。

## 5. Out of scope

- Shot/ShotPlan/ShotSequence、StoryboardPanel、Timing/Animatic、正式 RuleEvaluationReport、IntentionalDeviation、Continuity Ledger 和 StoryboardRelease；
- AI 分析 Candidate、Prompt 编译、自动采用、ComfyUI/Provider、生成 Operation 或媒体资产；
- 自动修复 Narrative/Visual Bible、自动产生镜头数量、摄影参数、剪辑时间线或声音资产；
- 用户发布电影术语/RulePack、EvalSuite、经验学习和跨项目偏好。

## 6. Architecture constraints

- 依赖方向固定为 Profile → Analysis → Staging → Coverage；后续 ShotPlan 引用确切版本，不允许 Coverage 反写或隐式修改上游；
- 所有 Story/Script/Visual/Delivery/Knowledge 引用通过拥有模块的公开服务校验，Production Storyboard 不访问其他模块私有表；
- 四类历史版本不可变；current 只由 Command 推进。相同幂等键同意图返回原结果，不同意图、过期 expected current 或无实际变化稳定拒绝；
- 上游新 Release/Version 只使当前计划变成 `stale/blocked/unknown`，不静默迁移、不删除历史；
- Anchors 必须是类型化稳定 ID/Version；自由文本用于创作说明，不能替代 Scene/Beat/Dialogue/Entity/Look/Concept 引用；
- Renderer 不接触 SQL、项目路径或通用 IPC；正式写入只经过 Kernel Command Bus。

## 7. Acceptance criteria

- [x] Given 已发布且互相匹配的 Script/VisualBible/Delivery 与当前知识 Binding，When 创建 Profile v1，Then 保存全部确切依赖、不可变版本、ChangeSet/ImpactAssessment、Audit/Outbox 和 current；
- [x] Given ScriptRelease 中一个确切 Scene，When 依次创建 Analysis、Staging 与 Coverage，Then 每层只接受上一层 current Version，并校验全部 Scene/Beat/Action/Dialogue/Entity/Look/Concept Anchor；
- [x] Given 必须保留的 Beat/Dialogue 或关键表演动作，When Coverage 缺少对应可见/可听 Anchor，Then 在可信边界稳定拒绝且无部分写入；
- [x] Given 相同幂等意图、不同意图、过期 expected current、非 current 父版本、跨场/跨项目引用或无实际变化，When 提交任一 Command，Then分别重放或以稳定错误拒绝；
- [x] Given 上游发布新版本，When 查询 Directing Workspace，Then 历史版本仍可读，current 的 `fresh/stale/blocked/unknown`、原因和最小受影响层准确，不自动重算或覆盖；
- [x] Given Renderer 编辑一个 Scene，When 通过具名 Preload/IPC 保存四层版本，Then 用户能查看依赖、当前版本、锚点覆盖、新鲜度和历史，不提交自由 JSON；
- [x] Given packaged Electron smoke，When 通过公开协议完成项目→Narrative→Script/Visual/Knowledge→Profile→Analysis→Staging→Coverage，Then Query 返回同一版本链且数据库没有被测试直接写入。

## 8. Allowed changes

- 允许修改：`packages/contracts/`、`apps/kernel/`、`apps/desktop/`、相关 `docs/`；
- 允许新增：Production Storyboard 模块、迁移、契约/领域/集成/UI 测试和最小工作台文件。

## 9. Forbidden changes

- 不允许修改：已提交 migration、TASK-0001～TASK-0038 历史内容、`.codegraph/`、`NarrativeOS_功能需求明细.md`；
- 不允许引入：新运行时依赖、自由 JSON 领域入口、任意规则/脚本执行、AI 自动采用、跨上下文数据库访问或 Shot/Workflow 临时模型。

## 10. Validation

- 单元测试：四类 Schema/领域不变量、规范化内容哈希、Anchor/覆盖完整性、ChangeSet 和新鲜度传播；
- 契约/集成测试：严格 Zod、真实 SQLite 幂等/并发/历史/跨场篡改/Audit/Outbox、上游 Release 校验、迁移与备份；
- 类型与静态检查：定向 Prettier、全仓 lint、全仓 typecheck；
- 构建或冒烟测试：全仓测试、Electron package、packaged smoke；
- 人工验收：检查事实所有权、版本链、无自动写入、无自由 JSON、最终 diff 与工作区状态。

## 11. Data, security and migration

- 数据变更：追加 `0017_project_directing_plans`，规范化保存四类 identity/version/current、成员 Anchor、Dependency、ChangeSet/ImpactAssessment、Command receipt、Audit 与 Outbox；应用前生成项目包外完整性备份；
- 权限/隐私影响：只保存用户输入的结构化导演计划和确切 ID，不复制原作全文、Prompt、媒体或路径；日志只记录项目/版本 ID 和安全摘要；
- 回退方案：代码可按单一目的 Commit 回退；旧数据库不由旧代码猜测写入；业务历史版本保持不可变，上游变化后由用户显式创建新版本。

## 12. Open questions

None。首期 Profile/Analysis/Staging/Coverage 字段依据 Accepted 架构形成最小专业合同；镜头生产字段与正式规则报告保留给 TASK-0040～TASK-0042。

## 13. Completion evidence

- 修改摘要：新增四类严格公共契约与 Protocol v14；Production Storyboard 通过 `0017_project_directing_plans` 保存 identity/version/current、依赖、锚点、ChangeSet/ImpactAssessment、命令回执、Audit/Outbox；Kernel 只经公开上游服务解析确切 Release；Main/Preload 提供五个具名能力；Renderer 提供逐场 Profile、Analysis、Staging、Coverage 表单、依赖、新鲜度和历史视图；packaged smoke 串联完整上游与四层版本链；
- 验收映射：契约测试覆盖严格 DTO；真实 SQLite 集成测试覆盖四层创建、完整覆盖门禁、并发幂等冲突、无变化/过期写入、重启历史、上游变化后的 stale 与 0017 外部迁移备份；Main/Preload/UI 测试覆盖自由字段拒绝、具名能力、上游 blocked 和显式 Profile 提交；打包态 smoke 通过公开协议创建并查询 Profile/Analysis/Staging/Coverage v1；
- 执行的验证及结果：`pnpm lint` 通过；`pnpm typecheck` 通过；`pnpm test` 通过（47 files / 181 tests）；`pnpm package` 通过；`pnpm smoke` 通过（Protocol 14，四层均为 v1，Directing Workspace 为 ready）；`git diff --check` 通过；
- 未执行验证和原因：无；
- 已知限制：当前覆盖计划只建立“必须看见/听见什么”，不生成 Shot；ShotPlan、Panel/Timing、Continuity Ledger、Animatic 与 StoryboardRelease 分别由 TASK-0040～TASK-0042 实现；
- Commit：`903c426`、`7ca4ae7`、`5c4e9c3`、`7c86a70`。
