# NarrativeOS

面向 AI 客户端的创作与影像制作服务。

用户在 Codex、WorkBuddy 等客户端与 AI 讨论、调研和创作。NarrativeOS 提供本体、知识图谱、项目版本、媒体资产和后台制作任务，网页承载配置、作品阅读、素材比较与视频预览。

已实现分集、长作品上下文、跨集事实覆盖与连续性检查、关联影响和版本；统一素材检索、跨作品复用、角色声音身份；用户 API 图导入与输入映射、可选参考、多服务器、批量队列与统一任务；时间轴、字幕图文、真实音轨和后台 MP4 / OTIO 工程导出。网页支持素材与视频候选卡片浏览、采用状态标记和按分集组织视频制作。技能包含中文人物与对白、主动情境调研、图谱写作，以及人物和场景基准图规范。外部 AI 客户端负责创作，服务不暗中调用创作模型。

## 从源码开始

在 macOS 上准备 Node.js 24 和 pnpm 10.33.3，运行以下命令。

```sh
git clone https://github.com/codexiaoke/NarrativeOS.git
cd NarrativeOS
pnpm install --frozen-lockfile
pnpm dev
```

本地开发服务使用独立数据目录。先创建作品，写下人物和第一场戏，试着修改一条人物设定，再查看版本与关联变化。视频生成需要单独配置渠道，提交前请核对用量和费用。

## 产品分工

| 组成 | 职责 |
| --- | --- |
| 外部 AI 客户端 | 与用户沟通、主动调研、创作正文、导演设计、编写生成提示词 |
| 技能包 | 提供共创、调研、人物、镜头与返修方法 |
| MCP / Web API | 通过统一领域服务读写项目与提交任务 |
| 本体与知识图谱 | 定义对象和关系，保存有来源、有范围、有版本的事实与依赖 |
| 后台服务 | 素材导入、校验、持久任务、生成后端适配与恢复 |
| 网页 | 分集阅读、素材复用与声音、原图映射、队列配置、比较采用、剪辑后期与导出 |
| 创作与语义判断 | 由当前外部 AI 客户端结合作品上下文和用户授权完成 |

## 设计入口

从[设计文档索引](docs/README.md)开始。推荐依次阅读：

1. [产品与共创体验](docs/01-product.md)
2. [系统架构与本地运行](docs/02-architecture.md)
3. [本体、知识图谱与版本](docs/03-ontology-and-graph.md)
4. [MCP 与客户端契约](docs/04-mcp-and-clients.md)
5. [媒体、工作流与持久任务](docs/05-media-and-jobs.md)
6. [客户端、网页与技能](docs/06-web-and-skills.md)
7. [配置与客户端判断](docs/07-configuration-and-jev.md)
8. [实施与验收](docs/08-delivery-and-acceptance.md)
9. [工程子目录、命名与依赖规范](docs/09-directory-structure.md)
10. [一条命令安装与持久运行](docs/10-installation-and-runtime.md)
11. [创作与影像制作业务版图](docs/11-business-capabilities.md)
12. [MCP 工具规模与入参规范](docs/12-mcp-tools-and-parameters.md)

已确定的方向见[设计决策](docs/decisions.md)。

## 安装已发布的 npm 版本

npm 的 `latest` 指向已发布的版本，可能与本仓库的源码存在差异。在 macOS 安装 Node.js 24 后执行：

```sh
npx --yes @codexiaoke/narrativeos@latest setup
```

普通用户不需要 pnpm、源码构建或另装数据库。首次安装需要联网下载依赖和固定版本的 FFmpeg；下载失败时不激活不完整版本。

安装器负责把完整发行包放进持久程序目录、初始化独立数据目录并启动后台服务。npx 缓存仅用于运行安装入口，后台和作品不依赖缓存或聊天存活。

本分支已支持 WorkBuddy 自动接入。**截至 2026-10-30，公开 npm 的 `latest` 仍为 `0.1.1-beta.8`，该版本的 `--install` 只支持 Codex；本机验收的 WorkBuddy 新版尚未公开发布。** 已安装新版的电脑可直接使用持久入口，无需重新安装服务：

