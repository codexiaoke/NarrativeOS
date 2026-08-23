# TASK-0011 移除导航选中竖条

状态：Done

## 1. Goal

移除左侧导航选中项右侧的荧光竖条，同时保留清晰的选中状态。

## 2. Source requirements

- RPD 章节或需求 ID：桌面工作台与创作体验；
- Accepted ADR：ADR-0002；
- 模块文档：`docs/standards/frontend.md`、`docs/standards/ui-design-tokens.md`；
- 关联 Issue/Task：TASK-0009。

## 3. Context

当前选中导航同时使用背景、文字、图标颜色和右侧荧光竖条表达状态。用户要求删除右侧竖条，其他选中反馈已经足够。

## 4. In scope

- 删除导航选中竖条的 DOM 与样式；
- 保留选中背景、文字、图标颜色与 `aria-current`；
- 清理响应式选择器中的关联引用。

## 5. Out of scope

- 修改导航文案、图标或行为；
- 重新设计其他选中状态。

## 6. Architecture constraints

- 不改变导航语义与 Renderer 数据边界；
- 不引入新依赖。

## 7. Acceptance criteria

- [x] 左侧导航选中项不再渲染右侧竖条；
- [x] 选中背景、文字、图标颜色和 `aria-current` 保持有效；
- [x] 紧凑与窄屏侧栏样式无残留引用；
- [x] Renderer 测试与真实 Electron 视觉验收通过。

## 8. Allowed changes

- 允许修改的目录、包或契约：`apps/desktop/src/renderer/`、本 Task；
- 允许新增的文件类型：Markdown。

## 9. Forbidden changes

- 不允许修改的区域：Electron Main、Preload、Kernel、Contracts、数据库；
- 不允许引入的依赖或行为：新依赖、移除全部选中状态。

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

- 修改摘要：删除选中导航项的 `.nav-item__indicator` 节点、全部视觉样式及窄屏选择器引用；
- 验收映射：选中项不再显示右侧荧光竖条，`is-active` 背景、强调图标和 `aria-current="page"` 均保持；
- 执行的验证及结果：`pnpm check` 通过（4 个测试文件、14 个测试）；`pnpm package` 通过；真实 Electron 开发版视觉验收通过，选中背景完整且右侧竖条已消失；
- 未执行验证和原因：None；
- 已知限制：None；
- Commit：`bff78bd refactor(desktop): remove nav selection indicator`。
