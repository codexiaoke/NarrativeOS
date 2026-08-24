# TASK-0062 Renderer Hash Routing

状态：Completed

## 1. Goal

用正式客户端路由替换 Renderer 内易失的 `activeView` 状态，使全局项目列表、设置以及项目下的总览、故事、剧本、分镜、素材、生成和版本工作台都有稳定地址；刷新、前进/后退和项目切换后能够从路由恢复正确项目与工作台。

## 2. Gap analysis

- `AppLayout` 用初始值固定为 `overview` 的 React `useState` 切换工作台，刷新必然丢失当前页面；
- `App` 启动后固定打开项目列表第一项，不读取页面中的 Project ID；
- 未使用 Router，菜单、项目切换器和“导入剧本”按钮只切组件，没有可恢复导航历史；
- 设置属于全局页面，但当前与项目页面共用同一个临时 view 状态；
- 分镜、生成和版本菜单目前没有导航行为。

## 3. Design

- 使用官方 `react-router` Hash Router；Hash 中的客户端路径不依赖 HTTP fallback，兼容开发服务器和 Electron 打包后的 `file://` 页面；
- 路由作为页面与当前 Project ID 的唯一 UI 导航真源，不再复制到 `activeView` 或本地存储；
- 路径：`/projects`、`/settings`、`/projects/:projectId`、`/projects/:projectId/story|script|storyboard|assets|generation|versions`；
- 根路径和未知路径安全替换到 `/projects`；项目路由按参数打开项目，失败显示现有安全错误状态，不静默打开其他项目；
- 从项目切换器切换项目时保留当前项目工作台；从全局项目列表打开项目时进入项目总览；新建成功后进入新项目总览；
- 尚未实现业务内容的分镜、生成和版本页面先进入有明确状态的稳定占位路由，不再点击无反应。

## 4. Acceptance criteria

- [x] 刷新项目故事、剧本、素材、设置页面后仍停留在同一路由；
- [x] 刷新包含 Project ID 的路由时打开该项目，不再固定打开列表第一项；
- [x] `/projects` 是无项目上下文的全局项目入口，设置可在未选择项目时访问；
- [x] 所有左侧菜单都有确定路由、正确选中态和浏览历史；
- [x] 项目切换保留当前工作台，新建项目进入新项目总览；
- [x] 根路径、未知路径和不存在项目不会错误落到其他项目；
- [x] Renderer 测试覆盖直接进入、刷新等价重挂载、前进/后退、项目切换和非法路径；
- [x] tracked Prettier、lint、typecheck、全量测试、desktop package 与 packaged smoke 通过。

## 5. Allowed changes

- `apps/desktop` Renderer 路由、布局、项目加载、相关测试和运行时依赖；
- 本 Task Spec 与相关前端模块文档。

## 6. Forbidden changes

- 不把路由状态写入项目数据库，不让 Renderer 接触文件系统或通用 IPC；
- 不改变项目、Narrative、Script 或 Production 领域语义；
- 不用 Browser Router 依赖打包环境不存在的服务器 fallback；
- 不提交 `.codegraph/` 或 `NarrativeOS_功能需求明细.md`。

## 7. Completion evidence

- 修改摘要：桌面 Renderer 入口接入 React Router `HashRouter`，建立全局项目、设置和七个项目工作台的稳定路径；菜单、项目切换、新建项目和导入入口统一通过路由导航，项目由 URL 中的稳定 ID 打开，不再启动时默认打开首项；分镜、生成和版本在业务 UI 接入前提供可刷新占位页；
- 验收映射：路由单元测试覆盖完整路径表与非法参数；Renderer 集成测试覆盖项目直达、刷新等价重挂载、设置直达、前进/后退、项目切换保留工作台、全部占位工作台、未知路径回落和不存在项目错误；
- 验证结果：tracked Prettier 通过；`pnpm lint` 通过；`pnpm typecheck` 通过；`pnpm test` 通过（71 files / 279 tests）；`pnpm package` 通过；`pnpm smoke` 通过并报告 Protocol v21 和完整 Kernel 流程 ready；开发进程在依赖安装后完整重启，Vite、Main、Preload、Kernel 与 Agent Host 正常启动；
- 验证说明：聚合命令 `pnpm check` 的格式阶段会扫描用户保留的未跟踪 `NarrativeOS_功能需求明细.md` 并因其既有格式失败，因此改为对全部 tracked 文件执行 Prettier，再分别执行完整 lint、typecheck 和 test；未修改或提交该文件；
- 已知限制：分镜、生成和版本当前只有稳定路由与明确占位，业务页面仍由后续模块接入；Hash 路径显示在桌面页面 URL 的 `#` 后，由路由库管理浏览历史；
- Commit：`0bbc38e feat(desktop): add persistent workspace routing`；文档完成提交见本任务历史。
