# TASK-0016 固化 NarrativeOS 目标架构

状态：Done

## 1. Goal

将已确认的本地优先模块化单体方案固化为可执行的系统架构、领域边界和 Accepted ADR，作为后续纵向切片的强制设计基线。

## 2. Source requirements

- RPD 章节或需求 ID：`NarrativeOS_完整RPD.md` 全局架构约束，以及功能明细中的 PJ、DOC、ST、PM、MD、WF、RJ、AI、PL、SY、BK；
- Accepted ADR：ADR-0001、ADR-0002、ADR-0003；
- 模块文档：`docs/architecture/`、`docs/standards/domain-design.md`、`docs/standards/database.md`；
- 关联 Issue/Task：TASK-0001。

## 3. Context

桌面壳、Utility Kernel 和版本化 IPC 已完成基础验证，但完整产品范围包含知识图谱、本体、海量提示词、Agent、耐久生成任务、素材血缘和可移动项目。若不先明确领域所有权、真源、存储、进程与可替换边界，后续业务切片会在数据库、目录和运行时之间反复迁移。

用户已确认采用“本地优先的模块化单体 + 独立生产内核 + 可替换 AI 控制面 + 数据库驱动的知识、素材和提示词系统”的总体方向。

## 4. In scope

- 定义 8 个业务上下文及平台能力边界；
- 定义 Renderer、Main、Kernel、Agent Host、Sidecar 的职责和信任边界；
- 定义 Workspace/Project 数据库、受控文件系统和 Artifact Store 拓扑；
- 定义知识图谱与本体、Prompt Library 与编译快照、Agent/LangGraph 工具边界；
- 定义统一耐久任务、外部执行、恢复与对账语义；
- 更新架构入口、依赖规则和相关数据/领域规范。

## 5. Out of scope

- 编写业务代码、Schema Migration 或运行时实现；
- 安装 SQLite、LangGraph、AI SDK、向量索引或媒体处理依赖；
- 选择最终编辑器、画布、时间线和向量索引实现；
- 实现 ComfyUI、Provider、插件、同步或云服务；
- 修改或纳入未跟踪的功能需求明细原文。

## 6. Architecture constraints

- 保留 ADR-0001 至 ADR-0003；
- Kernel 是业务事实和项目数据库的唯一写入者；
- Agent、Renderer、插件和外部执行器不得直接访问项目数据库；
- 跨域只能使用公开 Query/Application API、显式强事务或 Outbox/Saga；
- 可替换第三方框架不得泄漏其会话、状态和数据模型到领域契约；
- 不把 38 个产品功能章节直接映射为 38 个包、数据库或进程。

## 7. Acceptance criteria

- [x] 系统总览能够说明所有运行时职责、信任边界和主要数据流；
- [x] 领域地图为每个主要业务对象指定唯一事实所有者；
- [x] Accepted ADR 覆盖模块边界、存储、图谱/本体、Prompt、Agent 和耐久任务；
- [x] 数据与文件设计明确真源、派生索引、原子写入、备份和跨库恢复；
- [x] Agent 设计明确 LangGraph、DSH、模型适配、Tool Gateway 与 Kernel 的边界；
- [x] 后续首批纵向切片具有明确顺序且不要求预建全部模块；
- [x] 目标文档链接和格式通过，仓库 Lint、类型检查与测试通过。

## 8. Allowed changes

- 允许修改的目录、包或契约：`docs/architecture/`、`docs/adr/`、`docs/standards/`、`docs/INDEX.md`、本 Task；
- 允许新增的文件类型：Markdown。

## 9. Forbidden changes

- 不允许修改的区域：`apps/`、`packages/`、根构建配置、产品需求原文；
- 不允许引入的依赖或行为：任何运行时依赖、数据库文件、生成资产或代码实现。

## 10. Validation

- 单元测试：None；
- 契约/集成测试：None；
- 类型与静态检查：`pnpm format:check`、`pnpm check`；
- 构建或冒烟测试：文档变更不要求打包；
- 人工验收：检查 ADR 状态、交叉链接、领域所有权、数据真源和首批切片映射。

## 11. Data, security and migration

- 数据变更：None；仅定义后续迁移约束；
- 权限/隐私影响：定义 Agent、文件系统、Keychain、插件和 Provider 的信任边界；
- 回退方案：按单一目的文档 Commit 回退对应决策；已执行实现后不得无迁移直接回退 Accepted ADR。

## 12. Open questions

- 首发操作系统优先级、向量索引实现、编辑器/画布/时间线库继续保持未决，直到对应纵向切片前通过 Spike 或 ADR 决定。

## 13. Completion evidence

- 修改摘要：新增 ADR-0004 至 ADR-0009，确定八个领域上下文、双层 SQLite/Artifact Store、时态 Story Graph 与本体、数据库 Prompt Library/Context Compiler、隔离 Agent Host/LangGraph/Tool Gateway，以及统一 Durable Operation；同步更新系统总览、领域地图、数据真源、流程、依赖和工程规范；
- 验收映射：`system-overview.md` 定义运行时和真源，`domain-map.md` 固定 Scene、Artifact/Asset/Candidate、Prompt、Execution/Library 和 Operation 所有权，`data-and-truth-model.md` 定义存储/版本/图谱/派生索引，`process-model.md` 定义文件、Agent、任务、凭据和故障流程，ADR-0004 至 ADR-0009 固化难逆转技术决策；
- 执行的验证及结果：目标 docs Prettier 检查通过；`pnpm lint` 通过；`pnpm typecheck` 通过；`pnpm test` 通过（4 个测试文件、14 个测试）；17 份目标文档本地引用校验通过；Terra 两轮只读架构复核后，Scene、Artifact/Asset/Candidate、DurableOperation Scope/Owner、Staging 路径和 Workspace 幂等键问题均已关闭；
- 未通过验证和原因：完整 `pnpm check` 在 `prettier --check .` 阶段因用户未跟踪的 `NarrativeOS_功能需求明细.md` 未格式化而退出；该原文明确不在本任务授权范围，未修改。其余等价门禁已分别通过；
- 未执行验证和原因：未运行 `pnpm package` 或桌面冒烟测试，本任务只修改 Markdown，不改变运行时代码、依赖和打包输入；
- 已知限制：向量索引、编辑器/画布/时间线实现和首发 OS 尚未选择；具体 Schema、Tool 契约和进程协议需在相应纵向切片 Task/ADR 中细化；
- Commit：`c57f040`、`8d6e7e3`、`0b1ede2`、`0b0845a`、`c85455f`、`2b1494a`、`b8efefc`、`2a8732d`、`b730568`、`b8d1636`、`46351bf`、`ddbbe21`、`e1e681d`。
