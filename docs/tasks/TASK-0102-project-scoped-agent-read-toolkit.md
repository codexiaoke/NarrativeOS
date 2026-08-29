# TASK-0102 项目范围 Agent 读取工具集

状态：Completed

## Goal

把 TASK-0101 的单一人物查询扩展为面向 C 端创作对话的完整、受控项目读取工具集。DSH 主 Agent 应能按需读取项目概览、素材、世界实体与事件、剧情规划、分集剧本和创作工作流，用真实 Kernel 数据回答用户并引导下一步，而不是把整个项目塞进提示词或依赖聊天记忆猜测。

## Scope

- 保留 `narrative.list_characters` 兼容工具。
- 新增项目概览与素材元数据查询。
- 新增世界实体/事件搜索与单实体详情查询。
- 新增剧情规划查询，可按分集展开场景与节拍。
- 新增分集剧本与单场景查询，返回有界动作、对白和表演信息。
- 新增八步创作工作流状态查询，帮助 Agent 判断下一步。
- 所有工具继续使用 Main 内存中的固定 Project Capability，并通过 Kernel Query Bus 读取正式数据。
- 所有返回值使用紧凑、版本化 DTO，包含数量、截断标记和稳定错误，不返回数据库记录、文件路径或完整项目快照。

## Acceptance criteria

- [x] DSH 可发现并调用 `project.get_overview`、`project.list_sources`、`narrative.search`、`narrative.get_entity`、`plot.get_plan`、`script.get_episode`、`script.get_scene` 与 `workflow.get_status`。
- [x] 工具参数不能指定或切换项目，所有 Kernel 请求都绑定会话当前 Project Scope。
- [x] 用户询问项目概况、世界设定、事件、分集规划、剧本场景、对白或当前创作进度时，Agent 能通过对应工具获得正式数据。
- [x] 分集和场景工具能用剧情契约、Screenplay Workspace 与 Structured Script 的稳定 ID 正确关联数据。
- [x] 所有列表和文本投影有明确上限；搜索大小写不敏感，结果有稳定排序和截断信息。
- [x] 未选择项目、项目不存在、Narrative/Plot/Script 尚未初始化、输入不存在、Kernel 错误与 `local-only` 限制都有稳定结果。
- [x] 回归测试覆盖工具目录、参数校验、项目范围、投影、空状态和错误边界。
- [x] 受影响范围的格式、Lint、类型检查、测试、生产构建与真实 Electron + DSH 冒烟验证通过。

## Non-goals

- 不向模型开放 Candidate Adoption、正式 Command 或任意 CRUD Tool。
- 不在本任务实现候选方案确认卡、右侧项目面板或 Project Command UI。
- 不让 MCP、DSH、Renderer 直接读取 SQLite、Artifact Store 或源文件内容。
- 不把完整 Story Graph、Plot Plan 或 Structured Script 注入每轮上下文。
- 不改变 Kernel 既有 Agent、Candidate、Review 与 Adoption 领域契约。

## Design notes

- `project.open` 是每次工具调用的授权与隐私前置检查；当前 DSH 使用云端模型，`local-only` 项目继续拒绝内容出站。
- 工具按用户任务划分，而不是暴露底层 Query 名称；一次调用只返回完成当前回答所需的紧凑视图。
- `narrative.search` 搜索正式实体和事件，`narrative.get_entity` 再按需加载详情，避免默认返回整个世界模型。
- `plot.get_plan` 默认返回分集摘要；传入 `episodeNumber` 时只展开该集的场景、Treatment 与 Beat。
- `script.get_episode` 先通过 Plot Plan 和 Screenplay Workspace 解析分集到正式脚本版本，`script.get_scene` 再展开单场景。
- 正式写入仍遵循 ADR-0013：AI 只能生成候选；用户在受信 UI 中明确采用后，Main 才能发出 Kernel Command。本任务只补齐安全读取面。

## Validation plan

1. MCP 集成测试验证工具目录、Zod 参数校验和固定 Project Scope。
2. Kernel Stub 覆盖 Overview、World、Artifact、Plot、Screenplay、Script 与 Workflow 的组合投影。
3. 覆盖未初始化、目标不存在、`local-only`、Kernel 失败及结果截断。
4. 运行受影响测试、全仓 Lint、Typecheck、Test、Build/Package。
5. 在真实 Electron 项目对话中分别查询项目概况、地点/事件、分集规划和剧本内容，确认 DSH 调用正确工具并返回 Kernel 数据。

## Validation results

- `pnpm lint`：通过。
- `pnpm typecheck`：10 个工作区包通过。
- `pnpm test`：102 个测试文件、396 项测试通过。
- 受影响文件 `prettier --check`：通过；全仓格式检查仍会读取用户未跟踪的需求文档，本任务不修改该文件。
- `pnpm package`：通过，DSH Runtime 与 macOS arm64 Electron 包构建成功。
- 真实 Electron + DSH + DeepSeek：完整重启 Dev 后，新会话发现全部 9 个项目工具；在《雾灯》项目实际调用项目概览、素材列表、世界搜索、实体详情、人物列表、第一集剧情规划、第一集剧本、第一场详情和工作流状态，稳定关联 5 集剧情、第一集 5 场规划、正式剧本 version 2 与 14 个场景元素。
- 时间游标回归：把世界查询从故事起点改为最新 World Ordinal 后，项目概览中的正式事件数由错误的 0 恢复为 Kernel 中的 2。
