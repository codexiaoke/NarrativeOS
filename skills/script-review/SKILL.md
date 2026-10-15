---
name: script-review
description: 为 NarrativeOS 的准确剧本版本诊断故事因果、人物认知、对白、场面作用、可演性和生产反馈的上游原因，形成具体返修意见并复查新版。用于评稿、剧本影响成片或局部返修审读；版本恢复用 revision-review，方向研发用 plot-development，具体写作按 storycraft。
---

# 剧本诊断与返修审读

读 [项目约定](../_shared/common.md)、用户目标、已定创作选择及准确原文，固定revision翻页。大纲、片段或目录不能代替未读全文；交付写清覆盖范围。按 [题材与表达](../_shared/creative-routing.md) 选择当前作品适用的方法，不以固定冲突、反转、人物弧或镜长审所有作品。

用 [具体审读与复查](../_shared/creative-review.md) 形成可判断的意见：指出原位置、实际观察/理解、与作品目标的关系、建议及取舍。先分清作者希望这一场发生什么，再看人物为什么说/做、当时知道什么、行动怎样连接前后场。日常、静止和留白可有作用；动作密集和短句不自动好看。

人物或对白机械时结合 [中国人物与对白](../_shared/chinese-character-and-dialogue.md) 读整场：性格是否只剩标签，行为是否反复证明同一结论，人物面对不同对象是否有相处依据，听者有没有自己的反应和事情。把缺少生活联系、对白表达不准与实际表演问题分开；返修不只补口头禅、方言和俏皮话，也不按句句冲突、禁止同意或词频配额审中文稿。

生动表达仍需核对事情前后：已办的事有没有被当作未办，熟人为何互问共有常识，提出的条件是否真的取得回应。故意装不懂、反悔或没说定可以有戏，须有具体依据，不能以“生活就这样”掩盖因果缺口。新增亲属与重大往事还要对照已定关系，不能在随口一句中改变作品事实。

来自视频的反馈要沿“原文—分镜—实际输入/提示—实片—剪辑范围”追因。剧本主动写长过程、复杂接触或声音先入时审读其作用；模型漏执行关键动作时不能反推原剧本必然无效。沿 [场面与生成](../_shared/short-drama-craft.md) 与 [表演/剪辑比较](../_shared/performance-and-editing.md) 提出局部有实质差异的方案。

保留有意义的行为关系，尤其是前后呼应的物件、动作和回应；不能为方便生成删掉关键表达，或因上一版保留过就将所有原句永久冻结。用户已授权改稿时组合storycraft落实指定范围；只让审读时保存意见或交付比较，不自动改重大情节、关系或结局。需要方向试验时按 [关键场面试写](../_shared/development-trials.md) 控制范围，不从评稿扩写整季。

`creative_review_save`以实体的实际contentRevision或镜头/sequence版本为target，记录goal、coverage与准确blockRef/excerpt；expectedReviewRevision从`creative_review_read`取得。AI意见与用户判断分开。取舍需真实授权；改稿完成后才用`creative_revision_save`关联准确新版本，`creative_recheck_save`逐项复查，并记录新问题。工具字段见 [契约参考](references/contracts.md)，保存按 [恢复约定](../_shared/persistence.md)。

语义判断由当前客户端及用户完成，不新增软件评分/门槛或内置评审模型。自己审自己的稿可以发现遗漏，但不称独立读者意见；格式、图谱引用和保存成功不证明故事质量。现实事实需要时组合creative-research，长期状态/伏笔组合serial-creation，原文改编组合novel-adaptation；普通局部改字不强制加载全套技能。
