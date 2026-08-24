# TASK-0066 World and Storyline Proposal Agents

状态：Completed

## 1. Goal

为 `world_building` 与 `storyline` 阶段增加受本体和 Story Graph 约束的专业 Agent；Agent 只产出可审查 Proposal，用户采用后由 Kernel 调用既有 Graph Command，并以可恢复 Adoption Saga 支持批量实体、事实和事件。

## 2. Source requirements

- Accepted ADR：ADR-0007、ADR-0008、ADR-0010、ADR-0011、ADR-0013、ADR-0019；
- 关联任务：TASK-0030、TASK-0031、TASK-0060、TASK-0065；
- 用户要求：Agent 必须理解本体/知识图谱，具备创建和修改工具，不能让用户重新手填全部表单。

## 3. Context

TASK-0065 已建立 Kernel Workflow 和 Story Core Agent 阶段绑定，但人物世界与故事线仍只有只读 UI。直接给 Agent 通用 CRUD 会绕过本体、Baseline、Evidence、ChangeSet 和用户采用边界，因此本任务使用类型化 Proposal Tool 与既有 Command 组合。

### 3.1 上游设计就绪检查

- [x] Entity、Assertion、Event、Candidate、Adoption 与 Workflow Completion 正交；
- [x] 正式事实仍由 Temporal Narrative Graph Aggregate 拥有；Stage Agent 只拥有 Run/Candidate/Adoption 记录；
- [x] Run、ContextSnapshot、CompiledPrompt、Candidate、Adoption 使用稳定 ID 和版本化 preset/template/tool policy；
- [x] 仅写 Target Canon，不覆盖 Source Canon；
- [x] 新增 `0027` migration，不修改 `0009`/`0024`/`0026`；
- [x] DeepSeek 出站继续使用 CredentialRef、项目隐私门禁与逐 Run 同意；
- [x] ADR-0019 已决定 Workflow/Agent/事实所有权，无新增 ADR 决策。

## 4. In scope

- World Proposal：批量创建实体，并提出类型化 relation/field assertions；
- Storyline Proposal：批量记录事件、参与者、地点、世界/话语顺序和证据；
- 本体/图谱/当前 Workflow Stage 约束的上下文编译与版本化 Prompt；
- Run/Candidate/Attempt/Adoption Saga、步骤幂等、审计与 Outbox；
- 用户 Adopt/Reject/Cancel；Adopt 只调用既有 Graph Command，不自动完成阶段；
- Main/Preload/UI 与集成测试。

## 5. Out of scope

- Plot/Scene Proposal（TASK-0067）；
- Validation Repair 与 Script Handoff（TASK-0068）；
- 物理删除历史实体/事件、Source Canon 自动抽取、自主无限循环。

## 6. Architecture constraints

- Agent 工具只提交 Proposal，不直接持有 Command Bus 或数据库；
- Adoption Saga 每一步预分配并持久化 idempotency key，崩溃重试不得重复业务写入；
- proposed ref 可引用同候选中新实体，采用时解析为正式 StoryEntityId；
- 修改/删除语义必须建新版本、结束断言或提出变更，不物理删除历史；
- Renderer/Main/Agent Host 不访问 SQLite 或 Credential 明文。

## 7. Acceptance criteria

- [x] Agent 仅能在当前 `world_building`/`storyline` 阶段运行；
- [x] Prompt 包含锁定本体、Target Canon、Baseline、现有实体/事件和稳定工具策略；
- [x] World Candidate 可批量创建实体并在新旧实体之间建立正式事实；
- [x] Storyline Candidate 可批量写入事件并解析正式实体引用；
- [x] Candidate 生成/采用/拒绝/取消均持久化，采用失败可安全重试；
- [x] 采用后 Workflow 不自动完成，输出指纹变化会按 TASK-0065 规则 stale；
- [x] 本地与 DeepSeek Provider 均通过同一 Execution Port；
- [x] 契约、迁移、Kernel、桌面桥、UI 与测试通过。

## 8. Allowed changes

- `packages/contracts` Stage Agent/Proposal 契约；
- `apps/kernel` Narrative stage-agent 模块和 Project migration；
- `apps/desktop` Main/Preload/Renderer；
- `docs` 对应任务与模块说明。

## 9. Forbidden changes

- 不修改已提交 migration；
- 不建立第二套 Story Graph 或自由 JSON 正式故事文档；
- 不让 Agent success/Adoption 自动 Complete Workflow；
- 不提交密钥、用户项目、备份、`.codegraph/` 或无关需求文档。

## 10. Validation

- Contract/Schema、ref 解析、Prompt/Tool policy 单元测试；
- SQLite migration、Run/Candidate、Saga 重试、Graph Command 集成测试；
- Renderer 阶段 Agent 候选评审测试；
- typecheck、lint、tracked Prettier、全量 test；最终 TASK-0068 统一 package/smoke。

## 11. Data, security and migration

- 数据变更：`0027_project_world_storyline_stage_agents`；
- 安全：数据库只存 CredentialRef，Agent Context 只按 Project privacy 和逐 Run consent 出站；
- 回退：停用 Stage Agent 入口；正式 Graph 事实和已有 Candidate/Adoption 历史保留。

## 12. Open questions

None。

## 13. Completion evidence

- 修改摘要：新增 world/storyline 专用 Proposal Contract、Ontology/Graph Context Compiler、持久化 Run/Candidate/Attempt、可恢复 Adoption Saga、Graph Command 采用链、桌面 IPC/Preload 和节点专用评审 UI；
- 验收映射：阶段门禁由 Workflow 校验；Agent 只提交结构化候选；正式采用逐步调用 `createStoryEntity/assertStoryFact/recordStoryEvent`；采用与阶段完成分离；
- 执行验证：Contracts typecheck；Kernel 31 文件 113 tests；桌面桥和故事工作台 3 文件 40 tests；全仓 lint；
- Commit：`942e0c4 feat(kernel): add world and storyline stage agents`、`dc6cdd4 feat(desktop): add world and storyline agent review`。
