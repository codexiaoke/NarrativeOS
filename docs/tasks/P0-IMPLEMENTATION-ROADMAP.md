# NarrativeOS P0 全流程实施路线

状态：Accepted

本文只排列尚未实施的 P0 生产主链任务。TASK-0001～TASK-0029 已完成，其编号、名称、验收证据和历史文件保持不变；TASK-0028 与 TASK-0029 的架构设计成果由后续新编号实现，不复用或改写旧 Task。

## 1. 最终目标

交付一条可在打包态 Electron 中运行并自动验收的本地生产链：

```text
创建项目
  -> 锁定 Ontology
  -> 建立时态故事事实、认知与披露
  -> 编写并发布结构化剧本
  -> 发布 Visual Bible
  -> 完成导演设计和手工分镜
  -> 执行受控生成并显式采用候选
  -> 生成/采用 VoiceTake
  -> 组装 Timeline 与字幕
  -> 技术 QC
  -> 本地导出
```

最终 E2E 必须使用公开 Renderer/Preload/Main/Kernel 契约完成业务流程，不直接写数据库，不把外部执行成功当作业务采用，也不使用 React Store、ComfyUI 队列、Graph/Vector 投影或导出文件作为项目事实真源。

## 2. 冻结的开发顺序

### M1：Narrative 语义与剧本发布

1. TASK-0030：Narrative Ontology Release 基础（已完成）；
2. TASK-0031：时态 Narrative Knowledge Graph（已完成）；
3. TASK-0032：角色认知与观众披露（已完成）；
4. TASK-0033：PlotThread、DramaticObligation 与剧情契约（已完成）；
5. TASK-0034：结构化剧本 Scene/Beat/DialogueLine 工作台（已完成）；
6. TASK-0035：DeliveryBriefRelease、ScriptRelease 与依赖影响（已完成）。

### M2：视觉、导演与手工分镜

7. TASK-0036：VisualClassificationVersion（已完成）；
8. TASK-0037：Visual Bible、Look 与连续性绑定（已完成）；
9. TASK-0038：导演术语、Rule DSL 与 RulePack Release（已完成）；
10. TASK-0039：DirectingProfile、戏剧分析、Staging 与 Coverage（已完成）；
11. TASK-0040：ShotPlan、ShotSequence 与镜头生产合同（已完成）；
12. TASK-0041：手工分镜工作台与 Panel/Timing（已完成）；
13. TASK-0042：连续性账本、Animatic 与 StoryboardRelease（已完成）。

### M3：受控生成闭环

14. TASK-0043：Workflow Catalog、Capability 与安全注册（已完成）；
15. TASK-0044：Durable Operation 与 ComfyUI Adapter；
16. TASK-0045：单镜头图片/视频 Candidate；
17. TASK-0046：Candidate 比较、QA、采用与重新生成。

### M4：音频、粗剪与交付

18. TASK-0047：连续对白语义、ScriptPerformanceBeat 与 DialogueFlow（已完成）；
19. TASK-0053：Storyboard DialogueFlow Coverage 与 Scratch Timing 编译；
20. TASK-0054：DialoguePerformancePlan、VoiceProfile 与发音计划；
21. TASK-0055：VoiceTake Candidate、QA、显式采用与 AudioRelease；
22. TASK-0048：最小 EditTimeline、Clip 与字幕；
23. TASK-0049：技术 QC、Delivery Contract 与本地导出；
24. TASK-0050：项目归档、恢复与完整重放清单；
25. TASK-0051：P0 打包态全流程 E2E 与发布门禁。

## 3. 执行规则

- 每次只激活一个单一目的 Task；存在明确独立性时才并行只读分析，数据库迁移、架构决策和最终验收保持串行；
- 每个 Task 编码前完成上游设计就绪检查；未决事实所有权、稳定身份、版本或兼容语义时不得落 Schema 或公共 Contract；
- 每个 Task 必须包含适用的领域模型、Command/Query、运行时校验、持久化 migration、Audit/Outbox、contracts、UI、测试和文档，而不是创建空模块；
- AI、抽取、检索和外部执行结果只能形成 Proposal/Candidate；只有拥有上下文的 Command 可以采用为正式事实；
- 每个完整切片单独提交，永不修改已提交 migration，永不使用 `--no-verify`；
- TASK-0051 不替代各切片测试，只负责证明所有正式版本、依赖、采用和导出能够通过真实公开边界连成完整流程。

## 4. 阶段门禁

- M1 结束：存在锁定 Ontology 和 StoryBaseline 的 ScriptRelease，可回答带证据的时态、认知和剧情契约查询；
- M2 结束：不依赖生成 Provider 即可从 ScriptRelease 完成 VisualBibleRelease、ShotPlan 和 StoryboardRelease；
- M3 结束：每个采用素材可追溯输入 Release、Prompt、Workflow、Operation、Artifact、QA 和 Actor；
- M4 结束：采用的画面与声音可进入版本化 Timeline，通过 QC 后生成带 Manifest 的本地 Deliverable；
- P0 结束：全仓检查、迁移矩阵、Electron package、packaged smoke 和完整 E2E 全部通过，未完成或降级能力明确记录。

跨镜头批量/耦合 ResultBundle、复杂音乐/SFX/混音、多 Provider、高级预演和外部 NLE 往返遵守已接受架构中的 P1/P2 边界，不纳入本 P0 目标；其 Task 编号在 P0 完成后继续递增，不提前占号。
