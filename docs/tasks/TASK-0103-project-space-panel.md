# TASK-0103 右侧项目空间第一版

状态：Completed

## 1. Goal

在 AI 对话右侧提供一个与当前项目绑定、可手动切换且不触发模型调用的项目空间，承载故事、剧本、分镜、生成、素材和制作信息的首版只读浏览体验。

## 2. Source requirements

- RPD 章节或需求 ID：C 端 AI 原生创作工作台与项目内容浏览。
- Accepted ADR：ADR-0003、ADR-0004、ADR-0013、ADR-0017、ADR-0022。
- 模块文档：`docs/modules/workspace-project.md`、`docs/modules/narrative-foundation.md`、`docs/modules/production-shot-contracts.md`、`docs/modules/production-storyboard-panels.md`、`docs/modules/production-storyboard-release.md`。
- 关联 Issue/Task：TASK-0091、TASK-0097、TASK-0100、TASK-0102。

## 3. Context

当前 Renderer 已采用左侧项目/对话树与中间 AI 对话，但 DSH 三栏框架的右侧详情列始终关闭，并且其可用性错误地绑定到非空会话。用户需要在不消耗 Token 的情况下直接浏览项目内容，同时为后续分镜、生成和制作能力保留扩展空间。

### 3.1 上游设计就绪检查

- [x] 本任务只增加 Renderer 查询视图与 UI 状态，不新增领域概念或混合枚举。
- [x] 项目事实继续由各 Kernel Bounded Context 拥有，Renderer 只调用现有 Query。
- [x] 稳定身份与版本沿用现有公共 Contract。
- [x] Source、Target 与正式实现数据继续使用现有隔离语义。
- [x] 无数据库、Schema 或迁移变化。
- [x] 面板浏览不进入模型上下文，不触发 Prompt、Agent 或生成调用。
- [x] 适用 ADR 已确认，无需新增 ADR。

## 4. In scope

- 将 DSH 右侧详情列从会话非空状态解耦，允许项目空间在空白对话中显示。
- 提供故事、剧本、分镜、生成、素材和制作六个可点击切换的模块及模块内二级栏目。
- 根据当前模块和栏目懒加载现有 Preload 白名单 Query，并提供加载、空、错误和重试状态。
- 提供跟随、固定、刷新、关闭和重新打开能力；手动浏览不调用 DSH 或模型。
- 保留现有右栏拖拽宽度与窄窗口让位行为。

## 5. Out of scope

- AI 回答到项目对象的自动语义定位。
- 候选差异、采纳或其他正式写命令。
- 新增生成 Job、素材分类或生产领域 Contract。
- 分镜大画布和超过现有详情列上限的全屏工作模式。

## 6. Architecture constraints

- Renderer 只能通过现有 Preload 具名 Query 读取项目事实。
- 面板中的项目数据是可失效查询快照，不成为第二真源。
- 所有切换、跟随和固定状态只属于 Renderer UI 状态。
- 不把项目快照注入 DSH Session 或模型上下文。

## 7. Acceptance criteria

- [x] 选择项目后，即使当前对话为空，右侧项目空间仍默认显示并可关闭、重新打开和拖拽。
- [x] 用户可在六个模块与各自二级栏目之间点击切换，当前选择具有明确的可访问状态。
- [x] 切换只调用当前视图需要的本地 Query，不调用 `dsh.sendMessage`。
- [x] 故事、剧本、分镜、生成、素材和制作均展示真实查询结果或准确的空状态，不展示伪造数据。
- [x] 项目切换和快速连续导航不会让旧查询结果覆盖新视图。
- [x] 查询失败可重试；未选择项目时不发出项目 Query。
- [x] 跟随、手动浏览和固定状态有明确文字与按钮语义。
- [x] Renderer 回归测试、类型检查、静态检查、构建和真实 Electron 冒烟验证通过。

## 8. Allowed changes

- 允许修改：`apps/desktop/src/renderer`、`packages/dsh-webui/src/layout`、对应测试与本 Task Spec。
- 允许新增：项目空间 React 组件、CSS Module 和测试。

## 9. Forbidden changes

- 不修改 Kernel 领域规则、数据库、Main IPC、Preload 白名单或公共 Contract。
- 不新增依赖，不让 Renderer 访问 Node、SQLite、文件系统或 DSH 内部状态。
- 不实现任何项目写入或自动采纳。

## 10. Validation

- 单元测试：项目空间模块切换、懒加载、空状态、错误重试和陈旧响应保护。
- 契约/集成测试：现有 Preload 与 App 测试保持通过。
- 类型与静态检查：`pnpm typecheck`、`pnpm lint`。
- 构建或冒烟测试：受影响包构建及 Electron Dev 实际窗口。
- 人工验收：在真实项目中浏览故事、剧本、分镜、生成、素材和制作模块，确认聊天未被发送。

## 11. Data, security and migration

- 数据变更：None。
- 权限/隐私影响：只读取当前用户已打开项目的现有本地 Query；不增加数据出站。
- 回退方案：回退 Renderer 项目空间与 DSH 详情所有者解耦提交即可恢复原布局。

## 12. Open questions

None。

## 13. Completion evidence

- 修改摘要：将 DSH 详情列改为项目所有者驱动；新增六模块项目空间、二级栏目、真实 Query 懒加载、缓存与陈旧响应保护、加载/空/错误状态、跟随刷新、固定、关闭和恢复；关闭列使用 `inert` 隔离且打开时移除该属性。
- 验收映射：App 回归测试覆盖空对话默认显示、项目切换、关闭/恢复和不发送 AI 消息；组件测试覆盖跟随刷新、固定、失败重试和延迟响应；模型测试覆盖六模块 Query 路由及 Story Baseline canon 参数。
- 执行的验证及结果：`pnpm lint` 通过；`pnpm typecheck` 通过；`pnpm test` 通过（104 个测试文件、408 项测试）；`pnpm package` 通过；真实 Electron 中验证模块选择、二级页签、项目切换、固定、关闭/恢复和右栏独立滚动。
- 未执行验证和原因：无。
- 已知限制：跟随模式当前在 AI 运行完成后刷新当前视图，不做回答到具体项目对象的自动语义定位；分镜大画布与全屏工作模式留待后续任务。
- Commit：`40bcd96 feat(desktop): add project space panel`。
