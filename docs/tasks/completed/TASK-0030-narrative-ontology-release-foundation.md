# TASK-0030 Narrative Ontology Release 基础

状态：Done

## 1. Goal

把当前 `StoryBaseline` 的本体字符串占位升级为由 Narrative 拥有、项目锁定、不可变且可校验查询的内置 `core:narrative:v1` Ontology Release。

## 2. Source requirements

- RPD 章节或需求 ID：ST-001～ST-009；ST-014 仅作为明确排除的 P2 自定义本体能力；
- Accepted ADR：ADR-0003、ADR-0005、ADR-0006、ADR-0010、ADR-0011；
- 模块文档：`docs/modules/narrative-foundation.md`；
- 架构文档：`narrative-ontology-and-contracts.md`、`narrative-design-and-memory.md`、`data-and-truth-model.md`；
- 关联 Task：TASK-0022、TASK-0023、TASK-0026、TASK-0027；P0 路线见 `docs/tasks/P0-IMPLEMENTATION-ROADMAP.md`。

## 3. Context

当前 Narrative 初始化会创建 Target Canon、StoryDesignVersion 和空 StoryBaseline，并把 `ontologyVersionKey` 固定为 `core:narrative:v1`。运行时尚无 Ontology Release、Type/Relation/Field Definition、内容哈希或 Project Binding，因此该值不能证明含义、完整性或项目锁定关系，也无法为 TASK-0031 的 StoryEntity/Assertion 写入提供 domain/range 和字段校验。

### 3.1 上游设计就绪检查

- [x] Ontology Type、Relation、Field 和 Story Rule 与 Creative Classification Vocabulary 保持不同职责，不混成同一枚举或 Release；
- [x] 内置 Ontology Package 定义由 Narrative 拥有，项目通过 `ProjectOntologyBinding` 锁定 Release；正式写入仍只经过 Narrative Command；
- [x] Type/Relation/Field 使用稳定 namespaced ID；定义由不可变 `OntologyPackageVersion/Release` 和内容哈希锁定；
- [x] Source/Target Canon 共享定义但不共享事实；Ontology Binding 属于 NarrativeProject，StoryBaseline 锁定同一具体 Release；
- [x] 新增 Project migration，不修改 `0001`～`0007`；现有 NarrativeProject 显式绑定其已经声明的 `core:narrative:v1`，迁移前生成项目外备份；
- [x] Ontology 影响 StoryAssertion、事件、剧情契约、ContextSnapshot、Prompt、检索、视觉和镜头下游；本切片只建立定义与锁定，不创建或推断任何 Story Bible 事实；
- [x] ADR-0006/0010/0011 与已接受本体架构已经确定 P0 所有权、版本和扩展边界，无需新增 ADR。

## 4. In scope

- 定义严格的 Ontology Release、Type Definition、Relation Definition 和 Field Definition 领域/公共契约；
- 发布并持久化内置 `core:narrative:v1`，至少覆盖 P0 Character、Location、Organization、Prop、Concept、WorldRule 和 Proposition 类型，以及 P0 关系定义；
- 为 NarrativeProject 建立当前 `ProjectOntologyBinding`，新初始化和已有项目迁移均锁定内置 Release；
- StoryBaseline 的 ontology 引用必须解析到当前 Binding，读取时验证 Release、内容哈希和定义完整性；
- 提供只读 `narrative.getOntology` Query，经 Kernel/Main/Preload 返回有界、无存储细节 DTO；
- 在故事工作台展示当前 Ontology Release、类型数和关系数；
- 新增 migration、外部备份、Audit/Outbox、契约/领域/SQLite/Main/Preload/Renderer 测试与模块文档。

## 5. Out of scope

- StoryEntity、StoryAssertion、StoryEvent、StateDelta、Proposition 实例和图查询；
- 角色认知、观众披露、剧情契约、结构化剧本或 ScriptRelease；
- 项目自定义类型/关系、题材包、企业本体、Ontology 编辑器或可视化；
- Ontology 升级 Command、自动迁移事实或声明式 StoryRule Engine；
- RDF/OWL、Neo4j、向量索引、AI 抽取和外部 Provider。

## 6. Architecture constraints

- Ontology Definition 是允许写入哪些叙事事实的 Schema，不是项目故事事实，也不是 Creative Classification Term；
- 核心定义的稳定 ID 和已发布含义不可原地修改；后续演进必须新建 Release；
- Relation 必须声明 domain、range、方向、基数、时间性、逆关系和冲突策略；
- Project Binding 和 StoryBaseline 必须引用同一 Release；不允许读取时静默回退到最新 Release；
- 图投影和 UI 标签不是事实真源；SQLite 只由 Kernel 访问；跨进程输入和输出均做严格运行时校验；
- Migration seed 必须由同一受测定义源生成或校验，避免 TypeScript 与 SQL 两份含义漂移。

