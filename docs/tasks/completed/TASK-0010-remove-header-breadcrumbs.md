# TASK-0010 移除顶部面包屑

状态：Done

## 1. Goal

移除顶部应用栏的面包屑，只保留搜索、系统状态和用户操作。

## 2. Source requirements

- RPD 章节或需求 ID：桌面工作台与创作体验；
- Accepted ADR：ADR-0002；
- 模块文档：`docs/standards/frontend.md`、`docs/standards/ui-design-tokens.md`；
- 关联 Issue/Task：TASK-0008、TASK-0009。

## 3. Context

顶部品牌标识已经移除，面包屑仍占用应用栏左侧。当前页面标题已在工作区工具栏明确展示，顶部面包屑信息重复。

## 4. In scope

- 删除顶部面包屑结构和样式；
- 删除对应网格列与响应式规则；
- 保持搜索与右侧操作区位置稳定。

## 5. Out of scope

- 修改工作区页面标题；
- 修改搜索、状态或用户操作行为；
- 修改导航与路由。

## 6. Architecture constraints

- 不改变 Renderer 数据边界；
- 使用现有 Design Tokens，不引入新依赖。

## 7. Acceptance criteria

- [x] 顶部应用栏不再渲染“当前位置”面包屑；
- [x] 面包屑样式与网格占位全部删除；
- [x] 搜索、状态和用户操作区在真实 Electron 窗口无裁切或错位；
- [x] Renderer 测试与桌面包构建通过。

## 8. Allowed changes

- 允许修改的目录、包或契约：`apps/desktop/src/renderer/`、本 Task；
- 允许新增的文件类型：Markdown。

## 9. Forbidden changes

- 不允许修改的区域：Electron Main、Preload、Kernel、Contracts、数据库；
- 不允许引入的依赖或行为：新依赖、隐藏搜索或系统状态。

## 10. Validation

- 单元测试：Renderer 组件测试；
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

- 修改摘要：删除顶部“工作空间 / 项目总览”面包屑结构、全部对应样式及响应式隐藏规则，将应用栏收敛为搜索与操作两列；
- 验收映射：Renderer 不再渲染 `当前位置` 导航；顶部网格在常规、1040px 与 840px 三档均只承载搜索和操作区；
- 执行的验证及结果：`pnpm check` 通过（4 个测试文件、14 个测试）；`pnpm package` 通过；真实 Electron 开发版视觉验收通过，搜索、系统状态与用户操作完整可见；
- 未执行验证和原因：None；
- 已知限制：工作区页面标题继续承担当前位置识别，本任务未修改页面级导航；
- Commit：`08fe3a5 refactor(desktop): remove header breadcrumbs`。
