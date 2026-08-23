# ADR-0010 格式中立的叙事核心与正典范围

- 状态：Accepted
- 日期：2026-08-23
- 决策者：NarrativeOS maintainers
- 关联任务：TASK-0022
- 替代：None
- 被替代：None

## Context

NarrativeOS 同时支持原创剧本、先写小说再改编、导入他人小说改编，以及未来的短剧、漫画脚本和交互叙事。如果分别建立“小说设计”和“剧本设计”事实模型，角色、事件、世界规则和时间线会重复并逐渐分叉。若导入小说后直接把抽取结果当成拍摄正典，模型推断、来源事实和改编决策又会失去边界。

ADR-0006 已决定使用时态 Narrative Graph 和版本化本体，但尚未规定不同来源与输出格式如何共享事实、如何隔离来源正典与改编正典，以及何时锁定一次生成的输入。

## Decision drivers

- 正确性：原创与改编都只有一个明确的目标事实范围；
- 安全与隐私：来源、授权和派生关系可追溯；
- 可靠性与恢复：任何输出都能回到锁定版本重放；
- 开发与维护成本：避免小说与剧本双模型和双写；
- 性能与资源：共享事实但允许按输出格式构建派生视图；
- 兼容性与演进：未来增加媒介不需要重建 Story Bible。

## Options considered

### Option A：小说与剧本各自建立模型

优点是单个编辑器概念直观。缺点是角色、事件和世界状态需要同步，改编关系容易成为不可审计的文本差异，新增媒介会继续复制模型。

### Option B：只保留最终剧本，小说作为无结构附件

优点是首期简单。缺点是无法验证改编忠实度、来源权利和事实抽取，也无法解释目标剧情为何偏离来源。

### Option C：格式中立核心 + 来源/目标正典 + 实现层

优点是共享事实、隔离改编范围并保留血缘；代价是需要显式版本、映射和转换决策。

## Decision

采用 Option C：

1. Narrative 拥有格式中立的 `NarrativeProject`、`StoryDesignVersion`、`StoryBaseline`、`PlotPlanVersion` 和 Story Bible 事实；
2. 小说、剧本、短剧等作为 `NarrativeRealization`，可以是输入来源或输出形式，不各自建立第二套角色/世界真源；
3. 导入作品形成 `SourceWork/SourceDocumentVersion` 和独立 `Source Story Baseline`；
4. 改编通过版本化 `AdaptationPlanVersion` 形成一个或多个 `Target Story Baseline`；
5. 改编动作必须显式表达保留、删除、合并、拆分、重排、替换、弱化、强化、原创新增或结局重写，并保存理由、来源映射和审核；
6. 正式生成锁定不可变 `NarrativeBaseline`，其中包含设计、剧情计划、Story Bible、本体和父稿版本；
7. Narrative 只保存剧情要求的 `CharacterAppearanceState`；实际妆发服装资产与绑定由 Production 的 `CharacterLook/LookVersion/LookBinding` 拥有。

不采用“小说优先”或“剧本优先”的根模型，也不允许来源抽取结果自动成为目标正典。

## Consequences

### Positive

- 原创可以跳过小说正文直接进入场景和剧本；
- 同一原著可派生多个互不污染的改编版本；
- 世界事实、改编决策、输出文本和视觉方案均有明确所有者；
- 新媒介主要增加 realization 契约和编辑体验，不复制核心事实。

### Negative

- 项目创建、导入和版本 UI 需要显示正典范围；
- 需要建立来源到目标的映射、差异和影响分析；
- 小型项目也必须携带 baseline/canon scope，模型表面上更复杂。

### Risks and mitigations

- 用户不理解 Source/Target Canon → UI 使用“原著事实/改编事实”等领域语言，并提供默认原创路径；
- 改编映射维护成本高 → 允许批量提议，但采用必须形成显式决策；
- 多分支误混 → 所有 Query、ContextSnapshot 和生成请求强制携带 `canonScopeId` 与 `branchId`；
- 视觉方案反写故事 → 只允许 Production 提交 Narrative Proposal，禁止直接写 Story Bible。

## Implementation constraints

- 所有正式写入经过 Production Kernel Command Bus；
- Source、Target、Realization、Baseline 使用稳定身份与不可变版本；
- SourceDocumentVersion 保存来源、权利和 ArtifactRef，不把大文本写入任意元数据字段；
- 跨上下文只引用不可变版本；Production 的 LookBinding 必须使用 `scriptSceneVersionRef`；
- 导入抽取和 AI 改编只产生 Proposal；
- 删除来源或 baseline 前必须执行引用与影响检查；
- 具体模型见 `../architecture/narrative-design-and-memory.md`，不得建立第二个“Novel”事实上下文。

## Validation

- 原创验收：不创建 SourceWork 即可从设计基线生成并锁定剧本；
- 改编验收：同一来源创建两个目标基线，任一分支修改不影响另一分支或来源；
- 血缘验收：从目标场景可追溯到改编决策、来源段落/事实和审核记录；
- 复现验收：锁定 NarrativeBaseline 后修改最新 Story Bible，旧运行结果仍可重放；
- 边界验收：妆造候选失败或被删除不会改变 CharacterAppearanceState。

## Revisit conditions

- 真实产品证明某种媒介需要无法映射到共享核心的不变量；
- 同一项目中的多正典范围造成不可接受的性能或操作复杂度；
- 权利或审计要求需要把来源处理拆成独立受控上下文。
