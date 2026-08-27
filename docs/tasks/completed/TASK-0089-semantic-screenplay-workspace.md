# TASK-0089 语义化剧本创作工作台

状态：Completed

## 1. Goal

把当前只适合浏览的剧本页面改造成普通用户可直接创作和审阅的紧凑工作台：多人对白在连续阅读流中节省空间，人物可点击查看正式文字档案，当前场景、人物与台词选择会自动成为右侧 AI 的修订上下文。

## 2. Source requirements

- 用户验收：项目 → 故事 → 剧情 → 剧本 → 导演分镜；剧本必须基于本地正式故事与知识图谱。
- Accepted ADR：ADR-0013、ADR-0018。
- 架构与模块：`docs/architecture/generative-iteration-and-review.md`、`docs/architecture/continuous-dialogue-and-performance.md`、`docs/modules/narrative-foundation.md`。
- 关联任务：TASK-0087、TASK-0088。

## 3. Context

当前剧本正文采用传统居中人物提示格式，连续多人对话占用大量纵向空间；场景摘要、Beat 摘要、制作备注占位和布局说明重复解释界面。说话者只显示为普通文字，UI 不展示现有 DialogueInteraction/continuation 语义，也不能从人物进入正式档案。右侧 Agent 仅收到用户输入，用户必须重复描述正在看的场景、人物或对白。

### 3.1 上游设计就绪检查

- [x] 概念正交：StructuredScript 拥有正式剧本元素，Story Graph 拥有人物事实，Renderer 只建立读取投影与选择状态。
- [x] Bounded Context 明确：Narrative Command Bus 仍是唯一正式写入口；本任务不建立 UI 私有人物或对白真源。
- [x] 稳定身份与版本明确：人物、场景、DialogueLine、Interaction 均使用现有稳定 ID 和已锁定版本。
- [x] source / target / current 隔离明确：页面只读 Target Canon 当前正式投影；Agent 输出继续保持 Candidate。
- [x] 迁移与兼容明确：本切片不改数据库和公共 Contract；旧脚本的空 Interaction 按元素顺序正常显示。
- [x] Prompt、AI、记忆和下游影响明确：选择上下文仅约束当前 Agent Run，不自动修改正式剧本、Story Bible 或项目偏好。
- [x] 不需要新 ADR；交互遵守 ADR-0013 与 ADR-0018。

## 4. In scope

- 默认紧凑创作视图：固定说话者轨道、同行对白、跨栏动作和紧凑 PerformanceBeat。
- 显示 interruption、overlap、same-start、chorus 与 continuation 的轻量语义标记。
- 人物名称高亮、可键盘操作；点击后左侧从场景目录切换到人物检查器并可返回。
- 人物检查器只读取正式文字档案、当前场景台词与可验证关系，不显示妆造或视觉生产信息。
- 场景、人物和 DialogueLine 选择形成可见的 AI 上下文；发送时自动编译为普通自然语言指令，不暴露 UUID/JSON。
- 删除重复说明文本、长摘要、空制作备注、禁用占位按钮；诊断改为紧凑入口。
- 候选审阅沿用显式 Adopt/Reject，不静默覆盖正式剧本。

## 5. Out of scope

- 富文本直接编辑、字符级协同、分页打印格式和专业 FDX/Fountain 排版。
- 新增人物事实、关系、知识状态或妆造设计。
- 字符级局部 Candidate 合并、行内三方 Diff 和新 Adoption Contract。
- TTS、声音、分镜或口型执行。

## 6. Architecture constraints

- Renderer 不访问数据库、文件系统或 Provider；全部数据来自现有白名单 Query/Command。
- 人物检查器不得从对白猜测正式人物事实或关系。
- AI 选择上下文只使用用户可见名称与正文，内部 ID 不进入用户输入或界面。
- Candidate、Adoption、正式 StructuredScript Version 继续严格分离。
- UI 不要求用户理解本体、知识图谱、Contract、UUID 或 JSON。

## 7. Acceptance criteria

