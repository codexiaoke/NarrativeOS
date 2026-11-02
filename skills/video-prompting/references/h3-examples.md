# H3 原创示例：完整结构与不同观看目的

仅用于已确认MiniMax H3及其实际模式的任务；不是Seedance的格式或示例。

按本轮用途阅读。以下均为假设的原创场面，未导入真实素材、未写入用户作品、未提交生成，也没有通过实片验收。完整示例明确使用项目默认的1.5×生成节奏，用户明确指定的速度可覆盖；片长和切点仍是本例估时，不能按倍率机械折算所有作品。示例的动作、时长和镜头数由这一场假设决定，不能复制成全题材规则。

## Ref2VA：完整六秒多镜头示例

前提：用户已提供一份一次采样接收完整 Ref2VA 提示的 API 图，有匹配的三张有效参考。Picture 1 是成年女主的独立3D人物三视图，Picture 2 是成年长老的独立3D人物三视图，Picture 3 是同一院子的无人场景基准。它们提供身份／装造／环境，不是首帧；没有音频参考。原场面已授权可靠能力“跪着还”与拿回玉牌的动作。实际使用前必须改成真实素材和正式原句，不能凭这份假设创建参考记录。

```text
subject_definitions:
<Subject 1> is the young adult woman in <Picture 1>, with a round face, dark hair tied in a high bun, a lavender tunic, and a narrow cloth belt. The image provides her identity, costume, and stylized 3D appearance.
<Subject 2> is the older man in <Picture 2>, with swept-back grey hair and a dark teal robe. The image provides his identity, costume, and stylized 3D appearance.
<Subject 3> is the courtyard in <Picture 3>, retaining the stone paving, low wooden gate, and stone plinth. The image provides the environment rather than a target frame.

summary:
[reference generation] In <Subject 3>, <Subject 2> refuses to return a jade badge. <Subject 1> commands him to return it while kneeling, then accepts the badge and passes him. The six-second video follows the characters' reference identities and the courtyard environment without copying a reference pose or adding a reference soundtrack.

retention_analysis:
<Subject 1> (appears in [Shot 1], [Shot 2], [Shot 3]): fully_preserved - her identity, dark hair, lavender tunic, belt, and stylized appearance remain consistent while her actions change.
<Subject 2> (appears in [Shot 1], [Shot 3]): fully_preserved - his identity, grey hair, teal robe, and stylized appearance remain consistent while his posture changes.
<Subject 3> (appears in [Shot 1], [Shot 2], [Shot 3]): fully_preserved - the same courtyard structures and spatial relationships remain present.

detailed_description:
The video uses stylized 3D CG matching the character references, with rounded facial forms, softly shaded matte surfaces, and diffuse daylight. The entire scene follows an overall 1.5x playback pace for both physical action and spoken dialogue, with clear Mandarin articulation, consistent voice pitch and timbre, and synchronized speech and movement. Each shot fills the video frame with a single coherent view of the same courtyard.
[Shot 1] A medium two-shot frames <Subject 1>, the lavender-clad woman with her dark hair in a high bun, on the right and <Subject 2>, the grey-haired man in his dark teal robe, on the left. They face each other beside the stone plinth in <Subject 3>. The wooden gate remains behind them. The man already holds one small jade badge in his right hand; the woman's belt is empty. The camera stays level and still, keeping the badge visible between them. <Subject 2> (S1) speaks in a low, dry older male Mandarin voice at a direct conversational pace: <d>[Chinese] 你也配？</d> He closes his fingers around the badge as he finishes. The woman watches his hand instead of looking toward the camera, and the exchange moves directly into her response.
[Shot 2] At 00:01.600, the camera cuts to a medium close shot of <Subject 1>, preserving her face, bun, lavender collar, and position facing screen-left toward the man. The stone paving and gate of <Subject 3> remain behind her. <Subject 1> (S2) replies in a clear young adult female Mandarin voice with firm, brisk delivery at the same accelerated pace: <d>[Chinese] 跪着还。</d> She indicates his badge-holding hand with one open palm while speaking. Her gaze stays directed at him; the camera remains static, and the next view shows the immediate result of her command.
[Shot 3] At 00:03.400, the camera cuts back to the same side of the courtyard, framing both characters and the badge. <Subject 2> drops onto both knees on the paving and immediately offers the same badge in both open hands. <Subject 1> takes it with her right hand and reattaches it to her own belt in one natural movement. The man's hands are visibly empty after the transfer. <Subject 1> (S2) says in the same clear voice, <d>[Chinese] 谢了。</d> while passing beside the kneeling man toward the gate. The shot ends on the completed transfer and her continuing movement, keeping the returned badge visible at her belt. Cloth moves audibly with her stride; the paving, gate, and lighting stay consistent.

overall_soundscape:
Quiet courtyard air continues throughout, with the soft movement of robes, a brief jade contact sound during the transfer, and footsteps on stone.

non_diegetic_music:
N/A
```