## 7. Acceptance criteria

- [x] 新项目初始化后存在唯一 `ProjectOntologyBinding`，当前 StoryBaseline 锁定同一 `core:narrative:v1` Release；
- [x] 已有 NarrativeProject 通过新 migration 获得显式 Binding，迁移前产生外部完整性备份；未初始化项目不伪造 NarrativeProject 或 Binding；
- [x] Release 内容哈希覆盖规范化 Type/Relation/Field Definition，篡改定义、缺少引用或出现重复稳定 ID 时拒绝读取；
- [x] 所有 Relation 的 domain/range/inverse 引用合法，定义图不存在无效基类型或重复字段；
- [x] `narrative.getOntology` 对未初始化 Narrative 返回稳定未就绪结果，对已初始化项目返回严格、有界、确定排序的 Release DTO；
- [x] Renderer 能显示 Release ID、类型数和关系数，不展示数据库表、路径或内部绑定行；
- [x] 本切片不会创建 StoryEntity/Assertion/Event，也不会从 Narrative Classification、来源文档或 Delivery 值推断 Story Bible 事实；
- [x] Audit/Outbox 与新 Binding 在同一事务提交，初始化幂等重放不产生重复记录。

## 8. Allowed changes

- 允许修改：`packages/contracts`、`apps/kernel` Narrative/迁移与备份边界、`apps/desktop` 固定 IPC 和故事工作台、相关测试和文档；
- 允许新增：Ontology 领域文件、内置定义生成器、严格递增 Project migration 和测试 Fixture。

## 9. Forbidden changes

- 不允许修改：已有 migration、已完成 Task、其他上下文内部表、`.codegraph/`、`NarrativeOS_功能需求明细.md`；
- 不允许引入：新生产依赖、通用 EAV/CRUD、任意脚本规则、跨上下文写入、AI 自动采用或提前创建 TASK-0031 之后的空表。

## 10. Validation

- 单元测试：稳定 ID、内容哈希、定义引用、基类型/字段/关系不变量和确定排序；
- 契约/集成测试：严格 Zod、Narrative 初始化/幂等、真实 SQLite 空库与 `0007` 升级、备份、Binding/Audit/Outbox、篡改拒绝；
- 类型与静态检查：全仓 typecheck、lint、受影响路径 Prettier、`git diff --check`；
- 构建或冒烟测试：Electron package 与打包态 Ontology Query；
- 人工验收：故事工作台显示内置 Release 和计数，不展示技术存储细节。

## 11. Data, security and migration

- 数据变更：新增 Project `0008` migration，持久化内置 Release/Definitions、NarrativeProject Binding、Audit 和 Outbox；已有项目绑定既有 baseline 声明值，不迁移或推断故事事实；迁移前使用项目外备份；
- 权限/隐私影响：无正文、事实、路径或密钥进入 Ontology DTO；定义为内置公开 Schema；
- 回退方案：代码可按 Commit 回退；已迁移研究库从 `before-0008_*` 备份恢复副本，不支持旧应用继续写入新 Schema。

## 12. Open questions

None。项目自定义 Ontology、题材包和升级 Diff 均明确属于后续 P1/P2 Task，不阻塞内置 P0 Release。

## 13. Completion evidence

- 修改摘要：发布含 13 个 Type、16 个 Field 和 14 个 Relation 的 `core:narrative:v1`；新增项目 Binding、内容哈希/引用完整性校验、`0008` migration/外部备份/Audit/Outbox、Kernel/Main/Preload Query、故事工作台计数和全边界测试；协议升级为 v5；
- 验收映射：契约与 core release 单测证明稳定 ID、严格 DTO、引用和逆关系；Narrative SQLite 集成测试证明未初始化状态、初始化幂等绑定、重启恢复、`0007` 迁移备份和篡改拒绝；Main/Preload/Renderer 和打包态 smoke 证明完整查询链；
- 执行的验证及结果：`pnpm typecheck`、`pnpm test`（20 files / 90 tests）、`pnpm lint`、仅 Git 跟踪文件的 Prettier check、`git diff --check` 和 `pnpm smoke` 全部通过；smoke 成功打包 arm64 Electron 应用，并验证 protocol v5、13 Type、16 Field、14 Relation；
- 未执行验证和原因：全工作区 `pnpm format:check` 会检查用户保留的未跟踪 `NarrativeOS_功能需求明细.md`，该文件已有格式差异且本任务禁止改动；已对全部 Git 跟踪文件执行等价 Prettier check 并通过；
- 已知限制：本切片只发布内置 P0 定义和只读 Binding；StoryEntity/Assertion/Event、Ontology 升级、自定义扩展和图查询按 TASK-0031 及后续任务实现；
- Commit：Task Spec/路线图为 `223d6ec`；实现见本任务完成提交。
