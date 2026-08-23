# NarrativeOS

NarrativeOS 是一款本地优先、AI 原生的叙事内容生产与增长操作系统。产品完整目标范围见 [`NarrativeOS_完整RPD.md`](NarrativeOS_完整RPD.md)。

当前已建立 AI Coding 治理、工程规范，以及基于 Electron Forge、Vite、React 和 TypeScript 的桌面端基础架构。

## 文档入口

- 开发与 AI 代理入口：[`AGENTS.md`](AGENTS.md)
- 文档导航：[`docs/INDEX.md`](docs/INDEX.md)
- AI 开发政策：[`docs/ai/ai-development-policy.md`](docs/ai/ai-development-policy.md)
- 完成标准：[`docs/ai/definition-of-done.md`](docs/ai/definition-of-done.md)
- 工程规范：[`docs/standards/README.md`](docs/standards/README.md)
- 架构决策：[`docs/adr/README.md`](docs/adr/README.md)
- 系统架构：[`docs/architecture/system-overview.md`](docs/architecture/system-overview.md)
- UI 风格原型：[`prototypes/narrative-workbench/index.html`](prototypes/narrative-workbench/index.html)

## 代码结构

```text
apps/
  desktop/          Electron Main、Preload、React Renderer
  kernel/           独立 Production Kernel 进程入口
packages/
  contracts/        版本化跨进程 Schema 与类型
  kernel-client/    请求关联、超时与 Kernel 退出处理
  command-bus/      Kernel 内查询分发
  diagnostics/      安全结构化日志
  ui/               无业务含义的 React UI 原语
```

不为未来功能预建空包。新模块必须满足 [`dependency-rules.md`](docs/architecture/dependency-rules.md) 的职责、调用者和公开入口门槛。

## 本地开发

需要 Node.js 22.12+ 与 pnpm 11.22.0。

```bash
pnpm install --frozen-lockfile
pnpm dev
```

Renderer 开发服务固定监听 `localhost:43123`；如端口被占用，启动会直接失败，不会自动切换到其他端口。

常用质量命令：

```bash
pnpm check     # 格式、Lint、类型和测试
pnpm package   # 构建并打包当前平台 Electron 应用
pnpm smoke     # 无窗口执行 Main → Kernel 健康检查
```

## 当前状态

- 产品目标态 RPD：已完成；
- AI 开发与代码规范：已建立；
- 系统架构：基础进程模型与依赖边界已建立；
- 桌面端工程：基础纵向切片已搭建，业务模块尚未开始。
