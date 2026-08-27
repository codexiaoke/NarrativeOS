# TASK-0090 分集剧本与后台持续创作

状态：Completed

## 1. Goal

把当前单剧本工作台升级为可用于单篇和系列作品的“季/集/场景”工作台：PlotPlan 正式拥有分集结构，每集拥有独立剧本版本线；用户可一键让 AI 在后台逐集生成候选，离开页面后仍继续，回来后逐集确认。

## 2. Source requirements

- 用户验收：剧本不应只有一集；系列作品需要能够在后台持续创作。
- Accepted ADR：ADR-0008、ADR-0009、ADR-0013、ADR-0018、ADR-0019、ADR-0021、ADR-0022。
- 架构：`narrative-design-and-memory.md`、`generative-iteration-and-review.md`、`process-model.md`、`continuous-dialogue-and-performance.md`。
- 关联任务：TASK-0088、TASK-0089。

## 3. Context and gap analysis

- Project 已保存 `single | series`、目标集数和单集时长；PlotPlan 尚无 EpisodeContract。
- PlotPlan 只有扁平 SceneContract；Scene Planner 每轮增量生成有限场景。
- StructuredScript 支持多个 NarrativeRealization，但 Screenplay Agent 和 UI 固定读取集合第一项。
- Screenplay Run/Candidate/Conversation/Adoption 没有 episode scope，项目只能有一个活动 Run。
- Run 的执行 Promise 仅保存在 Kernel 内存；重启会统一标记 `interrupted`，没有批次/条目恢复。
- UI 左侧只有场景列表，无季、集、逐集进度、批次取消/重试或多候选审阅入口。

### 3.1 上游设计就绪检查

- [x] 正交维度：Project Delivery 目标集数、Plot EpisodeContract、Script Realization 和 Generation Batch 分离。
- [x] Bounded Context：Plot 拥有分集/场景结构；Narrative Realization 拥有正式逐集剧本；Agent Iteration 拥有 Run/Candidate；Kernel Operation 拥有批次。
- [x] 稳定身份与版本：EpisodeContract 随 PlotPlanVersion；每集 Binding 定位独立 NarrativeRealization；批次锁定输入版本。
- [x] source / target / current：只基于 Target Canon 当前 Plot/Handoff；Candidate 不等于 current；每集正式 Script 有独立 current。
- [x] 迁移与兼容：新增 migration，不改历史 migration；研究项目下一版 PlotPlan 补齐 EpisodeContract。
- [x] Prompt、AI、记忆和下游：每集只编译所属场景与锁定本地世界状态；Storyboard/Audio 继续读取明确 StructuredScript/ScriptRelease。
- [x] 已先写 ADR-0022 与本 Task Spec。

## 4. In scope

- EpisodeContract 公共合同、领域校验、内容哈希、PlotPlan 持久化与 Plot Agent 输出。
- Episode-to-Realization Binding 和 episode-scoped Screenplay Run/Candidate/Workspace/Adoption。
- 耐久 ScreenplayGenerationBatch、逐集条目、恢复、取消、显式重试和进度查询。
- “后台创作剩余分集”一键入口；按季/集/场景导航；逐集正式/生成中/待确认/失败状态。
- 只生成候选，不自动采用；旧上游输入导致单集候选 stale。
- Contract、领域、Repository、Kernel、IPC/Preload、Renderer 和真实 Electron 流程测试。

## 5. Out of scope

- 自动采用整季剧本、无人审阅发布或下游分镜自动执行。
- 多 Provider 并发调度、远程作业查询、跨设备同步和云任务队列。
- Episode 间富文本拖拽、多人协作合并、分支季/平行宇宙 UI。
- 为没有完整分集计划的项目静默虚构大量场景；需要先在故事工作台完成分集/场景计划。

## 6. Architecture constraints

- Renderer 不直接调用 Provider、SQLite、文件系统或密钥；所有正式写入经过 Command Bus。
- 批次状态必须持久化；内存任务只能是当前进程的执行句柄。
- 一个 Episode Candidate 只能覆盖该 EpisodeContract 的 SceneContract；不得把其他集场景混入。
- 关闭工作台不等于取消任务；显式取消只终止活动项并取消剩余 queued 项，不删除已生成 Candidate。
- 重启时未知外部执行不得自动重试；标记 needs_attention 并等待用户操作。
- 普通用户界面不展示 UUID、JSON、Contract、Ontology、Graph 或 Provider 内部状态词。

