# TASK-0101 项目范围 Agent 查询工具

状态：Completed

## Goal

把 DSH 主创作 Agent 与当前 NarrativeOS 项目建立受控、可验证的读取闭环。首个纵向切片让用户在项目会话中询问“有哪些人物”时，Agent 通过 Kernel Query Tool 读取正式人物数据，而不是依赖聊天上下文、Renderer 缓存或模型猜测。

## Scope

- 为 DSH 会话增加可选 `projectId` 范围，并在 Main 边界验证项目存在。
- 在 Electron Main 启动仅监听环回地址的 MCP Tool Gateway。
- 每个 DSH 会话获得只绑定一个 Project 和允许工具集合的随机能力票据；票据不进入 Renderer、模型参数或会话记录。
- 通过 DSH 官方 MCP Client 注册 `narrative.list_characters` Query Tool。
- Tool Gateway 组合 Kernel `project.open`、`narrative.getOverview` 与 `narrative.getWorldState` Query，并投影有界人物 DTO。
- `local-only` 项目拒绝把项目内容发送给当前云端 DeepSeek Runtime。
- 保留现有 DSH JSONL 会话恢复、项目侧栏分组、模型选择、思考和工具展示。

## Acceptance criteria

- [x] 当前项目下新建或恢复的对话会把稳定 `projectId` 传入 DSH Runtime，跨 IPC 输入经过运行时校验。
- [x] DSH Runtime 只能拿到与该会话项目绑定的能力票据，Tool 参数不能选择或切换项目。
- [x] 用户询问“当前项目有哪些人物”时，DSH 可以调用 `narrative.list_characters` 并返回 Kernel 中的真实人物名称与有界摘要。
- [x] 未选择项目、项目不存在、Narrative 未初始化、Kernel 错误和 `local-only` 隐私限制都有稳定、安全且可展示的结果。
- [x] Tool Gateway 仅监听 `127.0.0.1`，要求 Bearer 能力票据，关闭会话或应用时撤销票据并清理监听器。
- [x] Renderer、Preload、Main、Runtime 与 Gateway 的契约/回归测试通过。
- [x] 受影响范围的格式、Lint、类型检查、测试和生产构建通过；真实 Electron 中完成项目人物查询冒烟验证。

## Non-goals

- 不开放人物、世界、剧情或剧本的写入工具。
- 不让 DSH、MCP 或 Renderer 直接读取项目数据库、Artifact Store 或项目文件。
- 不实现 Proposal、Adoption、Command 或 Job Tool。
- 不把完整项目或整份 Story Graph 注入每轮 Prompt。
- 不替换 Kernel 已有 Agent Workflow，也不把 DSH Session 提升为项目事实真源。

## Design notes

- Tool Gateway 是 Main 的受控协议路由，不拥有领域规则；所有事实读取仍由 Kernel Query Bus 完成。
- 能力票据在 Main 内存中映射到固定 Project Scope，模型调用的 Tool Schema 不包含 `projectId`。
- MCP 使用无状态 Streamable HTTP；每个请求先验证固定 Bearer 票据，再创建该 Project Scope 的 Tool 投影。
- 人物列表按名称和稳定 ID 排序，限制最多 50 项，只返回列表场景需要的字段和截断标识。
- 会话项目绑定仍是本地交互元数据，不成为人物或项目业务事实；Kernel 在每次 Query 时重新验证项目。
- 当前模型是云端 DeepSeek，因此 `local-only` 项目默认拒绝内容出站；后续本地模型可通过独立能力策略放开。

## Validation plan

1. Runtime Contract 测试合法/非法/兼容的 `projectId`。
2. Runtime 测试项目范围绑定、重绑守卫、能力票据注入与释放。
3. Gateway 单元/集成测试鉴权、固定 Project Scope、真实人物投影、未初始化和隐私拒绝。
4. Main IPC、Preload 与 Renderer 测试项目范围随新建/恢复/切换会话传递。
5. 使用真实 DSH + DeepSeek 在 Electron 中选择一个有人物的项目，询问人物列表并确认出现 Tool Call 与真实结果。

## Validation results

- `pnpm lint`：通过。
- `pnpm typecheck`：10 个工作区包通过。
- `pnpm test`：102 个测试文件、392 个测试通过。
- 受影响文件 `prettier --check`：通过。全仓 `pnpm format:check` 仅被用户未跟踪的 `NarrativeOS_功能需求明细.md` 阻断，本任务未修改该文件。
- `pnpm package`：通过，DSH Runtime 与 macOS arm64 Electron 包构建成功。
- 真实 Electron + DSH + DeepSeek：在“DeepSeek 推理验收”项目询问人物，出现 `mcp__narrativeos__narrative_list_characters…` Tool Call，并从 Kernel 返回《雾灯》的 5 位人物：顾鸣、顾海、老船长、老码头工、沈叔。
