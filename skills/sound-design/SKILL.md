---
name: sound-design
description: 为 NarrativeOS 具体场面设计和审读环境声、物理音效、音乐、声音视点、声画接续与混音层次，并安排已有真实音轨。用于声音空间、音效不跟动作、音乐遮对白或后期声音问题；声线与对白表演用 voice-performance，不自动配音、分轨或替换H3原声。
---

# 声音设计与混音安排

读 [项目约定](../_shared/common.md)、场次、准确镜头/sequence与已授权声音选择；已有素材需要审看时再取对应原声。按 [声音层次与实际能力](references/soundscape-and-mix.md) 将声音组织为观众此刻的听觉经验；不能为每句对白机械添加音效或用音乐代替剧情。

明确声音来自哪里、谁能听见、与哪个接触/信息事件对应，以及它怎样跨镜头继续。对白的对象、声线与表演组合voice-performance；画面切点组合film-editing或shot-planning，共用同一正式方案，不另排一套声画顺序。

原生生成需要的声音写进真实模型提示，H3按video-prompting及对应官方模式执行；只有实际启用音频条件才定义Audio引用。没有独立声部/参考能力时，不称已锁声线或能单独调低某个原声音效，不新增节点/工作流或隐含TTS。

现有`sequence_save.soundCues`记录声音设计，不产生声音文件；`rehearsal.audioClips`使用真实已导入音频用于预演；`postProduction.audioOverlays`与`originalAudioGain`仅按当前契约安排实际后期。没有相应资产/处理能力时交付明确的制作需要与未完成部分，不冒充已混音。参数查 [契约参考](references/contracts.md)，素材来源及保存按 [提交与恢复](../_shared/persistence.md)。

审看原声应覆盖完整发声/接触及跨镜范围。`video_inspect`能返回原声WAV，宿主没有可听输入时明确尚未试听；可以保存用户听音反馈，但不用ASR、波形或有音轨代替声音判断。同步需连看画面与原声，单独试听或静帧均不证明口型/音效同步。

反馈用`video_feedback_save`记录准确时间与声源/层次差异，已有返修授权再关联准确新方案/候选复查。默认保留H3原生声画；变速、配音、替换音轨、声部分离或后期处理遵循用户现有委托，不因启用本技能自动授权。最终声音、字幕、技术响度和故事效果分别验收，不用统一LUFS/节奏评分放行作品。