这里 Subject 2 先说话，因此是 S1；Subject 1 是 S2。没有上传声音，文本没有捏造 Audio。三张身份／环境图片仅在各 Subject 的来源中引用，没有额外当作必须复制的首帧。六秒是估计目标，台词、切点、跪下与交接都还需实测；正文中的倍率与动作完成并不保证模型执行。

## T2VA：只有文本的一次连续动作

假设用户希望约四秒、无对白的明亮3D奇幻动作：画面中的成年邮差借助既定风能力把信送进门缝。没有提供任何参考，不能定义 Picture、Video 或 Audio。

```text
integrated_multimodal_description: [Shot 1] Bright stylized 3D CG. The scene follows an overall 1.5x playback pace with continuous physical movement and synchronized action sounds; there is no speech or singing. A medium side view frames an adult courier in a pale blue coat beside a closed wooden door. He releases a folded, unmarked envelope from his hand and directs a small gust toward the gap beneath the door. The envelope slides across the dry doorstep and passes completely through the gap. The camera remains static and keeps his hand, the envelope, and the door gap visible during the action. He lowers his hand once the envelope is inside, completing the movement at the same accelerated pace.

overall_soundscape: A short gust moves the courier's coat, followed by a light paper scrape across the doorstep. Quiet street ambience continues underneath.

non_diegetic_music: N/A
```

这份完整三字段文本只适用 T2VA。实际使用独立人物、道具和无人场景时，按 Ref2VA 完成六字段和真实编号；不随意补图片标签，不切换到 I2VA 等关键帧路线，也不输入人物构图或视频抽帧。

## 情感：双方回应，不只慢慢靠近

假设已知人物喜欢彼此但尚未确认关系，Subject 1 是先发声的成年女性，Subject 2 是成年男性，图像仅提供身份。下面是 Ref2VA 的逐镜片段，使用时须结合真实参考完成其余字段，不是可直接提交的完整提示。

```text
[Shot 1] A medium two-shot frames <Subject 1> and <Subject 2> beside a café table. <Subject 1> (S1) slides her cup beside his and asks in a clear adult female Mandarin voice, <d>[Chinese] 下次还坐这里？</d> while looking toward him. <Subject 2> (S2) pulls the opposite chair aside, leaving space next to his own, and answers in a warm adult male Mandarin voice, <d>[Chinese] 坐这边。</d> She moves into the offered place as he shifts his bag out of her way. Their replies and actions overlap naturally; the camera keeps both responses visible.
```

重点是邀请、回应与允许靠近。是否保留最后的相处停留来自本场情感需要，不以强吻、凝视时长或必须快切判断甜感。

## 家庭：生活行动承载分担

假设 Subject 1 是母亲，Subject 2 是成年女儿；这一场只让母亲发声。下面同样仅为逐镜片段，不能拿身份引用代替完整六字段或真实空间核对。

```text
[Shot 1] A medium shot keeps <Subject 1> and <Subject 2> beside the kitchen sink. <Subject 1> (S1) reaches for the next dirty bowl and says in a calm middle-aged female Mandarin voice, <d>[Chinese] 你去歇着。</d> <Subject 2> takes the bowl before it enters the water, places it in her own washing area, and moves a dry stool within her mother's reach. The mother notices the offered stool and sits while her daughter starts washing. The camera stays at their working height, showing the change in who is doing the task. Running water and ceramic contact remain audible beneath the line.
```

没有把沉默女儿分配成 S2，也没有用病危、哭泣和配乐替代接手动作。人物如何理解这个动作仍取决于正式关系史。

## 文艺：让光线与声音形成感知

假设 Subject 1 是一间已确认的裁缝店环境，Subject 2 是成年裁缝，无对白。它们的定义、来源与保留关系需要在实际六字段中补齐。

```text
[Shot 1] A static medium view looks from the worktable toward the window in <Subject 1>. <Subject 2> hangs a yellow cloth across part of the window, changing the light on his hands without changing the scene into a different location. A bicycle bell sounds outside, from below the window. He briefly touches the two handles of his closed scissors together, echoing the rhythm, then returns to threading his needle. The camera remains in the room; the cyclist is heard but never shown. Fabric movement, the distant bell, and the small metal contact are separate audible events.
```

作品可以轻盈、留白且不解释感受；没有画外人声就不用 voiceover 标记，也不补人生金句。需要多久才能感到声画联系由本场及实片判断，不统一写 slow motion。

## 有真实参考音频时的差异

只借声线，实际槽位核对为 Audio 2、目标人物是 Subject 1 且首先发声时，定义可写：

```text
<Audio 2> is the voice-timbre reference for <Subject 1> (S1).
```

summary 在实际任务类型上补 audio reference，retention_analysis 对该 Audio 使用 reference；逐镜正文说明此人的新台词使用该声线，不把样本中的旧句、背景音乐和静音复制进场面。样本是视频的启用音轨时，其 Audio 编号仍需独立核对，不能把 Video 1 自动叫成 Audio 1。

这些修改还不是完整音频条件方案；没有真实样本或图不支持该条件时不添加引用。若要求实际信号复用，应按官方复制关系和工作流能力另写，不将声线参考改称整段音轨锁定。
