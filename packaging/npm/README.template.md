# NarrativeOS 本地验收包

这是未公开发布的 macOS / Node 24 验收版本，不能用公开 npm 包名安装。

从已取得的本地发行包执行：

```sh
npx --yes --package /absolute/path/narrativeos-cli.tgz narrativeos setup --package /absolute/path/narrativeos-cli.tgz
```

安装结果会显示稳定 launcher 的绝对路径。交互式安装会打开首次设置页，在网页上为本机 `admin` 账号设置密码；非交互式安装可运行 `node /absolute/path/launcher.mjs open`。完成后，`open` 和固定本机地址都可进入登录页，默认显示作品列表。用 `node /absolute/path/launcher.mjs status` 查询；其他已实现命令：start、stop、doctor，`connect --client codex|workbuddy [--output <新目录>]` 生成本机接入包，以及客户端用的 `mcp --stdio --client codex` / `workbuddy`。

`--root /absolute/path` 可选择隔离实例目录。重复 setup 保留数据和配置，不静默升级。应用配置为产品根目录的 `config/config.json`；程序、数据、日志分别保存。

显式更新时，从新发行包运行：

```sh
npx --yes --package /absolute/path/new-narrativeos-cli.tgz narrativeos upgrade --package /absolute/path/new-narrativeos-cli.tgz
```

更新保留应用配置和客户端凭证，在停止旧服务后备份一致数据库，维护期间不接收业务写入。新版本健康检查通过再激活；激活前失败恢复原数据与版本，激活后恢复不会丢弃后续作品。中断时使用新发行包执行 `upgrade --recover`；已有新版稳定入口也能运行该命令。备份位于 `data/backups/`，不能把它当作包含凭证或媒体的通用导出包。

默认 macOS 实例通过用户级 LaunchAgent 在登录时启动；服务意外退出后最多约 60 秒重新检查并启动。`stop` 停止本次登录会话的启动项和服务；`start` 重新启用。自定义 `--root` 实例不自动注册启动项。

当前实现分集与长作品阅读、连续性报告、本体图谱与版本、统一素材检索和跨作品复用、人物声音身份、用户原始 API 工作流导入/输入映射/可选参考、批量队列、多服务器与统一任务中心。剪辑网页支持字幕、图文和真实音轨，本机后台导出 MP4 或携带素材的 OTIO 工程包。精确质量仍须查看实际结果；工程透明文字图层不是剪辑软件原生标题。

安装保留一般依赖脚本关闭，只运行精确固定版本的 ffmpeg-static 官方下载器并检查 FFmpeg/ffprobe 可执行性；沿用已有系统代理。随包提供 Noto Sans SC 字体和 OFL 许可证。渲染工具下载失败时不激活新版本，原数据保留。

接入包资源版本0.7.0、契约版本0.5.0，包含按业务动作生成的正式输入字段参考。接入包生成不等于已安装到客户端；更新服务也不自动替换客户端技能副本。实际 AI 客户端、外部模型质量及剪辑软件导入分别验收。尚无公开发布、通用备份恢复或卸载承诺。

内容判断使用用户当前 AI 客户端的 LLM。软件不配置或调用 Jev 等判断服务，历史判断记录只读保留。旧版配置启动时可读取技术设置，下一次保存会移除废弃字段。
