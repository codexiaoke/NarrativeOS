# NarrativeOS 本地验收包

这是未公开发布的 macOS / Node 24 验收版本，不能用公开 npm 包名安装。

从已取得的本地发行包执行：

```sh
npx --yes --package /absolute/path/narrativeos-cli.tgz narrativeos setup --package /absolute/path/narrativeos-cli.tgz
```

安装结果会显示稳定 launcher 的绝对路径。用 `node /absolute/path/launcher.mjs status` 查询，用 `open` 打开配置网页。其他已实现命令：start、stop、doctor，`connect --client codex|workbuddy [--output <新目录>]` 生成本机接入包，以及客户端用的 `mcp --stdio --client codex` / `workbuddy`。

`--root /absolute/path` 可选择隔离实例目录。重复 setup 保留数据和配置，不静默升级。应用配置为产品根目录的 `config/config.json`；程序、数据、日志分别保存。

显式更新时，从新发行包运行：

```sh
npx --yes --package /absolute/path/new-narrativeos-cli.tgz narrativeos upgrade --package /absolute/path/new-narrativeos-cli.tgz
```

更新保留应用配置和客户端凭证，在停止旧服务后备份一致数据库，维护期间不接收业务写入。新版本健康检查通过再激活；激活前失败恢复原数据与版本，激活后恢复不会丢弃后续作品。中断时使用新发行包执行 `upgrade --recover`；已有新版稳定入口也能运行该命令。备份位于 `data/backups/`，不能把它当作包含凭证或媒体的通用导出包。

当前已实现文字草稿、版本快照、本体与图谱、Jev 判断、配置及阅读网页、双客户端接入包与共创技能。接入包生成不等于已安装到客户端；更新服务也不自动替换客户端技能副本。完整真实共创验收仍在进行。尚无公开发布、自启动、通用备份恢复或卸载承诺。
