# NarrativeOS 文档索引

本页是人和 AI 进入项目文档的统一入口。不要每次加载全部文档；根据任务范围读取必要内容。

## 权威来源

| 内容 | 权威文档 |
|---|---|
| 产品目标、完整能力范围 | `NarrativeOS_完整RPD.md` |
| AI 在仓库中的操作规则 | `AGENTS.md` |
| 已批准技术决策 | `docs/adr/` |
| 系统架构与依赖边界 | `docs/architecture/` |
| 工程与代码规范 | `docs/standards/` |
| AI 开发流程与门禁 | `docs/ai/` |
| 单次开发任务范围 | `docs/tasks/` 中对应 Task Spec |

## 按任务加载

| 任务类型 | 必读文档 |
|---|---|
| 任意实现或修改 | `AGENTS.md`、当前 Task Spec、`definition-of-done.md` |
| TypeScript 代码 | `engineering-principles.md`、`typescript.md` |
| React Renderer | `typescript.md`、`frontend.md`、`ui-design-tokens.md`、`electron-security.md`、`ipc-contracts.md` |
| Electron Main/Preload | `electron-security.md`、`ipc-contracts.md`、`errors-and-observability.md` |
| Production Kernel 或领域模块 | `system-overview.md`、`domain-map.md`、`modular-content-production-system.md`、`dependency-rules.md`、`domain-design.md`、`ipc-contracts.md`、`testing.md` |
| SQLite、Artifact 或数据迁移 | `data-and-truth-model.md`、`database.md`、`testing.md` |
| Prompt、Context、反复生成、自动调研或 Agent | ADR-0007、ADR-0008、ADR-0009、ADR-0011、ADR-0013、ADR-0019、ADR-0020、`narrative-design-and-memory.md`、`generative-iteration-and-review.md`、`process-model.md`、`electron-security.md`、`ipc-contracts.md` |
| Story Graph、本体、原创或改编叙事 | ADR-0006、ADR-0010、ADR-0011、`narrative-design-and-memory.md`、`narrative-ontology-and-contracts.md`、`domain-map.md`、`data-and-truth-model.md`、`domain-design.md` |
| 连续对白、打断/重叠、表演节拍、配音编译或口型交接 | ADR-0012、ADR-0013、ADR-0018、`continuous-dialogue-and-performance.md`、`media-production-and-delivery.md`、`storyboard-shot-continuity-and-workflows.md`、`modular-content-production-system.md` |
| 项目题材、时代、场域或视觉分类 | ADR-0015、`creative-classification-system.md`、`narrative-ontology-and-contracts.md`、`modular-content-production-system.md`、`media-production-and-delivery.md` |
| 视觉、分镜、素材、音频、剪辑或交付 | ADR-0012、ADR-0013、`modular-content-production-system.md`、`media-production-and-delivery.md`、`data-and-truth-model.md`、`process-model.md` |
| 导演知识、场面调度、镜头规则、预演、导演评估或经验学习 | ADR-0013、ADR-0016、`directing-knowledge-and-learning.md`、`media-production-and-delivery.md`、`generative-iteration-and-review.md`、`data-and-truth-model.md` |
| 分镜工作台、镜头卡、连续性、Animatic、批量生成或多工作流路由 | ADR-0013、ADR-0016、ADR-0017、`storyboard-shot-continuity-and-workflows.md`、`media-production-and-delivery.md`、`process-model.md` |
| 长任务、ComfyUI 或 Provider | ADR-0009、ADR-0012、`process-model.md`、`media-production-and-delivery.md`、`database.md`、`errors-and-observability.md` |
| 跨进程契约 | `ipc-contracts.md`、`errors-and-observability.md` |
| Workspace/Project 功能 | `docs/modules/workspace-project.md`、ADR-0004、ADR-0005、`data-and-truth-model.md` |
| Git、提交或发布准备 | `git-workflow.md`、`definition-of-done.md` |
| 架构调整 | 相关架构文档、全部相关 ADR、ADR 模板 |
| 代码评审 | Task Spec、相关规范、`review-checklist.md` |

