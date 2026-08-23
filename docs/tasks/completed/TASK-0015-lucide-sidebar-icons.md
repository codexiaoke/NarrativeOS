# TASK-0015 统一侧栏 Lucide 图标

状态：Done

## 1. Goal

将左侧栏的功能图标统一替换为 Lucide SVG 图标，消除 Unicode 占位字符。

## 2. Source requirements

- RPD 章节或需求 ID：桌面工作台导航；
- Accepted ADR：ADR-0001、ADR-0002；
- 模块文档：`docs/standards/frontend.md`、`docs/standards/ui-design-tokens.md`；
- 关联 Issue/Task：TASK-0009、TASK-0014。

## 3. Context

通知入口已经接入 Lucide，但左侧主导航、项目切换箭头和设置入口仍使用 Unicode 字符，风格与描边不统一。用户要求截图区域内的功能图标全部使用图标库。

## 4. In scope

- 替换七个主导航图标；
- 替换项目切换下拉箭头；
- 替换设置齿轮图标；
- 保持现有图标颜色、选中态和无障碍名称。

## 5. Out of scope

- 替换工作区卡片、搜索、更多操作或 Inspector 图标；
- 将项目封面文字“新”改为图标；
- 修改导航行为。

## 6. Architecture constraints

- 使用已安装的 `lucide-react` 具名静态导入；
- 图标仅承担展示，按钮继续提供文本或 `aria-label`；
- 不新增依赖或通用包装层。

## 7. Acceptance criteria

- [x] 七个主导航按钮均渲染 Lucide SVG，不再渲染 Unicode 图标；
- [x] 项目切换箭头和设置入口使用 Lucide SVG；
- [x] 当前选中图标继续使用强调色；
- [x] 侧栏功能文字与完整无障碍名称不变；
- [x] Renderer 测试与真实 Electron 视觉验收通过。

## 8. Allowed changes

- 允许修改的目录、包或契约：`apps/desktop/src/renderer/`、本 Task；
- 允许新增的文件类型：Markdown。

## 9. Forbidden changes

- 不允许修改的区域：Electron Main、Preload、Kernel、Contracts、数据库、其他工作区包；
- 不允许引入的依赖或行为：第二个图标库、动态图标映射、导航行为变化。

## 10. Validation

- 单元测试：Renderer 布局测试；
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

- 修改摘要：使用 `House`、`ScrollText`、`PanelsTopLeft`、`Orbit`、`Diamond`、`Sparkles`、`GitBranch` 替换七个导航字符，并使用 `ChevronDown` 与 `Settings` 替换项目箭头和设置齿轮；
- 验收映射：七个导航按钮均渲染 16px Lucide SVG；项目切换箭头为 14px SVG；设置入口为 16px SVG；选中图标继续继承强调色，文案和无障碍名称未变；
- 执行的验证及结果：`pnpm check` 通过（4 个测试文件、14 个测试）；`pnpm package` 通过；真实 Electron 开发版视觉验收通过，侧栏图标对齐、描边与选中态正常；
- 未执行验证和原因：None；
- 已知限制：项目封面“新”仍是文字标识；工作区卡片、搜索和其他操作图标不在本任务范围；
- Commit：`16e9517 refactor(desktop): unify sidebar icons`。
