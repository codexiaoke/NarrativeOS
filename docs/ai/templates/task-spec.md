# TASK-NNNN Task title

状态：Draft | Ready | In Progress | Blocked | Done | Cancelled

## 1. Goal

用可验证的一句话描述完成后的结果。

## 2. Source requirements

- RPD 章节或需求 ID：
- Accepted ADR：
- 模块文档：
- 关联 Issue/Task：

## 3. Context

说明当前行为、问题背景和必要事实，不粘贴与任务无关的大段资料。

### 3.1 上游设计就绪检查

涉及新核心概念、Schema 或公共 Contract 时逐项填写；不适用必须说明原因。

- [ ] 用户概念已拆成正交维度，不是混合枚举；
- [ ] Bounded Context、事实所有者和唯一写入路径明确；
- [ ] 稳定身份、不可变版本和 Vocabulary/Schema Release 明确；
- [ ] `source / target / current` 或原作/改编/实现是否隔离已确定；
- [ ] 迁移、旧值映射、向后兼容和回退策略明确；
- [ ] 对 Prompt、AI、记忆/检索、媒体生产和下游资产的影响已评估；
- [ ] 已确认适用 ADR，或先完成必要 Task Spec / ADR。

上述未决项若会改变事实所有权、身份、版本或兼容语义，本任务不得直接落数据库 Schema、公共 Contract 或跨模块写入。

## 4. In scope

- `<included outcome>`

## 5. Out of scope

- `<excluded outcome>`

## 6. Architecture constraints

- `<applicable constraint>`

## 7. Acceptance criteria

- [ ] Given/When/Then 或其他可验证结果；
- [ ] 失败、取消或恢复行为；
- [ ] 安全、权限或兼容性要求。

## 8. Allowed changes

- 允许修改的目录、包或契约：
- 允许新增的文件类型：

## 9. Forbidden changes

- 不允许修改的区域：
- 不允许引入的依赖或行为：

## 10. Validation

- 单元测试：
- 契约/集成测试：
- 类型与静态检查：
- 构建或冒烟测试：
- 人工验收：

## 11. Data, security and migration

- 数据变更：None | 说明迁移和备份；
- 权限/隐私影响：None | 说明；
- 回退方案：

## 12. Open questions

只列出会实质影响实现的问题。没有则写 None。

## 13. Completion evidence

- 修改摘要：
- 验收映射：
- 执行的验证及结果：
- 未执行验证和原因：
- 已知限制：
- Commit：
