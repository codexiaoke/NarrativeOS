# ADR-0007 使用数据库驱动的 Prompt Library 与可复现 Context Compiler

- 状态：Accepted
- 日期：2026-08-23
- 决策者：NarrativeOS 项目组
- 关联任务：TASK-0016
- 替代：None
- 被替代：None

## Context

NarrativeOS 的 Prompt 不只是少量手写文件。剧本、镜头、Story Bible、角色状态、素材版本、模型能力和供应商语法会为每个镜头产生大量 Prompt 实例、候选和编译版本。系统同时需要可复用模板、变量注入、片段组合、跨项目发布、加密模板、效果分析和历史复现。

Agent 指令、Skill、Persona 与图片/视频/音频生产 Prompt 的安全等级和生命周期不同，若存入同一自由文本目录或直接拼接上下文，会丢失类型、权限、版本和证据。将整个项目或 Prompt 库放入模型上下文也无法控制 Token、故事时间和私密内容。

## Decision drivers

- 正确性：渲染任务锁定确切模板、变量、素材、规则、模型和最终 Payload；
- 安全与隐私：指令与不可信内容分层，敏感资产和加密正文不泄漏；
- 可靠性与恢复：模板升级、素材变化和 Provider 变化不会改写排队任务；
- 开发与维护成本：模板可发布复用，动态实例无需海量文件；
- 性能与资源：内容哈希、增量编译和检索避免重复存储与全量重算；
- 兼容性与演进：Prompt 语义不绑定单一模型、供应商或 Agent SDK。

## Options considered

### Option A：数据库 Registry + 类型化模板 AST + 不可变编译快照

模板和片段版本进入 Library，项目保存实例与绑定，编译器输出不可变 Payload。优点是可追踪、可增量、可分析；缺点是需要设计 DSL、版本、依赖和内容存储。

### Option B：Markdown/JSON Prompt 文件目录

适合少量内置指令和 Git 评审，但无法高效管理动态镜头实例、使用关系、变量版本、权限和效果数据。

### Option C：数据库只保存最终自由文本

实现简单，但无法区分语义、资产引用、供应商适配和模板依赖，也无法可靠迁移或复现。

### Option D：完全依赖 Provider 托管 Prompt

可能利用供应商版本和缓存，但破坏本地优先、多 Provider、离线与项目归档要求。

## Decision

采用数据库驱动、分层、内容寻址且可增量编译的 Prompt 系统。

Library 上下文拥有 `PromptTemplate`、`PromptTemplateVersion`、`PromptFragmentVersion`、模板发布、目录、标签、授权和跨项目锁版。Production 上下文拥有 `PromptSet`、`PromptInstance`、`PromptInstanceVersion`、变量绑定、`CompiledPrompt`、使用关系和效果数据。Library 不直接修改项目实例，项目引用不可变发布版本。

生产 Prompt 的确定性编译模型为：

```text
PromptTemplateVersion + PromptFragmentVersion
+ Shot/ScriptSceneVersion/Asset/Story ContextSnapshot
+ typed VariableBindings
+ PromptPolicyVersion
+ Provider capability + Model adapter version
= immutable CompiledPrompt
```

模板正文的规范形式是受限 AST/DSL，至少支持 Text、Variable、If、Each、Include、EntityRef、AssetRef 和 PolicyRule。DSL 不允许任意 JavaScript、Shell、SQL、网络或文件 include；编译前检查变量类型、引用权限、循环依赖、最大深度、模型能力和输出上限。

Agent Prompt 使用独立模型：`AgentPresetVersion`、`AgentSkillVersion`、`InstructionVersion`、`ContextPolicyVersion`、`ToolPolicyVersion` 和 `EvalSuiteVersion`。它们可复用相同的版本、哈希、发布和内容存储基础设施，但不得与生产 Prompt 共用业务表、变量语义或权限策略。

Context Compiler 由 Kernel 控制。它按系统策略、AgentPreset、Skill、任务、页面选择、Story Graph 时态事实、来源证据、可用工具、Token、成本和隐私预算生成不可变 `ContextSnapshot`。检索组合 FTS、GraphQuery 和可替换向量召回；所有证据带来源、版本、审核状态、故事时间和权限范围。

