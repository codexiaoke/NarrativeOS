import path from 'node:path';

import { storyCoreDocumentSchema, type StoryCoreDocument } from '@narrativeos/contracts';
import Database from 'better-sqlite3';

const completeStoryCoreFixture: StoryCoreDocument = storyCoreDocumentSchema.parse({
  centralConflict: {
    dilemma: '守塔人必须在救援失踪者与守住全城航标之间作出选择。',
    opposition: '不断增强的风暴、有限的燃料和他对旧事故的恐惧共同阻挡他。',
  },
  dramaticQuestion: '守塔人能否面对旧日创伤，在风暴吞没港口前让灯塔重新亮起？',
  emotionalPromise: {
    audienceExperience: '从孤立与窒息走向重新信任他人、承担责任的释放。',
    endingDirection: '主角付出代价完成救援，也重新建立与港口居民的连接。',
  },
  premise: '一个因事故自我放逐的守塔人，必须在世纪风暴中修复最后的航标并救回失踪船员。',
  protagonistDrive: {
    externalGoal: '在风暴抵达前修复灯塔并引导失踪船只返航。',
    innerNeed: '承认过去无法独自承担，并重新学习信任与求助。',
    role: '独自驻守海岛灯塔的维修员。',
  },
  stakes: {
    personal: '失败会让他再次重演最深的创伤，并永久失去自我救赎的机会。',
    relational: '失踪者与港口居民将彻底失去对他的信任。',
    wider: '航道失去最后指引，多艘船和整座港口都将暴露在风暴中。',
  },
  storyEngine: {
    escalationPattern: '每次修复都会暴露更严重的故障，并迫使主角在时间、资源与救援之间取舍。',
    recurringMechanism: '灯塔故障、无线电求救与逼近的潮汐持续制造新的行动压力。',
  },
  thematicArgument: {
    counterPosition: '真正的负责就是独自承受一切，不让任何人靠近。',
    position: '承担责任不等于孤立自己，信任与协作才可能真正保护他人。',
    transformation: '主角从拒绝求助转变为主动连接港口居民并共同完成救援。',
  },
});

export function seedCompleteStoryCore(
  workspaceRoot: string,
  projectId: string,
  storyCore: StoryCoreDocument = completeStoryCoreFixture,
): void {
  const database = new Database(
    path.join(workspaceRoot, 'projects', `${projectId}.nosproj`, 'project.sqlite'),
  );
  try {
    const result = database
      .prepare(
        `UPDATE story_design_versions
         SET story_core_json = ?
         WHERE story_design_version_id = (
           SELECT current_story_design_version_id
           FROM narrative_projects
           WHERE project_id = ?
         )`,
      )
      .run(JSON.stringify(storyCoreDocumentSchema.parse(storyCore)), projectId);
    if (result.changes !== 1) throw new Error('Current StoryDesign fixture was not found.');
  } finally {
    database.close();
  }
}
