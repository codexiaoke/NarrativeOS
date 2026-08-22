# Architecture Decision Records

ADR 记录重要、跨模块、长期或难以逆转的技术决策。

## 何时需要 ADR

- 进程模型、模块边界或依赖方向变化；
- 数据库、项目格式或持久化策略变化；
- 新增核心生产依赖、框架或运行时；
- 安全、权限、插件或密钥边界变化；
- 公开契约出现破坏性变化；
- 存在多个合理方案且取舍会长期影响项目。

局部实现细节、可轻易回退的小重构不需要 ADR。

## 状态

```text
Draft → Accepted → Superseded
              ↘ Deprecated
              ↘ Rejected
```

只有 `Accepted` ADR 构成强制架构约束。替代旧决策时，新 ADR 必须链接旧 ADR，旧 ADR 标记为 `Superseded`，不得删除历史。

## 编号和文件名

```text
0001-short-decision-name.md
```

编号严格递增，不复用已删除或拒绝的编号。内容使用 `docs/ai/templates/adr.md`。
