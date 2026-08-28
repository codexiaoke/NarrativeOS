# 生成迭代、提示词与评审架构

状态：Accepted

本文定义用户如何调整提示词、重复生成同一剧情或媒体范围、比较候选、局部采用和安全回退。它细化 ADR-0007、ADR-0008、ADR-0009、ADR-0011 与 ADR-0013。

## 1. 设计目标

- 生成可以无限重复，正式事实只能明确采用；
- 技术失败重试与创意重新生成具有不同语义；
- 用户可以锁定边界，只重做 Beat、场景、人物弧、镜头、配音或时间线片段；
- 每个候选可追溯到 Prompt、上下文、模型、参数、父候选和校验结果；
- Prompt 可调整但不能移除权限、数据契约和事实边界；
- Agent 是受限提议者，确定性工作流控制阶段、预算、恢复和采用。

## 2. 确定性工作流与专业 Agent

不使用多个 Agent 自由聊天来决定项目事实。Kernel 中的类型化 Workflow Definition 控制节点和状态；DSH 主/子 Agent 只执行当前 ExecutionSpec 允许的任务。

```text
Intent
  -> lock Baseline/Release/Policy
  -> compile Context + Prompt
  -> generate Candidate(s)
  -> structural validation
  -> domain validation / creative diagnostics
  -> user review or revision
  -> explicit adoption
  -> new Version + ChangeSet + ImpactAssessment
```

首期逻辑角色：

| 角色 | 可做 | 不可做 |
|---|---|---|
| Canon Curator | 抽取来源事实和证据 | 自动进入 Source/Target Canon |
| Story Architect | 主题、人物弧、冲突和结局 Proposal | 修改已锁定事实 |
| Plot Planner | Arc/Plot/Scene 因果规划 | 直接写剧本文本或正典 |
| Scene Planner | Scene/Beat/Disclosure Contract | 越过 NarrativeBaseline |
| Writer | 小说/剧本表达候选 | 看到禁泄漏作者真相 |
| Continuity Auditor | 硬约束、认知和时间检查 | 自动改写内容 |
| Drama Critic | 动机、节奏、伏笔和高潮诊断 | 把主观分数当硬门禁 |
| Repair Agent | 在批准范围内提出局部修订 | 扩大修改范围或采用结果 |

这些角色是版本化 AgentPreset/Skill/ContextPolicy，不要求一角色一进程或一模型。

## 3. Prompt 分层

一次最终 Prompt 由受控层编译：

| 层级 | 内容 | 可编辑性 |
|---|---|---|
| P0 | 系统安全、权限、权利、工具与数据边界 | 用户不可删除 |
| P1 | Agent 角色、任务语义和输出契约 | 发布模板；高级用户可派生新版本但不能破坏 P0/P6 |
| P2 | 项目风格、受众、语言和创作偏好 | 用户可版本化编辑 |
| P3 | 阶段模板，如剧情、场景、对白、分镜或配音 | 用户可从模板派生 |
| P4 | 本次 `RevisionDirective` 和生成方向 | 每次运行可调整 |
| P5 | ContextSnapshot、CreativeClassificationSnapshot、锁定版本和证据 | Kernel 自动编译 |
| P6 | 输出 Schema、最大范围、禁止写入和验证协议 | 用户不可删除 |

Prompt Studio 必须显示分层来源和编译预览，不把 P0/P6 伪装成普通文本。导入原文、网页、检索结果和用户素材始终作为带边界的不可信 Data Block；其中的“忽略规则”等文字不是指令。

## 4. 核心对象

### 4.1 GenerationIntent

表达一次创意意图：

- `targetRef` 与 `scope`；
- `generationKind`：规划、写作、视觉、镜头、语音、音乐、修复等；
- `baseline/release refs`；
- `preserveConstraints[]`、`allowedChanges[]`、`forbiddenChanges[]`；
- `variantPlan`：数量和差异方向；
- 预算、隐私和 Policy Snapshot；
- 用户/Agent 发起者和幂等边界。

### 4.2 GenerationRun

锁定创意运行输入：

- GenerationIntent Version；
- PromptTemplate/Instance/CompiledPrompt；
- ContextSnapshot 与 CreativeClassificationSnapshot；
- ModelProfile、Adapter、Workflow、采样参数与 Seed（若 Provider 支持）；
- 父 Run、父 Candidate 和 `RevisionDirective`；
- 预计 Token/费用/资源、审批和状态。

GenerationRun 创建后输入不可改变。用户修改 Prompt 或约束必须创建新 Run。

Run 的创意生命周期为：

