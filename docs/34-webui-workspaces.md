# 34 WebUI 导航与内容工作区

2026-10-16，按用户确认的无头像、深色电影感方向改造现有网页。保留 shadcn/ui、现有鉴权及共享业务接口，采用清楚的文字导航、低对比表面、统一线性图标与冰蓝色重点。

## 页面组织

- 作品库：作品封面、最近打开的作品、最近生成/导出结果及已加载作品检索。2026-10-21 起优先显示用户明确设置的封面；未设置时自动读取真实代表素材，缺少素材时使用中性占位。自动预览不写入封面或采用状态。最近结果携带准确作品、分支及视频候选定位。
- 侧栏：内容下设作品概览、故事与剧本、人物与世界；制作下设素材、视频制作、剪辑与成片；任务与设置固定在底部。默认显示标签，可手动收起；手机使用可关闭的导航抽屉。单用户系统没有头像或个人资料区。
- 故事与剧本：默认是分集/场次目录与内联正文。按已保存的季、集和场次顺序排列，未分集内容仍保留；目录完整读取当前修订的所有分页。系列设定与改编研发使用本页分类；原分集管理、连续性检查、审读、事实关系与版本比较保留。
- 人物与世界：按人物、地点、故事线、事件及系列关系分类阅读。所有保存对象与来源仍可从下方展开查看。
- 素材：以作品内人物、场景、道具和分镜为主要入口，跨作品库与声线管理置于可展开区域，原图及候选操作沿用现有组件。
- 视频制作：先显示单一准确候选的播放器与采用/反馈操作，镜头、执行方案和候选可分别切换；历史版本、复核限制、失败诊断及请求核对保留。生成参数、段落接续、提示词、工作流、批次和参考比较各有相应入口。
- 剪辑与成片：独立展示既有剪辑预演、顺序、编辑及导出能力。
- 设置：分为算力服务器、视频工作流、AutoDL和登录会话；保留原默认 ComfyUI 地址设置及正常退出登录。

刷新、登录与浏览器前进/后退恢复页面、作品及分支。仅含 project 的旧地址继续打开剧本阅读。视频候选链接携带 job，离开制作页时清除旧候选定位。页面按需加载，入口 JS 从改造中未拆分时约 814 KB 降为 281 KB，最终构建最大 JS 分块约 302 KB，没有大分块警告。这是产物大小比较，未作为真实网络首屏速度测量。

## 验证与边界

`pnpm check` 完成类型、公开入口/依赖方向和全部 **204 项确定性测试**；`pnpm build:web` 与 `git diff --check` 通过。导航测试覆盖新增页面、分支、历史链接与准确候选参数；阅读模型测试覆盖真实季/集/场次顺序、未分集和检索。

浏览器使用仓库已有 `script-server.ts --continuity` 和 `film-preview-server.ts` 的隔离数据，实际检查了：

- 26 条内容中的 22 场完整加载、按集选择与内联正文、设定页、侧栏折叠、浏览器后退。
- 390px 导航抽屉打开、选页后自动关闭；320px 设定页；390px 视频页未产生页面横向溢出。临时尺寸检查后已恢复默认视口。
- 真实合成 MP4 的 3 秒元数据、320×256 原始画幅及实际播放；保存反馈、确认采用、换页后读回已采用状态。
- 剪辑页与设置分类正常打开，登录会话独立显示。

截图是隔离测试作品，视频是 FFmpeg 合成测试图案，不能作为用户作品、外部生成或声画质量验收。截图见[剧本](evaluations/2026-10-16/webui/script-desktop.jpg)、[视频桌面](evaluations/2026-10-16/webui/production-desktop.jpg)、[视频手机](evaluations/2026-10-16/webui/production-mobile.jpg)。最终候选定位补充在截图之后完成并通过确定性测试；后续以准确安装包和静态文件指纹核对交付。

本轮未提交外部生成、开机算力、修改用户剧本或采用用户候选，没有新增内部创作模型。正式服务的 HTTP/文件核对不冒充重启后的用户浏览器重新登录验收。

## 本机交付

源码提交 `e0461270`（文字侧栏与响应式外壳）、`fd21e576`（内容工作区、制作布局及导航）。本地私有构建 `0.1.1-beta.5+webui.20261016.1` 经现有 upgrade 过程备份并安装，未公开发布 npm 或重新安装客户端插件。WebUI 地址仍为 `http://127.0.0.1:43123/`；重启后正常重新登录。

