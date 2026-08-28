# TASK-0098 项目与对话侧栏

状态：Completed

## Goal

将 AI 创作工作台左侧栏收敛为真实项目列表与对话列表，保留顶部“新对话”和底部“设置”，删除功能菜单和业务快捷入口。

## Acceptance criteria

- [x] 左侧栏保留 NarrativeOS 品牌、“新对话”、折叠控制和底部“设置”。
- [x] 项目列表来自 Kernel `projects.list()`，具有加载、空状态、失败和重试表现。
- [x] 对话列表继续来自本地 DSH 持久化会话，支持选择、运行状态与搜索。
- [x] 项目与对话均使用稳定 ID、语义化按钮和可见选中状态。
- [x] 左侧栏不出现首页、最近创作、分集、人物、剧情或其他业务快捷菜单。
- [x] 中间 AI 对话、模型选择和设置行为不受影响。
- [x] 回归测试、类型检查、静态检查和真实 Electron 验证通过。

## Non-goals

- 本任务不建立 Project 与 DSH Session 的持久化归属关系；现有 Runtime Session 契约没有 `projectId`，对话列表暂时保持工作区全局范围。
- 本任务不实现右侧项目内容面板。
- 本任务不新增项目创建、删除、重命名或排序交互。

## Implementation notes

- 项目事实只通过 Preload 白名单的 Kernel Query 获取，Renderer 仅保存当前选中项目 ID。
- 不用 Session ID、标题或本地临时映射推断项目归属。
- 侧栏样式继续使用 NarrativeOS System Tokens，不新增原始色值。

## Validation

- 受影响文件 Prettier 检查通过。
- `pnpm lint` 通过。
- `pnpm typecheck` 通过。
- `pnpm test` 通过：99 个测试文件、377 项测试。
- `pnpm package` 通过，macOS arm64 Electron 应用完成打包。
- 真实 Electron 验证通过：Kernel 项目加载与选择、DSH 对话展示与选择、侧栏收起/展开、新对话和设置入口均可用；中间对话区域保持原有行为。
