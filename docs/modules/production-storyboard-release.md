# Production Storyboard Continuity, Animatic and Release

状态：Accepted

本模块记录 TASK-0042 实现的预生成连续性账本、受治理的有意偏离、结构化整数帧 Animatic 与 StoryboardRelease。它在不依赖生成 Provider 的前提下，把 TASK-0041 的 current formal Panel/Timing 和 ready ShotPlan 转换为可评估、可发布、可撤销且可供 Media、Audio 与 Post 锁定消费的正式交接。

## 1. 连续性投影与评估

Production Storyboard 是以下对象的唯一所有者：

```text
exact ShotPlan + ShotSequence + StoryboardTimingPlanVersion + PanelVersion
  -> ContinuityEvaluationRun
     -> ContinuityStateSnapshot (entry / exit, declared or Unknown, exact source version)
     -> ContinuityEdge (A exit -> B entry, cut frame, boundary Panel evidence)
     -> ContinuityObligationVersion (equal / compatible / change / unconstrained)
     -> immutable ContinuityEvaluationReport
```

State 是可从正式上游重建的锁定投影，不是第二套故事或视觉事实。场景内全部已声明 continuity dimension 会投影到每个 occurrence；某个 ShotPlan 未声明该维度时形成带 `shot_plan_missing_intent` 来源的 Unknown State。Unknown 永不当作 Pass。`must_change` 未变化是不可偏离的硬失败；`must_equal` 或 `must_be_compatible` 的差异是 warning，只有用户记录锁定 exact report/edge/obligation/Panel evidence 的 IntentionalDeviationVersion 并显式重新评估后，才成为 `intentional_deviation`。

## 2. Animatic 与转场

AnimaticTimelineVersion 与 Post EditTimeline 是不同 Aggregate。Animatic 锁定 current StoryboardTimingPlanVersion 的 rational frame rate，以整数 frame 保存：

- occurrence transition projection：record `[start, end)`、入/出转场帧和 Timing source；
- Panel clip：PanelVersion、ShotPlanVersion、occurrence、source/record end-exclusive 范围；
- typed scratch cue：DialogueLine 或 ShotPlan sound-intent ordinal；
- 可选 active 图片、音频或视频 preview Artifact 的 ID、SHA-256 与 media type。

结构化 transition/clip/cue 才是真源，预览文件不是。创建下一版必须匹配 expected current，保存 parent/current 和 ChangeSet/Impact；旧 Animatic 仍可查询。非 current Timing、越界 Cue、错误 Artifact 类型/状态/摘要或 occurrence 首 Panel 非零帧会在事务写入前拒绝。

当前 Protocol v17 的 dialogue scratch cue 只锁定单个 `scriptDialogueLineId` 和 record frame 区间，可以表达时间重叠，但尚不保存 interruption、same-start、continuation 或 ScriptPerformanceBeat 语义。未来实现必须从 ScriptRelease 的 DialogueFlow 确定性编译这些 Cue，并按 ADR-0018 保持 Storyboard 只拥有覆盖与 Scratch Timing；现有 Cue 不得被解释为已具备完整连续对白模型。

## 3. StoryboardRelease 门禁

发布会重新解析 current formal Panel/Timing 与 ready ShotSequence/ShotPlan，拒绝开放 Draft、stale upstream、failed/unknown/warning Report、非 current Animatic 和不完整 IntentionalDeviation。StoryboardRelease manifest 锁定 exact Delivery/Script/Visual/Directing/Knowledge upstream、Sequence/Item/ShotPlan、Panel、Timing、State、Obligation、Report、Deviation、Animatic、preview Artifact 摘要与 manifest hash。发布会 supersede 旧 current Release；显式 revoke 删除 current binding，但不删除历史 Release。

ContinuityReport、IntentionalDeviation 与 Animatic 的每次正式变化均保存类型化 ChangeSet 和 ImpactAssessment；所有命令保存幂等回执、Audit 与 Outbox。分类、报告或偏离不会自动写入 Story Bible、Visual Bible、ShotPlan 或其他上游事实。

## 4. 持久化与协议

Project migration `0020_project_storyboard_continuity_release` 规范化保存 Report identity/version/current、State、Edge、ObligationVersion、Report item、Deviation identity/version/current、Animatic identity/version/transition/clip/cue、Release/ref/current binding、ChangeSet/Impact、Command receipt、Audit 与 Outbox，并纳入项目包外迁移前完整性备份。公共 Protocol v17 提供六个具名能力：

- `production.evaluateStoryboardContinuity`；
- `production.recordContinuityDeviation`；
- `production.createAnimaticTimeline`；
- `production.publishStoryboardRelease`；
- `production.revokeStoryboardRelease`；
- `production.getStoryboardReleaseWorkspace`。

Main/Preload 严格校验请求和响应，不暴露通用 IPC。Renderer 工作台按场景显示 A-exit / condition / B-entry、Panel evidence、结果、Unknown/硬门禁、偏离解释、Animatic frame clips/occurrence transitions、readiness、manifest 和不可变历史，并只通过上述具名能力写入 Kernel。

## 5. 验证与边界

契约与真实 SQLite 测试覆盖结果矩阵、Unknown、硬门禁、偏离重评、整数帧 clip/transition、typed cue、Artifact 校验、幂等/current/parent、Animatic v1/v2 历史、原子失败、发布/revoke、ChangeSet/Impact、Audit/Outbox、foreign key 与 0020 迁移备份。桌面测试覆盖非法自由字段、六个具名桥接和完整工作台操作。

Packaged Electron smoke 经公开 Protocol v17 从 TASK-0041 正式 Timing 生成 4 个 State、1 个 Edge/Obligation、2 个 occurrence transition、6 个 Panel clip 与 Animatic v1，发布 StoryboardRelease，停止并重启 Kernel 后查询到相同 current release、manifest 和完整 Report/Animatic/Release 历史。打包可通过 `NARRATIVEOS_ELECTRON_ZIP_DIR` 选择已校验的本地 Electron ZIP 目录，避免外部下载不可用时阻断重复验证。

Candidate、post-generation Finding/QA、Workflow/Operation 和显式媒体采用仍不属于本模块；它们由后续生成闭环任务实现。正式 Voice/Audio、Post Timeline、QC 与导出也不由 StoryboardRelease 拥有。