安装前正式任务 active=0，81 项任务；升级后仍为 active=0、81 项任务，**16 张业务表的逐表行数与内容指纹完全一致**。10 个安装后网页文件与本轮构建逐字节一致，同样10个文件经正式地址实际 HTTP 读取后哈希一致，网页入口为 `index-Df_8cRpM.js`。准确已安装版本复制到隔离目录完成 **26 项安装包验证**，复用原固定版本 FFmpeg；没有将此计作全新渲染器下载、公开注册表安装或实际客户端自然对话通过。

两次准备性调用失败后才完成升级：源码入口缺少构建包 manifest；旧安装入口的精确版本检查拒绝新包。两次均未激活或停止原服务；随后使用已准备的新包自带 CLI 完成标准升级。失败不计入通过结果。

[升级回执](evaluations/2026-10-16/webui/install.json)、[安装前数据](evaluations/2026-10-16/webui/before-install.json)、[安装后数据](evaluations/2026-10-16/webui/after-install.json)、[网页文件指纹](evaluations/2026-10-16/webui/web-assets.json)、[实际 HTTP 资源](evaluations/2026-10-16/webui/served-web-assets.json)、[准确包验证](evaluations/2026-10-16/webui/installed-verification.json)分别保留。备份目录记录在升级回执，沿用标准恢复流程。

## 具体页面第二轮优化

用户进一步要求优化具体页面，源码提交 `0722b095`。这轮将内容与操作重新组织到各自页面中，继续使用已确定的无头像深色方向：

- 作品库优先使用真实场景素材作为预览；概览集中显示故事简介、内容入口、最近制作和待讨论记录。长篇简介收起，完整故事方向与全部保存内容仍可打开。分页未读完时数量明确标为已读取。
- 人物与世界采用可检索目录加单条详情，避免同时铺开全部设定；手机目录横向排列。
- 人物素材先选择人物、造型和用途，场景、道具、分镜各自选择对象；主区域展示候选大图，侧边集中设计、提示与导入。来源版本收起；原图、100% 对比、复核和采用保留。
- 视频生成方案的时长、节奏、接续和提示分别展开，缺少生成模式的提示仍保持可见。剪辑与成片一次选择一个剪辑，预演与导出设置并列；旧方案复核与导出就绪限制保留。
- 任务使用紧凑列表及状态分类，详情打开时才挂载播放器，关闭后释放；重试、取消与请求核对仍使用原业务实现。服务器默认展示摘要，展开编辑；新服务器输入过程中保持展开，不自动保存。

`pnpm check` 的类型、依赖边界与 **204 项确定性测试**通过，`pnpm build:web` 和差异空白检查通过。浏览器使用正式数据库的隔离只读快照和真实媒体：不启动 worker，禁止正式写入与外部生成。完整概览读取 186 项内容，人物/场景画廊、检索目录、生成方案、剪辑、任务和服务器页面完成实页检查；两张场景候选的 100% 对比实际显示宽度均为 1312px，与原图 1312×1199 一致。20 条任务默认挂载 0 个播放器，打开一项为 1 个，关闭后恢复 0 个。390×844 人物素材与任务列表没有页面横向溢出，检查后恢复默认视口。首次预览缺少只读 ComfyUI 适配器导致服务器读取受阻，补齐拒绝外部动作的适配器并重启后完成最终检查；首次失败不计入通过。

截图来自真实作品的只读快照：[概览](evaluations/2026-10-16/webui-pages/overview.jpg)、[人物素材](evaluations/2026-10-16/webui-pages/character-assets.jpg)、[场景素材](evaluations/2026-10-16/webui-pages/scene-assets.jpg)、[人物与世界](evaluations/2026-10-16/webui-pages/world.jpg)、[生成方案](evaluations/2026-10-16/webui-pages/production-plan.jpg)、[剪辑](evaluations/2026-10-16/webui-pages/sequences.jpg)、[任务](evaluations/2026-10-16/webui-pages/tasks.jpg)、[设置](evaluations/2026-10-16/webui-pages/settings.jpg)、[素材手机](evaluations/2026-10-16/webui-pages/assets-mobile.jpg)、[任务手机](evaluations/2026-10-16/webui-pages/tasks-mobile.jpg)。设置截图的外部地址已在快照中替换，本轮没有保存正式服务器配置、修改正文、采用候选或调用生成。

