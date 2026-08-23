# TASK-0038 导演术语、Rule DSL 与 RulePack Release

状态：Completed

## 1. Goal

交付可在打包态桌面应用中查询、显式绑定与回滚的版本化电影术语和导演规则包，并以受限三值 DSL 对锁定输入执行确定性、逐条可解释的规则评估。

## 2. Source requirements

- RPD 章节或需求 ID：剧本设计、分镜设计、导演规则知识库、持续学习与系统化生产；
- Accepted ADR：ADR-0003、ADR-0004、ADR-0005、ADR-0012、ADR-0013、ADR-0016、ADR-0017；
- 架构文档：`directing-knowledge-and-learning.md`、`storyboard-shot-continuity-and-workflows.md`、`data-and-truth-model.md`、`domain-map.md`；
- 关联任务：TASK-0028、TASK-0029、TASK-0035、TASK-0037；后续由 TASK-0039～TASK-0042 消费。

## 3. Context

当前代码已具备项目级不可变 Release、内置词汇哈希校验、Command/Query Bus、严格 IPC、迁移备份、Audit/Outbox 和工作台纵向切片，但没有 Library 导演知识模块、电影术语本体、受限规则 DSL/Engine、RulePack Release、项目知识 Binding 或对应 UI。直接把规则写入 Prompt、Storyboard 表或自由脚本会破坏 ADR-0016 的知识所有权、确定性和回滚要求。

本切片采用两个明确边界：Library 拥有内置且不可变的 `CinematicVocabularyRelease` 与 `DirectingRulePackRelease`；Workspace & Project 拥有项目的不可变 `DirectingKnowledgeBindingVersion`。物理记录与项目绑定同置于 `project.sqlite`，但表前缀、Repository 和公开服务保持事实所有权隔离。

### 3.1 Gap analysis

- `ProjectBaseline`/Delivery、ScriptRelease 与 VisualBibleRelease 已提供后续规则输入所需的稳定上游 Release，但本任务不复制或改写这些事实；
- Narrative 和 Production Visual Development 已可提供版本化剧情、剧本和视觉引用；TASK-0038 仅注册规则字段契约，不提前实现 TASK-0039 的导演方案；
- 数据库当前最高迁移为 `0015_project_visual_bible`，需追加 `0016_project_directing_knowledge`，并纳入外部迁移备份矩阵；
- `@narrativeos/contracts` 当前协议为 v12，需新增严格的 Library Catalog、Binding 与规则评估契约并升级协议；
- Kernel/Main/Preload/Renderer 尚无导演知识路径，需加入命名能力而非通用 IPC；
- 当前 UI 只有故事、视觉分类与 Visual Bible 工作流，需增加最小知识面板，展示术语、规则类型、绑定历史、回滚和确定性评估结果。

### 3.2 上游设计就绪检查

- [x] 电影术语、规范性规则、项目绑定和未来 Storyboard 实现已拆成正交概念，不使用混合枚举或自由标签替代；
- [x] Library 是 Vocabulary/RulePack Release 的唯一所有者，Workspace & Project 是 Binding 的唯一写入者；正式写入仍只经过 Kernel Command Bus；
- [x] Concept/Rule/Binding 使用稳定身份，术语与规则包使用不可变 Release，项目绑定使用不可变 Version；
- [x] 原作、目标改编和当前导演实现无需在知识定义内复制；规则只读取显式版本化输入，后续 DirectingProfile/计划另行拥有；
- [x] 研究阶段无上线兼容负担，但仍追加迁移、迁移前备份、历史 Binding 保留和显式回滚；不修改既有 migration；
- [x] 规则只影响诊断、建议、排序、Prompt/检索与后续生产门禁，不写 Story Bible、Narrative 正典或自动采用 Candidate；
- [x] ADR-0016 已接受，无需新增 ADR；本 Task Spec 固定首个可验证实现切片。

## 4. In scope

- 内置首期电影术语 Scheme、稳定 Concept ID、中文标签、定义、关系、来源与不可变 Vocabulary Release；
- 受限、运行时验证的 Rule AST，注册字段、三值逻辑、规则类型、适用条件、显式冲突和确定性逐条结果；
- 两个不可变内置 RulePack Release，用于证明升级、旧 Release 可读和项目显式回滚；
- Library Catalog Query，以及项目 Bind、Rollback、Get Binding Command/Query；
- `0016_project_directing_knowledge` migration、Release 哈希核验、Binding 乐观并发、幂等收据、Audit 与 Outbox；
- Kernel/Main/Preload/Renderer 的命名能力、最小导演知识面板、契约/领域/集成/UI/打包态 smoke 测试；
- 模块文档和 P0 路线状态同步。

## 5. Out of scope

- DirectingProfile、SceneDramaticAnalysis、Staging、Coverage、ShotPlan、Panel、正式 RuleEvaluationReport 和 IntentionalDeviation；
- 用户编辑/发布 Library 规则、Extension Scheme、EvalSuite、经验数据集、学习运行、向量检索或模型微调；
- 任意 JavaScript、Python、SQL、网络或文件系统规则；
- 自动选择最新 Release、静默重绑定、自动采用或用单一总分判断导演质量。

## 6. Architecture constraints

