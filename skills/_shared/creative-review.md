# 对具体稿件审读、返修与复查

用于用户要求评稿、定位拖沓、比较修改效果或接续已保存意见。先读准确原文、已定目标和本轮授权，选择适用题材方法。中文人物与场面以 [中国人物与对白](chinese-character-and-dialogue.md) 的生活、关系与语言判断为依据，结合 [局部对照](chinese-writing-examples.md) 比较实际差异；不套固定冲突、反转、台词长度或创作分数。

## 让意见能被判断

说明实际看到的内容、理解或感受，以及与作品目标的关系。例如“这三句都在解释已经展示的欠款，争论后双方仍按原计划做事”，比“张力不足”更能指导修改。对感受或偏好标明判断者，不能声称观众一定弃剧。类别 observation/understanding/craft/preference/execution 可由客户端或用户选择，服务不自动分类。

慢的问题分别检验：事件重复、行动无结果、对白再次解释、人物回应缺失、调度等待、揭示顺序，或实际模型把动作拉长。不要在未读稿、未看实片时选定原因。允许停留、沉默与日常动作有观看价值；爽感、情感、家庭和文艺的依据随作品变化。

建议说清改哪一处、希望改变什么体验、可能失去什么。需要时给局部前后文本或可比较选项，不以换形容词冒充返修。重大情节取舍先讨论；已有局部修改委托就完成范围内改稿，不让用户再批准每句话。允许不同意见并存，接受/暂缓/拒绝不等于正文已改。

## 用准确版本保存

只有用户允许记录时使用下列工具，完整输入见各技能自带的契约参考：

- creative_review_read：分页读意见、取舍、返修及复查。revision 用于 expectedReviewRevision，catalogVersion 与 nextCursor 用于翻页；稿件或审读变更后重新读取。current 只表示记录针对的对象版本仍是当前版本，不能代替关联上下文或质量判断。
- creative_review_save：target.kind=entity 时传实际 entityRef 为 ref，以及 context_read 返回的 contentRevision；镜头/剪辑分别 kind=shot/sequence、ref 和实际 version。goal、coverage 说明本作目标和本次阅读范围；issues 记录 observation、basis，可附 suggestion、blockRef 和准确 excerpt。未读完整作品不能写“全季审稿”。
- creative_review_decision_save：对 issueRef 保存 accept/defer/decline 和真实理由，允许后来调整取舍并保留历史。AI 的判断保存 AI 来源，用户选择须来自实际回答；不能用未回答的默认预选填写用户接受。
- creative_revision_save：先通过 changes_commit、shot_save 或 sequence_save 完成授权修改，再关联同一原稿版本的 issueRefs、准确新 target 和 changes。一次记录指向同一对象，新版与原版不同；不把整集意见强塞进另一场的返修记录。该工具自身不改稿。
- creative_recheck_save：用 revisionRef 对准确返修版本逐条填写 resolved/persists/uncertain/not_checked、observation，并记录 newConcerns。部分复查可以；没检查的其他问题不补成已解决。旧版复查不能自动给新稿继承结论。

保存成功后回读引用和记录。用户只要对话点评时可直接给意见，不强迫建立一套记录。已接受的建议在本轮授权下落实；记录取舍本身不会自动授权正文、媒体生成或采用。

## 复查修改带来的实际差别

读原位置和新位置，回答原问题怎样变化、是否仍存在、有没有引入动机/空间/连续性或题材表达的新问题。找不到证据时保留不确定。写作模型自己复查可以发现遗漏，但不能冒充独立读者意见或真实观众测试。需要用户反馈时给清楚的版本对照及具体问题，避免只问“满意吗”。

文本、分镜预演与视频分别检查。静帧不能证明动作发生，文字对白不能证明声音自然，格式正确不能证明模型准确执行。稿件判断由当前客户端 LLM 与用户完成；软件只做权限、版本、引用和事务等技术检查。