本地私有构建 `0.1.1-beta.5+webui.20261016.2` 已由新包自带 CLI 经标准备份升级，地址仍为 `http://127.0.0.1:43123/`。升级前后 81 项任务、active=0，16 张业务表行数与内容指纹一致；安装后的 11 个网页文件与构建完全一致，正式 HTTP 读取同样 11 个文件哈希一致，入口为 `index-_UAi7e2_.js`。准确已安装包的 26 项隔离验证通过，复用已安装固定版本 FFmpeg；没有公开发布、重装插件、新下载渲染器、进行真实客户端自然对话或外部声画质量验收。正式服务重启后的用户浏览器登录未计入本轮通过项目。

[验证摘要](evaluations/2026-10-16/webui-pages/verification.json)、[升级回执](evaluations/2026-10-16/webui-pages/install.json)、[升级前](evaluations/2026-10-16/webui-pages/before-install.json)、[升级后](evaluations/2026-10-16/webui-pages/after-install.json)、[安装资源](evaluations/2026-10-16/webui-pages/web-assets.json)、[HTTP 资源](evaluations/2026-10-16/webui-pages/served-web-assets.json)、[准确包验证](evaluations/2026-10-16/webui-pages/installed-verification.json)分别留存。

## 人物目录真实头像

用户指出人物目录应显示真实图片，提交 `0397d12c` 将人物图标替换为按当前 scope 和 characterRef 读取的素材缩略图，不按名字检索或跨人物借图。显示顺序为已采用的脸部图、已采用的其他图片、脸部候选、其他候选，同类取较新的保存/采用记录；候选和需复核状态在图片提示中标明。没有素材或图片加载失败时保留图标；刷新页内内容时重新读取头像。仅做展示，不修改图片、采用、复核或人物记录。

206项确定性测试、类型、依赖边界和网页构建通过。正式作品《这位学妹有点领导》的隔离只读快照中，11个人物有6张真实图片全部加载成功，其中2张已采用、4张候选；另外5个人物没有图片，保持占位。390px手机目录没有页面横向溢出，临时尺寸已恢复。[桌面截图](evaluations/2026-10-16/character-portraits/world-desktop.jpg)、[手机截图](evaluations/2026-10-16/character-portraits/world-mobile.jpg)、[图片对应记录](evaluations/2026-10-16/character-portraits/visible-portraits.json)留存。

私有本机版本 `0.1.1-beta.5+webui.20261016.3` 经标准备份升级，正式地址仍为43123。升级前后16张业务表指纹一致，81项任务、活动0；11个安装与正式HTTP网页资源均匹配构建。本轮没有重复完整安装包隔离验收，没有公开发布、外部生成或正式业务写入。证据见[验证摘要](evaluations/2026-10-16/character-portraits/verification.json)、[升级回执](evaluations/2026-10-16/character-portraits/install.json)、[升级前](evaluations/2026-10-16/character-portraits/before-install.json)、[升级后](evaluations/2026-10-16/character-portraits/after-install.json)、[网页资源](evaluations/2026-10-16/character-portraits/web-assets.json)。

## 人物素材常驻目录与空状态

用户实测发现：人物下拉框放在“已有造型”的条件内部，切到没有造型的人物后选择器一起消失。提交 `e92dceff` 将人物导航移到素材详情外，改为带真实缩略图的可检索常驻列表；空造型、加载中和读取失败都不再控制人物入口。桌面目录与详情并列，窄屏使用横向人物卡片。造型按最近保存排序展示卡片，图片用途以按钮展示用途、需求摘要及真实图片数量，人物素材区不再有三个下拉框。页内刷新保留当前人物；素材读取错误提供重试，已有导入、采用、复核、对比和写入恢复规则保留。

206项确定性检查与依赖边界通过，最后的展示调整后类型检查和网页构建通过。使用正式作品隔离只读快照实测“沈砚／沈棠 → 程越（没有造型）→ 沈砚／沈棠”，桌面及390px手机都能返回，11个人物入口仍存在；切换造型及两个同用途需求，候选从3张正确切至1张；选择周宁后页内刷新仍保留周宁。另检查1280px中等桌面和1600px宽屏分栏，临时视口已恢复。没有注入读取失败来声称错误路径的浏览器验收。[桌面效果](evaluations/2026-10-16/character-material-browser/characters-desktop.jpg)、[空人物仍保留列表](evaluations/2026-10-16/character-material-browser/empty-character.jpg)、[手机效果](evaluations/2026-10-16/character-material-browser/characters-mobile.jpg)、[手机空状态](evaluations/2026-10-16/character-material-browser/empty-character-mobile.jpg)分别保存。

