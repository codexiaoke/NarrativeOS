# NarrativeOS

面向 AI 客户端的创作与影像制作服务。

用户在 Codex、WorkBuddy 等客户端与 AI 讨论、调研和创作。NarrativeOS 提供本体、知识图谱、项目版本、媒体资产和后台制作任务，网页承载配置、作品阅读、素材比较与视频预览。

**2026-10-03 功能实施版。** 已实现分集、长作品上下文、跨集事实覆盖与连续性检查、关联影响和版本；统一素材检索、跨作品复用、角色声音身份；用户 API 图导入与输入映射、可选参考、多服务器、批量队列与统一任务；时间轴、字幕图文、真实音轨和后台 MP4 / OTIO 工程导出。外部 AI 客户端负责创作，服务不暗中调用创作模型。

确定性测试、网页实际操作、本机真实媒体渲染、协议安装和外部模型质量分别验收；工程格式解析不等于某款剪辑软件已实际导入。旧桌面工程保持忽略归档，详见[旧版归档与恢复](LEGACY.md)。

当前范围与证据见[完整功能实施记录](docs/14-full-delivery-implementation.md)，历史见[首轮实施记录](docs/13-first-delivery-implementation.md)。

## 产品分工

| 组成 | 职责 |
| --- | --- |
| 外部 AI 客户端 | 与用户沟通、主动调研、创作正文、导演设计、编写生成提示词 |
| 技能包 | 提供共创、调研、人物、镜头与返修方法 |
| MCP / Web API | 通过统一领域服务读写项目与提交任务 |
| 本体与知识图谱 | 定义对象和关系，保存有来源、有范围、有版本的事实与依赖 |
| 后台服务 | 素材导入、校验、持久任务、生成后端适配与恢复 |
| 网页 | 分集阅读、素材复用与声音、原图映射、队列配置、比较采用、剪辑后期与导出 |
| Jev，一期集成 | 有限语义判断与分流；关闭及 LLM 替代模式后续再设计 |

## 设计入口

从[设计文档索引](docs/README.md)开始。推荐依次阅读：

1. [产品与共创体验](docs/01-product.md)
2. [系统架构与本地运行](docs/02-architecture.md)
3. [本体、知识图谱与版本](docs/03-ontology-and-graph.md)
4. [MCP 与客户端契约](docs/04-mcp-and-clients.md)
5. [媒体、工作流与持久任务](docs/05-media-and-jobs.md)
6. [客户端、网页与技能](docs/06-web-and-skills.md)
7. [配置与一期 Jev](docs/07-configuration-and-jev.md)
8. [实施与验收](docs/08-delivery-and-acceptance.md)
9. [工程子目录、命名与依赖规范](docs/09-directory-structure.md)
10. [一条命令安装与持久运行](docs/10-installation-and-runtime.md)
11. [创作与影像制作业务版图](docs/11-business-capabilities.md)
12. [MCP 工具规模与入参规范](docs/12-mcp-tools-and-parameters.md)

已确定的方向见[设计决策](docs/decisions.md)，客户端官方资料与待测边界见[调研依据](docs/research/mcp-client-evidence.md)。

## 安装目标

拟议入口：`npx @narrativeos/cli@latest setup`。该名称尚未确认可用或发布，当前不能作为安装命令执行。通用 npx 入口需要受支持的 Node/npm；普通用户不需要 pnpm、源码构建或另装数据库。

安装器负责把完整发行包放进持久程序目录、初始化独立数据目录、启动后台服务，并配置用户选择的客户端。npx 缓存仅用于运行安装入口，后台和作品不依赖缓存或聊天存活。重复 setup 不清空数据，升级通过显式 upgrade 执行，详细行为见[安装与运行设计](docs/10-installation-and-runtime.md)。

安装后的目标体验是打开本地网页，配置 Jev、选择客户端和生成连接器，开始在熟悉的 AI 客户端中创作。无需为 NarrativeOS 额外配置一个故事模型。

