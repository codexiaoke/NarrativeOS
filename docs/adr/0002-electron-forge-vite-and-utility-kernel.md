# ADR-0002 使用 Electron Forge、Vite 与独立 Utility Kernel

- 状态：Accepted
- 日期：2026-08-23
- 决策者：NarrativeOS 项目组
- 关联任务：TASK-0001
- 替代：None
- 被替代：None

## Context

桌面应用需要现代 React 开发体验、可重复打包和明确的故障隔离。RPD 要求 UI 可以人工操作，生产逻辑不依赖 DSH，并为未来本地优先的数据和长任务保留稳定边界。

## Decision drivers

- 正确性：生产逻辑不能被 Renderer 生命周期或 UI 状态控制；
- 安全与隐私：Renderer 必须是低权限环境；
- 可靠性与恢复：Kernel 崩溃不应直接破坏桌面壳；
- 开发与维护成本：前端需要快速 HMR 和主流生态；
- 性能与资源：避免一开始引入网络服务和端口管理；
- 兼容性与演进：打包方式应支持未来原生依赖和多平台产物。

## Options considered

### Option A：Electron Forge + Vite + Electron Utility Process

Forge 负责生命周期和打包，Vite 分别构建 Main、Preload、Kernel 和 Renderer，Main 使用 `utilityProcess` 管理 Kernel。开发体验快、进程边界清晰；Forge Vite 插件仍标记为实验性，小版本可能包含破坏性变更。

### Option B：Electron Forge + Webpack + Electron Utility Process

Forge 集成更成熟，原生模块资料更完整，但配置更重、冷启动和 HMR 通常更慢。

### Option C：单 Electron Main 承载生产逻辑

最少进程，但桌面职责和生产内核耦合，后续长任务、恢复和独立测试成本高。

## Decision

采用 Electron Forge + Vite + React + TypeScript。Main 使用 Electron `utilityProcess.fork` 启动独立 Kernel，Kernel 通过结构化消息通信且不监听网络端口。锁定 Forge/Vite 精确版本，并将各构建目标配置隔离。

## Consequences

### Positive

- Renderer 获得快速开发反馈；
- Kernel 可独立测试并与 UI 故障隔离；
- 不引入本地 HTTP 服务、端口和额外认证面；
- Forge 统一开发、打包和安全 fuse。

### Negative

- 进程生命周期和消息关联需要额外代码；
- Vite 插件升级必须谨慎；
- Kernel 目前跟随桌面应用启动，不支持独立部署。

### Risks and mitigations

- Forge Vite 小版本破坏性变化 → 精确锁版、提交 lockfile、升级时执行 package 与 smoke；
- Kernel 无响应或退出 → 请求超时、拒绝所有挂起请求、记录结构化状态；
- 开发与打包路径不同 → 两种模式都纳入自动化验证。

## Implementation constraints

- Renderer 必须启用 `contextIsolation` 和 `sandbox`，禁用 `nodeIntegration`；
- Kernel 不得依赖 Electron API；只有应用入口可读取父进程消息端口；
- Main 不承载领域规则，只编排生命周期和能力；
- Electron fuse 在打包时禁用 RunAsNode、Node options 和 CLI inspect，并启用 ASAR 完整性限制。

## Validation

验证开发构建、生产打包和无窗口冒烟流程均可完成 Main → Kernel health 往返；模拟超时和非法响应。

## Revisit conditions

当 Forge Vite 插件长期不稳定、原生模块无法可靠打包，或 Kernel 需要跨设备/独立部署时重新评估构建器和传输方式。