本机私有版本 `0.1.1-beta.5+webui.20261016.4` 已标准备份升级；16张业务表指纹保持，81项任务且活动0，11个安装及HTTP网页文件与本轮构建一致。未公开发布、触发外部生成、修改正式素材或采用记录；本轮没有重复完整安装包隔离验收。详见[验证摘要](evaluations/2026-10-16/character-material-browser/verification.json)、[升级回执](evaluations/2026-10-16/character-material-browser/install.json)、[升级前](evaluations/2026-10-16/character-material-browser/before-install.json)、[升级后](evaluations/2026-10-16/character-material-browser/after-install.json)、[网页资源](evaluations/2026-10-16/character-material-browser/web-assets.json)。

## 采用状态强化

提交 `20808335` 按实际当前采用记录增加绿色对勾徽标、图片角标及边框，已采用图片排在当前画廊最前，保留原候选编号；人物顶部及各造型卡片显示已采用数量，没有采用的造型明确标注。蓝色背景仍只表示正在查看，采用与待复核分别显示。场景、道具、分镜图复用同一徽标、边框和置顶展示，不修改原图或采用记录。

206项检查、最终类型及网页构建通过。真实作品只读快照中验证陈悦20张图片的5张当前采用汇总，当前造型的候选3置顶并标记采用，候选1、2保持原状态；另一人物正在查看的未采用造型没有采用标记。390px没有页面横向溢出，临时视口已恢复。[桌面](evaluations/2026-10-16/asset-adoption-visibility/adopted-desktop.jpg)、[手机](evaluations/2026-10-16/asset-adoption-visibility/adopted-mobile.jpg)、[未采用查看状态](evaluations/2026-10-16/asset-adoption-visibility/unadopted-view.jpg)及[验证摘要](evaluations/2026-10-16/asset-adoption-visibility/verification.json)留存。

本机私有构建`0.1.1-beta.5+webui.20261016.5`已标准备份升级；16张业务表内容指纹、81项任务且活动0保持，11个安装和正式HTTP网页文件匹配本轮构建。未进行正式业务写入、公开发布或外部生成，未重复完整安装包隔离验收。[回执](evaluations/2026-10-16/asset-adoption-visibility/install.json)、[升级前](evaluations/2026-10-16/asset-adoption-visibility/before-install.json)、[升级后](evaluations/2026-10-16/asset-adoption-visibility/after-install.json)、[资源](evaluations/2026-10-16/asset-adoption-visibility/web-assets.json)分别保留。

## 场景、道具和分镜图列表

提交`90c1f100`将三类素材的下拉框改为常驻可检索缩略图目录及候选卡片，复用人物素材的布局样式。缩略图优先取该设计当前采用的候选，否则取最近候选；列表显示图片数量和采用状态，无图条目保留入口。分类分别记住选择，页内刷新也保留；分类切换清空搜索。读取失败时保留上次读取内容、提供重试，并在重新读取成功前禁用素材写入。原图、对比、导入、采用、复核、版本和写入恢复沿用原业务。

206项检查及最终类型/构建通过。正式作品只读快照中实际浏览4个场景、29个道具，道具“数学”检索匹配4条；场景→道具→分镜图→场景恢复学校教室，道具返回及页内刷新保持胶带条目。当前作品没有分镜设计，验收其空分类和返回，没有将此称为分镜实图通过。390px三类均为0个下拉框且无页面横向溢出；1280px说明面板移到下方、1600px并列，临时视口已恢复。[场景桌面](evaluations/2026-10-16/studio-material-browser/scenes-desktop.jpg)、[道具桌面](evaluations/2026-10-16/studio-material-browser/props-desktop.jpg)、[分镜空分类](evaluations/2026-10-16/studio-material-browser/storyboards-empty.jpg)、[手机场景](evaluations/2026-10-16/studio-material-browser/scenes-mobile.jpg)、[验证摘要](evaluations/2026-10-16/studio-material-browser/verification.json)留存。未注入读取失败做浏览器验收。

