# TASK-0032 角色认知与观众披露

状态：In Progress

## 1. Goal

在已完成的时态 Story Graph 上建立 Proposition、一阶 CharacterEpistemicState 与 AudienceDisclosureState 的可写、可追溯纵向切片，使系统能在明确 StoryBaseline、Branch/RealityFrame、世界时间和话语位置下分别回答“角色相信什么”和“观众已获知什么”，且绝不从 World Truth 临时猜测认知或披露。

## 2. Source requirements

- RPD 需求：ST-004、ST-005、ST-007、ST-008；
- Accepted ADR：ADR-0003、ADR-0005、ADR-0006、ADR-0010、ADR-0011；
- 架构文档：`narrative-ontology-and-contracts.md` 第 1、2、7、11～14 节，`narrative-design-and-memory.md` 第 3、4、6 节，`data-and-truth-model.md`；
- 模块文档：`docs/modules/narrative-foundation.md`；
- 关联 Task：TASK-0022、TASK-0030、TASK-0031；P0 顺序见 `docs/tasks/P0-IMPLEMENTATION-ROADMAP.md`。

## 3. Context

TASK-0031 已能保存世界真相、事件和带证据 Assertion，但当前没有稳定 Proposition，也没有角色立场或观众披露记录。若生成时通过“当前世界事实”推断角色知道什么，会泄漏未来信息并抹掉欺骗、误判和失忆；若把观众状态与角色状态或正文摘要混在一起，又无法机械检查提前泄密。本任务只实现正式一阶状态及精确查询，不提前实现向量记忆、脚本披露抽取或高阶信念。

### 3.1 上游设计就绪检查

- [x] World Truth、Proposition、Character Epistemic State、Audience Disclosure State 和生成用 Memory/ContextSnapshot 已拆成正交概念；stance 与 disclosure state 使用各自受控词汇，不混成一个状态枚举；
- [x] Narrative 是 Proposition、角色认知与观众披露的事实所有者；所有正式写入经 Production Kernel Command Bus，Memory/检索/Renderer/模型只读取或提出 Proposal；
- [x] Proposition 使用稳定身份与不可变 Version；认知/披露转移追加新状态和 baseline-scoped termination；每次正式变化形成 FactChangeSet 与新 StoryBaseline；`core:narrative:v1` 已定义 `nos.core.proposition`，无需新 Ontology Release；
- [x] 状态显式携带 Canon、Branch/RealityFrame；角色认知使用 world range，观众披露使用 discourse range；Source/Target 不回退到“当前”，本切片沿用 TASK-0031 仅开放 Target Story Bible 手工编辑的边界；
- [x] 新增严格递增 `0010` migration，不修改 `0001`～`0009`；研究期无线上兼容负担，`0009` 数据迁移为空 Proposition/状态集合并生成项目外备份；
- [x] 下游 Script/Prompt/Context Compiler 必须分别消费 `POV_AVAILABLE`、`AUDIENCE_KNOWN` 和 `DO_NOT_REVEAL`；本任务只提供正式查询，不创建向量索引、Prompt 或 ScriptRelease；
- [x] ADR-0006/0011 已接受一阶认知、观众披露和记忆非真源，无需新增 ADR。

## 4. In scope

- 定义 `Proposition/Version`：稳定 ID、Canon、规范表达、结构化 relation/field claim、引用的 Story Node、Ontology Release、Evidence、createdBy/At；Proposition 表达“可被判断的命题”，不自动成为 World Truth；
- 定义 Character Epistemic stance：`unknown/suspects/believes/knows/denies/misinformed/forgotten`，保存 holder Character、Proposition、world range、Branch/RealityFrame、confidence、受控 cause、Evidence 和 supersession；
- 定义 Audience Disclosure state：`hidden/hinted/partial/revealed/disconfirmed`，P0 AudienceScope 固定为 `general`，保存 Proposition、discourse range、Branch/RealityFrame、受控 disclosure source、Evidence 和 supersession；
- 提供具名 `narrative.createProposition`、`narrative.setCharacterEpistemicState`、`narrative.setAudienceDisclosureState` Command；转移可在新起点终止被替代状态，旧 Baseline 保持不变；
- 提供 `narrative.getCharacterKnowledgeAt` 与 `narrative.getAudienceDisclosureAt` Query，分别按 world ordinal 与 discourse ordinal精确查询并返回 Evidence、状态链和受控冲突；
- 所有写命令使用幂等键、expected StoryBaseline、FactChangeSet、新 StoryBaseline、同事务 Audit/Outbox；保留 TASK-0031 图谱成员和新认知成员；
- 故事工作台新增最小认知/披露面板：创建 Proposition、为角色确认立场、确认 general audience 披露状态、按双时间读取；
- 新增 `0010` migration、`0009 -> 0010` 外部备份、contracts、Kernel/Main/Preload、测试、文档和打包态 smoke。

## 5. Out of scope

- 高阶信念、嵌套 `BeliefAboutAgent`、自动心理理论推断、复杂不可靠叙述求解；
- 从 World Assertion、Event、正文或模型输出自动生成/改变认知和披露；模型结果只能在后续 Proposal 工作流出现；
- `DisclosureContract.mustNotReveal`、Scene/Beat/Dialogue/Shot 披露来源和生成后泄漏回检（TASK-0033/0034 依赖本任务状态）；
- 向量索引、FTS/BM25、Context Compiler、ContextSnapshot、EmbeddingProfile 或 IndexerWorker；
- Source Canon 手工图谱/认知编辑、Audience 分群、自定义 stance/state、状态图可视化。

