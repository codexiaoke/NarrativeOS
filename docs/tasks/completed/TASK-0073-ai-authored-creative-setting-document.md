# TASK-0073 AI-authored creative setting document

状态：Done

## 1. Goal

让用户只通过右侧自然语言对话，由 Creative Setting Agent 持续生成、修改和删除结构化作品设定内容；中间区域显示可恢复的当前设定稿，用户只在正式采用时执行显式确认。

## 2. Source requirements

- RPD 章节或需求 ID：用户确认的 AI-first 创作设定工作流；不采用传统表单式分类操作
- Accepted ADR：ADR-0007、ADR-0008、ADR-0013、ADR-0019
- 模块文档：`docs/modules/narrative-foundation.md`
- 关联 Issue/Task：TASK-0069、TASK-0070、TASK-0072

## 3. Context

当前 Creative Brief Agent 已能通过 Pi Agent Core 和单一 Proposal Tool 生成分类候选，Q/A、Run 和 Candidate 也能持久化；但结构化输出仍偏向分析报告，主区域依赖分类表单，且下一轮 Prompt 没有锁定上一版完整候选，无法把“删除这个设定”“把地点改到海岛”等自然语言可靠编译为新的完整草稿。

本任务不建立第二个 Story Bible 或 StoryDesign Aggregate。作品设定稿仍是 Creative Brief Candidate 的类型化内容；每轮 Agent 输出一个完整快照，候选采用后才创建正式 Target Narrative Classification Version，人物、地点、事件和世界规则仍由后续阶段的正式 Command 拥有。

### 3.1 上游设计就绪检查

- [x] 用户概念已拆成作品设定文档、目标故事分类和后续 Story Bible 事实，不是混合枚举；
- [x] Narrative 拥有 Creative Brief Candidate，Target Classification 仍由既有 `narrative.setClassification` 唯一写入；
- [x] Candidate、Run、Prompt、Context 和 Vocabulary Release 已有稳定身份及版本；本任务只扩展候选的类型化 JSON 内容；
- [x] 原作 Source Canon、目标 Target Canon 和后续视觉实现继续隔离；
- [x] 新字段对历史候选可选，既有 SQLite JSON 无需重写；无 migration；
- [x] Prompt 会锁定上一版草稿，AI 输出仍只形成 Proposal；不写入记忆、Story Graph 或媒体生产资产；
- [x] 适用 ADR 已确认，无需新增 ADR。

## 4. In scope

- 为 Creative Brief Candidate 增加完整、类型化的作品设定文档；
- 把上一版候选作为只读锁定上下文编译进后续 Agent Run；
- 升级 Proposal Tool、Prompt/Preset 和运行时校验，使每轮都提交完整作品设定快照；
- 将创作设定主区域改为 AI 维护的活文档，并提供设定稿、调研依据、待确认问题和修改记录四个只读视图；
- 移除故事分类表单入口；分类作为 Agent 生成的结构化设定坐标展示；
- 保留对候选的显式采用/放弃，以及采用后完成工作流阶段的既有门禁；
- 覆盖契约、Kernel 集成、Renderer 行为、刷新恢复和真实 DeepSeek 人工验收。

## 5. Out of scope

- 网页搜索、来源抓取、Research Dossier 或对模型记忆的来源认证；
- 自动采用候选、自动完成工作流阶段或自动写入 Story Bible；
- 故事核心、人物世界、故事线、剧情和场景阶段的 UI 重构；
- 通用任意字段 Patch Tool、文件工具、Shell 工具或数据库工具。

## 6. Architecture constraints

- Renderer 只通过 Preload 具名能力访问 Kernel；
- Pi Agent Core 只执行当前节点的单一 Proposal Tool，不能直接修改正式事实；
- 每轮输出是完整 Candidate 快照，不用聊天消息或 React State 充当真源；
- 分类必须使用当前 Vocabulary Release 的稳定 `termId`，Delivery Classification 只读且不得暗推故事/视觉分类；
- Source Canon 不得被 Target Candidate 覆盖；
- 正式采用继续经过既有 Command Bus、幂等、运行时校验和审计。

## 7. Acceptance criteria

