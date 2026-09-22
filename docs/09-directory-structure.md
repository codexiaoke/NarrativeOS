# 09 工程目录与模块归属

本文件是拟采用的目录方案，尚未创建运行工程。采用 pnpm workspace 开发，所有工作区包先设为私有；发行脚本组合出一个公开 npm 包。模块化用于控制依赖，不意味着每个模块都单独部署或发布。

## 顶层目录

```text
NarrativeOS/
├── apps/
│   ├── server/                 # 后台服务；唯一业务运行实例
│   ├── web/                    # 网页入口；构建成静态资源
│   └── cli/                    # 安装、管理与本机 stdio 桥
├── packages/
│   ├── contracts/              # 业务契约、事件、错误与共享类型
│   ├── core/                   # 领域规则、应用用例与外部接口
│   └── adapters/               # 数据存储、文件和外部服务实现
├── ontologies/
│   ├── core/                   # 通用对象、修订与关系的声明
│   └── filmmaking/             # 人物、装造、场次、镜头等影视定义
├── skills/
│   ├── co-creation/            # 共创、调研和保存决定
│   ├── character-assets/       # 人物与参考素材方法
│   ├── directing/              # 场次到镜头的方法
│   └── production/             # 工作流执行、审查与局部返修
├── integrations/
│   ├── codex/                  # 客户端清单与配置模板
│   ├── workbuddy/
│   └── compatibility/          # 各客户端的版本化能力与验收记录
├── packaging/
│   └── npm/                    # 唯一公开发行包的 manifest 模板
├── scripts/                    # 构建发行包、契约生成与依赖边界检查
├── tests/
│   ├── contract/               # MCP / HTTP 的相同业务语义
│   ├── integration/            # 事务、图谱、任务、权限与恢复
│   ├── acceptance/             # 真实客户端、媒体及安装验收
│   └── fixtures/               # 小型、脱敏、可分发的测试材料
├── docs/                       # 当前设计与实施证据
├── package.json                # 私有 workspace 根与开发命令
├── pnpm-workspace.yaml
├── pnpm-lock.yaml
├── tsconfig.base.json
└── .legacy/                    # 已存在的本机旧工程归档，Git 忽略
```

`dist/`、依赖和开发实例的数据不入 Git。已存在的旧归档不是 workspace，不参与索引、构建、测试扫描或 npm 发布。

## 应用目录

| 目录 | 内容 | 约束 |
| --- | --- | --- |
| `apps/server/src/main.ts` | 进程入口与启动 / 关闭 | 不在导入模块时隐式启动服务 |
| `apps/server/src/bootstrap.ts` | 组装核心、适配器、权限与配置 | 具体实现的集中装配点 |
| `apps/server/src/http/` | API、媒体访问、认证、静态产物与事件流 | 只做协议转换并调用应用服务 |
| `apps/server/src/mcp/` | 工具、可选资源与协议能力适配 | 从共享契约绑定工具，不另写业务规则 |
| `apps/server/src/worker/` | 定时唤起、领取调度和优雅停止 | 调用核心任务用例；不靠聊天轮询 |
| `apps/server/src/maintenance.ts` | 离线迁移、备份与恢复入口 | 独占锁，与正常服务互斥 |
| `apps/cli/src/commands/` | setup、status 等命令编排 | 生命周期命令与业务命令分开 |
| `apps/cli/src/runtime/` | 安装位置、版本切换、实例发现与平台进程管理 | 不直接读写创作数据库 |
| `apps/cli/src/clients/` | 生成、合并、备份和撤销客户端配置 | 不覆盖其他 MCP 连接和用户自定义技能 |
| `apps/cli/src/mcp/` | 本机 stdio 到本地服务的协议桥 | stdout 只输出协议，诊断输出到 stderr |
| `apps/web/src/` | API 客户端、事件同步与后续界面 | 当前不规定页面或组件布局 |

网页在开发阶段可使用 Vite 服务；发布时由后台服务托管构建产物。CLI 不随每次 MCP 连接建立新的数据库或执行器。

## 核心目录

