# 多人物怎样不混成一个人：同款工装的两位师傅

多人变脸、服装互换、出画再入画换人，或参考身份不清时读本例。人物多只是需要审查的条件，不能据此宣布必然失败。先分清参考图自身不一致、图文绑定错误、拍法难辨认与模型在输入正确时仍执行失败。下例承接 [活动室收椅子](ensemble-staging-workshop.md)，所有图像观察是教学假设，实际工作必须查看真实原图。

## 两人穿同款工装，也要保留两个人

假设原设定及获准参考已明确：罗叔约五十岁，较宽方脸、短寸、鬓角有灰、肩背较厚；老余四十多岁，较长脸、黑色侧分短发、身形较瘦。两人都穿同款蓝灰工装，无需为方便生成改成一红一绿，也不临时给人加痣、疤或眼镜。

身份沿用人物和造型的正式引用。Subject是本次提示里的可见主体，Picture是该工作流中的实际图片来源，S编号是本次发声顺序；三者不是同一套编号。改上传顺序或导演台片段后须按实际映射复核，跨任务的同一个S1也不能证明是同一音色。

## 改前与改后要落到具体输入

| 实际需要区分的情况 | 改前的处理 | 改后的处理 |
| --- | --- | --- |
| 假设罗叔设定板的大脸是方脸，右侧全身却像老余 | 文件叫“罗叔”，所以直接使用 | 核对左侧大幅正面脸部特写与右侧正侧背完整全身的身份、体型和装造。冲突先在已有素材返修授权内修成同一个人；提示不能同时要求忠于两张不同的脸 |
| 假设实际槽位2是老余、槽位4才是罗叔，旧提示恰好相反 | 照上传顺序称Picture 2为罗叔 | 从真实工作流索引追到准确candidateRef/assetRef及原图，修正绑定或来源描述；不得只改文件名，需同步被拼接的全部有效字段 |
| 两人都被写成“穿蓝灰工装的中年男人” | 加一句“不要换脸” | 每人用原图中已确认的脸型、发型、体型说明身份，再各自绑定此刻的动作。不是把所有细节抄进每句，也不能仅用制服颜色识人 |
| 反打后“左边那个”成了另一人 | 按画面左右重新分配Subject或说话人 | 身份标签保持不变，更新画面位置和目光关系；位置变化不产生新身份 |
| 罗叔绕过老余，被遮住后重新出现 | 只查开场与最后一帧 | 看遮挡前、重现时及其后连续范围，分别核对脸、衣服、动作归属。看不清就写未知，不能从蓝灰工装推定是罗叔 |

人物默认设定板仍是**同张图左侧脸部特写＋右侧正侧背完整全身三视图**，左侧指画布位置。先检查四视图确实是同一人，再检查他与同场其他人是否被画成近似复制。只凭图片名称、提示词写过或“已采用”不能代替此次适用性审看。风格、年代和已定外貌不因这次排错被擅自修改。

## 一组提示前后对照

改前：

```text
Two middle-aged men in blue-grey uniforms stand in the room. The man on the left asks a question. After the reverse shot, the other man makes space. Keep their identities consistent.
```

改后局部示例。以下仅假设**本次实际槽位已核对**，Picture 2确实是罗叔，Picture 4确实是老余；不可照抄这些编号创建素材引用：

```text
<Subject 2> is Luo from <Picture 2>, with the approved broad square face, close-cropped hair greying at the temples and sturdy build, wearing the same blue-grey work uniform shown in that sheet.
<Subject 4> is Yu from <Picture 4>, with the approved longer face, dark side-parted short hair and slimmer build, wearing his approved blue-grey work uniform.

In the south-side view, <Subject 2>, Luo, is beside the north window row with his right hand on the chair back. He looks toward Xiaolin and replies as <Subject 2> (S2): <d>[Chinese] 不是说都收吗？</d> <Subject 4>, Yu, remains near the south storage rack, with empty hands, and does not speak. When Ajuan approaches the rack carrying the folded chair, Yu steps aside to clear its placement area. Luo remains by the window row; neither man exchanges places or costumes.
```

S2成立的前提是小林此前已作为S1发声；只有这两位师傅的独立片段应按本次完整发声顺序重新核对。老余不发声就不分配说话人号。完整H3结构和切点仍按官方对应模式，这段只展示身份、位置、动作怎样对应。

此拍法保留两位师傅同场，也暂不安排他们相互穿行。如果剧情必须两人交叉或误认，不能为锁脸删掉事件；比较有辨认依据的侧面覆盖、连续可追踪的移动，或在同次任务内安排更清楚的切点。不要求人物始终正面、不许转身，也不能靠把关键脸永久藏起来声称身份已稳定。

## 三类结果分别修

若参考图自己变脸或图文映射串了，先修输入；若参考与文字一致但拍法无法让观众分清谁做了什么，修覆盖；若输入与拍法已清楚，实片仍把两人合成一张脸，就记录该候选的身份执行失败，不能编造槽位错误来解释。

检查实际范围中每位人物的脸、体型、发型、装造与动作归属，尤其是转身、遮挡、切镜与再次入画处。与本人的正式原图和同场另一个人分别比较；不能因为两个人都“像个工人”就通过。几张静帧只能支持这些时点的外观观察，连续身份、声线和口型另看原片与原声。

没有可核对原图时指出缺哪张；没有可听原声时只下视觉结论。重复失败沿 [返修复查](revision-workshop.md) 准备新的可检验改动，不自动训练模型、加LoRA、换采样器或改用户API图。生成前将这份对应关系与最终文本、续接实际状态放在 [同一轮核对](generation-readiness-workshop.md#生成前把三份材料放在一起) 中。
