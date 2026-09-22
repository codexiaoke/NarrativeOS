# NarrativeOS 本地验收包

这是未公开发布的 macOS / Node 24 验收版本，不能用公开 npm 包名安装。

从已取得的本地发行包执行：

```sh
npx --yes --package /absolute/path/narrativeos-cli.tgz narrativeos setup --package /absolute/path/narrativeos-cli.tgz
```

安装结果会显示稳定 launcher 的绝对路径。用 `node /absolute/path/launcher.mjs status` 查询，用 `open` 打开配置网页。其他已实现命令：start、stop、doctor，以及客户端用的 `mcp --stdio --client codex` / `workbuddy`。

`--root /absolute/path` 可选择隔离实例目录。重复 setup 保留数据和配置，不静默升级。应用配置为产品根目录的 `config/config.json`；程序、数据、日志分别保存。

当前已实现项目记录、Jev 判断与网页配置；故事、图谱、客户端技能和完整共创仍在开发。尚无公开发布、自启动、升级、备份恢复或卸载承诺。
