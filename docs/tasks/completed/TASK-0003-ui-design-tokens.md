# TASK-0003 建立 NarrativeOS UI Design Tokens

状态：Done

## 1. Goal

将已确认的 Narrative Workbench 深色视觉提炼为由 `@narrativeos/ui` 统一管理、可在 Renderer 中直接消费的语义化 Design Tokens。

## 2. Source requirements

- RPD 章节或需求 ID：`NarrativeOS_完整RPD.md` 的桌面工作台与创作体验相关要求；
- Accepted ADR：ADR-0001；
- 模块文档：`docs/standards/frontend.md`、`docs/architecture/dependency-rules.md`；
- 关联 Issue/Task：TASK-0002。

## 3. Context

TASK-0002 的静态原型配色已获确认。生产 Renderer 当前仍直接使用零散色值，需要先建立单一 Token 真源和使用约束，再继续生产 UI 架构。

## 4. In scope

- 颜色原始值与颜色语义 Token；
- 排版、间距、圆角、阴影、层级、动效和控件尺寸 Token；
- UI 包公开 CSS 入口；
- Renderer 引入 Token 并将已有基础页面切换到语义 Token；
- Token 命名、分层和使用规范。

## 5. Out of scope

- 浅色主题、用户自定义主题和运行时主题切换；
- React 主题 Provider 或 JavaScript Token 对象；
- 完整组件库和业务页面改造；
- 修改已确认的静态原型视觉。

## 6. Architecture constraints

- Token 由 `@narrativeos/ui` 拥有，UI 包不反向依赖 Renderer；
- 原始 Token 只负责存储视觉值，业务样式优先消费语义 Token；
- 只使用 CSS Custom Properties，不引入新依赖、CSS-in-JS 或主题插件；
- 保持 Renderer 与 UI 包的现有依赖方向。

## 7. Acceptance criteria

- [x] `@narrativeos/ui/tokens.css` 是可公开导入的 Token 入口；
- [x] Token 覆盖颜色、排版、间距、圆角、阴影、层级、动效和常用控件尺寸；
- [x] Renderer 全局样式通过语义 Token 复现已确认的深色基线；
- [x] 项目文档明确 Token 分层、命名、允许用法和禁止用法；
- [x] 格式、Lint、类型、测试与桌面构建全部通过。

## 8. Allowed changes

- 允许修改的目录、包或契约：`packages/ui/`、`apps/desktop/src/renderer/`、`docs/standards/`、`docs/INDEX.md`、本 Task；
- 允许新增的文件类型：CSS、Markdown。

## 9. Forbidden changes

- 不允许修改的区域：Electron Main/Preload、Kernel、Contracts、数据库和原型目录；
- 不允许引入的依赖或行为：新 npm 依赖、远程资源、CSS 框架、组件库或主题插件。

## 10. Validation

- 单元测试：现有 Renderer 和 UI 组件测试；
- 契约/集成测试：验证 CSS 公开导出和 Vite 构建解析；
- 类型与静态检查：`pnpm check`；
- 构建或冒烟测试：`pnpm package`；
- 人工验收：检查 Token 命名、语义映射和 Renderer 视觉。

## 11. Data, security and migration

- 数据变更：None；
- 权限/隐私影响：None；
- 回退方案：回退本任务提交，Renderer 恢复局部样式值。

## 12. Open questions

None。

## 13. Completion evidence

- 修改摘要：在 `@narrativeos/ui` 新增 135 个 CSS Custom Properties，包含 Reference、System 和 Foundation 三层 Token；新增公开 CSS 导出；Renderer 引入该入口并将现有基础页面改为消费语义 Token；新增强制使用规范及文档索引；
- 验收映射：`packages/ui/package.json` 公开 `./tokens.css`；Token 真源覆盖颜色、排版、间距、形状、阴影、动效、控件尺寸和 z-index；Renderer 样式不再使用直接颜色值或 Reference Color Token；`ui-design-tokens.md` 已记录分层、命名、用法和主题边界；
- 执行的验证及结果：`pnpm check` 通过，包含 Prettier、ESLint、7 个工作区类型检查及 4 个测试文件/12 个测试；`pnpm package` 通过并成功生成 macOS arm64 应用；`pnpm smoke` 通过，Kernel 达到 ready 后正常退出；静态扫描确认 Renderer/UI 消费代码无直接颜色值和 Reference Token；
- 未执行验证和原因：未新增 Token 专用单元测试，CSS 声明本身无运行时分支，由静态扫描、Vite 生产构建和真实 Electron 冒烟验证覆盖；
- 已知限制：V1 仅定义已确认的深色主题，未提供浅色主题、运行时主题切换和 JavaScript Token 对象；
- Commit：`1457447`。