## 开发约定

遵循 [AGENTS.md](AGENTS.md)。先验证真实客户端和核心数据闭环，再实现完整界面；每项独立修改完成后提交 Git，不跳过提交检查。

## 源码开发

使用 Node 24（`.nvmrc`）和 pnpm 10.33.3：

```sh
pnpm install
pnpm check
pnpm dev
```

开发服务只监听本机，当前数据和连接凭证保存在忽略的 `.narrativeos/dev/`。HTTP 请求需要 Bearer 凭证；进程只输出凭证文件位置。当前网页提供配置、作品正文、来源与待定项核对，不能将开发入口视为已完成的一键安装。

### 使用已有作品进行开发

```sh
pnpm dev:local
# 自定义已有实例目录：
pnpm dev:local --root "/path/to/NarrativeOSService"
```

此命令沿用已安装实例的作品、素材、账号、配置、客户端凭证及端口（默认 `http://127.0.0.1:43123/`），执行当前仓库源码。它会协调启动锁，正常停止该实例的安装版服务，备份数据库到产品目录 `data/backups/development-*.sqlite` 后启动；开发中的写入会直接保存到这份已有数据。实例不存在、有未完成的升级或已运行另一个开发服务时会报错，不创建替代实例。

网页源码修改后自动重新构建，终端显示构建完成后刷新浏览器即可；后端源码修改需按 Ctrl+C 停止后重新运行此命令。切换进程后使用原账号密码重新登录。开发模式运行期间，安装器的定时启动检查会识别同一实例，不覆盖开发进程。退出开发命令后可用原 launcher 的 `start` 恢复安装版；已启用的自动启动也会恢复安装版。开发启动不会修改已安装的发行包或自动启动配置。

应用配置统一使用 macOS 的 `~/Library/Application Support/NarrativeOSService/config/config.json`，首次启动创建模板。可参照 [config.example.json](config.example.json) 填写 `jev.apiKey`，监听设置在 `server` 中；Jev 修改对后续判断生效；修改监听端口仍需重启服务。无需给各客户端分别设置 Jev 环境变量。

重复 `setup` 保留已有版本。更新使用新 tgz 的 `npx --yes --package <新包绝对路径> narrativeos upgrade --package <新包绝对路径>`；中断恢复使用 `upgrade --recover`。更新期间阻止业务写入，一致数据库备份位于产品目录 `data/backups/`。这不是通用作品导出/恢复命令，也不自动更新外部客户端技能。详见 [安装与更新说明](packaging/npm/README.template.md)。

开发服务的 MCP 地址为 `http://127.0.0.1:43123/mcp`（端口以配置为准），使用同一连接凭证认证。正式安装提供58个有类型工具，列表由授权和固定能力配置决定。真实 Jev 探针可运行 `pnpm exec tsx scripts/verify-jev.ts`；包含持久化和服务重启的协议探针为 `pnpm exec tsx scripts/verify-mcp-jev.ts`。采用断言的业务探针为 `pnpm exec tsx scripts/verify-content-jev.ts`。这些显式命令会调用已配置的 Jev 并产生用量。

## 本地发行验收

```sh
pnpm build:package
pnpm exec tsx scripts/verify-package.ts
```

构建生成 `dist/narrativeos-cli-<version>.tgz`，验收在仓库外使用独立临时实例。安装已有本地包时使用：

```sh
npx --yes --package /absolute/path/package.tgz narrativeos setup --package /absolute/path/package.tgz
```

安装结果给出稳定 launcher 路径；使用 `node <launcher路径> open` 打开网页，`status` 查询，`stop` 停止，`start` 重新启动。当前仅验证 macOS arm64 / Node 24；Codex 插件和 WorkBuddy 连接器已有实际接入记录。公开 npm 发布不在首轮范围，完整文字共创验收仍在进行，逐项证据与限制见[实施记录](docs/13-first-delivery-implementation.md)。