## 文档状态

文档必须使用以下状态之一：

- `Draft`：讨论中，不构成强制约束；
- `Accepted`：已批准，必须遵守；
- `Superseded`：已被新文档替代；
- `Deprecated`：仍可能存在旧实现，但禁止新增使用。

ADR 的状态是技术决策是否生效的唯一依据。普通规范如无单独状态，合并到主分支后视为 `Accepted`。

## 更新规则

- 产品范围变化更新 RPD 或产品补充文档；
- 跨模块或难以逆转的技术选择新增 ADR；
- 公共契约变化同步更新规范、契约测试和版本；
- 规范与代码冲突时，不默认代码正确，应按 `AGENTS.md` 的优先级处理；
- 文档链接、示例和命令必须随实现保持可用。

## 当前架构入口

- `docs/architecture/system-overview.md`：系统和运行时职责；
- `docs/architecture/domain-map.md`：领域上下文、事实所有权和协作关系；
- `docs/architecture/data-and-truth-model.md`：存储拓扑、真源、版本、图谱和派生索引；
- `docs/architecture/narrative-design-and-memory.md`：格式中立叙事、正典范围、角色认知、剧情契约、本地记忆与妆造边界；
- `docs/architecture/narrative-ontology-and-contracts.md`：首期实体、关系、时态事实、认知、戏剧义务和剧情契约；
- `docs/architecture/continuous-dialogue-and-performance.md`：剧本内连续对白、打断/重叠/继续、表演节拍以及到声音/口型/时间线的确定性编译；
- `docs/architecture/creative-classification-system.md`：交付、故事和视觉的多维版本化分类、词汇与影响规则；
- `docs/architecture/modular-content-production-system.md`：端到端生产模块、不可变 Release、状态和影响分析；
- `docs/architecture/generative-iteration-and-review.md`：分层 Prompt、反复生成、候选树、评审和局部采用；
- `docs/architecture/media-production-and-delivery.md`：视觉、分镜、素材、配音、剪辑、质检、归档和交付；
- `docs/architecture/directing-knowledge-and-learning.md`：电影术语、导演规则、场面调度、预演、评估实验室和受治理经验学习；
- `docs/architecture/storyboard-shot-continuity-and-workflows.md`：分镜工作台、镜头生产合同、连续性账本、多工作流编排和 NLE 交接；
- `docs/architecture/process-model.md`：启动、请求、Agent、文件、任务和故障流程；
- `docs/architecture/dependency-rules.md`：模块/包依赖、导入和提取门槛；
- `docs/adr/0001-pnpm-modular-monorepo.md`：Monorepo 决策；
- `docs/adr/0002-electron-forge-vite-and-utility-kernel.md`：构建与进程模型；
- `docs/adr/0003-versioned-runtime-validated-ipc.md`：跨进程契约；
- `docs/adr/0004-kernel-modular-monolith-and-bounded-contexts.md`：模块化单体和领域边界；
- `docs/adr/0005-local-storage-topology-and-artifact-store.md`：本地数据库和 Artifact Store；
- `docs/adr/0006-temporal-narrative-graph-and-versioned-ontology.md`：时态知识图谱和本体；
- `docs/adr/0007-database-prompt-library-and-context-compiler.md`：Prompt Library 和 Context Compiler；
- `docs/adr/0008-isolated-agent-host-pi-agent-core-and-tool-gateway.md`：隔离 Agent Host、Pi Agent Core Adapter 和 Kernel Tool Gateway；
- `docs/adr/0009-durable-operations-and-external-execution.md`：耐久任务与外部执行；
- `docs/adr/0010-format-neutral-narrative-core.md`：格式中立叙事核心、来源/目标正典和实现层；
- `docs/adr/0011-epistemic-memory-and-local-hybrid-retrieval.md`：角色认知记忆和本地混合检索；
- `docs/adr/0012-modular-production-pipeline-and-immutable-releases.md`：模块化生产管线和不可变阶段 Release；
- `docs/adr/0013-versioned-generative-iteration-and-explicit-adoption.md`：版本化生成迭代、候选与显式采用；
- `docs/adr/0014-multidimensional-versioned-creative-classification.md`：已被 ADR-0015 替代的兼容期多维分类决策。
- `docs/adr/0015-delivery-classification-as-project-source-of-truth.md`：正式 Delivery Classification 唯一真源与研究阶段破坏性收口。
- `docs/adr/0016-versioned-directing-knowledge-and-governed-learning.md`：版本化导演知识、分级规则、评估实验室和禁止在线自修改的学习治理。
- `docs/adr/0017-domain-shot-contracts-continuity-and-capability-routed-workflows.md`：领域镜头合同、连续性账本、能力驱动工作流路由与安全导入。
- `docs/adr/0018-script-owned-continuous-dialogue-and-derived-performance-plans.md`：剧本拥有连续对白语义，Production 编译精确表演执行计划，Execution 不重新设计剧情。
- `docs/adr/0019-kernel-owned-guided-story-development-workflow.md`：Kernel 持有八阶段故事开发工作流、门禁、新鲜度与专用阶段 Agent。
- `docs/adr/0020-durable-evidence-backed-creative-research.md`：作品设定候选后的耐久自动调研、固定 Provider、证据档案、创作决策与版本历史。
- `docs/adr/0021-plot-owned-scene-treatment-and-script-handoff.md`：PlotPlan 拥有场景化剧情稿，StructuredScript 继续唯一拥有正式对白。
- `docs/adr/0022-plot-owned-episodes-and-durable-screenplay-batches.md`：PlotPlan 拥有分集结构，每集独立剧本版本线，耐久批次逐集生成待确认候选。
- `docs/adr/0023-dsh-model-provider-control-plane.md`：DSH 作为默认 Agent 执行面，Workspace 统一管理多 Provider、模型目录和写入式凭据。

