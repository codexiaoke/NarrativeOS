# TASK-0004 实现全局桌面布局

状态：Done

## 1. Goal

在生产 Electron Renderer 中建立可扩展的 NarrativeOS 全局工作台布局，并通过真实桌面窗口验证。

## 2. Source requirements

- RPD 章节或需求 ID：`NarrativeOS_完整RPD.md` 的项目、故事、分镜、素材、生成任务和桌面工作台要求；
- Accepted ADR：ADR-0001、ADR-0002、ADR-0003；
- 模块文档：`docs/standards/frontend.md`、`docs/standards/ui-design-tokens.md`、`docs/architecture/system-overview.md`；
- 关联 Issue/Task：TASK-0002、TASK-0003。

## 3. Context

静态 Narrative Workbench 原型的风格和 Design Tokens 已确认，但生产 Renderer 仍是基础健康状态展示页。业务 Feature 开发前需先建立稳定的全局 Shell 和可滚动边界。

## 4. In scope

- 顶部应用栏、左侧主导航、中央工作区、右侧 Inspector 和底部生成队列；
- 项目总览空状态作为布局内容样例；
- Production Kernel 健康状态在全局 Shell 中持续展示；
- 1280×800 默认窗口、960px 最小宽度和狭屏响应式边界；
- macOS 隐藏式原生标题栏与可拖拽顶栏；
- 组件测试和真实 Electron 窗口视觉验收。

## 5. Out of scope

- 路由、真实项目数据和导航切换；
- 侧边栏拖拽缩放、持久化布局偏好和多窗口；
- 项目创建、导入剧本和搜索交互；
- 故事、分镜、素材和生成中心的业务页面；
- 新 UI 第三方依赖或图标包。

## 6. Architecture constraints

- 全局布局属于 `apps/desktop` Renderer，不上升为通用 UI 包；
- 布局组件仅接收展示状态，不访问 Preload 或 Kernel；
- `App` 保持为健康查询与页面组装边界；
- 样式只使用已接受的语义 Token，除窗口交通灯官方颜色外不写直接色值；
- 核心布局使用语义化 HTML 地标和可访问名称。

## 7. Acceptance criteria

- [x] 1280×800 真实 Electron 窗口同时展示顶栏、导航、工作区、Inspector 和生成队列，无页面级滚动；
- [x] 窗口宽度低于 1180px 时 Inspector 自动隐藏，960px 最小窗口下主工作区仍可用；
- [x] 布局组件不访问 Electron/Preload，Production Kernel 状态由 `App` 以 Props 传入；
- [x] 导航、主内容、Inspector 和生成队列具备可访问地标或名称；
- [x] 健康状态的 checking、ready 和 error 表示仍有自动测试覆盖；
- [x] `pnpm check`、`pnpm package` 和真实桌面启动验收通过。

## 8. Allowed changes

- 允许修改的目录、包或契约：`apps/desktop/src/renderer/`、`apps/desktop/src/main/main.ts`、本 Task；
- 允许新增的文件类型：TSX、CSS、Markdown。

## 9. Forbidden changes

- 不允许修改的区域：Preload、Kernel、Contracts、数据库、UI Token 真源和原型目录；
- 不允许引入的依赖或行为：新 npm 依赖、图标库、路由库、样式框架、网络资源或假业务行为。

## 10. Validation

- 单元测试：布局地标、导航选中态和健康状态展示；
- 契约/集成测试：现有 Preload 健康查询测试；
- 类型与静态检查：`pnpm check`；
- 构建或冒烟测试：`pnpm package`、`pnpm smoke`；
- 人工验收：启动真实 Electron 窗口并检查 1280×800 布局。

## 11. Data, security and migration

- 数据变更：None；
- 权限/隐私影响：None；
- 回退方案：回退本任务提交，恢复原健康状态首页和默认窗口标题栏。

## 12. Open questions

None。

## 13. Completion evidence

- 修改摘要：新增纯展示 `AppLayout`，实现顶部应用栏、项目导航、项目总览工作区、Inspector 和生成队列；`App` 保留 Kernel 健康查询职责并以 Props 传入布局；macOS 启用 `hiddenInset` 标题栏与可拖拽应用栏；补充响应式布局与组件测试；
- 验收映射：真实 Electron 默认窗口同时展示全部五个区域；拖拽到最小宽度后 Inspector 隐藏且三列核心工作区仍完整；`AppLayout` 文件不访问 `window.narrativeOS`；组件测试验证主导航、main、Inspector、生成队列和选中导航；
- 执行的验证及结果：`pnpm check` 通过，包含 Prettier、ESLint、7 个工作区类型检查及 4 个测试文件/14 个测试；`pnpm package` 通过并生成 macOS arm64 应用；`pnpm smoke` 通过；开发版 Electron 真实启动后 Kernel 显示 `SYSTEM READY`；Computer Use 分别检查默认宽度与 960px 最小宽度布局；Renderer 颜色静态扫描无直接色值；
- 未执行验证和原因：未测试路由切换和工作区按钮行为，这些交互明确不在本布局基础任务范围内；
- 已知限制：项目数据为空状态文案，导航和操作按钮尚未连接路由与命令；当前右侧 Inspector 通过媒体查询隐藏，尚未支持用户手动展开/收起；
- Commit：`126ef90`。