## 7. Acceptance criteria

- [x] PlotPlan 可发布 1–1000 个 EpisodeContract，严格验证集号、场景引用、顺序和唯一归属。
- [x] Plot Agent 能根据 Project 单篇/系列目标生成分集计划；Scene Planner 保持 Episode 场景归属。
- [x] 同一项目至少两集可以分别生成、采用和继续修订，且拥有不同 NarrativeRealization/current Script。
- [x] 后台批次逐集生成 Candidate；关闭/重新打开剧本页面后仍能看到真实进度并继续运行。
- [x] Kernel 重启后 queued 自动恢复，未知 in-flight 显示需要处理且不会盲重试；用户可显式重试。
- [x] 取消批次不删除已完成 Candidate；Adopt/Reject 仍逐集显式、幂等且执行 stale 检查。
- [x] 左侧按季/集/场景导航，显示每集真实状态；右侧对话只作用于当前集。
- [x] 单篇项目仍显示为一集并保持原有剧本创作、人物检查器、对白语义和诊断可用。
- [x] 受影响测试、类型检查、Lint、构建和真实 Electron 多集流程通过，或记录环境限制。

## 8. Allowed changes

- `packages/contracts/src/narrative-plot.ts`
- `packages/contracts/src/screenplay-agent.ts`
- `apps/kernel/src/modules/narrative/**`
- `apps/kernel/src/modules/workspace-project/infrastructure/**`
- `apps/kernel/src/kernel-service.ts`
- `apps/desktop/src/main/ipc.ts`
- `apps/desktop/src/preload/preload.ts`
- `apps/desktop/src/renderer/global.d.ts`
- `apps/desktop/src/renderer/features/narrative/screenplay-workspace*`
- `apps/desktop/src/renderer/styles.css`
- 相关测试与文档。

## 9. Forbidden changes

- 不修改已提交 migration、ScriptRelease 历史或 Source Canon。
- 不让批次直接 Adopt Candidate 或发布正式 ScriptRelease。
- 不用 React Store、DSH Session 或 Agent Host 作为任务真源。
- 不把整季正文塞进单一 StructuredScriptVersion 或单一 Provider 请求。

## 10. Validation

- Contract/领域：Episode 编号、场景覆盖、单集/系列边界、episode-scoped Candidate。
- Migration/Repository：分集、Binding、Batch/Entry/Attempt、重启恢复、取消、幂等和并发冲突。
- Integration：至少两集逐集生成 Candidate、分别 Adopt、其中一集失败后重试。
- Renderer：季/集/场景导航、状态、后台入口、刷新恢复和逐集审阅。
- 全仓：`pnpm lint`、`pnpm typecheck`、`pnpm test`、Desktop build/package 与真实 Electron 点击验证。

## 11. Data, security and migration

- 新增递增 Project migration；旧表和历史记录只读保留。
- 批次保存锁定版本、Provider 配置引用和状态，不保存密钥明文。
- Provider 原始响应和剧本文本不进入错误日志；日志只记录 project/batch/entry/run ID 与稳定错误码。

## 12. Open questions

None。首期固定单 Provider 串行逐集生成；并发和远程可查询任务另立 Task/ADR。

## 13. Completion evidence

- 实现提交：`4556bd8 feat(screenplay): add durable episodic generation`；本机早期 0041 验收库的幂等绑定修复：`8d8b34a fix(screenplay): repair legacy episode bindings`、`9bb93ed fix(migrations): accept episodic research lineage`。
- `pnpm lint`：通过。
- `pnpm typecheck`：8 个工作区包全部通过。
- `pnpm test`：114 个测试文件、442 个测试全部通过。
- `pnpm package`：Electron Forge macOS arm64 打包通过；仅保留上游 Vite `inlineDynamicImports` 弃用警告。
- 两集集成流程覆盖：Plot Agent 生成两集计划，后台批次串行生成两个候选，分别采用为不同 NarrativeRealization。
- Repository 覆盖：queued 恢复、未知 in-flight 转 `needs_attention`、显式幂等重试和批次取消。
- Renderer 覆盖：两集导航、当前集隔离、后台入口与状态；真实 Electron 点击确认新版“分集与场景”和“后台创作剩余 N 集”可见。当前本地验收项目只有一条旧 EpisodeContract，因此真实窗口未触发付费 Provider 多集生成；多集执行由集成测试完成。
