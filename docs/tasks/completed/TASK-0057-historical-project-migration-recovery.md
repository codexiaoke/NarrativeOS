# TASK-0057 历史项目迁移恢复

状态：Done

## 1. Goal

修复已执行 `0020_project_storyboard_continuity_release` 的历史项目因迁移 SQL 被后续改写而无法准备的问题，使现有项目在保留数据和项目外备份的前提下继续执行递增迁移并恢复剧本工作台查询。

## 2. Source requirements

- 用户反馈：现有项目进入剧本工作台时返回 `DEPENDENCY_ERROR`，要求立即修复；
- Accepted ADR：ADR-0004、ADR-0005；
- 规范：`database.md`、`testing.md`、`definition-of-done.md`；
- 关联任务：TASK-0042、TASK-0047、TASK-0051、TASK-0056。

## 3. Context

两个现有项目在 Kernel 启动时记录 `workspace-project.prepare-failed`。对项目副本执行真实 `FilesystemProjectPackageStore.preparePackage` 后确认：数据库已执行的是提交前格式化产生的 `0020_project_storyboard_continuity_release` 精确 lineage；提交后又曾把 Animatic occurrence transition 表直接追加进同一迁移，形成第二条已知 lineage。当前迁移内容与两者均不匹配，Kernel 按数据保护规则拒绝继续执行 `0021`、`0022`，Narrative Repository 因缺少 `0021` 返回依赖错误。

### 3.1 上游设计就绪检查

- [x] 本任务不引入新的用户概念或混合枚举；
- [x] Workspace & Project 仍拥有项目准备、迁移与备份，Narrative/Production 的事实所有权不变；
- [x] 现有 migration ID 和已执行校验和必须稳定，新结构使用递增 migration ID；
- [x] 不涉及 source / target / current 语义调整；
- [x] 兼容策略为恢复 `0020` 原始 SQL，并把后来追加的表移入新迁移；不修改用户数据库中的 migration 记录；
- [x] Prompt、AI、记忆和媒体事实不变；影响仅限项目启动和 Production 表可用性；
- [x] ADR 与 Task Spec 已就绪，无需新增 ADR。

## 4. In scope

- 恢复 `0020_project_storyboard_continuity_release` 的已发布原始 SQL；
- 新增递增 Project migration，创建 Animatic occurrence transition 表；
- 更新迁移前项目外备份选择链和测试用旧 Schema 清理工具；
- 增加历史 `0020` 校验和项目可无损升级至当前版本的迁移回归测试；
- 在现有项目副本和实际开发态应用中验证项目准备、剧本 Query 与 SQLite 完整性。

## 5. Out of scope

- 重建、删除或覆盖现有项目；
- 修改用户数据库中的历史 migration ID/checksum；
- 修改 StructuredScript、StoryboardRelease 或其他正式业务历史；
- 前端布局、AI Agent 或外部 Provider 对接。

## 6. Architecture constraints

- 已提交并已执行的迁移内容和校验和必须保持不变；
- Schema 增量只能使用新的、严格递增 Project migration；
- 迁移前继续使用项目外一致性备份，失败不得留下半完成 Schema；
- 修复不得绕过校验和检查或把依赖错误降级为静默成功；
- 测试只使用临时、脱敏项目数据，不提交用户项目副本。

## 7. Acceptance criteria

- [x] 带原始 `0020` 校验和、尚未执行 `0021+` 的项目能够启动并迁移到当前 Schema；
- [x] Animatic occurrence transition 表由新的递增迁移创建，新项目仍一次性获得完整 Schema；
- [x] 历史 migration 记录不被改写，迁移前备份仍可校验；
- [x] 迁移后 `foreign_key_check`、`integrity_check` 通过，原有项目事实和 Artifact 保留；
- [x] 现有项目不再记录 `workspace-project.prepare-failed`，剧本 Query 不再返回 `DEPENDENCY_ERROR`；
- [x] 定向迁移/Kernel 测试、类型检查、lint 和受影响构建通过。

## 8. Allowed changes

- `apps/kernel/src/modules/workspace-project/infrastructure/`；
- `apps/kernel/src/test-support/` 与相关迁移/集成测试；
- `docs/modules/workspace-project.md` 与本 Task Spec。

## 9. Forbidden changes

- 不允许删除或重建用户项目；
- 不允许关闭 migration checksum、外键、路径或备份校验；
- 不允许修改用户数据库中的既有 `schema_migrations` 记录；
- 不允许提交 `.codegraph/`、`NarrativeOS_功能需求明细.md`、用户数据库或备份。

## 10. Validation

- Migration：历史 `0020` 项目升级、全新项目建库、备份 manifest 和新迁移存在；
- 数据：`PRAGMA integrity_check`、`PRAGMA foreign_key_check`、关键事实/Artifact 计数保持；
- Kernel：真实项目副本项目准备和 `narrative.getStructuredScript`；
- 静态：Prettier、lint、全工作区 typecheck；
- 构建/冒烟：Kernel/desktop 受影响构建与开发态 Electron 项目打开。

## 11. Data, security and migration

- 数据变更：新增 Project migration，仅创建 occurrence transition 表；
- 权限/隐私影响：None；诊断与测试不记录项目正文、绝对路径或用户数据库；
- 回退方案：代码回退不安全，因为新 migration 可能已执行；需要从对应项目外 migration backup 恢复副本，或保留新版本代码继续只读/升级。

## 12. Open questions

None。

## 13. Completion evidence

- 修改摘要：恢复 `0020` 的已提交原始 SQL；新增 `0023_project_storyboard_animatic_occurrence_transitions`；仅对两个精确 checksum 与各自预期表结构同时匹配的研究期 lineage 放行，数据库历史 checksum 不改写；更新项目外备份选择链和旧 Schema 测试工具；
- 回归覆盖：历史无 transition 的 `0020` 可执行 `0021–0023`，误扩展且已有 transition 的 `0020` 可幂等登记 `0023`，未知 checksum/结构仍走原拒绝路径；
- 自动验证：Workspace/Project、Structured Script、Workflow Catalog、Storyboard、Kernel 5 files / 36 tests 通过；`pnpm lint`、全工作区 `pnpm typecheck` 通过；使用本地 Electron 43.4.1 缓存执行 desktop package 通过；`git diff --check` 通过；
- 真实项目验证：两个现有项目保留原 `0020` checksum 并新增 `0021–0023`，`PRAGMA integrity_check` 为 `ok`、`foreign_key_check` 为空；重启日志无 `workspace-project.prepare-failed`；在 Electron 中分别切换两个项目并打开剧本工作台，均返回正常“尚未建立”空状态，不再出现 `DEPENDENCY_ERROR`；
- 运行状态：开发态 `pnpm dev` 保持运行；
- Commit：`c5306e3`、`8f80719`。