```text
packages/core/src/
├── domain/
│   ├── ontology/               # 类型注册、约束与本体版本
│   ├── knowledge/              # 断言、来源、范围、关系和依赖
│   ├── projects/               # 项目、分支、修订和共创决定
│   ├── narrative/              # 正文、场次、镜头与有序序列规则
│   ├── assets/                 # 候选、用途、采用与来源
│   └── production/             # 工作流、执行方案、委托与任务状态
├── application/
│   ├── projects/               # 打开项目、读取决定和待定项
│   ├── changes/                # 跨对象变更集的校验与提交
│   ├── context/                # 上下文、图谱查询和修改影响
│   ├── assets/                 # 导入、关联、采用
│   ├── workflows/              # 检查与登记实际工作流映射
│   ├── jobs/                   # 提交、领取、恢复、对账、取消与收集
│   ├── decisions/              # 可选判断及规则 / 客户端回退
│   └── configuration/          # 配置生效范围、版本和权限
└── ports/
    ├── persistence.ts          # 事务与仓储接口
    ├── media-store.ts          # 暂存、内容寻址与媒体读取接口
    ├── production-provider.ts  # 工作流能力、提交、查询、取消与结果
    ├── decision-provider.ts    # 有限问题的判断 / 分流接口
    └── system.ts               # 时钟、ID 和诊断接口
```

跨模块用例由 application 编排，domain 的同级模块不能相互调用对方的应用服务。共享对象引用与值类型放到明确的公共契约中；不要以一个不断增长的 `utils/` 隐藏依赖。

`packages/adapters/src/` 下设置 `sqlite/`、`files/`、`comfyui/`、`jev/` 和 `system/`。SQL 表、查询、索引及迁移脚本统一放在 `sqlite/`；供应商节点解析、上传和结果协议放在对应适配器中。Jev 未配置时不会初始化网络调用。

`contracts` 维护命令、查询、事件和错误的唯一业务 Schema，并派生 TypeScript 类型及协议所需定义。具体业务不变量只在 core 中实现；MCP 与 HTTP 的外层结果包装各自在 transport 处理。

## 本体与技能不是内置 Agent

`ontologies/` 保存版本化声明：manifest、实体类型、属性、关系端点和受限约束。解析和执行这些声明的代码在 core。正式项目固定本体版本；用户扩展存入实例数据目录，不能直接覆盖发行包中的定义。

`skills/` 保存 `SKILL.md` 及必要方法资料，由外部客户端读取并执行。`integrations/` 保存各客户端自己的安装描述和能力差异。两者共用一份方法源；不把创作提示、模型凭证或 Agent 循环塞进 server。

本体包、技能包、客户端包装和应用版本分别标识。技能更新可以独立发布，但已安装版本必须可追溯，安装器只更新自己管理的文件。

## 依赖检查与发行归属

允许的主要源码依赖为：

```text
core       → contracts
adapters   → core/ports + contracts
server     → core + adapters + contracts
web        → contracts
cli        → contracts
```

`server` 同时依赖 core 和 adapters，在启动时注入实现。core 的 domain 不依赖 application；application 通过 ports 调用外部实现。web 和 CLI 的创作操作走服务接口，不能越层导入 SQLite 或 ComfyUI 适配器。

发布源是 `packaging/npm/` 的 manifest 模板；`scripts/` 构建 CLI、server、网页和资源，输出到忽略的 `dist/package/`，再从那里打包。全部 workspace 包默认私有，发布包内不留下未解析的 `workspace:*` 依赖。

数据库迁移源只存在于 `packages/adapters/src/sqlite/migrations/`，构建时复制进发行资源，不手工维护另一份。详细发行内容与安装后的真实目录见 [10 安装与运行](10-installation-and-runtime.md)。

## 工程建立顺序

先建立最小 contracts、core、SQLite 适配、server 和 CLI，使「安装 → 启动 → 两个客户端读取同一项目 → 重启仍存在」可验证。再补本体与图谱事务、媒体导入、持久任务和真实工作流。

网页第一步只接通相同业务接口与服务状态；界面方案后续单独设计。`pnpm dev`、构建与验收脚本随工程建立后实现，目前这些目录和命令不表示已有可运行软件。
