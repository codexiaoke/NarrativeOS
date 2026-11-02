# 专业编导资料与适用边界

在需要解释技能方法的专业依据时阅读。本页是方法摘记，不是剧本模板；以下作者观点经过转述，不代表所有题材的最佳实践，也不是 NarrativeOS 成片质量已通过的证据。原创试写与资料中的作品分开。

## 情感关系：具体行为与人物基础

[影视独舌对曾庆杰的《招惹》访谈，2023-04-25](https://www.sohu.com/a/670127943_116162)：关系推进与具体互动承载吸引，亲密情节要依人物关系成立，不能由预先指定的集数决定。剧本需要说明希望通过表演和调度产生的效果。

迁移到情感戏时，用已有关系解释一次靠近与回应。受访作品的形态和片长与单次 AI 视频不同，不照搬镜头密度或拍摄参数，也不把某个经典动作当通用心动符号。

## 家庭：具体生活与不同的爱

[人民日报《三问微短剧创作》，2026-05-14](https://paper.people.com.cn/rmrb/pc/content/202605/14/content_30156789.html)：采访讨论了让家庭感情通过生活展开、人物与年代经验结合，以及创作形式区别于缩小长剧的问题。它支持题材方法分开，不支持家庭戏必须慢或必须温情。

[南方人物周刊对杨荔钠的《妈妈！》访谈，2022-10-12](https://static.nfnews.com/content/202210/12/c6971470.html)：导演解释了母女相处中的尊重、独立和日常仪式，也谈到她在不同作品里处理关系的差异。

迁移时关注这家人的相处方式、实际分工与尊严，不把人物当抽象母爱。访谈是作者对特定作品的解释，不据此推导家庭应该采用唯一关系模式，也不把疾病剧情当必备催泪手段。

## 文艺表达与改编：形式由作品生长

[文汇网／文学报对万玛才旦的专访，2019-09-01](https://wenhui.whb.cn/third/yidian/201909/01/286984.html)：他谈到内部张力、人物在叙事中逐渐显露，以及小说改电影时重新选择叙事轻重和影像表达。把小说分段加拍摄格式并不等于完成剧本。

迁移时通过具体观看经验组织文字与声画，文学原文的优势未必需要逐句保留。少用音乐、偏写意等个人选择不能升格为统一禁令；艺术表达不天然等于慢、悲伤或难懂。

## 导演与剪辑：表达落实到场面

[湖北省文联／省影协青云训练营报道，2026-05-19](https://www.hbwy.org.cn/c/2026/05/19/141051.shtml)：周新霞、袁媛等课程介绍涉及剪辑思维、信息取舍、电影气质和创作表达。这里使用的是公开课程报道，并非完整讲义。

迁移时比较入场、出场、视点和声音的选择；省略与沉默都应联系具体观看目的，不用统一剪辑公式。专业经验指导提案，实际 AI 动作、对白、声音和切点仍需分别验收。


## 连续性、场记与声画剪辑

以下公开资料于 2026-10-08 核对。来源要点与 NarrativeOS 的具体应用分开；空间草图、阅读本子的例子和生成顺序是本项目的应用推导，不是来源原句。

- [Tom Barrance：Continuity — Shoot and Edit so your Movie Makes Sense](https://learnaboutfilm.com/film-language/sequence/)：电影教育者的直接教学资料，介绍动作接切、空间建立、轴线、视线匹配、主观镜头与连续声音。应用于判断相邻镜头能否被理解为同一行动与空间；不把轴线或机位角度变成软件强制阈值。
- [ScreenSkills：Script supervisor skills](https://www.screenskills.com/skills-checklists/scripted-film-and-tv/script-supervisor-department/script-supervisor-skills/)：行业岗位能力清单，强调排练计时、镜头覆盖、动作与情绪连续性，以及对白、道具和视线的记录。应用于区分计划状态与实拍状态、保存跨镜头所需事实；“已记录”不表示画面已符合记录。
- [Adobe：Perform J cuts and L cuts](https://helpx.adobe.com/in/premiere/desktop/edit-projects/trim-clips/perform-j-cuts-and-l-cuts.html)：官方剪辑文档。J cut 让后镜声音先进入，L cut 让前镜声音延续到后镜画面。用于让观看对象与说话人不必同步切换；这是剪辑方法，不证明当前生成模型或导出器已经实现独立音画入出点。

实践入口见 [调度与预演](director-staging.md)。专业方法由外部客户端结合作品运用，不新增内置导演、自动语义判定或统一节奏评分。

2026-10-22导演台调研补充：[ASC机位与调度](https://theasc.com/article/shot-craft-where-do-you-put-the-camera/)用于先排演完整场面再选机位；[Adobe动作接切](https://www.adobe.com/creativecloud/video/hub/ideas/what-is-continuity-editing-in-film.html)说明动作中切镜可以成立，不等于必须跨采样分组。社区实现分别参考[seesee H3 Director固定版](https://github.com/seesee75-commits/ComfyUI-MiniMaxH3-Director/tree/fc74efe63a22636cfdc6100e997d25407935f1cf)的预览/执行共用编译路径，以及[Motion Director固定版](https://github.com/j955229/ComfyUI-MiniMax-H3-Motion-Director/tree/f99390645533c0993a8914f2585d7199ebc3e8e2)对上下文、新内容和导出的区分。这里借鉴核对方式，不安装节点、不替换用户工作流，也不把社区功能称为官方质量保证。

## 估时表演与返修的应用依据

2026-10-22重读下列原文后，将方法落实为 [估时与表演](timing-and-performance.md)、[道具站位接续](continuity-workshop.md)、[返修复查](revision-workshop.md) 三个原创练习。样例秒数、人物和操作路径由本项目设计，未经生成验证，不是来源给出的标准答案。

- [ScreenSkills 场记岗位清单原始PDF](https://www.screenskills.com/media/7610/final-jd-script-supervisor-110523.pdf)，第1–3页：预估场次后用演员读本修正，并记录拍摄中的对白、动作、道具、视线与真实取用时长。用于区别估计、实际表演、剪辑范围，不提供中文每字秒数公式。
- [BFI／剧本编辑 Jessica Jones：Writing tips from the top](https://www.bfi.org.uk/features/writing-tips-from-top)，2024-03-05：短片中信息互相争抢、过量对白和观众能否接收到意图需要返修审读。用于诊断“语速快但剧情停住”，不推导旁白必须删掉或回忆必须短闪。
- [刘震云、张英：《写作向彼岸靠近》访谈，中国作家网转载《作品》](https://www.chinawriter.com.cn/n1/2022/1118/c405057-32569482.html)，页面署期2022-11-22：从人与人的交往及日常说话认识语言，区分小说与电影的容量。用于写具体接话和对象，不能据此把中国人物统一写成寡言或相同方言。
- 仅H3任务参考 [MiniMax H3 base 官方指南](https://github.com/MiniMax-AI/MiniMax-H3/blob/main/skills/h3-prompt-writing/references/base-en.txt)与[ref 官方指南](https://github.com/MiniMax-AI/MiniMax-H3/blob/main/skills/h3-prompt-writing/references/ref-en.txt)核对其说话人、声源及跨切对白格式；不把这些标签用于Seedance等其他模型。方法不证明精确倍率、切点或闭唇必定执行，图片仍遵守项目独立资产边界。

连续性空间与J/L cut的直接依据沿用上一节的Tom Barrance与Adobe原文，本轮已重读。实际工具是否支持独立音画安排另行核对，不把专业剪辑能力写成软件已经提供的能力。

## 多人生成、覆盖与联合核对的应用依据

2026-10-22补充调研，落实为 [复杂场面](ensemble-staging-workshop.md)、[多人身份](multi-character-workshop.md) 和 [声画证据与输入核对](generation-readiness-workshop.md) 的原创前后对照。例中的人物、台词、拍法与候选都是本项目推演，不是实测效果。

- [Phantom作者论文，arXiv v2，2025-04-10](https://arxiv.org/html/2502.11079v2)，引言、3.3、4.2节：讨论相似主体描述带来的混淆，并将文本跟随、主体保持与视频质量分开评价。这里仅借用诊断维度；不能把其模型条件、参考数量或成绩转成所选模型的限制，也不安装论文模型或提示增强服务。
- [ASC／Jay Holben，Where Do You Put the Camera?](https://theasc.com/article/shot-craft-where-do-you-put-the-camera/)，2020-01-26：从表演、空间和观看意图选择覆盖，排练可以改变原机位方案。用于把无关运动换成清楚的行动关系，不推导群戏必须少人、静态或固定镜数。
- [ScreenSkills场记岗位原始清单](https://www.screenskills.com/media/7610/final-jd-script-supervisor-110523.pdf)，第1–3页：把故事时点、装造、道具、视线及已有拍摄资料一起核对。用于相容版本与实际续接范围审读，不以文件齐全代替质量判断。
- 仅H3任务使用MiniMax官方 [ref指南](https://github.com/MiniMax-AI/MiniMax-H3/blob/main/skills/h3-prompt-writing/references/ref-en.txt)的主体／来源／声音标签与 [base指南](https://github.com/MiniMax-AI/MiniMax-H3/blob/main/skills/h3-prompt-writing/references/base-en.txt)的声源格式。Seedance按 [对应版本指导](seedance-video.md) 成文；语义一致性、正确绑定、格式与实际结果各自验证。

上述资料没有提供本项目的实测失败率，也没有证明改成某个镜数就能避免变脸。具体输入和拍法取舍由当前客户端判断，软件继续只校验正式类型、引用、文件与版本；真实效果按准确原片和原声复查。