本机私有版`0.1.1-beta.5+webui.20261016.6`已标准备份升级，16张表指纹、81项任务且活动0保持，11个安装及正式HTTP网页文件一致；无正式素材写入、外部生成或公开发布，未重复完整安装包隔离验收。首次数据比对早于升级后快照命令完成，等待快照落盘后重新比对通过，此为验证脚本时序修正。[升级回执](evaluations/2026-10-16/studio-material-browser/install.json)、[升级前](evaluations/2026-10-16/studio-material-browser/before-install.json)、[升级后](evaluations/2026-10-16/studio-material-browser/after-install.json)、[资源](evaluations/2026-10-16/studio-material-browser/web-assets.json)分别保存。


## 视频制作列表与候选卡片

提交`ac0cc40c`将制作镜头改成可检索常驻目录，展示时长、候选数量、进行中与采用状态；无方案、无任务的镜头也保留切换入口。右侧按方案版本卡片、视频候选卡片和当前预览组织，多个独立方案显示各自序号，历史与需复核状态分别标注。采用候选使用绿色对勾与边框，查看状态使用蓝色与明确文字；采用置顶仍保留原候选编号，所有候选严格归属于准确方案及版本。

准确任务链接继续定位其镜头、方案历史版本和视频，切换方案会固定当前镜头，页内刷新保留选择；当前条目会在目录或卡片容器内部滚动至可见，不滚动整页。潜空间来源候选同样改为可搜索卡片，保留准确来源版本、时间和真实潜空间归档状态，选择新来源仍清空旧结束点并按原接口核对。没有改变候选资格、生成、重试、取消、采用、复核或幂等恢复规则。隐藏方案区不挂载参考播放器，写入恢复组件继续挂载以保留锁与待核对请求。

最终类型、依赖边界、206项确定性测试及网页构建通过。两个正式作品的隔离只读快照完成浏览器检查：43镜头目录检索，无方案/无候选镜头来回切换，旧任务准确定位第4版并切回第8版而不跳镜头，刷新保留选择；真实采用视频的卡片、方案与预览徽标可见，另选未采用方案不会带入徽标。35条续接来源可搜索，检索“返修验证”得到2条，点击后旧结束点清空，没有提交保存。1600px预览与操作并列，1280px操作移到下方；390px候选页和续接来源卡片均无页面横向溢出。默认候选页仅挂载1个播放器，空镜头为0个；从续接编辑返回后为1个。临时视口已恢复，预览标签与只读服务已关闭。

检查中发现续接方案的隐藏区额外挂载播放器，已修复并重新通过完整检查与浏览器验收。一次重载后的DOM读取早于内容加载，等待目标可见后完成核对。真实数据每个准确方案版本最多只有1个任务，因此本轮没有以真实同版多候选验收置顶顺序；没有注入任务失败或读取失败，没有执行正式保存、生成、采用，也没有将本轮展示验收称为外部声画质量通过。

[桌面页面](evaluations/2026-10-16/production-material-browser/production-desktop.jpg)、[采用视频](evaluations/2026-10-16/production-material-browser/adopted-desktop.jpg)、[手机页面](evaluations/2026-10-16/production-material-browser/production-mobile.jpg)、[手机采用标记](evaluations/2026-10-16/production-material-browser/adopted-mobile.jpg)、[无方案](evaluations/2026-10-16/production-material-browser/no-plan.jpg)、[尚未生成](evaluations/2026-10-16/production-material-browser/no-candidates.jpg)、[续接来源卡片](evaluations/2026-10-16/production-material-browser/continuation-sources.jpg)、[手机来源卡片](evaluations/2026-10-16/production-material-browser/continuation-sources-mobile.jpg)及[浏览器记录](evaluations/2026-10-16/production-material-browser/browser-checks.json)分别留存。

本机私有版`0.1.1-beta.5+webui.20261016.7`经新包自带CLI标准备份升级，正式地址仍为43123。升级前后16张表的行数及内容指纹一致，81项任务且活动0；11个安装与正式HTTP网页文件匹配本轮构建。没有公开发布、插件重装、外部生成或正式业务写入，没有重复完整安装包隔离验收，正式用户浏览器重启后的登录未计入通过。[验证摘要](evaluations/2026-10-16/production-material-browser/verification.json)、[升级回执](evaluations/2026-10-16/production-material-browser/install.json)、[升级前](evaluations/2026-10-16/production-material-browser/before-install.json)、[升级后](evaluations/2026-10-16/production-material-browser/after-install.json)、[安装与HTTP资源](evaluations/2026-10-16/production-material-browser/web-assets.json)分别保存。


## 视频制作按分集组织

