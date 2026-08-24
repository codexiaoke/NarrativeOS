# Electron 安全规范

## 1. 进程信任边界

| 进程/组件 | 信任级别 | 允许职责 |
|---|---|---|
| Renderer | 不可信 | UI、交互、展示和本地草稿 |
| Preload | 受控边界 | 暴露最小白名单 API、校验参数 |
| Electron Main | 可信桌面外壳 | 窗口、系统集成、协议、进程监督 |
| Production Kernel | 可信业务核心 | 领域规则、事务、持久化、任务 |
| Agent Host | 隔离的半可信执行面 | Pi Agent Core/Simple Runtime、模型调用、受控 Tool 请求 |
| Worker/Provider Adapter | 受限执行面 | GPU/CPU 重任务、外部执行、进度和候选输出 |
| DSH | 半可信控制面 | 通过领域工具查询、提案和提交 |
| 插件/ComfyUI 节点 | 默认不可信 | 按声明权限和隔离策略执行 |

## 2. BrowserWindow 基线

- 必须启用上下文隔离。
- 必须禁用 Renderer 的 Node 集成。
- 必须启用沙箱，除非经 ADR 证明某个窗口确实不能启用。
- 禁止使用已废弃远程模块。
- 每类窗口使用最小化的 Preload 能力。
- 导航、新窗口和权限请求默认拒绝，仅允许显式白名单。
- 外部链接经过协议和来源校验后由系统浏览器打开。

## 3. Preload

- 通过受控桥暴露具名方法，如 `project.create()`，不暴露 `ipc.invoke()`。
- 参数和返回值必须使用共享契约运行时校验。
- 不向 Renderer 暴露文件系统路径、Token、原始错误栈或进程对象。
- 订阅 API 必须返回取消订阅函数，避免事件泄漏。
- 不暴露任意命令执行、文件读写或网络代理能力。

## 4. IPC

- 每个请求携带协议版本、请求 ID、调用来源和必要的工作区上下文。
- Main 不信任 Renderer 传入的角色、权限、工作区根路径或所有权信息。
- Main/Kernel 为 Agent、DSH、插件和 Worker 注入短期 Capability；调用方自报作用域不可信。
- 所有文件路径在可信进程中规范化，并验证位于允许根目录。
- 高风险命令在 Kernel 侧再次校验权限和审批状态，不能依赖 UI 禁用按钮。
- IPC 日志只记录结构化摘要，不记录密钥、大段原文或二进制内容。

## 5. 本地协议与资源

- 使用受控自定义协议提供资产预览，不直接开放任意 `file://`。
- 防止目录穿越、符号链接逃逸和不受控 MIME 嗅探。
- HTML、SVG、字幕和外部富文本视为不可信内容，展示前进行隔离或净化。
- CSP 默认拒绝内联脚本、动态代码和未知网络来源。
- 本地富文本、模型输出和插件 UI 也按外部不可信内容处理，不能因“本机文件”降低策略。

## 6. Sidecar

- Kernel、Agent Host、Worker、DSH、ComfyUI 等 Sidecar 由 Main 监督生命周期。
- 优先使用 stdio、进程 IPC 或带鉴权的环回地址。
- 禁止默认监听 `0.0.0.0`。
- 启动参数不得包含明文密钥；敏感信息通过受控 Secret Provider 使用。
- 应用退出、更新和异常恢复必须清理子进程并防止孤儿进程。
- Main 只监督和受控路由，不在 Sidecar 回调中实现领域状态机。
- 进程重启必须有次数、退避和熔断上限；连续崩溃进入降级/恢复状态。

## 7. Agent、Tool 与凭据

- Agent Host 不得直接打开项目 SQLite、Artifact Store、任意路径或 Keychain。
- Agent Host 不得注册任何 Pi 包或宿主提供的 read/write/edit/bash 或其他通用文件、Shell、网络代理工具；运行时工具默认为空，只能由 Kernel Workflow 节点和短期 Capability 显式授予。
- 所有业务 Tool 进入 Kernel Tool Gateway，并按 Query、Proposal、Command、Job 分类。
- Tool 契约声明 Schema、版本、权限、数据分类、风险、幂等、审批、超时和大小限制。
- Capability 至少约束用户、Workspace、Project、Run、Tool、对象范围、到期时间和审批。
- 高风险操作包括删除、覆盖、发布、付费、外部写入、数据出境、权限和密钥变化，默认要求显式审批。
- 密钥由 OS-backed 安全存储保护；允许 Main 使用 Electron `safeStorage` 把固定位置的密文落在用户配置目录，但必须拒绝不可用或明文降级后端。数据库只保存 CredentialRef，由 Main Credential Broker 按已批准调用即时解析。
- Renderer 只允许通过具名、单向保存能力提交当前输入的密钥；不得提供读取、枚举或回显已保存密钥的能力。密钥不得进入模型上下文、Tool 参数、Checkpoint、项目、Artifact、启动参数或日志。
- Main 只为固定 Provider ID、官方 Base URL、CredentialRef 和已批准 Run 解析凭据；Agent Host 在 Provider Adapter 调用期间短暂接收，不得持久化、记录或放入 Pi 消息/Session。
- MCP 和插件是外部 Adapter，不能提供通用 SQL、Shell、文件或网络代理来绕过 Tool Gateway。

## 8. 发布前检查

- Electron 安全配置集成测试通过；
- Renderer 中不存在 Node 内置模块导入；
- 所有外部导航、协议和权限请求均有测试；
- Agent Host/Worker 无法直连项目数据库、任意文件和 Keychain 的边界测试通过；
- Tool 权限拒绝、Prompt injection、目录穿越和 Sidecar 环回鉴权测试通过；
- 安装包中不存在测试密钥、开发服务器地址和调试开关；
- 生产构建禁用 DevTools 的非授权开放方式。
