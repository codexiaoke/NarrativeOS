# TASK-0063 Converged Storyboard Migration Restart

状态：Completed

## 1. Goal

修复原始 `0020_project_storyboard_continuity_release` 历史 lineage 已成功收口到 `0023` 后，第二次及后续启动被错误判定为 migration checksum 不匹配的问题，使现有项目能够继续应用 `0024/0025` 并恢复 Narrative 查询。

## 2. Root cause

- TASK-0057 允许原始 `0020` 精确 checksum 的前提是 occurrence transition 表尚不存在；
- 首次合法升级会由 `0023_project_storyboard_animatic_occurrence_transitions` 创建该表并记录严格 checksum；
- 后续启动重新校验 `0020` 时看到该表已存在，旧条件拒绝已由自身完成的合法收口状态，因此项目准备停止在 `0023`；
- Narrative Repository 随后在旧 Schema 上查询，Renderer 显示“读取失败”。

## 3. Scope

- 保留原始 `0020` 与 `0023` migration SQL、ID 和数据库历史记录不变；
- 仅当原始 `0020` checksum、transition 表存在以及已记录 `0023` checksum 与当前不可变 SQL 精确匹配时，接受已收口状态；
- 未收口的原始 lineage 和已知误扩展 lineage 继续按 TASK-0057 规则处理；未知 checksum、缺表、伪造或错误 `0023` checksum 继续拒绝；
- 增加首次升级后再次重启以及错误 successor checksum 的真实 SQLite 回归测试；
- 更新 Workspace/Project 模块兼容说明，并验证两个现有项目无损迁移到 `0025`、完整性与 Narrative 查询。

## 4. Acceptance criteria

- [x] 原始 `0020` lineage 首次升级到当前 Schema 后可以再次启动；
- [x] 合法收口只接受精确 `0023` migration checksum 与预期 transition 表；
- [x] 未知 `0020` 或错误 `0023` checksum 仍安全失败；
- [x] 不改写历史 migration 记录，不删除、重建或覆盖用户项目；
- [x] 两个现有项目应用 `0024/0025` 后 `integrity_check` 为 `ok`、`foreign_key_check` 为空；
- [x] Electron 中两个项目的故事和剧本查询不再返回 `INTERNAL_ERROR`；
- [x] tracked Prettier、lint、typecheck、全量测试、desktop package 与 packaged smoke 通过。

## 5. Allowed changes

- Workspace/Project migration lineage 校验、相关真实 SQLite 测试、模块文档和本 Task Spec。

## 6. Forbidden changes

- 不修改任何已提交 migration SQL、ID 或用户数据库中的历史 checksum；
- 不放宽为“表存在即可”或跳过全局 checksum 校验；
- 不提交用户数据库、备份、`.codegraph/` 或 `NarrativeOS_功能需求明细.md`。

## 7. Completion evidence

- 修改摘要：将 storyboard 历史 migration 兼容判断改为严格的 lineage 对校验：原始 `0020` 只在未收口状态，或 transition 表存在且数据库记录的 `0023` checksum 与仓库内不可变 SQL 精确匹配时被接受；已知扩展 lineage 同样要求表与 successor 记录一致。没有修改 migration SQL、ID 或既有数据库 checksum；
- 回归覆盖：原始和已知扩展 `0020` lineage 均执行首次迁移及第二次重启；伪造 `0020`、伪造 `0023`、有记录无表等不一致状态继续安全失败；
- 真实数据验证：两个现有项目均无损应用 `0024/0025`，migration 记录保留；两库 `PRAGMA integrity_check` 均为 `ok`、`PRAGMA foreign_key_check` 均为空；应用再次重启后 Kernel 正常 ready；
- UI 验证：在 Electron 中分别打开两个项目的故事和剧本路由，真实内容或空状态均正常呈现，未再出现 `narrative.getOverview INTERNAL_ERROR`；
- 验证结果：目标 Workspace/Project 集成测试通过（20 tests）；tracked Prettier 通过；`pnpm lint`、`pnpm typecheck`、`pnpm test`（71 files / 281 tests）、`pnpm package` 与 `pnpm smoke` 全部通过；packaged smoke 覆盖 Protocol v21、Kernel 两次重启和完整业务链路；
- 验证说明：首次 packaged smoke 的 Electron 下载遇到 TLS 等待，随后使用本机已校验 SHA-256 的 Electron 缓存经临时 localhost mirror 完成验证；临时 mirror 与诊断数据库副本已删除，未触碰用户原始项目或备份；
- Commit：`6810271 fix(kernel): accept converged storyboard migration lineage`；文档完成提交见本任务历史。
