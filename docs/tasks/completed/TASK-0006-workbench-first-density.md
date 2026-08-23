# TASK-0006 调整工作台优先的布局密度

状态：Done

## 1. Goal

压缩全局导航与顶部 Chrome 的默认占用，让 NarrativeOS 中央创作工作台获得更充足的水平和垂直空间。

## 2. Source requirements

- RPD 章节或需求 ID：桌面工作台与分镜创作体验；
- Accepted ADR：ADR-0002；
- 模块文档：`docs/standards/frontend.md`、`docs/standards/ui-design-tokens.md`；
- 关联 Issue/Task：TASK-0004。

## 3. Context

真实桌面窗口验收后，左侧导航与顶部两层栏占用偏大。专业创作工具应优先保证画布容量，全局 Chrome 应保持紧凑但可读。

## 4. In scope

- 压缩左侧导航宽度、顶部应用栏高度和页面工具栏高度；
- 略微收紧 Inspector 和底部生成队列；
- 同步 macOS 窗口交通灯位置；
- 在真实 Electron 窗口中检查布局占用。

## 5. Out of scope

- 可拖拽调整面板宽度；
- 导航手动折叠与偏好持久化；
- 业务页面、路由与交互行为。

## 6. Architecture constraints

- 不改变 `AppLayout` 的数据边界和语义结构；
- 使用现有 Design Tokens，不引入新依赖；
- 960px 最小窗口下主工作区仍可用。

## 7. Acceptance criteria

- [x] 默认左侧导航宽度不超过 176px；
- [x] 顶部应用栏不超过 40px，页面工具栏不超过 68px；
- [x] 默认窗口中中央工作区相较 TASK-0004 同时获得更多水平与垂直空间；
- [x] 导航文字、工具栏按钮和 Kernel 状态无非预期裁切；
- [x] `pnpm check`、`pnpm package` 和真实 Electron 视觉验收通过。

## 8. Allowed changes

- 允许修改的目录、包或契约：`apps/desktop/src/renderer/styles.css`、`apps/desktop/src/main/main.ts`、本 Task；
- 允许新增的文件类型：Markdown。

## 9. Forbidden changes

- 不允许修改的区域：Preload、Kernel、Contracts、数据库和业务组件；
- 不允许引入的依赖或行为：新依赖、缩放整个 Renderer、隐藏核心导航文字。

## 10. Validation

- 单元测试：现有 Renderer 组件测试；
- 契约/集成测试：None；
- 类型与静态检查：`pnpm check`；
- 构建或冒烟测试：`pnpm package`；
- 人工验收：开发版 Electron 默认窗口视觉检查。

## 11. Data, security and migration

- 数据变更：None；
- 权限/隐私影响：None；
- 回退方案：回退本任务提交。

## 12. Open questions

None。

## 13. Completion evidence

- 修改摘要：压缩全局应用栏、左侧导航、页面工具栏、Inspector 与底部生成队列，并同步调整 macOS 交通灯位置；
- 验收映射：左侧导航由 216px 收紧至 176px，应用栏由 46px 收紧至 40px，页面工具栏由 82px 收紧至 66px，Inspector 由 280px 收紧至 248px，底部队列由 64px 收紧至 52px；默认窗口下中央工作区横向增加约 72px、纵向增加 34px；
- 执行的验证及结果：`pnpm check` 通过（4 个测试文件、14 个测试）；`pnpm package` 通过；`pnpm smoke` 通过；使用真实 Electron 开发版在 `http://localhost:43123/` 完成视觉验收，工作区各区域完整可见，导航文字、按钮与 Kernel 状态无非预期裁切；
- 未执行验证和原因：未增加像素级 DOM 自动化测试，本次为纯布局密度调整，已由现有组件测试、构建及真实 Electron 视觉检查覆盖；
- 已知限制：面板仍采用固定默认宽度，手动折叠、拖拽调整和偏好持久化不在本任务范围；
- Commit：`4af5cf0 refactor(desktop): prioritize workbench canvas`。
