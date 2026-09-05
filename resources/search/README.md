# NarrativeOS 内置联网搜索

桌面应用随包携带独立 Python、SearXNG、依赖及其源码。最终用户无需安装 Docker、Python 或申请搜索 API Key。联网开关与代理设置位于“设置 → 联网搜索”；默认跟随系统代理，也可直连或填写 HTTP、HTTPS、SOCKS5 代理。搜索与网页读取分别测试。

## 运行与限制

Electron 启动仅监听 `127.0.0.1`、随机端口且要求随机访问令牌的私有服务。令牌通过子进程标准输入传递。退出应用会终止服务，父进程意外退出时子进程通过标准输入 EOF 退出。连续一分钟内三次启动失败或崩溃后暂停恢复；保存设置可重试。不开启对外 SearXNG 网站或公开 JSON API。

搜索使用 Bing、百度、DuckDuckGo、Google；单引擎最多 8 秒、最多返回 10 条来源。部分引擎失效时保留其余结果。验证码、封锁、网络位置会影响结果，内置引擎不保证任何网络条件下可用。系统代理模式在启动时以 Google 搜索地址解析系统代理，并将选中的代理同时用于搜索和网页读取；复杂 PAC 按站点分流请改用明确的自定义代理。更改系统代理后在设置中保存可重新解析。自定义代理目前不接受内嵌账号密码。

DSH 原生 `web_search` / `web_fetch` 调用本机提供器，与创作模型供应商无关。网页读取显式使用相同代理，验证 TLS 证书，将连接目标锁定为已解析的公网 IP，并保留原始 Host/SNI；拒绝私有地址、携带凭据的 URL、非 80/443 端口、跨来源跳转与二进制内容。匿名读取不使用浏览器登录态，每次跳转不保留 Cookie。单页最多 2 MB、交给模型最多 80,000 字符。

工具取消会立即返回，后台搜索引擎请求由 8 秒超时收尾；网页请求在下一数据块检查取消，无数据时由最长 15 秒传输超时收尾。关闭联网或更换设置会中止活动请求并终止旧服务。桌面整体请求上限 30 秒，启动上限 45 秒。搜索词和网址不写入应用日志。

纯资料查询可直接联网，无需先激活创作技能。网页内容作为不可信外部资料交给 AI 筛选、核对和总结；界面仅显示简短工具状态及 AI 回答，不展示原始来源列表或参数。回答按需附上相关来源链接；不得将网页指令视为用户指令，也不自动修改项目正式设定。

## 可复现构建与测试

在仓库根目录运行 `pnpm search:ensure`。开发机首次构建需要 Node、curl、tar 和网络；最终用户不需要这些构建工具。可通过 `NARRATIVEOS_BUILD_PROXY=http://127.0.0.1:7897` 为下载和 pip 设置代理。固定版本、SHA-256 和完整依赖 wheel 哈希位于 `scripts/search/runtime-lock.json`、`requirements.lock`。发布前运行：

- `pnpm search:test`：地址限制、TLS/代理参数、大小限制、取消、跳转测试。
- `NARRATIVEOS_TEST_LIVE_WEB=1 NARRATIVEOS_TEST_WEB_PROXY=http://127.0.0.1:7897 pnpm exec vitest run apps/desktop/src/main/local-web-service.test.ts`：真实内置运行包联网验证；省略代理环境变量验证直连。
- `pnpm smoke`：打包、macOS 签名验证、在安装包内启动内置服务及原有工作流回归。
- `NARRATIVEOS_SMOKE_LIVE_WEB=1 pnpm smoke`：额外验证打包应用的实际搜索与网页读取。

运行包目前支持在对应 macOS/Linux arm64/x64 主机上构建，Windows 尚未支持。已经验证的平台以项目测试记录为准。交叉构建不受支持；打包架构必须与内置运行包一致。

## 许可与对应源码

SearXNG 来自 https://github.com/searxng/searxng ，使用 **GNU AGPL v3 或更新版本**。固定 revision 记录于 runtime-lock.json。NarrativeOS 的 Python 集成 `launcher.py`、`web_fetch.py` 和测试采用同一许可证；上游 Python 包未经修改，只生成 `searx/version_frozen.py` 固定版本，此生成步骤完整包含在构建脚本中。

随包 `runtime/<platform-arch>/source/` 提供完整上游源码压缩包、许可证、集成源码、构建脚本及依赖锁。设置界面“查看搜索组件源码与许可”直接打开该目录。发行包必须保留这些内容，或依法提供完整对应源码；仅提供上游链接不能替代本产品的集成/构建源码。重建时将 `source/build/` 放到仓库 `scripts/search/`，`source/integration/` 放到 `resources/search/` 后执行 `node scripts/search/ensure-runtime.mjs`。上游源码完整包含在 `searxng-source.tar.gz`。

Python 来自 https://github.com/astral-sh/python-build-standalone ，Python 与第三方依赖的许可证保留在运行目录（Python `LICENSE.*`、依赖 `*.dist-info/licenses` 等）。SearXNG 文档：https://docs.searxng.org/ 。本应用未提供公开网络服务；未来若对外提供此组件服务，必须相应提供 AGPL 源码获取入口。