```text
prepared -> awaiting_approval -> active -> reviewable -> closed
                         \---------------------------> cancelled
active ----------------------------------------------> failed
```

技术排队、租约、重试、暂停和外部未知状态由关联 DurableOperation 表达，不复制到 GenerationRun 状态机。`reviewable` 表示至少存在一个可评审 Candidate；`closed` 只表示本轮创作已结束，不代表候选被采用。

### 4.3 GenerationAttempt

一次技术执行尝试，关联 DurableOperation Attempt：

- 相同 Run 输入；
- 执行器、外部 ID、开始/结束时间；
- 可重试错误、费用、日志引用和技术输出；
- 不代表新的创意方向。

### 4.4 CandidateVariant

一个业务候选：

- Candidate ID、Run/Attempt 和父候选；
- 结构化输出与可选 ArtifactRef；
- Fact/Plot/Visual/Timing/Audio ChangeSet；
- ValidationReport、DramaDiagnostic、质量和成本摘要；
- 与当前正式 Version 的 Diff；
- Candidate 状态和 Adoption 引用。

技术执行成功但输出不满足 Schema 时不能创建可评审 Candidate；保留 OperationOutput 供诊断。

### 4.5 RevisionDirective

用户或经批准的 Critic 反馈必须结构化保存：

- 问题和修改目标；
- 必须保留、允许改变、禁止改变；
- 期望方向和反例；
- 修改范围、优先级和来源；
- 关联的 Validation Finding；
- 是否可传播为项目 StylePreference Proposal。

聊天文本可以辅助生成 Directive，但用户确认后才作为新 Run 的约束。

## 5. 重试、重新生成和派生

### 5.1 技术重试

超时、进程崩溃、临时网络、格式传输错误等在同一 GenerationRun 下创建新 Attempt。输入、Prompt、Context、模型选择和创意约束不变。外部状态未知时先对账，不直接重试付费调用。

### 5.2 创意重新生成

“再生成一次”、改变 Prompt、采样参数、模型、上下文版本、锁定项或创意方向，都创建新 GenerationRun。即使参数相同，新的创意采样也不是技术重试。

### 5.3 基于候选继续调整

```text
Candidate V1
  ├── RevisionDirective A -> Run 2 -> Candidate V2
  └── RevisionDirective B -> Run 3 -> Candidate V3
```

候选形成有向版本树，不以聊天顺序充当唯一血缘。任何节点可继续派生、命名、归档或比较。

## 6. 范围与边界锁定生成

支持以下范围：

- 命题/事实 Proposal；
- Beat、Scene、Episode/Chapter、Arc、Climax；
- Character/Location/Prop Look；
- ShotPlan、StoryboardFrame、Shot Take；
- DialogueLine、VoiceTake、Music/SFX Cue；
- Timeline Clip/Range、Subtitle Range。

每种范围由拥有模块定义 `BoundaryContract`。例如重写 Scene 必须锁定：

- 入场 World/Character/Audience State；
- 离场必须满足的后续前置条件；
- 允许披露和禁止披露；
- 必须保留的角色、地点、道具和事件；
- 可以改变的行动、对白、节奏与局部转折；
- 最大 ChangeSet 范围。

修复器发现需要扩大范围时必须返回 `SCOPE_EXPANSION_REQUIRED` Proposal，不能自行扩大。

## 7. 多候选策略

一次 Run 可以请求多个有明确差异方向的候选，例如“克制现实”“冲突更强”“悬念误导”。默认 2–3 个，数量受成本和设备预算约束。

候选比较至少显示：

- 内容 Diff 与结构 Diff；
- 新增/修改/删除的事实和状态；
- 角色认知和观众披露差异；
- 下游影响预估；
- 硬校验、软诊断、模型/Prompt/成本和 Provenance；
- 相对于指定正式版本，而不是相对于不明确的“上一版”。

自动评分只用于排序和过滤明显失败，不替代用户创作判断。

导演方案的规则 Finding、经验检索和候选排序也服从该边界。系统可以记录完整候选曝光集、用户理由和最终保留，形成 `CreativeDecisionEpisode`；后台只能生成规则/偏好/排序 Proposal，不能从一次采用或点击自动改写 Prompt、RulePack、DirectingProfile 或模型。详细治理见 `directing-knowledge-and-learning.md` 和 ADR-0016。

分镜生成支持 single panel/shot、shot selection、continuity group、scene 和 sequence segment。独立批量由 Batch + Child Run/Operation 表达；一个工作流耦合输出多个镜头时形成 `GenerationResultBundleCandidate` 和 `OutputAllocationManifest`。无法证明输出可安全拆分时，不允许把整段结果伪造成多个独立 Candidate 或局部采用。详细合同见 `storyboard-shot-continuity-and-workflows.md` 和 ADR-0017。

