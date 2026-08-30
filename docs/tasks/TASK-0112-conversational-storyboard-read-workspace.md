# TASK-0112 自然对话分镜查询与专业分镜工作台

状态：Completed

## 1. Goal

在进入 AI 分镜生成与候选采用前，先建立可靠的分镜读取纵向切片：普通用户可以直接问“第一场现在拆了哪些镜头”“这个镜头怎么拍”“连续性有没有问题”，主 Agent 从当前项目的正式 Production Storyboard 查询回答；右侧“分镜”模块直接呈现镜头顺序、分镜面板、构图/动作/时长、连续性与预演/发布状态，而不是只显示几个数量。

## 2. Context

Kernel 已拥有 Directing、ShotPlan/ShotSequence、Storyboard Panel/Timing、Continuity/Animatic/Release 的正式模型和只读 Workspace Query。当前新 UI 只显示数量、状态和问题；DSH 项目工具也没有分镜查询能力。若直接开始生成，用户和主 Agent都无法确认现有镜头事实、上游阻塞或连续性结果，后续 AI 候选也缺少可评审载体。

## 3. In scope

- 项目绑定的 DSH 工具按普通“第几场”或全项目读取正式镜头与分镜状态；
- 工具返回有界的镜头顺序、用途、景别/机位、动作/表演、时长、对白覆盖、连续性和面板摘要；
- 工具参数不接受 Project ID、Script Scene ID、Shot ID、Plan ID、Sequence ID、Panel ID 或 Release ID；
- “分镜板”按正式 Timing/Panel 顺序展示镜头组与关键面板；
- “镜头”展示 ShotPlan 的目的、摄影、动作/表演、剪辑、声音、连续性和生成能力合同；
- “连续性”展示 current Report 的结果、逐项差异/建议、Animatic 和 StoryboardRelease 状态；
- 为空、上游阻塞、过期和内容截断提供普通用户可理解的说明；
- 保持项目空间手动切换、AI 跟随/固定和独立滚动行为。

## 4. Out of scope

- 新增 Storyboard Agent、AI 分镜 Candidate 或采用命令；
- 创建/修改 Directing Plan、ShotPlan、Sequence、Panel、Timing、Continuity、Animatic 或 Release；
- 图片/视频 Provider、ComfyUI、Workflow 选择或媒体 Candidate；
- NLE、声音、口型与最终剪辑。

## 5. Architecture constraints

- Renderer 只调用 Preload 暴露的正式只读 Query，不访问数据库、文件或 DSH；
- DSH 工具由能力绑定固定项目范围，按人类序号解析 Scene，不让模型提交内部 ID；
- Shot、Panel、Timing、Continuity 与 Release 继续由 Production Kernel 唯一拥有；
- 查询结果有界并显式标记截断，UI 不展示 UUID、原始 JSON、模型 rationale 或项目绝对路径；
- 不把 Panel 当 Shot、把规划图当最终媒体，或把 Animatic 当 Post Timeline。

## 6. Acceptance criteria

- [x] “第一场现在拆了哪些镜头”可返回正式镜头顺序和用户可读摘要；
- [x] “这个项目的分镜做到哪了”可返回 Shot/Panel/Timing/Continuity/Release 进度与阻塞；
- [x] 工具 Schema 不含项目、场景、镜头、面板、序列或发布 UUID；
- [x] 分镜板显示镜号、面板类型、动作状态、构图、相对帧与规划图状态；
- [x] 镜头页显示用途、景别/机位、表演、时长、剪辑/声音、连续性和生成规格；
- [x] 连续性页显示 pass/warning/fail/unknown、前后状态、原因、建议、预演和发布状态；
- [x] 空/blocked/stale 状态给出明确下一步，不显示技术 ID 或原始错误对象；
- [x] 长镜头/面板/报告内容有界且右侧独立滚动；
- [x] 测试提示词使用普通创作者表达，不使用“必须调用工具”的指导性文案；
- [x] 受影响测试、全量检查、打包、Smoke 和真实打包 Electron 验收通过。

## 7. Allowed changes

- Desktop Main 项目查询服务与 DSH Tool Gateway；
- Desktop Project Space Model/Renderer/CSS 与测试；
- Narrative/Production 模块文档与本 Task Spec。

## 8. Forbidden changes

- 不修改 Kernel 领域写规则、数据库或公共 Production Schema；
- 不新增 Renderer/Main 分镜真源、缓存或 Candidate；
- 不通过 DSH 查询工具写入任何正式 Production 内容；
- 不以 UUID、内部状态名或 Provider 术语作为普通用户主要入口。

## 9. Validation

- Gateway：自然场次解析、全项目进度、正式镜头摘要、空/阻塞/过期、查询有界与 ID 隐藏；
- Component：正式 Panel/Timing、ShotPlan、Continuity/Animatic/Release、空状态与长内容；
- 全量：`pnpm check`；
- 桌面：`pnpm package`、`pnpm smoke` 和真实打包 Electron；
- 真实提示使用“第一场现在拆了哪些镜头”“这个项目的分镜做到哪了”等普通创作表达。

## 10. Data, security and migration

- 数据变更：None；
- 权限/隐私：沿用项目 Capability 与正式 Production Query；
- Migration：None；
- 回退：移除 DSH 分镜查询与增强投影，不影响任何 Production 事实。

## 11. Completion evidence

- Desktop Main 注册项目绑定的 `storyboard.get_status` 与 `storyboard.get_scene` 只读工具，按自然场次解析正式 Script Scene，并返回有界、无 UUID、无 rationale 的创作者摘要；自然提示覆盖“这个项目的分镜做到哪了”“第一场现在拆了哪些镜头”“分镜还缺什么”。
- 右侧项目空间的“分镜”模块完成场景范围选择，以及“分镜板 / 镜头 / 连续性”三种可点选视图；同一场景选择会传入 Shot、Storyboard 与 Release 三个正式 Query，用户手动切换不消耗 AI Token。
- UI 展示正式 Panel/Timing、ShotPlan、Continuity、Animatic 与 StoryboardRelease；空、阻塞、过期和内部 Kernel 问题统一翻译为创作者语言，不展示内部 ID 或英语领域术语。
- 针对性回归：3 个测试文件、54 项测试通过；`pnpm check`：107 个测试文件、492 项测试通过，同时通过格式、Lint 与全仓类型检查。
- `pnpm package` 与 `pnpm smoke` 通过；Smoke 结果为 `status: ready`、Protocol v39，并覆盖 2 个 Shot、6 个 Panel、Timing、Continuity、Animatic 与 Storyboard Release。
- 真实打包 Electron 验收通过：重启应用后项目/对话仍在；从项目列表打开 `DeepSeek 推理验收`，切换到分镜，自动选中第一场正式剧本；依次点击分镜板、镜头、连续性，场景绑定保持一致，界面无 `Script Scene`、`Shot Sequence` 或 `Panel/Timing` 泄漏。
