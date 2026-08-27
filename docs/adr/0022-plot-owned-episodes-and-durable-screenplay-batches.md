# ADR-0022 PlotPlan 拥有分集结构，耐久批次逐集生成剧本候选

- 状态：Accepted
- 日期：2026-08-27
- 决策者：NarrativeOS 项目组
- 关联任务：TASK-0090
- 替代：None
- 被替代：None

## Context

当前项目创建合同已经能保存系列作品的目标集数和单集目标时长，但 `PlotPlanVersion` 只保存扁平 SceneContract；Screenplay Agent 也只读取 StructuredScript 集合中的第一项。因此剧本工作台只能表现为“一部作品只有一集”，无法稳定定位第几集、查看每集进度，或在用户离开页面后继续逐集创作。

长篇生成还具有外部 Provider 调用时间长、可能收费、应用可能重启和候选必须人工审阅等约束。若由 Renderer 循环发送请求，页面生命周期会成为任务真源；若批次直接写正式剧本，又会绕过 ADR-0013 的显式采用边界。

## Decision drivers

- 分集、场景与正式剧本必须有稳定身份和明确事实所有者；
- 单集失败、取消或待审阅不能破坏其他分集；
- 关闭剧本页面后 Kernel 仍能继续推进批次；
- 重启后能够从数据库恢复，而不是依赖 React 状态或悬空 Promise；
- 外部执行成功只产生候选，不自动覆盖正式剧本；
- 既支持单篇作品，也支持短剧、动画、剧集等多集形态。

## Decision

1. `PlotPlanVersion` 拥有不可变 `EpisodeContract` 子结构。EpisodeContract 保存稳定 ID、季号、集号、标题、梗概、开场吸引点、结尾悬念、目标时长和有序 SceneContract ID；不另建独立 current。
2. 同一 PlotPlanVersion 内 `(seasonNumber, episodeNumber)` 唯一且连续；EpisodeContract 引用的场景必须存在，每个场景只能归属一集，并按剧情顺序覆盖。
3. 单篇作品也使用一个 EpisodeContract（第 1 季第 1 集），从而让 UI、Agent、诊断和下游发布只有一套分集语义。
4. 每一集正式剧本拥有独立 `NarrativeRealization + StructuredScriptVersion` 版本线。新增 Episode-to-Realization Binding 只负责把 EpisodeContract 定位到该版本线，不复制剧本正文，也不改变 StructuredScript 的事实所有权。
5. Screenplay Agent Run、Candidate、对话和 Adoption 都必须携带 EpisodeContract ID。上下文编译只包含该集场景；采用时只修改该集绑定的 StructuredScript 版本线。
6. `ScreenplayGenerationBatch` 是 Kernel 拥有的耐久编排记录。批次锁定 PlotPlan、ScriptHandoff、StoryBaseline、Provider、Model、Prompt 与待生成 EpisodeContract 列表，并以有界并发逐集创建子 Run。
7. 子 Run 成功只把对应分集推进到 `reviewable` 并保存 Candidate；用户显式采用后才成为正式剧本。一个分集待审阅不阻塞其他分集继续生成。
8. Renderer 只查询批次投影、请求开始/取消/重试和审阅候选；关闭页面不取消批次，React Store 不是任务真源。
9. Kernel 重启后恢复尚未调用 Provider 的 `queued` 项；调用时状态未知的项进入 `needs_attention`，禁止自动盲重试。用户显式重试会创建新 Attempt，并保留旧审计记录。
10. 每个项目同一时间最多一个活动剧本批次；Provider 并发首期固定为 1，后续只能通过版本化策略提高。

## Consequences

### Positive

- 工作台可以按“季 → 集 → 场景”稳定导航，并显示逐集生成、待确认和正式版本状态；
- 长篇创作可以离开页面继续运行，失败只影响对应分集；
- 正式剧本、候选和外部执行仍保持严格分离；
- 单篇与系列共用模型，不需要为短剧建立第二套剧本系统。

### Negative

- Plot Agent 输出、PlotPlan 持久化和 Screenplay Agent 契约都会扩展；
- 历史仅有扁平场景的研究项目需要新 migration 后由下一次 PlotPlan 发布补齐分集结构；
- 多集候选会增加 Provider 调用成本和人工审阅工作量。

## Risks and mitigations

- 模型一次输出上百集导致截断 → 分集计划与逐集剧本分开生成，剧本批次单次只处理一集；
- 重启后重复计费 → Provider 调用中的项进入 `needs_attention`，不自动重试未知结果；
- 后台任务静默改稿 → 批次只产生 Candidate，Adoption 仍是单集显式命令；
- PlotPlan 改变后采用旧候选 → Episode、PlotPlan、Handoff、StoryBaseline 与基线剧本均参与新鲜度校验；
- 一个大剧本覆盖多集 → Binding 强制每集使用独立 NarrativeRealization 版本线。

## Implementation constraints

- 使用递增 Project migration，不修改任何已提交 migration；
- 所有写操作通过 Kernel Command Bus；Renderer、Preload 和 Agent Host 不直接访问 SQLite；
- 公共 Contract 在 IPC 两侧运行时验证；错误包含稳定错误码但不回显密钥、Provider 原文或项目绝对路径；
- 批次条目、Attempt、租约/恢复状态和 Candidate 关联持久化；不得只使用内存 Map 表示耐久状态；
- EpisodeContract 的场景覆盖、顺序、唯一性和项目目标集数偏差由 Kernel 校验/诊断。

## Validation

- 系列 PlotPlan 能发布多个有序 EpisodeContract，非法集号、重复场景和悬空场景引用被拒绝；
- 每集 Agent 只看到并生成该集 SceneContract，采用后形成各自独立正式剧本版本线；
- 后台批次逐集产生可审阅候选，关闭页面后继续；重启后 queued 恢复、未知 in-flight 进入 needs_attention；
- 用户可取消剩余队列、重试单集、采用或拒绝单集候选，均保持幂等；
- 工作台以季/集/场景导航并显示真实进度，不暴露 UUID、JSON、本体或知识图谱术语。

## Revisit conditions

- Provider 提供可查询且幂等的外部 Job ID，可安全自动恢复未知 in-flight 调用；
- 一集需要多条并行正式剧本分支或协作合并；
- 互动叙事的分支章节无法使用季/集的线性序号表达。
