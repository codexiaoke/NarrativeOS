# TASK-0013 移除顶部可见系统状态

状态：Done

## 1. Goal

移除顶部应用栏的可见系统状态胶囊，不再让 Kernel 状态占用界面空间。

## 2. Source requirements

- RPD 章节或需求 ID：桌面工作台与系统状态；
- Accepted ADR：ADR-0002、ADR-0003；
- 模块文档：`docs/standards/frontend.md`、`docs/standards/ui-design-tokens.md`；
- 关联 Issue/Task：TASK-0012。

## 3. Context

TASK-0012 已移除侧栏状态块，顶部仍显示 `SYSTEM READY` 等状态胶囊。用户要求删除该可见状态。

## 4. In scope

- 删除顶部可见状态胶囊及其应用样式；
- 保留健康检查与不可见的无障碍状态播报；
- 保留通知和用户菜单按钮。

## 5. Out of scope

- 删除健康检查；
- 删除通知或用户菜单；
- 修改 Kernel 或跨进程契约。

## 6. Architecture constraints

- Renderer 继续通过 Preload 白名单读取健康状态；
- 不修改 `@narrativeos/ui` 的通用组件，不引入新依赖。

## 7. Acceptance criteria

- [x] 顶部不再显示 `SYSTEM READY`、`CHECKING` 或 `ACTION REQUIRED` 胶囊；
- [x] 状态胶囊的应用级样式与响应式规则全部删除；
- [x] 健康状态变化仍通过 `role="status"` 向辅助技术播报；
- [x] 通知和用户菜单按钮保持可见；
- [x] Renderer 测试与真实 Electron 视觉验收通过。

## 8. Allowed changes

- 允许修改的目录、包或契约：`apps/desktop/src/renderer/`、本 Task；
- 允许新增的文件类型：Markdown。

## 9. Forbidden changes

- 不允许修改的区域：Electron Main、Preload、Kernel、Contracts、`packages/ui`、数据库；
- 不允许引入的依赖或行为：新依赖、停止健康检查、删除通知或用户入口。

## 10. Validation

- 单元测试：Renderer 状态与布局测试；
- 契约/集成测试：None；
- 类型与静态检查：`pnpm check`；
- 构建或冒烟测试：`pnpm package`；
- 人工验收：真实 Electron 窗口视觉检查。

## 11. Data, security and migration

- 数据变更：None；
- 权限/隐私影响：None；
- 回退方案：回退本任务提交。

## 12. Open questions

None。

## 13. Completion evidence

- 修改摘要：移除顶部 `StatusBadge` 及其应用级常规、状态与响应式样式，将健康状态改为不占布局空间的 `role="status"` 文本；
- 验收映射：顶部不再显示任何 Kernel 状态胶囊；健康检查及 checking、ready、error 状态仍保留；通知和用户菜单按钮继续显示；
- 执行的验证及结果：`pnpm check` 通过（4 个测试文件、14 个测试）；`pnpm package` 通过；真实 Electron 开发版视觉验收通过，可见状态胶囊已消失，通知与用户入口完整；
- 未执行验证和原因：None；
- 已知限制：Kernel 状态仅供辅助技术感知，普通视觉界面不再展示健康状态；
- Commit：`14cfeae refactor(desktop): remove visible kernel status`。