- [x] Given 用户首次描述作品，当真实 Agent Run 完成时，中间区域显示包含标题/一句话、作品概述、背景世界、故事驱动力、主题体验和创作边界的作品设定稿；
- [x] Given 已存在候选，当用户以自然语言要求增加、修改或删除设定时，新 Run 的 ContextSnapshot 包含上一版完整候选，输出形成新的完整候选快照；
- [x] Given Agent 尚未生成候选，主区域提供简洁空态，并明确从右侧对话开始，而不显示分类表单；
- [x] Given 候选待评审，用户可显式确认或放弃；生成成功本身不会创建正式分类或完成阶段；
- [x] Given 刷新或重新打开项目，Q/A 与最新作品设定从 Kernel 恢复；
- [x] 调研视图只显示待调研计划，未执行外部检索时不宣称已有来源或结论；
- [x] 历史旧候选缺少新文档字段时仍可读取并以安全降级方式展示；
- [x] 非法或不完整 Agent Tool 输出在 Kernel 边界被拒绝，Run 显式失败且不产生候选。

## 8. Allowed changes

- 允许修改的目录、包或契约：`packages/contracts`、Narrative Creative Brief Agent、Desktop Renderer、相关测试和 Narrative 模块文档；
- 允许新增的文件类型：TypeScript/TSX、CSS、Task 文档；不新增数据库 migration。

## 9. Forbidden changes

- 不修改既有 migration；
- 不改变 Delivery `contentType/contentForm` 语义；
- 不允许 Agent 自动采用、自动写 Story Bible 或绕过 Command Bus；
- 不提交 `.codegraph/` 与 `NarrativeOS_功能需求明细.md`。

## 10. Validation

- 单元测试：Creative Brief Contract、Output Tool、UI projection；
- 契约/集成测试：Creative Brief Agent 真实 SQLite + Fake Runtime，多轮上下文与恢复；
- 类型与静态检查：受影响 workspace typecheck、lint、format；
- 构建或冒烟测试：Desktop build/smoke；
- 人工验收：使用 Workspace 已配置的 DeepSeek 凭据真实生成一份作品设定，刷新后验证恢复。

## 11. Data, security and migration

- 数据变更：无表结构变化；候选 JSON 增加可选文档字段，历史记录保持可读；
- 权限/隐私影响：沿用项目 `cloud-allowed` 门禁和 Main Credential Broker；不记录或回显 Key；
- 回退方案：回退代码后旧字段仍可读取，新增字段只存在于候选 JSON，不影响正式 Narrative 资产。

## 12. Open questions

None。

## 13. Completion evidence

- 修改摘要：新增类型化 `creativeSetting` 完整快照；Creative Setting Author v3 的 Context 锁定上一版候选，单一 Proposal Tool 支持自然语言增删改；删除分类表单和旧报告式 UI，改为作品设定稿、调研依据、待确认问题、修改记录四个只读视图；保留显式采用和阶段门禁；
- 验收映射：Contract/Output Tool 测试覆盖完整快照和缺字段拒绝；Kernel 集成测试覆盖上一版 Context、多轮 Run、持久化和采用；Renderer 测试覆盖 AI-first 工作台、调研视图、对话、放弃与恢复；
- 执行的验证及结果：受影响文件 Prettier 检查通过；`pnpm lint` 通过；`pnpm typecheck` 通过；`pnpm test` 86 files / 342 tests 通过；`pnpm package` 通过；`pnpm smoke` 输出 `smoke.ready`；真实 DeepSeek `deepseek-chat` 在 `DeepSeek 推理验收` 项目生成《雾灯》，第二轮自然语言删除“父亲可能还活着”并改为父亲已遇难，刷新后恢复 3 个修改记录和完整设定，最新候选已采用为 Target Classification v1；
- 未执行验证和原因：仓库级 `pnpm check` 的首个 `format:check` 被用户未跟踪文件 `NarrativeOS_功能需求明细.md` 的既有格式问题阻断；未修改该文件，后续 lint/typecheck/test 与受影响文件格式检查已分别通过；
- 已知限制：外部研究基础设施不在本切片，4 个调研问题只是计划；作品设定 Candidate 不会自动成为 Story Bible 事实；旧候选使用安全降级视图；
- Commit：`32c0252 feat(story): add AI-authored creative setting document`。
