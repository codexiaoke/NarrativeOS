# TASK-0091 C 端 AI 创作工作台重构

状态：Completed

## 1. Goal

把故事与剧本工作台重构为以主内容为中心、AI 按上下文出现的 C 端创作体验：用户可从片段或场景想法开始，由 AI 生成候选并逐步完善，同时在专注写作时随时收起辅助面板。

## 2. Source requirements

- 用户反馈：现有故事与剧本工作台长期固定三栏，信息密度过高；AI 应支持收起，不应默认挤占正文。
- 用户场景：用户可能只粘贴小说片段或描述一个场景，需要 AI 先形成整体草案，再引导逐步完善。
- Accepted ADR：ADR-0013、ADR-0019、ADR-0021、ADR-0022。
- 架构：`docs/architecture/generative-iteration-and-review.md`、`docs/architecture/narrative-design-and-memory.md`。
- 关联任务：TASK-0079、TASK-0086、TASK-0089、TASK-0090。

## 3. Context

现有两个工作台都将左侧目录、主画布和右侧 AI 长期固定为三栏。右侧对话即使与当前任务无关也持续占用宽度；在 1180px 以下则直接消失，没有可触达的抽屉。故事入口已经支持自然语言，但没有明确告诉普通用户可以粘贴片段或描述场景；剧本虽会编译场景、人物和台词上下文，却缺少从当前选择直接调用 AI 的短路径。顶部同时展示流程、待确认、建议和技术版本，行动优先级不清楚。

### 3.1 上游设计就绪检查

- [x] 用户概念正交：正式内容、AI Candidate、对话历史和 Renderer 面板偏好彼此分离。
- [x] Bounded Context 明确：Kernel 继续拥有 Workflow、Candidate 与 Adoption；Renderer 只拥有面板开关、选择和临时输入。
- [x] 稳定身份与版本不变：继续使用现有 StoryBaseline、PlotPlan、Episode 与 StructuredScript 版本线。
- [x] Source/Target/Current 隔离不变：本任务只展示 Target 当前正式投影和待确认候选。
- [x] 无 Schema、Migration 或公共 Contract 变化；旧项目无需迁移。
- [x] AI 与下游影响：快捷操作只形成当前 Agent 指令，生成仍先成为 Candidate，绝不自动采用。
- [x] 适用 ADR 已确认；纯 Renderer 交互重构不需要新 ADR。

## 4. In scope

- 为故事和剧本工作台提供共享的 AI 创作抽屉：默认收起、用户可开关、按项目与工作台记忆偏好。
- 桌面端展开为可关闭 Dock；中等与窄屏展开为覆盖抽屉并提供遮罩和明确关闭操作。
- 左侧目录可收起并记忆，窄屏可作为覆盖导航重新打开。
- 故事首屏明确支持“粘贴片段 / 描述场景 / 写一句想法”，并解释 AI 会先整理整体草案、再询问关键选择、最后逐步细化。
- 故事顶部收敛为当前创作进度、待确认和明确下一步，不向用户暴露内部工作流术语。
- 剧本选择场景、人物或台词后提供上下文快捷动作，一键打开 AI 并填入可编辑指令。
- AI 抽屉只展示当前位置的创作伙伴、运行状态和对话；Candidate 继续在主画布评审。
- 清理本次触及壳层中的 `Story Bible`、`StructuredScript`、`ScriptRelease` 等内部文案。

## 5. Out of scope

- 文件解析、长篇小说导入、OCR、Source Canon 抽取或新 IPC。
- 富文本直接编辑、字符级 Diff、拖拽重排和多人协作。
- 修改 Agent Prompt Contract、Kernel Workflow、数据库或显式采用语义。
- 自动采用候选、自动完成阶段或无人审阅的整季写入。

## 6. Architecture constraints

- Renderer 只通过既有 Preload 白名单能力调用 Kernel，不访问 Node、SQLite、文件系统或 Provider 凭据。
- 面板偏好属于本地 UI 状态，不得成为项目事实或影响 Agent Run 生命周期。
- Candidate 必须继续在主画布显示并由用户显式 Adopt/Reject；关闭抽屉不得取消正式 Run。
- 核心操作具备键盘可访问名称、可预测焦点和不依赖颜色的状态文本。
- 产品文案只使用简体中文和必要行业通用词。

## 7. Acceptance criteria

