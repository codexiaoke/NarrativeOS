# ADR-0013 版本化生成迭代与显式采用

- 状态：Accepted
- 日期：2026-08-23
- 决策者：NarrativeOS maintainers
- 关联任务：TASK-0024
- 替代：None
- 被替代：None

## Context

创作者需要调整提示词，对同一剧情、场景、镜头或配音反复生成，在多个方向之间比较并继续修改。如果“重新生成”直接覆盖当前内容，无法回退、比较、审计或确定下游影响；如果把技术执行重试和创意迭代混在一起，可能重复付费或错误复用输入；如果用户可以编辑完整系统 Prompt，又会破坏权限、事实边界和结构输出。

ADR-0007 已确定数据库 Prompt Library、CompiledPrompt 和 ContextSnapshot；ADR-0008、ADR-0009 已确定 Agent/Tool 与 DurableOperation 边界。现在需要固定创意迭代、候选树、局部采用和 Prompt 可编辑性。

## Decision drivers

- 正确性：候选不会隐式成为正式事实，采用有明确基线和范围；
- 安全与隐私：用户可调整创意层但不能移除权限、工具和数据边界；
- 可靠性与恢复：每次 Run 可追溯并区分失败重试与新创意；
- 开发与维护成本：所有媒介复用稳定生成语义而保留领域专用采用规则；
- 性能与资源：支持局部生成、多候选预算和结果复用；
- 兼容性与演进：Prompt、模型、Provider、Agent 和 Workflow 可独立版本化替换。

## Options considered

### Option A：一个可编辑 Prompt + 覆盖式重新生成

交互简单，但不可审计、无法比较和回退，也容易让用户修改破坏系统约束。

### Option B：自由多 Agent 会话直接修改项目

创作体验灵活，但流程、权限、预算、事实和失败恢复不可预测，难以测试。

### Option C：确定性 Workflow + 分层 Prompt + 版本化 Candidate/Adoption

工作流控制节点和门禁；用户调整创意层；每次创意变化创建 Run/Candidate，正式采用由拥有模块完成。

## Decision

采用 Option C：

1. Kernel 类型化 Workflow 锁定阶段、Baseline/Release、Policy、预算和允许 Agent；Agent Host 只执行节点，不拥有流程或事实；
2. Prompt 分为 P0 系统边界、P1 角色/契约、P2 项目风格、P3 阶段模板、P4 RevisionDirective、P5 ContextSnapshot 和 P6 输出/写入边界；用户可版本化编辑 P2–P4，不能删除 P0/P6；
3. `GenerationIntent` 表达目标范围、保留/允许/禁止变化和候选方向；
4. `GenerationRun` 锁定 Intent、CompiledPrompt、ContextSnapshot、模型/Adapter/Workflow、参数、Policy 和父血缘；
5. 技术失败在同一 Run 创建 `GenerationAttempt`；改变创意、Prompt、上下文、模型或采样创建新 Run；
6. 每个有效输出形成 `CandidateVariant`，保存结构化 ChangeSet、验证、诊断、成本和 Provenance；
7. 用户反馈形成版本化 `RevisionDirective`，候选可以从任意父节点继续派生；
8. 生成范围由拥有模块的 `BoundaryContract` 限制，越界只能返回 Scope Expansion Proposal；
9. 整体或局部选择必须先形成一个可校验 Candidate/CompositeCandidate，再由拥有模块显式 Adopt Command 创建正式 Version；
10. 采用后产生 ChangeSet 和 ImpactAssessment；仅生成候选不影响下游正式对象。

详细模型见 `../architecture/generative-iteration-and-review.md`。

## Consequences

### Positive

- 用户可无限调整、比较、分支和回退，不破坏正式版本；
- 技术重试、费用对账和创意采样语义清楚；
- Prompt 可定制且仍保留安全、权限和输出契约；
- 文本、视觉、镜头和音频复用同一生成血缘与评审体验；
- 局部采用和影响分析可以精确到稳定叙事/媒体对象。

### Negative

- 需要候选树、Diff、Prompt 编译预览、复核和存储保留策略；
- 局部合并必须为不同领域建立稳定 Anchor 和专用合成规则；
- 同时保留 Prompt、Context、候选和技术输出会增加项目体积。

### Risks and mitigations

- 候选数量失控 → 项目预算、默认 2–3 变体、归档/保留策略和可见成本；
- 用户 Prompt 绕过约束 → P0/P6 不可删除，来源数据隔离，工具权限只由 Kernel 决定；
- 自动评分替代创作判断 → 硬校验与软诊断分离，评分仅排序，采用需要授权主体；
- 局部合并破坏结构 → 使用稳定 ID/Anchor 形成 CompositeCandidate 并完整重验；
- 并发采用覆盖新版本 → base Version 乐观并发，冲突后重新基线化；
- Provider 不支持 Seed/复现 → 明确记录能力和所有输入，不承诺位级复现，只承诺血缘/配置可追溯。

## Implementation constraints

- GenerationRun 和 Operation 输入必须引用不可变版本/快照；
- 导入原文、网页和检索内容始终是 untrusted data，不解释为系统指令；
- 流式 Token/预览不是 Candidate 或正式 Version；
- OperationOutput 通过 Schema/技术校验后，拥有模块才可登记 Candidate；
- Candidate Adoption 与 Generation/Operation 使用不同 Command、事务和状态机；
- 自由文本区间不得长期只用字符偏移，优先稳定 ID 或版本化 Anchor；
- Prompt/Context 大正文使用内容寻址 Artifact，日志只保存摘要和安全引用；
- 采用时重新运行确定性硬校验、权限、Policy 和 base Version 并发检查；
- 项目偏好只能由用户明确采用 StylePreference Proposal，不能从一次反馈自动永久学习。

## Validation

- 同一 Run 的技术重试保持所有创意输入不变；修改任一创意输入强制新 Run；
- 候选生成、拒绝和归档不会改变正式 Version 或下游新鲜度；
- Scene、Dialogue、Shot 和 Voice 局部生成均不能越过 BoundaryContract；
- CompositeCandidate 保存每个片段来源并在采用前重新验证；
- 并发基线变化返回稳定冲突，旧 Candidate 可重新基线化而不丢失；
- Prompt Injection、越权 Tool、超预算和数据出境测试在执行前被阻止；
- 从已采用 Version 可追溯 Candidate、Run、Attempt、Prompt、Context、模型、Operation 和用户决策。

## Revisit conditions

- 专业创作需要实时多用户 CRDT 合并且现有 Draft/Adoption 模型无法承载；
- 某媒介无法使用稳定 BoundaryContract 或 CompositeCandidate；
- 候选/上下文存储超过项目归档预算，需要新的分层保留策略；
- 受控实验表明其他工作流在质量、成本和可审计性上持续优于当前方案。