## 当前实现模块

- `docs/modules/workspace-project.md`：默认 Workspace、项目创建/打开、`.nosproj` 与恢复边界。
- `docs/modules/artifact-platform.md`：FileGrant、内容寻址 Artifact 接纳、技术元数据、回收与恢复边界。
- `docs/modules/narrative-foundation.md`：格式中立 Narrative、Source/Target Canon、Story Baseline、项目锁定 Ontology Release 与不可变来源/实现版本。
- `docs/modules/creative-classification-foundation.md`：内置词汇、正式 Delivery Version、Source/Target Narrative 分类版本与影响追踪。
- `docs/modules/production-visual-development.md`：Visual Classification 六维词汇、正式版本、Release 依赖、影响追踪与视觉开发工作台。
- `docs/modules/directing-knowledge.md`：电影术语 Vocabulary、受限 Rule DSL、RulePack Release、项目 Binding、显式回滚与确定性规则预览。
- `docs/modules/production-directing-plans.md`：DirectingProfile、逐场戏剧分析、Staging、Coverage、锚点门禁、版本历史与新鲜度投影。
- `docs/modules/production-shot-contracts.md`：Shot/ShotPlan、ShotSequence/occurrence、整数帧合同、覆盖门禁、拆分/合并 lineage 与镜头工作台。
- `docs/modules/production-storyboard-panels.md`：可恢复 Draft/Checkpoint、稳定 Panel/不可变 Version、occurrence Timing、规划 Artifact 绑定与显式提交工作台。
- `docs/modules/production-storyboard-release.md`：预生成连续性 State/Edge/Obligation/Report、IntentionalDeviation、整数帧 Animatic 转场/Clip/Cue、StoryboardRelease 与发布工作台。
- `docs/modules/execution-workflow-catalog.md`：Workflow Import Candidate、Capability、依赖审批、Runtime 验证、Profile 发布/撤销与可解释硬匹配。
