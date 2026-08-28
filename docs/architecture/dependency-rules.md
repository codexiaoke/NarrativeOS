# 依赖方向、模块结构与代码所有权

状态：Accepted

## 1. 依赖方向

```text
Renderer -> Preload contracts -> Main routing -> Kernel application
Agent Host / DSH / Plugin -> Tool contracts -> Kernel application
Worker / Provider Adapter -> Executor contracts -> Kernel application

Kernel application -> Domain
Infrastructure adapters -> Domain/Application owned ports
Domain -> shared value types only
```

外层可以依赖内层公开契约；内层不能依赖外层框架。领域代码不得依赖 Electron、React、SQLite、Kysely、Pi Agent Core、AI SDK、ComfyUI、DSH、MCP 或具体 Provider。

## 2. 当前包依赖

```text
apps/desktop -> contracts, kernel-client, diagnostics, ui
apps/kernel  -> contracts, command-bus, diagnostics
kernel-client -> contracts
command-bus   -> 无项目内依赖
diagnostics   -> 无项目内依赖
ui            -> React
contracts     -> Zod
```

新增 `apps/agent-host` 后只依赖 Agent/Tool 内部协议、diagnostics 和运行时 Adapter；不得依赖 Kernel 模块内部路径。Worker/Sidecar Adapter 也只依赖自己的执行协议和基础诊断。

## 3. Kernel 默认模块结构

领域上下文先位于 Kernel 内，避免提前拆出大量包：

```text
apps/kernel/src/
├── modules/
│   └── <bounded-context>/
│       ├── domain/          Entity、Value Object、规则、领域事件
│       ├── application/     Command、Query、Handler、DTO、用例
│       ├── ports/           Repository、Clock、外部能力接口
│       ├── infrastructure/  SQLite/Provider 等 Port 实现
│       ├── migrations/      该模块拥有的增量迁移
│       ├── module.ts        注册 Command/Query/Event 能力
│       └── index.ts         模块唯一公开入口
├── platform/                DB、Outbox、Artifact、Auth、Diagnostics 适配
└── bootstrap/               组合根、配置、生命周期
```

实际切片创建时才建立对应目录。`platform/` 不能成为放置业务规则的杂物箱；模块基础设施仍由模块内 Port 驱动。

## 4. 模块与上下文访问

- 每个 Command 只有一个拥有上下文；
- 模块不能导入其他模块的 `domain/`、`infrastructure/`、Repository 或表定义；
- 同步协作只调用对方 `index.ts` 暴露的 Application API；
- 异步协作使用版本化 Event/Outbox，长流程使用 DurableOperation/Saga；
- 跨上下文 DTO 是边界快照，不共享可变 Entity；
- Query Composer 可以组合多个公开 Query 结果，但不能借机执行写入；
- Contracts 包只承载真正跨进程/跨部署边界的协议，不堆放所有内部领域类型。

## 5. 导入规则

- 跨包只从包名公开入口导入，例如 `@narrativeos/contracts`；
- 禁止 `@narrativeos/contracts/src/...` 和跨包相对路径；
- 跨模块只从模块公开入口导入，禁止内部深路径；
- 同一模块内部优先相对导入；
- 类型使用 `import type`；
- 公共入口只导出调用者真实需要的稳定 API；
- 第三方 SDK 类型在 Adapter 边界转换，不能出现在 Domain 或公开 Tool/Command 契约中。

## 6. 新建包或服务门槛

从模块提取包必须同时满足：

1. 有单一、稳定、可命名职责；
2. 至少一个真实调用者，或独立测试/权限边界有明确价值；
3. 能定义不暴露内部持久化的公开入口；
4. 依赖方向不会产生环；
5. 提取收益大于版本、构建和维护成本。

提取独立服务还需要证明独立部署、资源隔离、故障域或多设备协作需求，并新增 ADR。仅因为“以后可能扩展”不能创建包、服务或通用基础层。

## 7. 组合根和依赖注入

- 只有 Kernel bootstrap 组合 Domain/Application 与 Infrastructure Adapter；
- Domain/Application 通过构造参数或显式工厂获得 Port，不使用全局 Service Locator；
- Main 只组合桌面进程与客户端，不实例化领域 Repository；
- 测试可用内存/确定性 Adapter，但不得跳过真实契约和不变量；
- Feature Flag 由 Application 层解释，不能在 Domain 中散布 Provider/UI 判断。

## 8. 自动化约束

随相关切片落地以下检查：

- ESLint/依赖规则禁止 Renderer 导入 Node/Electron 和跨包/跨模块深导入；
- 架构测试扫描 Domain 对框架和 Adapter 的反向依赖；
- 契约测试验证 IPC、Tool、Executor 和 Event 的运行时 Schema；
- Migration 所有权与编号检查阻止跨模块改表和修改历史迁移；
- 循环依赖、未声明包依赖和公共入口泄漏在 CI 中失败；
- 文档与 ADR 链接校验保证实现约束可导航。