- [x] Given 已有故事或剧本，When 首次打开工作台，Then AI 不占据固定第三栏，主画布获得完整宽度。
- [x] Given 用户打开/收起 AI 或目录，When 切换页面后返回，Then 同一项目与工作台恢复用户偏好。
- [x] Given 视口宽度不超过 1180px，When 打开 AI，Then 显示可关闭的覆盖抽屉，而不是不可触达地隐藏。
- [x] Given 窄屏隐藏目录，When 点击“内容目录”，Then 可在覆盖导航中选择内容并关闭遮罩。
- [x] Given 尚未初始化故事，Then 主画布明确接受片段、场景描述或一句想法，并展示 AI 的三步协作承诺。
- [x] Given 已选择剧本场景、人物或台词，When 点击快捷操作，Then AI 抽屉打开、保留可见上下文并填入可编辑自然语言要求。
- [x] Given AI 生成 Candidate，Then 候选仍在主画布评审，关闭抽屉不会 Adopt、Reject 或取消 Run。
- [x] 本次触及的工作台壳层不再显示面向内部实现的英文对象名。
- [x] Renderer 回归测试、格式检查、Lint、Typecheck、全量测试与 Desktop 构建通过，或记录明确环境限制。

## 8. Allowed changes

- `apps/desktop/src/renderer/features/narrative/**`
- `apps/desktop/src/renderer/styles.css`
- 对应 Renderer 测试、本 Task Spec 和必要模块文档。

## 9. Forbidden changes

- 不修改已提交 migration、领域 Aggregate、公共 IPC Contract 或 Preload 能力。
- 不新增 UI/动画依赖，不建立第二套故事、剧本或 Agent 状态。
- 不提交 `.codegraph/`、用户需求明细、项目数据库、凭据或生成缓存。

## 10. Validation

- 单元/组件：面板默认状态与持久化、抽屉开关、故事自然语言入口、剧本上下文快捷动作、Candidate 显式采用边界。
- 类型与静态检查：受影响文件 Prettier、`pnpm lint`、`pnpm typecheck`。
- 集成/全量：`pnpm test`。
- 构建：Desktop build/package（以仓库可用脚本为准）。
- 人工验收：宽屏与窄屏下打开/关闭目录和 AI，确认正文宽度、遮罩、键盘名称与状态恢复。

## 11. Data, security and migration

- 数据变更：None；仅使用 `localStorage` 保存不含创作正文的布尔 UI 偏好。
- 权限/隐私影响：None；快捷指令沿用现有 Agent Context/Provider/Privacy 边界。
- 回退方案：回退 Renderer 提交即可恢复旧布局；正式故事、剧本、候选和运行历史不受影响。

## 12. Open questions

None。文件级小说导入与长片段抽取需要独立 Task 和 Contract 设计。

## 13. Completion evidence

- 修改摘要：新增共享工作台面板状态与抽屉组件；故事和剧本默认收起 AI、可收起目录并按项目持久化；中窄屏使用覆盖抽屉；故事入口支持片段/场景想法与三步协作说明；剧本增加场景、人物和台词级 AI 快捷操作；修正 C 端文案和完成度/待确认语义冲突。
- 验收映射：组件测试覆盖默认收起、开关和跨挂载偏好恢复；故事测试覆盖自然语言入口、Candidate 评审边界和“8/8 + 待确认”冲突；剧本测试覆盖选择台词、打开 AI、预填指令和显式采用；CSS 断点分别实现 1180px AI 抽屉与 840px 目录抽屉。
- 执行的验证及结果：受影响文件 Prettier 通过；`pnpm lint` 通过；`pnpm typecheck` 的 8 个工作区通过；故事与剧本定向测试 25/25 通过；`pnpm exec vitest run --maxWorkers=1` 全量 115 个文件、445 项测试通过；`pnpm package` 完成 macOS arm64 打包；真实 Electron 窗口复查故事与剧本默认布局、AI 开关、进度文案、台词级快捷操作和指令预填均通过，未发送 AI 请求。
- 未执行验证和原因：未做实体移动设备验收；本任务为 Electron 桌面端，窄屏行为通过响应式断点实现和组件行为测试验证。
- 已知限制：当前首屏文本输入仍限制 500 字；长篇文件导入、分段解析和 Source Canon 抽取需要独立 Task 与 Contract。打包保留仓库既有的 Vite `inlineDynamicImports` 弃用警告，不影响产物生成。
- Commit：任务规格 `4af4514`；实现与测试 `118dfac`。
