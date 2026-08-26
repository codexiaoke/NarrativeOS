# TASK-0080 AI-first causal storyline workbench

状态：Completed

## 1. Goal

把当前“只生成一批事件、逐条采用、主画布只能看时间线”的故事线切片补成可持续创作的 AI 工作台：Agent 能基于正式人物、世界、本体和既有事件提出完整事件新建/修订、直接因果与类型化状态变化；用户在中间画布审阅、选择高影响决策并显式采用，Kernel 在一个事务内形成一个新 StoryBaseline。

## 2. Source requirements

- 用户确认的 AI-first 流程：用户用自然语言描述和调整，AI 负责结构化创作，不退回大量表单；
- Accepted ADR：ADR-0006、ADR-0007、ADR-0008、ADR-0010、ADR-0011、ADR-0013、ADR-0019；
- 架构：`narrative-design-and-memory.md`、`narrative-ontology-and-contracts.md`、`generative-iteration-and-review.md`；
- 关联任务：TASK-0065、TASK-0066、TASK-0077、TASK-0078、TASK-0079。

## 3. Context

TASK-0066 已实现 Storyline Agent，但 Proposal 只有事件标题、类型、参与者、地点和双时间；它不能修订正式事件、保存事件目标/触发/转折/结果、表达 `StateDelta` 或直接因果。采用仍按事件逐条创建多个 StoryBaseline，失败可能留下部分正式结果。TASK-0079 把故事线放回统一工作台后，这些不足更加明显：默认时间线只展示正式事件，候选评审仍藏在旧阶段面板，右侧也不是连续 Q/A。

### 3.1 上游设计就绪检查

- [x] StoryEvent、StateDelta、Causal Relation、PlotPlan 与 Scene Contract 正交；故事线描述世界中发生什么及其直接结果，不替代剧情结构和场景文本；
- [x] Narrative Temporal Graph 拥有正式 Event/Assertion/Baseline；Stage Agent 只拥有 Run、Candidate、Decision 与 Adoption；
- [x] StoryEvent 使用稳定 ID + 不可变 Version；Candidate 内使用稳定 proposed key 引用同批新事件，修订引用 expected Event Version；
- [x] Target Canon、当前 StoryBaseline 与待审 Candidate 继续隔离；Source Canon 不在本任务写入；
- [x] 新增递增 Project migration 和 Protocol 版本，不修改既有 migration；旧事件以空的叙事细节、Delta 和因果投影读取；
- [x] Prompt/Agent 只提交受 Schema 和 Ontology 约束的 ChangeSet；显式采用后才改变正式图谱，并使下游 Workflow 按现有规则 stale；
- [x] ADR-0019 已明确 `StoryEventVersion + StateDelta + Causal Relation + StoryBaseline` 与原子 ChangeSet，本任务实现既有决策，无需新 ADR。

## 4. In scope

- 扩展 StoryEventVersion 的类型化叙事细节：目标、触发、行动/选择、转折与结果；
- Storyline Proposal 支持同批事件稳定 key、正式事件不可变 Revision、直接因果前驱、类型化 `assert_fact` / `end_fact` StateDelta；
- StateDelta 只通过已发布 Ontology 的 Field/Relation 和稳定实体 ID 表达，不允许 JSON Patch；
- 新增 Kernel 原子 Storyline ChangeSet：完整预检后在一个 SQLite 事务内创建/修订事件、状态事实/终止、因果 Assertion、单一 StoryBaseline、幂等回执、Audit 与 Outbox；
- Storyline Candidate 增加 `decisionProposals` 与 `openQuestions`，复用既有创作决策选择后重生成机制；
- 右侧改成与作品设定/人物世界一致的连续 Q/A、发送与停止；
- 中间故事线工作台展示正式事件、pending Candidate overlay、事件叙事细节、直接因果、StateDelta、Diff、问题、决策、采用/放弃和历史；
- 时间线与因果图均消费正式/候选投影，不把布局当事实；
- 更新 Contract、Prompt、Context、migration、Kernel、Desktop、测试和模块文档。

## 5. Out of scope

- PlotThread、Arc、Obligation、Climax、Scene/Beat Contract；它们继续属于剧情结构和场景规划；
- 认知/披露/目标/义务的 StateDelta 操作；首个切片只实现 Assertion 建立与结束，后续以独立类型扩展；
- 任意物理删除历史事件或 Assertion；事件修订创建新 Version，事实删除表达为结束/替代；
- 通用本体编辑器、自由 JSON Patch、万能 Agent CRUD；
- 自动采用、自动完成 Workflow Stage 或自动写剧本。

## 6. Architecture constraints

- 一个 Storyline Candidate 是一个有界、可校验、原子采用的 Narrative ChangeSet；任一步失败不得留下部分事件或事实；
- 同批事件引用必须通过 proposed key 解析，采用后保存正式 ID；修订必须匹配当前 Event Version 和 base StoryBaseline；
- `causes` 只表示用户采用的直接因果，不把时间相邻自动转换为因果；因果环和指向自身为硬错误；
- StateDelta 的时间不得早于所属事件结果生效点；Assertion domain/range、互斥关系和 supersession 继续由锁定 Ontology 校验；
- Event 与 Delta/causal Assertion 必须共享一个 StoryBaseline、FactChangeSet、Audit 和 Outbox 事务；
- Renderer 只持有 section/view/draft，不拥有正式事件、决策或候选；
- 使用现有全局文本模型、CredentialRef、隐私门禁和 Pi Agent Core Execution Port，不扩大数据出站或 Tool 权限；
- 不提交用户项目数据、密钥、`.codegraph/` 或 `NarrativeOS_功能需求明细.md`。

