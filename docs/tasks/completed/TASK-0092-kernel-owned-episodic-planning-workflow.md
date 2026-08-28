# TASK-0092 Kernel 主导的分集增量规划工作流

状态：Completed

## 1. Goal

重写已有 Plot Agent 的分集扩展路径：用户在剧本工作台直接指定目标集数，Pi Agent 每轮只生成有界的 Episode Delta，Production Kernel 使用稳定 ID 合并并校验后形成待确认候选；新增空分集可在同一工作台继续让 AI 规划第一场，不再往返完整 PlotPlan。

## 2. Source requirements

- 用户反馈：剧本只有一集且没有可发现的新增入口；绕到故事剧情结构后仍因超长 `rationale` 和不完整 PlotPlan 输出失败。
- 用户要求：使用工作流与上下文压缩，基于 Pi Agent 重写，避免内容增长后继续恶化。
- Accepted ADR：ADR-0008、ADR-0013、ADR-0019、ADR-0022。
- 关联任务：TASK-0083、TASK-0090、TASK-0091。

## 3. Context and gap analysis

- `plot_structure` 每轮要求返回完整 `PlotPlanDraft`，但 Provider 输出工具把 `sceneContracts` 和 `beatContracts` 同时限制为 1；修订已有多场景计划必然无法满足合同。
- Plot 上下文包含完整计划、本体、世界状态、上一候选和最多 20 条完整对话，内容规模随作品线性增长。
- Agent Host 已使用 Pi Agent Core，但当前业务节点只有一个“提交完整候选”工具；Pi 可以修复工具参数，却无法修复互相矛盾的业务合同。
- EpisodeContract 已是 PlotPlan 的正式子结构，Screenplay Generation Batch 只消费已有分集，没有从剧本工作台扩展分集的入口。
- 新分集允许暂时没有 SceneContract，但现有后台剧本按钮会把所有 `planned` 分集计入可生成范围，缺少“先规划场景”的清晰中间状态。

### 3.1 上游设计就绪检查

- [x] 事实所有者：PlotPlan 继续拥有 EpisodeContract；Agent Candidate 只拥有待审阅 Delta。
- [x] 工作流所有者：Kernel 管理 Run、上下文快照、候选、校验、采用和发布；Pi 只执行当前有界节点。
- [x] 身份与版本：新 Episode 使用稳定 UUID；采用仍锁定 base StoryBaseline 和 base PlotPlanVersion。
- [x] 兼容：历史完整 PlotPlan 候选继续可读取和采用；新增 Candidate 使用判别式 Delta。
- [x] 数据：沿用现有 Plot Stage Run/Candidate 持久化，不新增第二套 current 或数据库表。
- [x] 下游：无场景 Episode 不进入剧本生成批次；用户可在剧本工作台直接规划第一场。

## 4. In scope

- 新增有界 Episode Expansion Intent、Episode Delta 公共 Contract 与 Provider 输出 Contract。
- Episode Delta 每轮最多新增 4 个连续分集；不携带完整 PlotPlan、Scene、Beat、Ontology 或完整对话。
- Kernel 纯函数合并 Delta，拒绝覆盖既有 Episode、跳号、重复编号、错误目标数量、非空场景引用和不一致单集时长。
- 分集扩展上下文只包含作品梗概、剧情主干、人物弧摘要、分集总数与尾部窗口、锁定目标和最近候选摘要。
- 聚焦单集的 Scene Planning Intent；上下文只包含目标集、相邻分集摘要、剧情主干和受控人物/地点索引。
- 剧本工作台新增直接可见的“扩展分集”入口、目标集数输入、运行状态、Delta 预览、采用/放弃和继续批次提示。
- 无场景分集显示“待规划场景”，主画布提供“AI 规划第一场”及 Scene ChangeSet 预览/采用。
- 后台剧本生成只统计已有 SceneContract 的 planned Episode。
- Pi Agent 工具校验失败后的既有修复循环继续生效，并通过回归测试证明小型 Delta 可在后续轮修复后提交。

## 5. Out of scope

- 自动采用分集或场景候选、无人审阅生成整季剧本。
- 一次 Provider 请求生成整季场景或正文。
- 删除、重排或覆盖已有分集；本任务只提供安全的尾部扩展。
- 新增数据库 migration、远程作业队列、多 Provider 并发或跨设备同步。
- 重写人物、世界、故事线等其他 Agent 工作流。

## 6. Architecture constraints

- Renderer 只调用 Preload 白名单；正式 PlotPlan 写入仍经 Kernel Command Bus。
- Pi 不持久化项目事实、不自行合并 PlotPlan、不替用户采用候选。
- Context Snapshot 保存在既有审计边界，但新分集模式不得包含完整 PlotPlan、完整世界状态或原始长对话。
- Episode Delta 的 batch size 固定不超过 4；目标可到 1000 集，通过多轮采用继续。
- 新公共输入在 IPC 两侧运行时校验；协议版本递增。
- 面向普通用户的页面不显示 UUID、JSON、Contract、Delta 或 Provider 内部术语。

## 7. Acceptance criteria

