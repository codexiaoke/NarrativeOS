# ADR-0021 PlotPlan 拥有场景化剧情稿，剧本拥有正式对白

- 状态：Accepted
- 日期：2026-08-27
- 决策者：NarrativeOS 项目组
- 关联任务：TASK-0088
- 替代：None
- 被替代：None

## Context

现有 `PlotPlanVersion` 能表达主副线、人物弧、戏剧义务、SceneContract、BeatContract 和高潮，但场景规划工作台只能展示目标、阻力、转折与节拍摘要。用户无法直接阅读人物如何在具体场景中行动、对抗和说话，也无法判断多人物关系、对白质感、潜台词和场景留存钩子是否成立。下游 `StructuredScriptVersion` 已经拥有正式 DialogueLine、DialogueInteraction 与 ScriptPerformanceBeat；若把完整正式对白复制进 PlotPlan，会形成第二套剧本真源。

剧情创作需要一个位于结构计划与正式剧本之间的可读层：它应依赖锁定的 Story Graph、人物认知、披露和 Scene/Beat Contract，展示场景动作、多人物目标与对白草案；同时允许创作者锁定少量关键台词，使 Writer 在剧本实现时必须继承这些表达。

## Decision drivers

- 正确性：剧情稿中的人物、地点、事件和发言知识必须来自锁定本地事实；
- 单一真源：正式逐行对白仍只属于 StructuredScript，剧情稿不能成为第二 Conversation Script；
- 创作体验：普通用户在剧情阶段就能阅读和评审真正的“戏”，不必理解 Contract 或 JSON；
- 可维护性：结构、场景处理稿、正式剧本与 Production 各有明确所有者和版本边界；
- 可追溯性：关键台词、人物意图和剧情处理随 PlotPlanVersion 不可变保存并进入 ScriptHandoff；
- 可扩展性：电影、短剧、动态漫、故事视频和互动故事共享场景语义，节奏密度由交付 Profile 调整。

## Options considered

### Option A：只增强 SceneContract 文本字段

实现简单，但会把人物动机、动作、对白和结构约束混为自由文本，无法验证说话者、事件引用、多人关系或关键台词继承。

### Option B：在剧情阶段提前创建 StructuredScriptVersion

可以直接保存正式对白，但会让尚未完成的剧情规划冒充正式剧本，并使剧情修改与剧本版本、发布和下游影响混在一起。

### Option C：为 PlotPlan 增加版本化 SceneTreatment 子结构

SceneTreatment 依附明确 SceneContract，保存可读动作、多人物参与意图和对白草案；正式 DialogueLine 仍由 StructuredScript 拥有，只有显式锁定的关键台词作为实现约束进入 ScriptHandoff。

## Decision

采用 Option C：

1. `SceneTreatment` 是 `PlotPlanVersion` 的类型化、不可变子结构，没有独立 current 指针；每个 Treatment 必须一一引用同版本的 SceneContract；
2. Treatment 保存场景标题/氛围/戏剧动作/转折/离场钩子、参与人物的表面目标、隐藏目标、策略与离场变化，以及按顺序排列的 Action/Dialogue 草案元素；
3. Dialogue 草案保存稳定 Treatment Element ID、说话者、受话者、文字、对白行为、潜台词、StoryEvent 引用和 `flexible | preserve_exact` 保留策略；它不是正式 DialogueLine，不保存表演、重叠、打断、精确时长或 Script order；
4. 正式逐行对白、DialogueInteraction、PerformanceBeat 与 ScriptRelease 继续由 StructuredScript 唯一拥有，遵守 ADR-0018；
5. `preserve_exact` 关键台词进入 ScriptHandoff/Writer Context。Writer 实现覆盖的 SceneTreatment 时必须逐字保留；其他剧情对白可以在不改变意图、事实与披露的前提下扩展或润色；
6. Scene Planner Agent 只能通过当前场景规划 Proposal 同时提交 Scene/Beat ChangeSet 与对应 SceneTreatment upsert/retract；生成成功不自动修改 PlotPlan；
7. Kernel 在采用前验证 Treatment 的 Scene、人物、受话者和 StoryEvent 引用，验证参与人物属于 SceneContract，并阻止禁泄漏、虚构 UUID 和孤立 Treatment；
8. 用户界面默认展示连续可读的场景化剧情稿，结构卡、时间线、图谱和强度曲线是同一 PlotPlan 的只读投影；用户不填写本体字段或 JSON；
9. 无对白场景允许存在，但必须由 Action/Reaction 形成明确状态变化；系统不能为了满足数量而强行插入对白。

## Consequences

### Positive

- 用户在剧情阶段即可评审场景、多人物博弈、对白、反差、转折和钩子；
- Writer 获得比 SceneContract 更具体、但不与正式剧本冲突的实现依据；
- 关键台词能够跨剧情到剧本稳定继承；
- 本地知识图谱和人物认知成为对白生成的实际边界。

### Negative

- PlotPlan 版本体积和 Scene Planning 输出契约增大；
- Agent 单轮可安全处理的场景数量仍需有界，并通过多轮扩展长篇；
- Treatment 与正式剧本之间需要明确的覆盖、保留和诊断逻辑。

### Risks and mitigations

- Treatment 演变为第二剧本 → 禁止正式 DialogueLine/Interaction/Performance 字段和独立 current；正式发布只读取 StructuredScript；
- 模型用对白补造事实 → Kernel 复验人物、事件与 SceneContract 绑定，Prompt 锁定人物认知和披露；
- 关键台词锁定过多妨碍写作 → 默认 `flexible`，只有用户或候选明确标记的重要表达使用 `preserve_exact`；
- 长篇输出截断 → Scene Planning 使用有界 ChangeSet，按连续批次扩展并保存覆盖范围；
- 所有媒介被短剧公式绑死 → 通用场景语义保持格式中立，节奏与 Hook 密度只由版本化交付策略驱动。

## Implementation constraints

- 新增递增 Project migration，不修改 `0011` 或其他已提交 migration；
- SceneTreatment 随 PlotPlan publish 在同一事务写入、读取、哈希和版本血缘；
- Renderer、Agent Host 和 Provider 不能直接写 Treatment 表；采用复用 PlotPlan 的正式 Command；
- Agent 输出经过公共 Schema、Kernel 结构校验和锁定 Story Graph 引用校验；
- ScriptHandoff 和 Screenplay Context 只读取明确 PlotPlanVersion 的 Treatment，不追随模糊的最新数据；
- 剧情对白正文不得写入日志，错误消息不得回显 Provider 原始响应或项目路径。

## Validation

- Scene Planning 能生成包含至少两名人物和真实中文对白的可读候选，并在采用前不改变正式 PlotPlan；
- 虚构人物、非在场受话者、无效事件、孤立 Treatment 和重复 Element ID 被拒绝；
- 采用后重启仍能从明确 PlotPlanVersion 读取相同 Treatment；
- 剧情工作台显示人物目标、动作、对白、潜台词、转折和离场钩子，而不是 JSON；
- Screenplay Agent 对覆盖场景继承 `preserve_exact` 关键台词，未锁定对白允许扩展；
- PlotPlan 或 StoryBaseline 变化后旧候选继续按既有新鲜度规则变为 stale。

## Revisit conditions

- 真实创作证明 Treatment 需要独立于 PlotPlan 的并行分支/合并生命周期；
- 某类互动叙事无法用线性 Treatment Element 表达，需要发布新的非线性 Treatment 类型；
- 用户研究证明关键台词锁定无法稳定跨格式实现，需要改为更一般的版本化表达 Anchor。