用户指出制作页缺少分集层级，提交`099ba294`增加“分集卡片 → 本集镜头目录 → 方案与候选”。归属读取制作接口返回的准确`narrativeRevision`，按同一正文版本完整分页读取季、集、场次，使用镜头的`sceneRef`和场次的`episodeRef`归组；按正式季集、场次顺序及已知正文段落顺序排列。未分集单列；场次或分集关联记录缺失时显示“归属待确认”，不根据镜头名称推断。读取未完成时显示加载状态，读取失败提供重试，不将未读内容误显示为未分集。

每集显示镜头和候选数量，没有制作镜头的正式分集仍可选择并显示对应空状态；分集、镜头和候选均不用下拉框。各集保留上次查看的镜头，切换分集清空旧方案/候选选择，避免跨集串入；“刷新进度”在空集也可用，并保留分集选择。任务链接自动选择其镜头所在分集并保留准确历史方案版本。这里只调整读取和展示，没有保存分集、场次、镜头或采用变更。

正式数据只读核对：《再拍一条》保存1集、43个镜头、24个视频任务；《这位学妹有点领导》保存10集，116个制作镜头及46个视频任务均归第1集，其余各集当前没有制作镜头。浏览器实测第2集和第10集为空、目录0条且播放器0个，返回第1集恢复门口表演返修镜头及采用状态，空集刷新仍停留原集；旧候选链接在另一作品正确打开第1集、方案第4版。1600px、1280px及390px检查没有页面横向溢出，分集选择没有`select`。临时视口、标签和只读预览服务已清理。

新增3项确定性测试覆盖跨季同集号、正式关联与场次/段落顺序、空集、显式分集选择优先于旧任务、未分集与缺失关联分离、完整分页和版本/游标一致性。类型、边界及网页构建通过。默认全量209项中208项通过，原有`commit-response-loss`夹具未在等待时限内报告ready；该项原条件单独重跑通过，再以2文件并发重跑全量209项全部通过，未改断言、超时或跳过测试。首次类型检查发现测试夹具缺少来源note和本体命名空间常量错误，按现有契约修正后通过；首次浏览器短等待早于目录加载完成，后续观察完成加载并通过检查。详见[测试记录](evaluations/2026-10-16/production-episodes/test-runs.json)。

跨多个有镜头分集的定位、未分集与缺失关联使用确定性数据验证；当前正式作品只有第1集有制作镜头，未冒充跨集实片验收。未注入读取失败做浏览器验收，未执行正式保存、外部生成或声画质量验收。[桌面分集](evaluations/2026-10-16/production-episodes/episodes-desktop.jpg)、[第二集空状态](evaluations/2026-10-16/production-episodes/episode2-empty.jpg)、[手机分集](evaluations/2026-10-16/production-episodes/episodes-mobile.jpg)、[手机第十集](evaluations/2026-10-16/production-episodes/episode10-mobile-empty.jpg)、[单集作品与旧候选](evaluations/2026-10-16/production-episodes/single-episode-desktop.jpg)及[浏览器记录](evaluations/2026-10-16/production-episodes/browser-checks.json)留存。

本机私有版`0.1.1-beta.5+webui.20261016.8`已由新包自带CLI标准备份升级，正式地址仍为43123；16张业务表行数及内容指纹一致，81项任务且活动0，11个安装及正式HTTP网页资源匹配构建。未公开发布、重新安装插件或重复完整安装包隔离验收，正式用户浏览器重启后的登录未计入通过。[验证摘要](evaluations/2026-10-16/production-episodes/verification.json)、[升级回执](evaluations/2026-10-16/production-episodes/install.json)、[升级前](evaluations/2026-10-16/production-episodes/before-install.json)、[升级后](evaluations/2026-10-16/production-episodes/after-install.json)、[网页资源](evaluations/2026-10-16/production-episodes/web-assets.json)分别保存。

## 作品封面

2026-10-21，新增独立作品封面。作品概览的“设置封面／更换封面”支持上传最大16 MB的PNG、JPEG、WebP原图，或从本作品所有分支的已有图片中检索、分页选择。保存后作品库、概览及侧栏使用同一封面；清除后恢复自动代表素材预览。图片预览完整包含横图或竖图，展示位置按原布局裁切，不修改原文件。

封面是作品级展示设置，所有分支共用，使用独立修订，不写入故事事实、图谱或修改正文修订；也不改变制作素材的候选、采用与复核状态。选用已有素材时冻结准确原图，保存来源scope、集合、图片及素材状态版本和原有图片来源；另记设置客户端和时间。作品列表和打开结果返回可选cover字段，没有封面的旧作品保持兼容。SQLite新增可空cover_state_json列；封面原图随完整备份和单作品导出迁移，并接受归档Schema及文件哈希检查。