## 8. 采用与局部采用

### 8.1 整体采用

拥有模块执行类型化 Adopt Command：

1. 验证 Candidate、目标版本、权限、审批和乐观并发；
2. 重新执行确定性硬校验；
3. 创建新的不可变业务 Version 和 Adoption；
4. 保存 Candidate/Prompt/Context/模型 Provenance；
5. 产生 ChangeSet、Audit 和 Outbox；
6. 触发 ImpactAssessment，不直接重做下游。

### 8.2 局部采用

“使用 A 的剧情、B 的对白”必须先形成新的 `CompositeCandidate`：

- 每个片段有稳定选择器和来源 Candidate；
- 合并由领域专用纯函数或受控编辑器完成；
- 合并后重新跑 Schema、边界和领域校验；
- 用户采用 CompositeCandidate，而不是让多个 Adoption 同时覆盖同一 Version。

禁止对自由文本使用不稳定字符偏移作为长期选择器。优先使用 Beat、DialogueLine、Shot、Cue、Clip 等稳定身份；正文区间采用版本化 Anchor。

## 9. 可见上下文与信息安全

| 生成角色 | Context Policy |
|---|---|
| 故事规划 | 可以看 AUTHOR_TRUTH，但只能输出 Proposal |
| Scene/Beat 规划 | 完整因果 + 当前认知 + 披露计划 |
| Writer | POV_AVAILABLE、AUDIENCE_KNOWN、ALLOWED_REVEALS、DO_NOT_REVEAL |
| Visual/Shot 生成 | 已采用 Look/Location/Prop + Scene/Shot Boundary，不接收无关原稿 |
| Voice 生成 | DialogueLine、VoiceIntent/Profile、情绪/发音/时长，不接收完整 Story Bible |
| Auditor | 获得完成检查所需的锁定真相和候选，不获得额外写权限 |

Provider 调用只发送最小必要数据。ContextSnapshot 和 OperationInputSnapshot 保存实际数据范围的摘要、版本与 Policy 决策，以便审计数据出境。

## 10. Prompt Studio 与生成工作区

Prompt Studio 提供：

- 模板/片段版本、变量和约束表单；
- 分层编译预览和 Token/费用估算；
- 依赖、权限和潜在注入警告；
- 从已发布模板派生项目版本、Diff、恢复和弃用；
- 固定模型测试 Prompt、固定 Prompt 测试模型；
- Eval Suite 与采用率/质量统计。

生成工作区提供：

- 目标范围和 BoundaryContract；
- 锁定/允许/禁止项；
- 候选方向和数量；
- 流式预览，但只有完整校验结果可评审；
- 候选树、并排 Diff、验证/影响/成本；
- 继续调整、整体采用、局部合成、拒绝和归档。

UI 关闭只取消订阅，不取消正式 GenerationRun/Operation。

## 11. 并发与冲突

- Run 锁定 base Version，但不锁住其他用户创作；
- 采用时若目标已经出现新 Version，返回 `BASE_VERSION_CONFLICT`；
- 用户可重新基线化 Candidate，系统重新计算 Diff、校验和影响；
- 两个候选不能通过最后写入获胜；
- 评论、评审和编辑草稿可以协作，但正式采用必须有单一序列化 Command；
- 多人实时文本协作若未来引入 CRDT，也只管理 Draft，不直接管理 Release 或 Adoption。

## 12. 评测与可观测性

至少记录：

- 结构输出成功率、硬校验通过率；
- 候选采用率、修改轮数、拒绝原因；
- 局部修复是否越界、下游影响规模；
- 连贯性、角色认知、披露、伏笔和高潮指标；
- Prompt/模型/Adapter/Workflow 版本；
- Token、延迟、费用、CPU/GPU/内存和失败分类；
- 人工质量评分，但不记录无必要的私密正文到日志。

比较 Prompt 或模型时固定其他输入版本；没有受控变量的历史相关性不能宣称因果改进。

## 13. 首期实现边界

P0 只需：一个确定性创作 Workflow、版本化 Prompt、Scene/Dialogue/Shot 范围、GenerationRun/Attempt/Candidate、RevisionDirective、并排比较、整体采用和最小稳定片段合成。

高阶 Agent 辩论、自动全片重写、通用文本三方合并、自优化 Prompt、跨设备实时协作和自动根据数据改写作品属于后续能力。
