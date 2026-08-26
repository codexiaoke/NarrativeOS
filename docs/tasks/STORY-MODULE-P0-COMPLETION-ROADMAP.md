# Story Module P0 Completion Roadmap

状态：Completed

## 1. Goal

在不重写已完成 Narrative 基础的前提下，把故事模块从“前四阶段可用、后四阶段仅有纵向能力”收口为可由用户和 AI 连续完成的 8/8 创作流程，并以真实《雾灯》项目创建当前 Script Handoff。

## 2. Scope boundary

本路线只完成故事模块：作品设定、故事核心、人物与世界、故事线、剧情结构、场景规划、验证锁定和剧本交接。剧本正文生成、StructuredScript Writer、导演分镜和媒体生产不属于本路线。

所有正式写入继续经过现有 Narrative Command；Agent 只生成 Candidate，不能自动采用或完成阶段。

## 3. Ordered tasks

1. [x] TASK-0081：建立跨阶段可执行 Candidate/Decision 投影，历史过期候选不再进入当前待确认；
2. [x] TASK-0082：把剧情结构改造成连续 Q/A、完整 PlotPlan Candidate、决策、Diff 和显式采用的 AI-first 工作台；
3. [x] TASK-0083：把场景规划改造成 Scene/Beat/Disclosure 完整画布、局部 Revision 和结构锁定的 AI-first 工作台；
4. [x] TASK-0084：把 Validation Finding 接入定位、影响和受限 Repair Proposal，修复仍走拥有模块 Candidate；
5. [x] TASK-0085：在《雾灯》中使用真实 DeepSeek 完成 8/8、创建 Script Handoff、重启验证并执行全量发布门禁。

## 4. Completion gate

- 故事顶部、待确认页和各阶段工作区只显示仍可执行的当前评审项，历史仍可追溯；
- 剧情和场景与作品设定、故事核心、人物世界、故事线使用一致的连续 AI 协作方式；
- Validation 不自动修改事实，Repair 必须声明范围、绑定 Finding 并显式采用；
- 当前项目存在 passing ValidationReport 和 current ScriptHandoff，Workflow 为 8/8；
- 重启后正式 StoryBaseline、PlotPlan、ValidationReport、ScriptHandoff 和 Completion 全部恢复；
- 全量测试、typecheck、lint、package、smoke 和真实桌面回归通过。