- Vocabulary 描述“是什么”，Rule 描述“何时检查什么”，Binding 描述“项目选择哪个 Release”，三者结构与写入路径分离；
- DSL 只能访问注册字段和纯值运算，Unknown 不折叠为 False；相同输入、RulePack 与 Evaluator 必须产生相同有序结果；
- `hard_constraint`、`domain_invariant`、`diagnostic`、`recommendation`、`ranking_feature` 保持独立，软分不能抵消硬失败；
- Release 和历史 Binding 不可变；Rollback 创建新 Binding Version，不覆盖旧版本；
- Renderer 不直接访问数据库，所有跨进程数据经 Zod 严格校验，所有正式写入经过 Command Bus；
- Library 表和 Workspace & Project Binding 表可同置于项目数据库，但 Repository 不跨表修改对方事实。

## 7. Acceptance criteria

- [x] Given 新项目，When 查询 Catalog，Then 返回通过固定内容哈希校验的 Vocabulary Release、两个 RulePack Release、注册字段与 Release 血缘；
- [x] Given 非法 Concept 关系、未知字段、类型不匹配、任意脚本形态或循环规则依赖，When 构造 Release，Then 在发布/加载边界被拒绝；
- [x] Given true/false/unknown 输入和显式冲突规则，When 使用同一 Evaluator 评估，Then稳定返回 `matched/not_applicable/insufficient_evidence/conflict/error` 的逐条解释且顺序一致；
- [x] Given 项目选择确切 Vocabulary/RulePack Release，When Bind，Then 创建不可变 Binding Version、审计与 Outbox，并支持相同幂等请求重放和乐观并发拒绝；
- [x] Given 已有至少两个 Binding Version，When Rollback，Then 创建引用旧 Release 的新 Version，不修改历史 Binding 或 Release；
- [x] Given 伪造 Release ID、重复回滚、过期 expectedVersion 或越界 DSL 输入，When 经 Renderer/IPC/Kernel 请求，Then 在可信边界以稳定错误拒绝；
- [x] Given 打包态 Electron smoke，When 通过公开请求创建项目、查询知识、绑定 v2、执行规则预览并回滚到 v1，Then全部结果可校验且数据库没有被测试直接写入。

## 8. Allowed changes

- 允许修改：`packages/contracts/`、`apps/kernel/`、`apps/desktop/`、相关 `docs/`；
- 允许新增：Library 导演知识模块、项目 Binding 服务/Repository、迁移、测试和最小 UI 文件。

## 9. Forbidden changes

- 不允许修改：已提交 migration、TASK-0001～TASK-0037 历史内容、`.codegraph/`、`NarrativeOS_功能需求明细.md`；
- 不允许引入：新运行时依赖、RDF/OWL 引擎、规则脚本执行器、在线学习、自动发布或静默迁移。

## 10. Validation

- 单元测试：Vocabulary/RulePack 不变量、固定哈希、三值 DSL、类型检查、冲突与确定性排序；
- 契约/集成测试：Zod 边界、Binding 幂等/并发/回滚、迁移种子/哈希、Command/Query 路由；
- 类型与静态检查：定向 Prettier、全仓 lint、全仓 typecheck；
- 构建或冒烟测试：全仓测试、Electron package、packaged smoke；
- 人工验收：检查知识所有权、无任意脚本、旧 Release/Binding 不变和最终 diff。

## 11. Data, security and migration

- 数据变更：追加 `0016_project_directing_knowledge`；创建迁移前外部完整性备份；规范化保存 Release、Concept、Rule、Pack Member、Binding Version、命令收据、Audit 与 Outbox，Rule AST 仅以严格校验的半结构化 JSON 保存；
- 权限/隐私影响：内置知识不含项目原文或私密 Prompt；规则输入仅为白名单结构化字段，日志只记录 ID、版本和安全摘要；
- 回退方案：代码回退后旧数据库不得由旧版本猜测写入；业务回退通过新 Binding Version 指回旧 RulePack，历史 Release 和评估结果保持不变。

## 12. Open questions

None。用户自定义知识发布、正式 EvaluationReport 和有意偏离分别留给后续 Task，不阻塞本切片。

## 13. Completion evidence

- 修改摘要：新增固定哈希电影术语 Vocabulary、两版 RulePack、受限三值 Rule DSL/Evaluator、Workspace Library、项目不可变 Binding/回滚、迁移与备份、Protocol v13、Kernel/Main/Preload/Renderer 具名能力、规则预览工作台和打包态 smoke；
- 验收映射：契约/领域测试覆盖非法术语关系、字段类型、循环依赖、任意脚本拒绝、三值与冲突；SQLite 集成测试覆盖 Release、幂等、并发、伪造 ID、审计、Outbox、升级和回滚；桌面测试覆盖严格 IPC、具名 Preload 和显式 UI；packaged smoke 覆盖 Catalog、v1 → v2、评估、v3 rollback → v1；
- 执行的验证及结果：`pnpm lint` 通过；`pnpm typecheck` 通过；`pnpm test` 通过（44 files / 172 tests）；`pnpm package` 通过；`pnpm smoke` 通过（Protocol 13、16 Concepts、2 RulePacks、Binding v3、确定性输入 hash）；`git diff --check` 通过；
- 未执行验证和原因：无；
- 已知限制：当前规则运行是无副作用预览；正式 DirectingProfile、Storyboard 计划、RuleEvaluationReport、IntentionalDeviation、用户知识发布与受治理学习分别由 TASK-0039～TASK-0042 和后续任务实现；
- Commit：`e552fbe`、`aab20c7`、`082f481`、`dfe1cd9`、`40851e2`。