## 7. Acceptance criteria

- [x] 旧事件可兼容读取；新事件和 Revision 保存完整叙事细节、StateDelta 与直接因果前驱；
- [x] Agent 能在既有正式事件上生成 Revision，而不是创建同名重复事件；同批新事件可以互相建立因果；
- [x] Candidate 中相邻但无直接因果的事件不会自动创建 `causes`；自因果、环、未知 key/ID、过期 Version 和非法本体事实被拒绝；
- [x] 采用一个包含多个事件、Delta 和因果的 Candidate 只创建一个 StoryBaseline；事务内后置校验失败时整批回滚；
- [x] 事件引起的正式 Assertion 标记为 `event_effect`，并可从 Event Version 重建其 StateDelta 投影；
- [x] 故事线主画布默认展示可阅读事件链、目标/触发/行动/转折/结果、状态变化和候选 Diff，并支持时间线与因果图；
- [x] 右侧支持连续自然语言发送、停止、轮询和错误反馈；刷新后消息、候选、决策与历史保持；
- [x] 高影响分叉默认生成互斥选项、推荐项和影响；选择只启动新 Revision Run，不自动采用；
- [x] Adopt/Reject/Cancel 与 Workflow Complete 分离；浏览故事线或切换视图不执行正式写操作；
- [x] Protocol、migration、Contract、Kernel、Renderer、typecheck、lint、全量 test、package、smoke 和真实桌面回归通过。

## 8. Allowed changes

- `packages/contracts` Narrative Graph/Stage Agent/Protocol；
- Kernel Narrative Temporal Graph、Stage Agent、Workflow Gate、Project migration；
- Desktop Main/Preload/Renderer 及相关测试；
- Narrative 架构/模块和本 Task 文档。

## 9. Forbidden changes

- 不修改旧 migration、Source Canon 或已提交正式历史；
- 不让 Agent Host/Renderer 访问 SQLite、Command Bus、文件系统或明文凭据；
- 不把 Candidate、Chat、Graph layout 或 WorkflowRun 当作 Story Bible；
- 不以放宽 Schema、关闭测试或跳过 Hook 完成实现。

## 10. Validation

- Contract：Event detail、proposed/existing refs、Revision、Delta、decision、因果环与边界；
- Migration：空库、0035 代表性数据升级、旧 Event 兼容、备份与 checksum；
- Kernel：原子采用、回滚、幂等、并发冲突、重启恢复、Ontology/时间校验、单 Baseline；
- Renderer：正式/候选 overlay、Diff、决策选择、Q/A、停止、采用/拒绝、刷新和无隐式写入；
- 全仓：Prettier、`pnpm typecheck`、`pnpm lint`、`pnpm test`、`pnpm package`、`pnpm smoke`；
- 桌面：在当前《雾灯》项目生成首版故事线，审阅因果/Delta、采用并刷新确认正式投影。

## 11. Data, security and migration

- 新增 `0036_project_causal_storyline_changesets`，保存事件叙事细节、Event StateDelta 关联和 Storyline ChangeSet 幂等回执；既有表只通过新增列/表扩展；
- Protocol 从 v30 递增；所有 Main/Preload/Kernel 边界继续双向运行时校验；
- 不新增 Provider、网络 Endpoint 或 Credential 保存位置；日志只记录 ID、计数、状态与错误码，不记录故事正文或模型原始响应；
- 回退时旧应用按现有兼容策略只读/拒绝新格式，不删除新事件版本或基线。

## 12. Open questions

- 认知、观众披露、目标与义务的 Event Delta 在现有 Assertion Delta 稳定后再扩展，避免一次混入四个拥有独立不变量的 Aggregate。

## 13. Implementation checkpoint

- Protocol v31、Project migration `0036_project_causal_storyline_changesets`、原子 Storyline ChangeSet、事件稳定身份 Revision、直接因果、StateDelta、决策投影、连续 Q/A、编辑/图谱/时间线与阶段只读门禁已实现；
- 修复阶段激活门禁，允许在前序阶段已确认时进入尚无正式产物的下一阶段；Agent Context 去除重复审计证据，并把结构化输出失败稳定分类为 `MODEL_OUTPUT_SCHEMA_INVALID`；
- 真实桌面回归使用全局 DeepSeek 配置执行 Storyline Run `redacted-reference-3`，Provider/Model 为 `deepseek/deepseek-chat`，Run 状态为 `reviewable`；候选包含 2 个新事件、1 条直接因果、1 个 `nos.rel.possesses` 状态变化，无新人物/世界实体、决策或开放问题；
- 整批采用仅创建一个 StoryBaseline：v35 `redacted-reference-1` → v36 `redacted-reference-2`；Candidate 状态为 `adopted`，Adoption 状态为 `completed`；
- 重启 Electron、Kernel 与 Agent Host 后重新打开《雾灯》，正式投影仍为 12 个实体、2 个事件、17 条关系和基线 v36；故事线造成的上游状态影响被显式重新确认，随后确认故事线，工作流停在 4/8，未启动剧情结构；
- 最终验证通过：`pnpm lint`、`pnpm typecheck`、全量测试（99 个文件 / 393 项）、`pnpm package`、`pnpm smoke`；Smoke 输出 Protocol 31 与 `smoke.ready`。全仓 `format:check` 仍会检查用户保留的未跟踪需求文档和既有 `apps/agent-host/src/runtime/pi-agent-runner.ts` 格式基线，本任务触及文件使用定向 Prettier 校验。