```sh
node "$HOME/Library/Application Support/NarrativeOSService/program/bin/launcher.mjs" connect --client workbuddy --install
```

包含此功能的公开版本发布后，对应的 npx 命令为：

```sh
npx --yes @codexiaoke/narrativeos@latest connect --client workbuddy --install
```

命令安装一个 NarrativeOS 入口技能，并合并 WorkBuddy MCP 连接，保留其他连接器和技能。新机器的普通聊天自动接入还需保存一次[WorkBuddy 自动接入指令](integrations/workbuddy/README.md#普通新聊天自动接入指令)；本机已完成并实测，不需重复设置。使用 WorkBuddy 时无需先安装 Codex。

安装 Codex 后，在同一台电脑执行以下命令安装 NarrativeOS 插件：

```sh
npx --yes @codexiaoke/narrativeos@latest connect --client codex --install
```

在 Codex 插件页确认启用，然后新开对话使用。网页用于配置生成连接、阅读作品、选择素材和预览视频。NarrativeOS 使用外部客户端的模型能力，没有内置故事模型或 Jev 判断服务。

## 更新到最新版

在原安装电脑上依次执行，第一条成功后再执行第二条：

```sh
npx --yes @codexiaoke/narrativeos@latest upgrade
npx --yes @codexiaoke/narrativeos@latest connect --client codex --install
```

WorkBuddy 用户在包含其自动接入功能的公开版本发布后，将第二条改为 `npx --yes @codexiaoke/narrativeos@latest connect --client workbuddy --install`。本机验证版尚未发布时，使用已取得的本地发行包更新，不能用公开旧版本代表本机新版。

第一条更新本地服务，第二条更新 Codex 插件及技能。更新会备份数据库并保留作品、素材、配置和凭证。完成后刷新网页，在 Codex 中新开对话。

查看本机服务版本与运行状态：

```sh
npx --yes @codexiaoke/narrativeos@latest doctor
```

使用自定义实例目录时，上述命令都追加相同的 `--root "/path/to/NarrativeOSService"`。详细说明见[安装与更新说明](packaging/npm/README.template.md)。

## 本地检查与开发

安装依赖后，使用以下命令运行类型检查、包边界检查、网页构建和自动化测试。

```sh
pnpm check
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

应用配置统一使用 macOS 的 `~/Library/Application Support/NarrativeOSService/config/config.json`，首次启动创建模板。配置可在网页设置页管理，监听设置在 `server` 中；修改监听端口仍需重启服务。

更新中断时使用 `upgrade --recover` 恢复；数据库备份位于产品目录 `data/backups/`。

开发服务的 MCP 地址为 `http://127.0.0.1:43123/mcp`（端口以配置为准），使用同一连接凭证认证。工具列表由授权与连接配置决定。

## 本地发行验收

```sh
pnpm build:package
pnpm exec tsx scripts/verify-package.ts
```

构建生成 `dist/codexiaoke-narrativeos-<version>.tgz`，验收在仓库外使用独立临时实例。安装已有本地包时使用：

```sh
npx --yes --package /absolute/path/package.tgz narrativeos setup --package /absolute/path/package.tgz
```

安装结果给出稳定 launcher 路径；使用 `node <launcher路径> open` 打开网页，`status` 查询，`stop` 停止，`start` 重新启动。当前仅验证 macOS arm64 / Node 24；Codex 插件和 WorkBuddy 连接器已有实际接入记录。

## 许可证

本仓库的项目源码采用 [MIT 许可证](LICENSE)。随附的 Noto Sans SC 字体保留 [SIL Open Font License](packaging/fonts/OFL.txt)。第三方软件和外部模型遵循各自的许可。

内置示例素材和风格预览的来源分别见[素材说明](craft/asset-provenance.json)和[风格说明](styles/asset-provenance.json)。用户作品、服务凭证和本地数据库由用户管理。
