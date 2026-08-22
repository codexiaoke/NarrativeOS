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
| Production Kernel | `domain-design.md`、`ipc-contracts.md`、`testing.md` |
| SQLite 或数据迁移 | `database.md`、`testing.md` |
| 跨进程契约 | `ipc-contracts.md`、`errors-and-observability.md` |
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
- `docs/architecture/process-model.md`：启动、请求和故障流程；
- `docs/architecture/dependency-rules.md`：包依赖、导入和新建包门槛；
- `docs/adr/0001-pnpm-modular-monorepo.md`：Monorepo 决策；
- `docs/adr/0002-electron-forge-vite-and-utility-kernel.md`：构建与进程模型；
- `docs/adr/0003-versioned-runtime-validated-ipc.md`：跨进程契约。