网页、HTTP和MCP共用应用服务。新增稳定工具project_cover_read、project_cover_import、project_cover_set，分别读取封面版本、上传并设置、从已有素材设置或清除；未配置AutoDL时工具数由81增至84。作品权限、封面预期版本、来源作品及来源版本在服务端检查；异步文件准备后再次核对版本，封面设置与幂等回执原子提交。网页复用写入核对机制；回执未知时保留原输入与幂等键，显式重试后重新读取当前封面，避免历史回执复活旧封面。

`pnpm check`通过类型、依赖边界与218项确定性测试，其中包含真实HTTP MCP的封面写入/读取及HTTP重放、权限、并发冲突、回滚、文件校验、旧库迁移及归档迁移。后续补充其他分支共用封面的断言后，7项封面集成测试再次通过。网页构建和差异空白检查通过。

隔离浏览器实际操作验证已有素材选择、上传竖版PNG、更换、清除、重新打开、作品库/概览/侧栏同步，以及设置和上传两种回执丢失后的原请求核对。数据库只有1次上传与3次设置记录，重试未重复提交，原场景候选仍为1项且采用为0。390px和320px下页面宽度分别保持390px、320px，弹窗无横向溢出。首轮发现竖图预览被裁切，修复定位布局后原图完整显示；开发中重建网页使旧测试服务的入口指纹提示更新，重启隔离服务后重新完成正常上传和最终截图。这些早期问题不计作最终通过状态。

[浏览器核对](evaluations/2026-10-21/project-covers/browser-verification.json)、[桌面选图](evaluations/2026-10-21/project-covers/picker-desktop.png)、[手机选图](evaluations/2026-10-21/project-covers/picker-mobile.png)、[概览](evaluations/2026-10-21/project-covers/overview-desktop.png)、[作品库](evaluations/2026-10-21/project-covers/library-desktop.png)留存。截图中的作品和图案均为隔离测试材料；本轮没有为用户正式作品选择封面，没有外部生成或真实客户端自然对话验收。

### 封面功能本机交付

功能源码提交`d40fa1cc`。本机通过发行tgz的npm exec入口完成标准备份升级，版本为`0.1.1-beta.8+cover.20261021.1`，地址仍为`http://127.0.0.1:43123/`。升级前后15张业务表的行数及**原有字段**内容指纹一致，新增封面列保持空值；1部已有作品的封面读取为null，没有代用户指定图片。升级前后视频任务和成片任务均为0，运行中任务为0。保留了更新前数据库备份；没有公开发布npm。

11个已安装网页文件和本轮构建逐字节一致，经正式HTTP地址读取的相同11个文件哈希也一致。准确已安装包复制到隔离实例完成27项安装检查，包含封面原图、封面设置和幂等上传在重启后的读回；双客户端SDK工具目录为90项，核对了新增封面的显式Schema。复用原固定版本FFmpeg，不作为新下载渲染器、真实客户端自然对话或正式浏览器重启后登录验收。

首次直接运行未安装依赖的构建目录CLI因缺少proper-lockfile而在模块载入时退出，没有停止或修改正式实例；随后改用tgz的npm exec入口完成升级。该准备失败不计入通过结果。

[升级回执](evaluations/2026-10-21/project-covers/install.json)、[升级前](evaluations/2026-10-21/project-covers/before-install.json)、[升级后](evaluations/2026-10-21/project-covers/after-install.json)、[网页及HTTP指纹](evaluations/2026-10-21/project-covers/served-web-assets.json)、[准确安装包检查](evaluations/2026-10-21/project-covers/installed-verification.json)分别保留。隔离浏览器实例和安装检查实例均已停止。

## 2026-10-23：导演台、分镜与视频提示词统一工作区

根据用户确认方案，沿用现有颜色 token 和 shadcn/Radix 组件，新增左侧生成段素材池、中央视频监视器、右侧分镜/提示词/输入图检查区与底部导演时间线。“全部视频”使用真实视频缩略图；分集计数区分生成段与可播放结果。生成段可搜索，每段默认展示最新已完成且有原片的结果，主界面不要求选择版本。更新按方案版本、请求创建时间排序；等待、失败和旧任务晚返回都不会遮挡较新的可播放结果。页面在可见时轮询，并在恢复可见时刷新。