内置 Prompt 和 Skill 可以 Markdown/JSON 形式进入 Git，作为可审查种子；运行时发布后进入 Registry。文件只作为种子、交换和发布载体，不是项目动态 Prompt 真源。Provider 托管 Prompt ID、缓存键和版本只作为外部优化引用，本地仍保存规范版本与哈希。

## Consequences

### Positive

- 海量镜头 Prompt 可以分页、检索、去重、分析和增量编译；
- 同一语义可针对不同模型和 Provider 生成可比较的最终 Payload；
- 排队和历史任务不会被模板、素材或模型升级改变；
- Agent 上下文具有证据、权限、故事时间和成本边界；
- Prompt、素材、任务和结果质量形成可追踪血缘。

### Negative

- 需要维护模板 DSL、编译器、Provider Adapter 和依赖哈希；
- 用户编辑体验需要 AST 与文本视图之间的稳定映射；
- 精确保存编译 Payload、上下文和效果数据会增加项目体积；
- 加密模板在纯本地执行中不能对设备所有者提供绝对保密。

### Risks and mitigations

- 模板语言演变为任意编程环境 → 保持声明式节点白名单、执行预算和无文件/网络能力；
- 海量实例重复保存相同正文 → Prompt body 按 SHA-256 内容寻址，小正文可内联，大 Payload 使用 ArtifactRef；
- 依赖变化触发全项目重编译 → 保存 DependencyHash 和使用图，只标记受影响实例 stale；
- AI 输出与确定性编译混淆 → AI 只创建 PromptProposal/语义草稿，确认后由纯编译器生成 CompiledPrompt；
- Prompt 注入越过系统策略 → 来源文档和检索结果始终作为不可信数据块，工具权限只由 Kernel 执行；
- Provider 托管版本丢失 → 保存本地模板版本、变量、最终 Payload、适配器版本和外部 ID；
- “只可使用不可查看”在本机被绕过 → 本地加密只承诺静态保护；真正保密模板必须在受信任远端编译/执行，并单独审批数据出境。

## Implementation constraints

- 变量定义必须有名称、类型、来源、必填、默认、校验和敏感级别；
- `ScriptSceneVersion` 由 Narrative 拥有；Production 的 Shot/ShotSequence 只引用锁定的 `scriptSceneVersionRef`，不建立第二个 Scene 身份；
- 支持的引用类型至少包括 entityRef、storyFactRef、assetVersionRef、scriptSceneVersionRef 和 shotRef，不允许任意路径；
- CompiledPrompt 锁定模板、片段、策略、本体、Story 基线、素材、模型、工作流、适配器和所有最终变量；
- RenderJob 只引用不可变 CompiledPrompt，不在执行时重新解析当前模板；
- 模板升级生成差异和兼容报告，项目显式迁移，不自动覆盖锁定版本；
- ContextSnapshot 记录事实/来源 ID、版本、过滤、截断原因、Token 预算、权限范围和哈希；
- Story Bible 批准事实优先于候选和原始研究资料，召回结果不得自动写回事实；
- Prompt Library 查询分页并使用稳定排序，Renderer 不加载完整库；
- 缓存键必须包含全部输入版本、权限/隐私策略、故事时间、语言、模型和适配器；缓存始终可重建；
- 每个发布的模板、Skill 和 AgentPreset 都绑定固定评估集与发布状态 `draft → review → published → deprecated/revoked`；
- 记录模型、Prompt、工具、任务的 Token、费用、延迟、采用率和质量，但日志不保存完整私密正文。

## Validation

- 同一输入快照、编译器版本和 Adapter 产生相同 CompiledPrompt Hash；
- 更换模型只改变供应商/模型层，故事和视觉语义层保持可比较；
- 修改单个 AssetVersion 只标记真实依赖的 PromptInstance stale；
- 模板继承环、缺失变量、越权引用和不支持字段在提交任务前失败；
- 回放测试能够从 CompiledPrompt 找到全部输入版本、RenderJob 和输出候选；
- Eval 覆盖结构正确性、禁止行为、工具审批、证据引用、成本和人工质量 rubric。

## Revisit conditions

- 受限 AST 无法表达已验证的主流模板需求；
- Prompt 体积和数量超过 SQLite/Artifact 当前检索与备份预算；
- 企业客户明确要求远端保密 Prompt 服务或标准交换格式；
- 多 Provider 抽象持续丢失关键能力，需要拆分更强的供应商专用编译管线。
