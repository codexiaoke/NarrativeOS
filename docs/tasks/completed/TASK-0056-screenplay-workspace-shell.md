# TASK-0056 剧本创作工作台基础布局

状态：Done

## 1. Goal

将当前混合在“故事与剧本”长页面中的剧本入口拆成独立、可运行的三栏创作工作台，使用户能够从当前项目直接浏览真实剧本场景、正文、诊断和版本状态。

## 2. Source requirements

- RPD 章节或需求 ID：项目内剧本创作、结构化剧本、版本与发布；
- Accepted ADR：ADR-0003、ADR-0004、ADR-0010、ADR-0012、ADR-0013、ADR-0018；
- 模块文档：`narrative-foundation.md`、`continuous-dialogue-and-performance.md`；
- 关联 Issue/Task：TASK-0034、TASK-0035、TASK-0047。

## 3. Context

当前 Renderer 将 Story Bible、剧情计划、结构化剧本、Visual Bible、导演、镜头和分镜等多个阶段纵向堆叠在同一个 Narrative 页面中；结构化剧本又以字段表单呈现，无法形成以场景导航和剧本文本为中心的创作体验。本切片先建立独立剧本页面的布局和真实只读投影，保留现有故事页面和写入能力，不在视觉重排中改变领域事实或公共契约。

### 3.1 上游设计就绪检查

- [x] 本任务不引入新用户核心概念或混合枚举，只投影既有 StructuredScript；
- [x] Narrative 仍拥有 StructuredScriptVersion，Renderer 只读取公开 Query 并管理局部选中状态；
- [x] 稳定身份、版本和 Release 语义沿用 TASK-0034/0035；
- [x] source / target / current 语义不变，当前剧本查询仍使用现有 current 投影；
- [x] 无 Schema、Migration、旧值映射或公共 Contract 变更；旧故事页面继续可用；
- [x] AI 面板只表达未接入状态，不生成、采用或写入任何事实；媒体生产和下游资产不受影响；
- [x] 适用 ADR 已确定，无需新增 ADR。

## 4. In scope

- 将项目内一级导航拆成独立“故事”和“剧本”入口；
- 新增沉浸式剧本工作台，包含场景导航、中央剧本文本画布和右侧创作辅助面板；
- 通过现有 Preload Query 读取当前 StructuredScriptVersion 和角色显示名，按 Scene/Beat/element order 展示动作、对白与表演节拍；
- 提供 loading、empty、error/retry、场景选择、搜索、AI 未接入、确定性诊断和版本状态；
- 剧本工作台隐藏通用项目检查器、全局项目操作栏和生成队列，使用自身上下文工具栏；
- 添加 Renderer 行为测试和必要文档记录。

## 5. Out of scope

- 新建或编辑 Scene/Beat/DialogueLine、自动保存、拖拽排序和键盘剧本输入；
- Agent Host、模型 Provider、流式生成、Prompt/Context Compiler 或 AI 候选采用；
- ScriptRelease 发布/撤销、差异比较和影响评估交互重做；
- Story Bible、剧情计划、Visual/Director/Shot/Storyboard 现有页面的完整拆分；
- IPC、Kernel、数据库、领域模型或公共契约修改。

## 6. Architecture constraints

- Renderer 只能调用 `window.narrativeOS` 具名只读能力，不访问 Node、SQLite 或内部路径；
- StructuredScriptVersion 和 StoryEntityVersion 来自 Kernel Query，前端状态不成为事实真源；
- AI 未实现时必须明确标注不可用，不展示伪造生成结果；
- 不把稳定 ID、哈希或内部版本键作为普通创作文案暴露给用户；
- 复用现有设计 Token，不新增另一套颜色和尺度系统。

## 7. Acceptance criteria

