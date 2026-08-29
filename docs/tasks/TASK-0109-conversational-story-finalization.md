# TASK-0109 用自然对话确认、验证并交接故事

状态：Done

## 1. Goal

普通用户不需要理解八阶段工作流、版本 ID 或内部命令，只需在主对话中自然表达“这版没问题，继续”“检查一下故事有没有硬伤”或“把现在这版交给剧本”，即可显式确认当前阶段、执行确定性故事验证，并把通过验证的正式版本锁定为剧本交接快照。

## 2. Source requirements

- RPD 章节或需求 ID：AI 原生创作入口、故事与剧情开发、剧本开发；
- Accepted ADR：ADR-0019、ADR-0021、ADR-0023；
- 模块文档：`docs/modules/narrative-foundation.md`；
- 关联 Issue/Task：TASK-0107、TASK-0108。

## 3. Context

Kernel 已拥有显式 Stage Completion/Activation、确定性 Story Validation 和 Script Handoff Command，但主对话目前只暴露“启动当前阶段 Agent”。因此用户生成并采用候选后，仍无法通过自然对话确认阶段、检查硬冲突或进入剧本交接，且让模型自行猜测版本 ID 会增加 Token、错误率和上下文负担。

### 3.1 上游设计就绪检查

- [x] 复用 Kernel 已有 Workflow、ValidationReportVersion 与 ScriptHandoffVersion；
- [x] 不新增第二套阶段状态、报告或交接真源；
- [x] 用户确认仍是显式自然语言意图，不因 Agent Run 成功自动推进；
- [x] 所有版本锁定、硬门禁、幂等和乐观并发继续由 Kernel 复验；
- [x] 不让主 Agent 生成、保存或传递领域 UUID；
- [x] 不展示模型 rationale 或原始领域 JSON；
- [x] 无数据库迁移和公共 Renderer Contract 变化。

## 4. In scope

- 主对话增加“确认当前阶段并进入下一步”的受控工具；
- 主对话增加“验证当前故事”的受控工具；
- 主对话增加“创建并确认剧本交接”的受控工具；
- 工具内部从 Kernel 读取正式当前版本并填充 Command，不接受模型提供项目 ID、基线 ID、剧情版本 ID 或报告 ID；
- 返回面向用户的有界摘要，包括当前步骤、阻塞项、验证结果和修复建议；
- 使用自然中文用户表达覆盖工具描述、输入和结果测试。

## 5. Out of scope

- 自动采用任何 Agent Candidate；
- 验证发现问题后自动修改故事事实或剧情；
- 跳过硬门禁、默认接受软诊断或在没有用户确认时完成阶段；
- 生成剧本文本、人物装造、分镜或媒体资产；
- 修改 Workflow、Validation 或 Handoff 的公共领域 Schema。

## 6. Architecture constraints

- DSH 只获得项目绑定的能力，不接收或选择项目 ID；
- Main 只把明确用户动作翻译为已有 Kernel Query/Command，业务合法性由 Kernel 决定；
- 阶段推进由显式用户确认触发，浏览、查询和 Agent 成功不得隐式推进；
- 验证报告必须锁定当前 StoryBaseline 与 PlotPlan；
- 剧本交接必须引用仍为 current 且 passing 的验证报告；
- 任一步发生冲突时停止并返回可操作错误，不伪造成功。

## 7. Acceptance criteria

- [x] 用户说“这版没问题，继续下一步”时，可确认满足硬门禁的当前阶段并激活紧邻下一阶段；
- [x] 用户说“帮我检查一下故事有没有硬伤”时，发布锁定当前正式输入的确定性报告；
- [x] blocked 报告返回有界问题与自然语言修复建议，不自动修改或继续交接；
- [x] 用户明确要求交给剧本时，只能基于 current passing 报告创建交接并完成故事工作流；
- [x] 重复交接请求对已完成且 current 的交接返回稳定成功摘要，不重复写入；
- [x] 工具参数不包含项目 ID、StoryBaseline ID、PlotPlanVersion ID 或 ValidationReportVersion ID；
- [x] 测试提示词和理由均使用普通 C 端用户表达，不出现“必须调用工具”“stageId”或 UUID 指令；
- [x] 全量检查、打包、Smoke 和真实打包 Electron 用户路径完成；外部模型发送因当前 Profile 未配置凭据而按产品设计中止并进入设置页，未伪造成功。

## 8. Allowed changes

- `apps/desktop/src/main/narrative-tool-gateway.ts` 及其测试；
- 必要的 Main 层受控命令适配器及其测试；
- Narrative 模块文档和本 Task Spec。

## 9. Forbidden changes

- 不在 Renderer、DSH Session 或 React Store 保存正式工作流状态；
- 不在 Main 重写 Kernel 门禁或验证算法；
- 不扩大 Preload 白名单或暴露通用 IPC；
- 不修改用户项目数据用于人工验收。

## 10. Validation

- Unit/MCP：工具目录、参数边界、正常推进、blocked 验证、passing 验证、交接、重放与错误停止；
- 全量：`pnpm check`；
- 打包与 Smoke：`pnpm package`、`pnpm smoke`；
- 人工：真实打包 Electron 使用自然对话检查工具可发现性、状态展示和用户路径，不采纳或覆盖用户候选。

## 11. Data, security and migration

- 数据变更：复用现有 Completion、ValidationReportVersion、ScriptHandoffVersion、Audit 和 Outbox；
- 权限/隐私影响：能力继续绑定单一项目；工具参数不允许模型越权指定项目或版本；
- Migration：None；
- 回退方案：回退 Main 工具暴露 Commit，既有 Kernel 数据和命令保持兼容。

## 12. Open questions

None。

## 13. Completion evidence

- 修改摘要：项目绑定的 MCP 新增“确认当前步骤”“检查故事”“交给剧本”三个自然意图工具；Main 只从 Kernel Workflow Completion 解析锁定引用并调用既有 Command，结果压缩为步骤、问题数量、自然修复建议和进度，不向主 Agent 暴露领域 ID。
- 验收映射：MCP 测试使用“这些场景已经能把姐妹重逢的前因后果讲清楚了，继续检查整个故事”“故事差不多了，帮我看看人物动机和前后因果有没有硬伤”“检查结果我接受，把现在这个版本交给剧本，接着写每一集”等自然表达，覆盖阶段确认与激活、blocked 报告、passing 交接、重复交接和全部工具参数安全边界。
- 执行的验证及结果：`pnpm check` 通过（107 个测试文件、474 个测试）；`pnpm package` 通过；`pnpm smoke` 通过并达到 Protocol v39 `smoke.ready`；真实启动 `apps/desktop/out/NarrativeOS-darwin-arm64/NarrativeOS.app`，确认本地会话、项目空间、待确认、模型选择和输入区可用，并输入自然用户提示词“故事差不多了，帮我检查一下人物动机和前后因果有没有硬伤。”。
- 外部依赖限制：真实点击发送时，应用检测到当前 DeepSeek Profile 缺少 API Key 并打开模型设置，故没有实际调用外部模型；未读取、填写或修改用户凭据。MCP 工具发现、Schema、Kernel 请求序列和有界结果由真实 Streamable HTTP MCP 测试完成。
- 数据与安全：人工验收没有采纳、放弃、确认或改写任何用户候选；只创建了一个空白本地验收对话，提示词仍停留在输入框且未发送。
- Commit：本 Task 以单一目的 Conventional Commit 提交。
