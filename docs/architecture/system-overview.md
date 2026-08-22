# 系统架构总览

状态：Accepted

NarrativeOS 采用“安全桌面壳 + 独立生产内核”的模块化单体。首个纵向切片只证明边界可运行，不提前实现业务模块。

```text
React Renderer
      │ window.narrativeOS（命名能力）
      ▼
Electron Preload
      │ ipcRenderer.invoke（白名单通道）
      ▼
Electron Main
      │ KernelClient（版本化消息）
      ▼
Production Kernel Utility Process
      │ QueryBus
      ▼
Application / Domain handlers（后续按真实能力增加）
```

## 运行时职责

| 运行时 | 可以做 | 不可以做 |
|---|---|---|
| Renderer | React 展示、交互状态、调用 Preload 能力 | Node、Electron、文件系统、SQLite、进程管理 |
| Preload | 暴露最小能力、校验 IPC 结果 | 暴露 `ipcRenderer`、通用 channel、领域逻辑 |
| Main | 窗口、安全策略、IPC 编排、Kernel 生命周期 | 持久化和生产领域规则 |
| Kernel | 命令/查询调度、未来的业务编排和持久化入口 | React、DOM、Electron UI API |

## 初始部署单元

- `@narrativeos/desktop`：Electron Main、Preload 和 Renderer；
- `@narrativeos/kernel`：由 Main 启动的 Utility Process 入口；
- `@narrativeos/contracts`：跨进程 schema、类型和协议常量；
- `@narrativeos/kernel-client`：不依赖 Electron 的请求关联和超时客户端；
- `@narrativeos/command-bus`：Kernel 内查询分发；
- `@narrativeos/diagnostics`：安全结构化日志接口；
- `@narrativeos/ui`：无业务含义的可复用 UI 原语。

## 演进原则

1. 从可验收纵向切片长出模块，不建立空的未来目录；
2. 写路径统一经 Kernel command bus，读路径经 query bus；
3. 业务包只依赖 Contracts 和更内层抽象，不反向依赖桌面技术；
4. SQLite、资产仓库和适配器在对应业务切片开始前分别补 ADR/模块规范。