- [x] 选中项目后，侧栏同时显示独立“故事”和“剧本”，点击“剧本”直接进入当前项目剧本工作台；
- [x] 有当前剧本时，左栏显示真实场景，选择场景后中央画布按元素顺序展示该场的动作、对白和表演节拍；
- [x] 无当前剧本时仍显示完整工作台骨架和可理解的空状态，不伪造项目数据；
- [x] 诊断按钮使用现有确定性分析 Query，并在右栏显示 finding；AI 页明确提示创作 Agent 尚未接入；
- [x] 加载失败可重试，项目切换后不保留上一项目的选中场景或诊断；
- [x] 剧本页不显示通用项目检查器、项目创建/导入工具栏或生成队列；现有故事页面仍可进入；
- [x] Renderer 测试、类型检查、lint、格式检查和桌面构建通过。

## 8. Allowed changes

- 允许修改：`apps/desktop/src/renderer`、本 Task Spec；
- 允许新增：剧本工作台 React/CSS/测试文件。

## 9. Forbidden changes

- 不允许修改 Kernel、Preload、Contracts、SQLite migration、Narrative 正式事实或旧 Release；
- 不允许引入编辑器框架、路由库、状态库或其他 npm 依赖；
- 不允许删除现有故事/生产面板或伪造 AI、剧本、角色和诊断结果；
- 不允许提交 `.codegraph/`、`NarrativeOS_功能需求明细.md` 或生成缓存。

## 10. Validation

- 单元测试：剧本场景选择、真实元素投影、空/失败/诊断状态；
- 契约/集成测试：复用现有 Preload 和 Kernel 契约测试，无契约变化；
- 类型与静态检查：受影响文件 Prettier、`pnpm typecheck`、`pnpm lint`；
- 构建或冒烟测试：`pnpm --filter @narrativeos/desktop build` 或根构建命令；
- 人工验收：开发态点击当前项目“剧本”，检查三栏布局、窄窗口降级和项目切换。

## 11. Data, security and migration

- 数据变更：None；
- 权限/隐私影响：None；只展示 Kernel 已返回的项目数据，不记录原始内容；
- 回退方案：移除独立剧本导航和组件即可恢复原 Story 页面，无数据迁移。

## 12. Open questions

None。编辑器写入模型、分集层级和 AI 创作闭环在用户确认基础布局后另立 Task，不在本切片预判。

## 13. Completion evidence

- 修改摘要：侧栏新增独立故事/剧本入口；新增沉浸式剧本工具栏、场景搜索与选择、真实 Scene/Beat/Action/Dialogue/PerformanceBeat 只读投影、角色名解析、AI/诊断/场景资料/版本辅助面板、空/失败/重试状态和响应式降级；剧本页移除通用项目工具栏、检查器与生成队列；
- 验收映射：组件测试覆盖真实场景元素、角色、场景切换、确定性诊断、无剧本空状态、敏感错误不泄露和失败重试；App 测试覆盖独立导航与沉浸模式；实际 Electron 窗口核对三栏、顶部工具栏、辅助面板、状态栏和失败状态无溢出；
- 执行的验证及结果：受影响文件 Prettier 通过；剧本组件与 App 测试 2 files / 18 tests 通过；`pnpm lint` 通过；全工作区 `pnpm typecheck` 通过；`pnpm --filter @narrativeos/desktop package` 通过；`git diff --check` 通过；
- 未执行验证和原因：未运行完整全仓测试与 packaged smoke；本切片不改 Kernel、Preload、契约、数据库和打包配置，已执行受影响 Renderer 测试和实际开发态窗口核对；
- 已知限制：本切片是只读基础布局，编辑、自动保存、拖拽、AI Agent、候选采用和 ScriptRelease 操作尚未接入；当前本机两个历史项目在重启后的 Kernel 中记录 `workspace-project.prepare-failed`，剧本 Query 返回 `DEPENDENCY_ERROR`，工作台因此正确显示可重试失败状态，真实内容投影由自动测试验证，该既有项目准备问题需单独诊断；
- Commit：`0bd52bc`、`ef6a13a`。
