# 开发任务规范

任务文件是一次 AI 实现的执行契约，不替代产品文档、ADR 或长期模块设计。

建议状态目录：

```text
tasks/
  backlog/
  active/
  completed/
```

任务命名：

```text
TASK-0001-desktop-foundation.md
```

规则：

- 一个 Task 只对应一个可独立验收和提交的目标；
- 开始实现前状态改为 `In Progress`；
- 完成后填写验证证据和 Commit ID，再移动到 completed；
- 被替代或取消的任务保留原因，不删除历史；
- 任务使用 `docs/ai/templates/task-spec.md`。
