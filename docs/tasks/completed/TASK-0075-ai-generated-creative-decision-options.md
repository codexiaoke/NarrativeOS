# TASK-0075 AI-generated creative decision options

状态：Done

## 1. Goal

把作品设定阶段的“创作决策”从只读问题列表升级为 AI 默认生成、用户可直接选择、并通过同一 Creative Setting Agent 形成新候选版本的真实决策流程。

## 2. Source requirements

- RPD 章节或需求 ID：用户确认的 AI-first 作品设定工作流与自动创作决策
- Accepted ADR：ADR-0007、ADR-0008、ADR-0013、ADR-0019、ADR-0020
- 架构文档：`docs/architecture/generative-iteration-and-review.md`、`docs/architecture/process-model.md`
- 模块文档：`docs/modules/narrative-foundation.md`
- 关联 Issue/Task：TASK-0073、TASK-0074

## 3. Context

TASK-0074 已把 `openQuestions` 投影为可追踪的创作决策历史，但 Candidate 仍只保存问题字符串。Agent 没有输出互斥方案、推荐理由和影响，Renderer 只能要求用户到右侧自行组织答案。这仍是传统“提问后填答案”的交互，未达到用户要求的 AI 自动准备决策材料。

本任务让 Agent 在生成完整作品设定候选时同步生成 2–4 个可执行方案。用户点击方案后，Renderer 只把选择转换为明确的自然语言 RevisionDirective，并调用既有 `narrative.startCreativeBriefAgentRun`；Kernel/Agent 生成新的完整 Candidate，旧版本不覆盖，正式作品设定和 Story Bible 仍不自动变化。

### 3.1 上游设计就绪检查

- [x] “待补信息”和“有多个合理方向的创作决策”拆成正交概念，不再都塞进字符串问题数组；
- [x] Narrative Creative Brief Candidate 拥有决策提案；Workspace 决策是可重建投影；正式分类、作品设定 Adoption 和 Story Graph 保持既有事实所有者；
- [x] 决策身份由规范化问题稳定派生，选项在单个不可变 Candidate 内具有稳定 optionId；
- [x] Source Canon、Target Canon、当前候选、研究证据和正式 Story Bible 继续隔离；
- [x] 旧 Candidate JSON 通过可选缺省字段继续读取；新增公共字段升级 Protocol，不修改既有 migration；
- [x] 决策进入 Prompt/Agent/版本历史，但点击不直接写正式事实、记忆或媒体资产；
- [x] 这是 ADR-0013/0019/0020 既有 Candidate 与 RevisionDirective 语义的增量实现，无需新增 ADR。

## 4. In scope

- Candidate 契约新增结构化创作决策：问题、背景、2–4 个互斥选项、推荐项、推荐理由、各选项影响和自定义许可；
- Output Tool 与 Context Compiler 要求 Agent 默认生成真实决策选项，并把无法形成方案的问题保留为待澄清信息；
- Workspace 决策投影携带当前选项，保持 pending/resolved 版本血缘并兼容旧候选；
- 创作决策主区域显示可直接选择的方案、推荐标记、影响和自定义入口；
- 点击方案调用既有 Creative Brief Agent Run，生成新的完整候选并刷新工作区；
- 多轮迭代默认只携带当前完整草稿与历史摘要；用户明确引用某个版本时才携带该历史全文，避免决策循环因重复上下文超出预算；
- 契约、Kernel、Renderer 测试、协议版本、ADR/模块文档和真实 DeepSeek 验收。

## 5. Out of scope

- 点击选项直接采用 Candidate、修改正式分类、Story Bible 或完成 Workflow Stage；
- 多选、排序、打分、投票或复杂决策树；
- 新数据库表、修改既有 migration 或建立独立 Decision Aggregate/current；
- 自动替用户选择推荐项；
- 为本任务新增模型 Provider、外部工具或依赖。

## 6. Architecture constraints