- [x] 三名人物连续对话按固定人物轨道同行展示，动作不重复人物轨道且明显更紧凑。
- [x] interruption、overlap、same-start、chorus、continuation 与 PerformanceBeat 均有可理解的轻量标记。
- [x] 点击人物名称后左侧显示其正式文字档案、当前场景出场/台词与正式关系；返回后恢复场景目录。
- [x] 点击场景、人物或对白后，右侧显示当前上下文；发送普通语言时 Agent 请求自动携带该范围且不包含技术 ID。
- [x] 主画布不再显示场景长摘要、Beat realizationSummary、只读布局说明和空制作备注。
- [x] 不可执行的发布、新建场景按钮不再显示；诊断结果不占据长篇顶部横幅。
- [x] 现有剧本、空剧本、错误恢复、Agent Q/A 和 Candidate 显式采用行为保持可用。
- [x] Renderer 测试、类型检查、Lint、全量测试、构建和真实 Electron 点击验收通过，或记录明确环境限制。

## 8. Allowed changes

- `apps/desktop/src/renderer/features/narrative/screenplay-workspace.tsx`
- `apps/desktop/src/renderer/features/narrative/screenplay-workspace.test.tsx`
- `apps/desktop/src/renderer/styles.css`
- 相关模块文档与本 Task Spec。

## 9. Forbidden changes

- 不修改已提交 migration、正式历史版本或 Source Canon。
- 不建立第二套剧本、人物、关系或对话状态。
- 不让 Agent Candidate 自动 Adopt，也不通过 UI 直接写 Story Graph。
- 不把 appearance、服装、妆发或视觉提示混入本人物文字检查器。

## 10. Validation

- Renderer 测试覆盖紧凑多人对白、关系标记、人物检查器、上下文发送和说明文本移除。
- 执行受影响文件格式检查、`pnpm typecheck`、`pnpm lint`、`pnpm test` 与 Desktop 构建/打包。
- 在真实 Electron 中点击人物、切换场景、选择台词并发送一次带自动上下文的 Agent 请求。

## 11. Data, security and migration

- 无数据库 migration；仅读取现有 StructuredScript 与 WorldStateSnapshot。
- 不新增数据出境类型；发送给模型的场景/人物/台词内容属于现有 Screenplay Agent P5 上下文范围。
- 选择状态只存在 Renderer 内存，刷新后可安全重建，不是项目事实。

## 12. Open questions

None。字符级行内 Diff、正式剧本直接编辑与打印视图由后续独立任务评估。

## 13. Completion evidence

- 修改摘要：剧本主画布改为无卡片的紧凑语义视图，固定人物轨道与正文同行，动作跨正文列，表演节拍压缩为轻量行；DialogueInteraction、continuation、声音呈现意图按正式结构显示。候选审阅也直接显示完整紧凑正文，不再只列场景摘要。
- 人物与 AI：人物名称使用稳定颜色并连接当前 StoryBaseline 的正式文字档案、关系和剧本出场投影；选择人物或 DialogueLine 会更新右侧上下文，提交时编译为无 UUID/JSON 的普通中文范围。超长输入优先保留用户原文，不因附加上下文越过现有 4,000 字合同。
- 信息层级：移除场景长摘要、Beat realizationSummary、只读预览、空制作备注、禁用发布和新建占位；诊断改为按需展开的紧凑入口，情绪提示只在悬停或选中时出现。
- 自动验证：受影响 Renderer 7 项测试通过；`pnpm lint`、`pnpm typecheck`、`pnpm test`（113 files / 437 tests）和 `pnpm package` 通过。并行首次全量测试因资源争用导致 2 项既有 Kernel 集成测试超过 5 秒，随后单独以 15 秒上限复跑 5/5 通过，再串行全量复跑 437/437 通过。
- 人工验收：在真实 Electron 的现有 `DeepSeek 推理验收` 项目点击顾鸣，左侧成功显示正式人物档案、5 条关系、当前场景 4 行对白和出场场景；点击正式 DialogueLine 后，右侧上下文同时显示场景、人物与台词，返回按钮恢复场景目录。为避免在用户项目中产生无必要的新 Candidate，本轮没有点击最终发送，发送参数由 Renderer 回归测试验证。
- Commit：`a9c5915 docs(task): define semantic screenplay workspace`；`be05d76 feat(screenplay): add semantic compact workspace`。
