# TASK-0063 Converged Storyboard Migration Restart

状态：In Progress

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

- [ ] 原始 `0020` lineage 首次升级到当前 Schema 后可以再次启动；
- [ ] 合法收口只接受精确 `0023` migration checksum 与预期 transition 表；
- [ ] 未知 `0020` 或错误 `0023` checksum 仍安全失败；
- [ ] 不改写历史 migration 记录，不删除、重建或覆盖用户项目；
- [ ] 两个现有项目应用 `0024/0025` 后 `integrity_check` 为 `ok`、`foreign_key_check` 为空；
- [ ] Electron 中两个项目的故事和剧本查询不再返回 `INTERNAL_ERROR`；
- [ ] tracked Prettier、lint、typecheck、全量测试、desktop package 与 packaged smoke 通过。

## 5. Allowed changes

- Workspace/Project migration lineage 校验、相关真实 SQLite 测试、模块文档和本 Task Spec。

## 6. Forbidden changes

- 不修改任何已提交 migration SQL、ID 或用户数据库中的历史 checksum；
- 不放宽为“表存在即可”或跳过全局 checksum 校验；
- 不提交用户数据库、备份、`.codegraph/` 或 `NarrativeOS_功能需求明细.md`。

## 7. Completion evidence

- 修改摘要：待完成；
- 验证结果：待完成；
- Commit：待完成。
