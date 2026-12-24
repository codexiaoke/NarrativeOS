# NarrativeOS 安装、更新与开发

[返回中文首页](../README.zh-CN.md) · [English](../README.md) · [设计文档](README.md)

## 安装已发布的 npm 版本

npm 的 `latest` 指向已发布的版本，可能与本仓库的源码存在差异。在 macOS 上安装 Node.js 24 后，运行以下命令。

```sh
npx --yes @codexiaoke/narrativeos@latest setup
```

普通用户不需要 pnpm、源码构建或另装数据库。首次安装需要联网下载依赖和固定版本的 FFmpeg。下载失败时不激活不完整版本。

安装器负责把完整发行包放进持久程序目录、初始化独立数据目录并启动后台服务。npx 缓存仅用于运行安装入口，后台和作品不依赖缓存或聊天存活。

首次打开网页时，按提示为本机 admin 账号设置密码。以后可用 `npx --yes @codexiaoke/narrativeos@latest open` 打开网页。

### Codex

安装 Codex 后，在同一台电脑执行以下命令安装 NarrativeOS 插件。

```sh
npx --yes @codexiaoke/narrativeos@latest connect --client codex --install
```

在 Codex 插件页确认启用，然后新开对话使用。网页用于配置生成连接、阅读作品、选择素材和预览视频。NarrativeOS 使用外部客户端的模型能力，由客户端完成写作与判断。

### WorkBuddy

公开的 npm 包 `0.1.1-beta.8` 只支持导出 WorkBuddy 连接器。运行下方命令后，按输出路径在客户端中导入。

```sh
npx --yes @codexiaoke/narrativeos@latest connect --client workbuddy
```

要自动接入，请先按[本地包安装与验收](#本地包安装与验收)构建并安装本仓库版本。安装完成后用安装器返回的 launcher 路径执行以下命令。默认路径如下。

```sh
node "$HOME/Library/Application Support/NarrativeOSService/program/bin/launcher.mjs" connect --client workbuddy --install
```

命令会安装一个 NarrativeOS 入口技能，并合并 WorkBuddy MCP 连接，保留其他连接器和技能。要在普通聊天中自动接入，请在 WorkBuddy 中保存一次[自动接入指令](../integrations/workbuddy/README.md#普通新聊天自动接入指令)。

## 更新公开版与 Codex 插件

在原安装电脑上依次执行，第一条成功后再执行第二条。

```sh
npx --yes @codexiaoke/narrativeos@latest upgrade
npx --yes @codexiaoke/narrativeos@latest connect --client codex --install
```

第一条更新本地服务，第二条更新 Codex 插件及技能。更新会备份数据库并保留作品、素材、配置和凭证。完成后刷新网页，在 Codex 中新开对话。

用下面的命令查看本机服务版本与运行状态。

```sh
npx --yes @codexiaoke/narrativeos@latest doctor
```

使用自定义实例目录时，上述命令都追加相同的 `--root "/path/to/NarrativeOSService"`。详细说明见[安装与更新说明](../packaging/npm/README.template.md)。

如果已安装本地构建版，请使用对应的本地包和 launcher 更新，避免把尚未发布的功能换回旧版。

## 从源码开始

在 macOS 上准备 Node.js 24 和 pnpm 10.33.3，运行以下命令。

```sh
git clone https://github.com/codexiaoke/NarrativeOS.git
cd NarrativeOS
pnpm install --frozen-lockfile
pnpm dev
```

本地开发服务使用独立数据目录。先创建作品，写下人物和第一场戏，试着修改一条人物设定，再查看版本与关联变化。视频生成需要单独配置渠道，提交前请核对用量和费用。

## 本地检查与开发

安装依赖后，使用以下命令运行类型检查、包边界检查、网页构建和自动化测试。

```sh
pnpm check
```

开发服务只监听本机，当前数据和连接凭证保存在忽略的 `.narrativeos/dev/`。HTTP 请求需要 Bearer 凭证。进程只输出凭证文件位置。请勿将连接凭证提交到仓库。

### 使用已有作品进行开发

```sh
pnpm dev:local
# 使用自定义实例目录时改用下面的命令
pnpm dev:local --root "/path/to/NarrativeOSService"
```

此命令沿用已安装实例的作品、素材、账号、配置、客户端凭证及端口（默认 `http://127.0.0.1:43123/`），执行当前仓库源码。它会协调启动锁，正常停止该实例的安装版服务，备份数据库到产品目录 `data/backups/development-*.sqlite` 后启动。开发中的写入会直接保存到这份已有数据。实例不存在、有未完成的升级或已运行另一个开发服务时会报错，不创建替代实例。

网页源码修改后自动重新构建，终端显示构建完成后刷新浏览器即可。后端源码修改需按 Ctrl+C 停止后重新运行此命令。切换进程后使用原账号密码重新登录。开发模式运行期间，安装器的定时启动检查会识别同一实例，不覆盖开发进程。退出开发命令后可用原 launcher 的 `start` 恢复安装版。已启用的自动启动也会恢复安装版。开发启动不会修改已安装的发行包或自动启动配置。

应用配置统一使用 macOS 的 `~/Library/Application Support/NarrativeOSService/config/config.json`，首次启动创建模板。配置可在网页设置页管理，监听设置在 `server` 中。修改监听端口仍需重启服务。

更新中断时使用 `upgrade --recover` 恢复。数据库备份位于产品目录 `data/backups/`。

开发服务的 MCP 地址为 `http://127.0.0.1:43123/mcp`（端口以配置为准），使用同一连接凭证认证。工具列表由授权与连接配置决定。

## 本地包安装与验收

```sh
pnpm build:package
```

构建生成 `dist/codexiaoke-narrativeos-<version>.tgz`。如果要做发行验收，可运行 `pnpm exec tsx scripts/verify-package.ts`，它会在仓库外创建独立临时实例。将下方两处路径替换为同一个新生成的压缩包的绝对路径。

```sh
npx --yes --package /absolute/path/package.tgz narrativeos setup --package /absolute/path/package.tgz
```

安装结果给出稳定 launcher 路径。使用 `node <launcher路径> open` 打开网页，`status` 查询，`stop` 停止，`start` 重新启动。当前仅验证 macOS arm64 / Node 24。Codex 插件和 WorkBuddy 连接器已有实际接入记录。

## 项目结构

| 组成 | 职责 |
| --- | --- |
| 外部 AI 客户端 | 与用户沟通、主动调研、创作正文、导演设计、编写生成提示词 |
| 技能包 | 提供共创、调研、人物、镜头与返修方法 |
| MCP / Web API | 通过统一领域服务读写项目与提交任务 |
| 本体与知识图谱 | 定义对象和关系，保存有来源、有范围、有版本的事实与依赖 |
| 后台服务 | 素材导入、校验、持久任务、生成后端适配与恢复 |
| 网页 | 分集阅读、素材复用与声音、原图映射、队列配置、比较采用、剪辑后期与导出 |
| 创作与语义判断 | 由当前外部 AI 客户端结合作品上下文和用户授权完成 |

从[设计文档索引](README.md)继续阅读，项目取舍见[设计决策](decisions.md)。
