# TASK-0016 固化 NarrativeOS 目标架构

状态：In Progress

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

- [ ] 系统总览能够说明所有运行时职责、信任边界和主要数据流；
- [ ] 领域地图为每个主要业务对象指定唯一事实所有者；
- [ ] Accepted ADR 覆盖模块边界、存储、图谱/本体、Prompt、Agent 和耐久任务；
- [ ] 数据与文件设计明确真源、派生索引、原子写入、备份和跨库恢复；
- [ ] Agent 设计明确 LangGraph、DSH、模型适配、Tool Gateway 与 Kernel 的边界；
- [ ] 后续首批纵向切片具有明确顺序且不要求预建全部模块；
- [ ] 文档链接、格式检查和仓库质量门禁通过。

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

- 修改摘要：待完成；
- 验收映射：待完成；
- 执行的验证及结果：待完成；
- 未执行验证和原因：待完成；
- 已知限制：待完成；
- Commit：待完成。