## 6. Architecture constraints

- Proposition 是可知/可误解对象，不等于批准 Assertion；创建 Proposition 不得写入 World Truth，World Truth 变化也不得自动改变角色或观众状态；
- Proposition relation/field claim 必须用当前 Baseline 的 Story Node 和项目绑定 Ontology Release 校验 domain/range 或 owner/value kind；
- 角色 holder 必须是同 Canon/Baseline 的 Character；cause 为受控 author decision 或同坐标 StoryEvent，不能保存自由脚本或任意 JSON；
- Epistemic world range 与 Audience discourse range 都采用半开 ordinal；同 holder/scope + Proposition + Branch/Frame 的重叠状态必须明确拒绝或通过合法 supersession 终止，不能“最后一行获胜”；
- Query 必须显式锁定 Baseline、Canon、Branch/RealityFrame 和时间坐标；不允许默认为最新，冲突返回集合；
- Audience `hidden` 也是正式披露状态，不代表系统未记录；缺少状态返回 unknown/untracked，而不是自动从 World Truth 推导；
- 后续 Graph 写入与认知写入都必须复制完整 baseline membership，不能产生只包含某一子图的不完整新基线。

## 7. Acceptance criteria

- [ ] 创建 Proposition 后生成稳定身份、不可变 Version、FactChangeSet、新 StoryBaseline、Audit/Outbox；结构化 claim 通过 Ontology 与 Baseline 引用校验但不新增 StoryAssertion；
- [ ] 角色 stance 与观众 disclosure 分别按 world/discourse 半开范围查询，Evidence、cause/source、confidence、ReviewStatus、supersession 和版本信息完整且确定排序；
- [ ] `knows` 不从世界真相自动产生；`misinformed/denies/forgotten` 可与 World Truth 不同而保持正式状态；角色状态不改变 Audience 状态，Audience reveal 也不改变角色；
- [ ] 合法 supersession 在新 Baseline 的转移点终止旧状态，旧 Baseline 仍返回旧状态；非法重叠、错误 holder Type、跨 Canon/Baseline/Event/Proposition 引用和 stale expected baseline 明确失败且事务不留残行；
- [ ] main/替代 Branch 与 main/dream RealityFrame 状态互不污染；world ordinal 变化不代替 discourse ordinal，闪回披露不会改写角色世界时间；
- [ ] 幂等重放不重复，复用键不同意图冲突；每个成功写入只产生一个 ChangeSet/Audit/Outbox，Kernel 重启后查询一致；
- [ ] Renderer 通过具名 Preload/Main 能力完成 Proposition → Character State → Audience State → 双时间查询，不暴露 SQL、路径、通用 IPC 或自由 JSON；
- [ ] `0009` 项目升级前生成 `before-0010_project_epistemic_disclosure` 外部备份，既有图事实和当前 Baseline 保持不变，新增认知集合为空；
- [ ] 打包态 smoke 在现有 Entity/Assertion 之后完成 Proposition → Epistemic/Disclosure → Query，并证明角色与观众结果相互独立。

## 8. Allowed changes

- 允许修改：`packages/contracts`、`apps/kernel` Narrative/迁移/备份、`apps/desktop` 固定 IPC/Preload/故事工作台、相关测试和模块文档；
- 允许新增：Proposition/Epistemic/Disclosure 领域文件、`0010` migration、严格 Fixture 和最小 UI。

## 9. Forbidden changes

- 不允许修改：已有 migration、已完成 Task、其他上下文内部表、`.codegraph/`、`NarrativeOS_功能需求明细.md`；
- 不允许引入：新生产依赖、通用 EAV/CRUD、任意 JSON Patch、自动采用、向量数据库、脚本/镜头空表、高阶递归信念或第二事实真源。

## 10. Validation

- 单元测试：双时间半开范围、stance/disclosure 受控状态、Proposition claim、supersession、重叠与冲突；
- 契约/集成测试：严格 Zod、真实 SQLite、Ontology/引用校验、认知/披露隔离、历史 Baseline、幂等/并发、重启、`0009 -> 0010` 备份和无路径 DTO；
- 类型与静态检查：全仓 typecheck、lint、Git 跟踪文件 Prettier、`git diff --check`；
- 构建或冒烟测试：Electron package 与打包态 Proposition → State → Query；
- 人工验收：故事工作台明确区分世界事实、角色立场和观众披露，不提供自动推断按钮。

## 11. Data, security and migration

- 数据变更：新增 Project `0010` migration，保存 Proposition/Version、Epistemic/Disclosure State、baseline-scoped termination/membership、命令回执、Audit/Outbox；不修改 `0009`；
- 权限/隐私影响：只返回规范表达、稳定业务 ID 和受控 Evidence label/note，不返回来源正文、路径、数据库或模型内部信息；所有列表有界；
- 回退方案：代码按单一 Commit 回退；研究库从项目外 `before-0010_*` 备份恢复副本，不承诺旧应用写入新 Schema。

## 12. Open questions

None。Audience 分群、Scene/Beat 披露来源、自动回检、高阶信念和混合检索均已明确延后，不阻塞本切片。

## 13. Completion evidence

- 修改摘要：待完成；
- 验收映射：待完成；
- 执行的验证及结果：待完成；
- 未执行验证和原因：待完成；
- 已知限制：待完成；
- Commit：待完成。