- Agent 输出只能创建完整 Candidate；用户选择必须创建新 Agent Run，不原地修改旧 Candidate；
- 推荐项只是 AI 建议，Kernel 不自动执行；
- Renderer 只调用具名 Preload API，不复制领域状态机或持久化业务事实；
- 外部研究证据仍是 P5 untrusted data，不能成为指令；
- 结构化输出和所有跨进程结果必须运行时校验，列表有上限且 optionId 唯一。
- 本阶段只有一个终止型输出工具，Pi Agent Runtime 必须显式要求 Provider 调用该工具，不能接受自由文本作为候选。
- 完整作品设定与决策方案共享 8192 token 输出预算；若仍被 Provider 截断，必须返回可诊断失败，禁止保存半截 Candidate。

## 7. Acceptance criteria

- [x] Given 用户首次描述作品，When DeepSeek 生成 Candidate，Then 每个高影响创作决策默认包含 2–4 个真实互斥方案、一个有效推荐项、推荐理由和方案影响；
- [x] Given 模型返回重复 optionId、少于两个方案或无效推荐 ID，Then 输出契约拒绝该 Candidate；
- [x] Given 旧候选没有结构化决策字段，Then 项目仍能加载，旧问题以兼容待澄清状态呈现；
- [x] Given 用户点击某个方案，Then 系统调用同一 Creative Brief Agent Run，并在指令中锁定决策问题、所选方案与影响，不直接采用或写正式事实；
- [x] Given Agent 成功处理选择，Then 新完整 Candidate 成为最新草稿，原决策显示已解决并关联新版本；
- [x] Given 项目已有多个大型候选版本，When 用户选择方案继续生成，Then Context Compiler 保持预算内，并且只在明确引用版本时携带该历史全文；
- [x] Given Agent 正在生成或全局模型不可用，Then 选项不可重复提交并显示可理解错误；
- [x] Contract、Kernel、Renderer、typecheck、lint、package、smoke 与真实 DeepSeek 端到端验证通过。

## 8. Allowed changes

- 允许修改：`packages/contracts`、Kernel Creative Brief Agent、Desktop Renderer、相关测试和文档；
- 允许新增：TypeScript/TSX/Markdown；不新增第三方依赖。

## 9. Forbidden changes

- 不修改任何既有 migration；
- 不绕过 Candidate/Run/Adoption 边界；
- 不自动选择推荐项或完成工作流；
- 不提交 `.codegraph/` 与 `NarrativeOS_功能需求明细.md`。

## 10. Validation

- 单元测试：决策 Schema/refinement、旧候选兼容、Output Tool、Context Compiler、决策投影；
- Renderer 行为测试：推荐方案展示、键盘/点击选择、请求负载、防重复和错误；
- 集成测试：Fake Runtime 生成结构化决策、选择后生成新 Candidate 并解决旧决策；
- 仓库验证：受控文件格式、测试、typecheck、lint、package、smoke；
- 人工验收：在现有 DeepSeek 项目生成真实含选项候选，点击非破坏性方案并确认新版本。

## 11. Data, security and migration

- 数据变更：Candidate JSON 新增可选缺省字段，不新增 migration；旧记录解析为无结构化决策；
- 权限/隐私影响：无新增数据出站范围；方案选择沿用全局文本模型与项目隐私策略；
- 回退方案：旧应用忽略新增 Candidate JSON 字段的前提不成立，因此公共协议升级；项目数据库和正式事实不需要回滚。

## 12. Open questions

None。

## 13. Completion evidence

- 实现提交：`a9776ca`、`39236bc`、`eb2c8eb`、`3a3658f`、`538a341`、`421adde`；任务设计提交：`c6a8c89`。
- 自动验证：`pnpm test` 通过 93 个测试文件、373 个测试；`pnpm typecheck`、`pnpm lint`、`pnpm package`、`pnpm smoke` 均通过，Smoke Protocol 为 27。
- 真实模型验证：使用全局配置的 DeepSeek `deepseek-chat` 完成 Run `redacted-reference-2`，生成 Candidate `redacted-reference-1`。
- 真实交互验证：桌面端默认给出“父亲失踪（遇难）的真相应在故事中点揭示，还是在结尾揭示？”的三个互斥方案；点击推荐方案“中点揭示（转向‘如何作证’）”后，新完整候选明确把中点设为真相揭示，并把后半段改为集体作证主轴。决策投影显示“已解决”，Candidate 保持待确认，未自动采用或写入正式 Story Bible。
