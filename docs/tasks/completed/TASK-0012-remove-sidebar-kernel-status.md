# TASK-0012 移除侧栏 Kernel 状态块

状态：Done

## 1. Goal

删除侧栏底部 Kernel 状态块与分隔线，仅在顶部应用栏保留系统状态。

## 2. Source requirements

- RPD 章节或需求 ID：桌面工作台与系统状态；
- Accepted ADR：ADR-0002、ADR-0003；
- 模块文档：`docs/standards/frontend.md`、`docs/standards/ui-design-tokens.md`；
- 关联 Issue/Task：TASK-0004、TASK-0011。

## 3. Context

当前系统状态同时出现在顶部状态徽标与侧栏底部，信息重复且占用侧栏空间。用户要求删除侧栏状态块。

## 4. In scope

- 删除侧栏 Kernel 状态块及上方分隔线；
- 删除仅供侧栏详情使用的状态字段与样式；
- 保留顶部状态徽标，并维持状态变化的无障碍播报；
- 保留底部设置入口。

## 5. Out of scope

- 删除顶部系统状态；
- 修改健康检查契约或错误处理流程；
- 修改设置入口行为。

## 6. Architecture constraints

- Renderer 仍只通过 Preload 白名单读取健康状态；
- 不修改跨进程契约，不引入新依赖。

## 7. Acceptance criteria

- [x] 侧栏不再显示 Kernel 状态、详情或上方分隔线；
- [x] 设置入口继续固定在侧栏底部；
- [x] 顶部状态徽标继续反映 checking、ready 和 error 状态；
- [x] 状态变化仍可被辅助技术感知；
- [x] Renderer 测试与真实 Electron 视觉验收通过。

## 8. Allowed changes

- 允许修改的目录、包或契约：`apps/desktop/src/renderer/`、本 Task；
- 允许新增的文件类型：Markdown。

## 9. Forbidden changes

- 不允许修改的区域：Electron Main、Preload、Kernel、Contracts、数据库；
- 不允许引入的依赖或行为：新依赖、移除健康检查、隐藏所有系统状态。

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

- 修改摘要：删除侧栏 Kernel 状态节点、容器分隔线、全部关联样式与仅用于详情展示的数据；设置按钮改为侧栏直接子项，顶部状态操作区增加动态播报；
- 验收映射：侧栏不再存在 `.kernel-status` 或 `.sidebar__footer`；设置保持在侧栏底部；顶部徽标仍呈现 checking、ready 与 error，并通过 `aria-live="polite"` 播报变化；
- 执行的验证及结果：`pnpm check` 通过（4 个测试文件、14 个测试）；`pnpm package` 通过；真实 Electron 开发版视觉验收通过，侧栏状态与分隔线消失，设置入口贴底且顶部状态可见；
- 未执行验证和原因：None；
- 已知限制：顶部状态只显示简短状态标签，不再展示 Kernel 启动时间与详情；
- Commit：`d640de6 refactor(desktop): remove sidebar kernel status`。
