# ADR-0001 使用 pnpm 模块化 Monorepo

- 状态：Accepted
- 日期：2026-08-23
- 决策者：NarrativeOS 项目组
- 关联任务：TASK-0001
- 替代：None
- 被替代：None

## Context

NarrativeOS 同时包含桌面壳、生产内核、跨进程契约和可复用基础模块。代码需要在一个版本库内协同演进，同时让 AI 能通过清晰边界理解和修改局部代码。

## Decision drivers

- 正确性：跨进程契约必须只有一个权威定义；
- 安全与隐私：进程能力和依赖需要在包边界上可审查；
- 可靠性与恢复：工具链和锁文件必须可复现；
- 开发与维护成本：统一命令，避免多个仓库的版本协调；
- 性能与资源：依赖去重，按包执行检查；
- 兼容性与演进：允许未来独立发布少量公共包，但当前统一版本化。

## Options considered

### Option A：pnpm workspace 模块化 Monorepo

单仓库管理多个应用和包，使用 workspace 协议连接。优点是契约原子变更、安装快、边界可自动检查；缺点是需要维护根级工具配置。

### Option B：单包目录

所有代码放在一个应用包内。初始配置少，但进程与领域边界容易退化为路径约定，AI 修改时上下文和影响面更难控制。

### Option C：多个仓库

隔离最强，但当前团队和产品阶段会引入不必要的发布、契约版本和联调成本。

## Decision

采用 pnpm workspace 模块化 Monorepo。`apps/` 只放可运行应用，`packages/` 只放有真实调用者的共享模块；不为未来能力预建空包。跨包导入只允许走公开入口。

## Consequences

### Positive

- 契约、实现和测试可以原子提交；
- AI 任务可以用包和目录限定允许修改范围；
- 根级命令提供一致质量门禁。

### Negative

- 根配置和 workspace 依赖关系需要持续维护；
- 无约束时容易形成隐式跨包耦合。

### Risks and mitigations

- 包数量膨胀 → 只在出现独立职责和真实调用者时建包；
- 深层导入绕过边界 → ESLint 限制并在评审中检查公开入口；
- 工具版本漂移 → 锁定 package manager、提交 lockfile、CI 使用 frozen lockfile。

## Implementation constraints

- 应用不得成为其他应用或基础包的依赖；
- `contracts` 不依赖运行时应用和 UI；
- 包必须声明公开入口，禁止跨包相对路径；
- Electron Forge 打包要求项目使用 pnpm hoisted node linker；边界不依赖物理目录隔离；
- 根级 `check` 必须覆盖格式、Lint、类型和测试。

## Validation

执行 workspace 类型检查、测试、构建和依赖边界检查；确认干净环境可以通过 frozen lockfile 安装。

## Revisit conditions

当某一模块需要独立发布节奏、独立权限域或仓库规模导致全量门禁不可接受时重新评估拆仓。