当前视频的完整分镜、提示词与参考素材从准确保存方案读取；另设“最新生成方案”页面处理新方案的核对与提交。不能将新方案的提示词或新采用图片混到旧视频旁边。图片通过来源集合、候选、资产及哈希核对；`video_plan_read` 只在原始 H3 图的直接连线能够证明时返回 `imageBindings`。主体只根据提示词 `subject_definitions` 中明确且唯一的 Picture 对应关系展示悬停，不把 Subject 编号或参考数组顺序当作图片编号。人物、场景、道具和输入图支持悬停、键盘聚焦与点击固定预览，原图完整包含而不拆分、裁剪或更改生成参考。

监视器关闭原生控制栏，播放/暂停、整段/本镜、静音按钮独立显示。播放位置由导演时间线定位；分镜缩略图可定位，本镜播放在计划终点停止，整段播放跟随当前分镜更新右侧信息。计划区间不冒充实片识别切点。点击“修改这个分镜”保存准确视频、时间点、分镜区间及修改要求，复用现有幂等反馈服务；填写期间新视频返回也不重定向反馈。AI 客户端根据反馈返修方案，再按原工作流支持的范围生成；本轮未增加内置创作模型或自动将一个镜头拆为生成任务。原有生成校验、续接选择、采用、取消/重试、任务资料与画面检查继续可用。

代码提交 `9966b6a7`、`63ca6949`。全量 `pnpm check` 的类型、边界与243项测试通过；最后调整后类型、9项导演/输入绑定测试、网页构建和空白检查通过。隔离浏览器验证主体1对应图片5、场景图片1、输入图悬停、完整图包含、本镜停在1.49秒、整段分镜跟随、新片自动更新、旧任务晚返回、失败保留原片、反馈草稿跨新结果仍绑定原视频、最新方案独立展示、视频图库，以及1024px/390px无横向溢出。证据见[验证摘要](evaluations/2026-10-23/director-workspace/verification.json)、[浏览器记录](evaluations/2026-10-23/director-workspace/browser.json)、[桌面](evaluations/2026-10-23/director-workspace/desktop.png)、[视频图库](evaluations/2026-10-23/director-workspace/video-gallery.png)、[手机](evaluations/2026-10-23/director-workspace/width-390.png)。截图均使用隔离合成图案，不作为生成质量材料。

本机通过标准备份升级到私有 `0.1.1-beta.9+director.20261023.1`，地址仍为43123。升级前后17张表的行数和内容指纹一致、25项视频任务状态一致，其中1项原有任务仍等待实例开机。17个网页资源在构建、安装目录与登录后的HTTP读取之间哈希一致。正式网页登录成功；只读打开示例作品G2，确认11.541667秒原片、4个分镜、6张准确输入图，等待中的新任务不遮挡原片，人物悬停可显示完整绑定原图。留存[升级回执](evaluations/2026-10-23/director-workspace/install.json)、[升级前](evaluations/2026-10-23/director-workspace/before-install.json)、[升级后](evaluations/2026-10-23/director-workspace/after-install.json)、[网页资源核对](evaluations/2026-10-23/director-workspace/web-assets.json)及[安装后浏览器核对](evaluations/2026-10-23/director-workspace/installed-browser.json)。未提交外部生成、启动收费算力、修改正式作品或采用状态，未公开发布、重装插件或宣称客户端热加载与创作质量验收。


## 2026-10-23：当前片段目录与布局留白修正

按用户截图反馈，默认目录改为本集最近保存的剪辑安排，按编排顺序合并生成段与内部镜头，每段继续自动取最新可播放结果。无编排时保留制作目录，历史任务链接仍可定位；不根据标题或语义规则判定旧稿替换，也不写入采用状态。示例作品由19个历史生成段收敛为当前7段，默认定位最近制作的G2。

播放器与时间线改为独立中栏，长提示词只在右侧滚动，不再撑出中间空白；去掉左侧重复输入图，右侧保留素材展开与悬停。窄屏监视器按16:9显示，桌面七段完整可见。代码 `8f1c8e01`、`37dda810`，14项相关测试、类型、边界、网页构建及隔离浏览器验证通过。最终安装版本 `0.1.1-beta.9+director.20261023.3`，17业务表/25任务不变，17网页文件一致；并发工作流更改未夹带。完整证据与处理过的检查失败见[当前片段与留白修正](evaluations/2026-10-23/director-workspace-latest/README.md)。