- [x] Given 正式 PlotPlan 只有 1 集，When 用户在剧本工作台输入目标 8 集，Then AI 只返回第 2–5 集的小批次候选，页面明确提示采用后继续第 6–8 集。
- [x] Given Episode Delta 合法，When 用户采用，Then Kernel 发布的新 PlotPlan 完整保留原主题、主线、义务、人物弧、高潮、Scene、Beat、Treatment 和既有 Episode 稳定 ID。
- [x] Given Delta 跳号、覆盖旧集、携带未知 Scene ID 或超过 4 集，Then Kernel 拒绝且正式 PlotPlan 不变。
- [x] Given 项目已有大量计划，When 编译分集上下文，Then只包含尾部分集窗口和剧情摘要，不包含完整 Scene/Beat/世界断言/对话历史。
- [x] Given 新分集尚无场景，Then 分集目录显示“待规划场景”，后台剧本生成不把它计为可生成集。
- [x] Given 用户选中无场景分集，When 点击“AI 规划第一场”，Then Scene Planner 只接收该集与相邻摘要的聚焦上下文，并返回现有有界 Scene ChangeSet 候选供采用。
- [x] Given Provider 首次调用输出不符合工具 Schema，When Pi Agent 收到校验结果，Then 可在同一 Run 后续轮修复并成功提交，不把原始大响应写入日志。
- [x] 历史完整 PlotPlan 候选仍可解析、展示和采用。
- [x] Contract、Kernel、Agent Host、Renderer 定向测试，Lint、Typecheck、全量测试、Desktop build/package 与真实 Electron 冒烟通过，或记录明确环境限制。

## 8. Allowed changes

- `packages/contracts/src/story-plot-stage-agent.ts`
- `packages/contracts/src/protocol.ts`
- `apps/kernel/src/modules/narrative/plot-stage-agent/**`
- `apps/agent-host/src/runtime/pi-agent-runner.test.ts`
- `apps/desktop/src/renderer/features/narrative/screenplay-workspace*`
- `apps/desktop/src/renderer/styles.css`
- 相关 Contract、Kernel、IPC/Preload/Renderer 测试与文档。

## 9. Forbidden changes

- 不修改已提交 migration，不建立 Renderer 或 Pi 侧项目事实真源。
- 不让 Episode Delta 删除或改写既有 Episode、Scene、Beat 或正式剧本。
- 不提交 `.codegraph/`、用户需求明细、项目数据库、凭据、Provider 原始回复或生成缓存。
- 不通过放宽正式 PlotPlan 领域校验、关闭检查或跳过测试完成任务。

## 10. Validation

- Contract：Intent、Delta 上限、判别联合、协议往返和历史候选兼容。
- Kernel：上下文尺寸/字段白名单、连续追加、完整保留、非法 Delta、stale Candidate。
- Agent Host：首次工具参数失败后 Pi 修复轮成功；失败诊断不包含原始内容。
- Renderer：入口可发现、目标数校验、运行轮询、候选采用/放弃、无场景状态、场景规划入口、后台集数过滤。
- 全仓：Prettier、`pnpm lint`、`pnpm typecheck`、`pnpm test`、Desktop build/package、真实 Electron 冒烟。

## 11. Data, security and migration

- 数据库变化：None；现有 `content_json` 保存新增判别式候选，Schema 对历史候选向后兼容。
- 协议：公共 Start Run payload 增加可选 Intent，`PROTOCOL_VERSION` 递增。
- 隐私：压缩 Context 减少无关世界事实和对话发送；日志继续只记录稳定错误码与结构化诊断。
- 回退：回退 Contract/Kernel/Renderer 提交即可；已采用的 EpisodeContract 是普通合法 PlotPlan 版本，无专用数据迁移。

## 12. Open questions

None。首期固定每轮最多 4 集、每次场景规划最多 1 场；更大批次通过显式采用后的下一轮继续。

## 13. Completion evidence

- `e1675ab`：新增分集扩展/聚焦单集 Intent、有界 Episode Delta、压缩 Context、Provider 输出约束、Kernel 合并校验和 Pi 修复轮回归测试；历史完整 PlotPlan 候选保持兼容。
- `a6015d0`、`6443369`：剧本工作台新增直接可见的“扩展分集”和“添加更多分集”，提供批次预览/采用/放弃；空分集显示“待规划场景”并可直接规划第一场，且不会进入后台剧本生成计数。
- `534ede5`：协议版本升级到 38 后，相关 Contract 与 Desktop IPC 回归样例完成同步。
- `708f9f7`：为全仓并发时实际超过 5 秒的两个大型 Kernel 集成用例设置 10 秒局部超时；单独与全仓运行均通过。
- `eedcef0`：修复四集候选超出弹窗高度后无法滚动的问题；候选区成为受限的唯一滚动区域，并支持键盘聚焦。真实 Electron 中已从顶部滚动到底部并确认采用/放弃按钮可达，未采用候选或修改正式剧情数据。
- 定向验证：Contract、Kernel、Agent Host、Desktop 类型检查通过；新增后端相关 38 项测试通过；Story/Screenplay Renderer 28 项测试通过。
- 全仓验证：全部 Git 已跟踪文件 Prettier 检查通过；`pnpm lint`、`pnpm typecheck` 通过；`pnpm test` 为 115 个文件、457 项测试全部通过；`pnpm package` 成功生成 macOS arm64 应用包。
- 仓库级 `pnpm format:check` 会扫描用户现有的未跟踪文件 `NarrativeOS_功能需求明细.md` 并报告其格式；该文件未被修改或提交，改以 Git 已跟踪文件集合完成等价 Prettier 验证。
- 真实 Electron 冒烟：协议 38 的 Kernel 与 Agent Host 均就绪；在已有 1 集项目中确认工具栏“扩展分集”、目录“添加更多分集”和目标总集数弹窗可见可达，默认下一批为第 2–5 集；为避免改动真实项目数据，未提交 Provider 请求。
- `pnpm dev` 持续运行于 `http://localhost:43123`。
