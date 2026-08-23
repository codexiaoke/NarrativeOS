# TASK-0019 实现项目基线创建向导

状态：In Progress

## 1. Goal

将仅输入名称的空白项目创建升级为三步中文向导，持久化可恢复、可版本化的项目基线，并在项目详情中展示真实配置。

## 2. Source requirements

- RPD 章节或需求 ID：PJ-001、PJ-002、PJ-003，以及 `NarrativeOS_功能需求明细.md` 中 PJ-G01、PJ-G02；
- Accepted ADR：ADR-0003、ADR-0004、ADR-0005；
- 模块文档：`docs/modules/workspace-project.md`、`docs/standards/database.md`、`docs/standards/frontend.md`、`docs/standards/ipc-contracts.md`；
- 关联 Issue/Task：TASK-0017、TASK-0018。

## 3. Context

当前 `project.create` 只接收项目名称，这是验证 `.nosproj`、双层 SQLite 和桌面主链路的最小切片。正式项目创建还需要创建来源、内容形态、平台、语言、画幅、时长、IP、质量和隐私基线；这些值必须进入项目事实并参与幂等恢复，而不是只保存在 Renderer 草稿中。

## 4. In scope

- 三步创建向导：创建方式、项目目标、生产基线；
- 当前只执行空白项目创建，小说、剧本、模板、备份和复制入口显示为后续能力；
- 项目基线包含内容形态、主平台、语言、主画幅、作品结构/时长、质量、隐私和权利声明；
- `project.create` 使用完整规范化意图参与幂等比较；
- `ProjectSummary` 保持轻量列表 DTO，新增无路径的 `ProjectDetails` 用于创建和打开结果；
- Project DB 新增不可变设置快照和当前快照指针；Workspace DB 保存创建 Saga 恢复所需的不可变创建意图；
- 旧项目自动获得兼容基线，Project DB 迁移前生成可恢复备份；
- 项目检查器和项目主卡展示真实基线；
- 协议、领域、迁移、Repository、IPC、Preload、Renderer 测试和模块文档同步更新。

## 5. Out of scope

- 实际导入小说、剧本、模板、备份或复制已有项目；
- 创建后编辑设置、影响分析、审批和版本回滚 UI；
- 模型路由、工作流、视觉风格、声音、预算和团队配置；
- 多平台派生版本、国际化框架和项目删除/归档；
- 修改或提交用户未跟踪的功能需求明细原文。

## 6. Architecture constraints

- Renderer 不接收路径、数据库对象或内部迁移状态；
- Workspace Registry 只保存列表投影、生命周期和创建恢复意图，当前项目设置事实位于 `project.sqlite`；
- 已应用的 `0001` 迁移不可修改，Schema 变化使用新迁移和校验和；
- 创建恢复必须使用完整规范化意图，同键不同基线返回 `CONFLICT`；
- Project DB 迁移前建立可恢复备份，失败不得破坏原数据库；
- `project.create` 的破坏性契约变化同步提升协议版本；
- UI 与 Kernel 继续调用同一类型化 Command，不建立本地替代业务逻辑。

## 7. Acceptance criteria

- [ ] 用户可以依次完成创建方式、项目目标和生产基线三步，并可返回修改；
- [ ] 向导收集名称、内容形态、主平台、语言、画幅、结构/时长、质量、隐私和权利声明；
- [ ] 创建、打开和重启后返回相同 `ProjectDetails`，项目列表仍只返回轻量摘要；
- [ ] 项目检查器显示实际内容类型、画幅、平台、语言、质量和隐私，不再显示静态占位；
- [ ] 同一幂等键和相同完整意图返回同一项目，任一基线字段不同均返回 `CONFLICT`；
- [ ] 新旧 Project DB 均能迁移；旧数据库迁移前产生备份且旧项目获得明确兼容基线；
- [ ] 未知字段、非法枚举、非法时长和伪造路径在可信边界被拒绝；
- [ ] 自动测试、类型检查、静态检查、打包 smoke 和真实 Electron 创建/重启流程通过。

## 8. Allowed changes

- 允许修改的目录、包或契约：`packages/contracts/`、`apps/kernel/`、`apps/desktop/`、`docs/modules/workspace-project.md`、相关测试和本 Task；
- 允许新增的文件类型：TypeScript、TSX、CSS、Markdown。

## 9. Forbidden changes

- 不允许修改的区域：其他业务上下文、产品需求原文、Agent/Execution/Provider 实现；
- 不允许引入的依赖或行为：通用 IPC、Renderer 文件访问、Schema 自动同步、任意 JSON 设置袋、模型或工作流锁定假实现。

## 10. Validation

- 单元测试：基线规范化、完整意图和非法组合；
- 契约/集成测试：协议 v3、Kernel Command、真实 SQLite 新建/重启/幂等/恢复、v1 → v2 迁移与备份；
- 类型与静态检查：目标文件 Prettier、ESLint、全仓 typecheck；
- 构建或冒烟测试：`pnpm smoke`；
- 人工验收：真实 Electron 完成三步创建，退出重启并核对项目详情。

## 11. Data, security and migration

- 数据变更：Workspace DB 新增 `0002_project_creation_intent`；Project DB 新增 `0002_project_setting_snapshots`；迁移保留 `0001` 不变并对现有项目填充兼容基线；
- 权限/隐私影响：隐私策略是项目事实；当前不触发云上传或外部调用；
- 回退方案：代码 Commit 可回退；已经迁移的数据库由新代码继续读取，旧代码不得写入未知 Schema；迁移备份用于数据恢复而非自动降级。

## 12. Open questions

- None。首版基线采用有限稳定枚举；后续多平台版本和可编辑设置另建 Task。

## 13. Completion evidence

- 修改摘要：待完成；
- 验收映射：待完成；
- 执行的验证及结果：待完成；
- 未执行验证和原因：待完成；
- 已知限制：待完成；
- Commit：待完成。
