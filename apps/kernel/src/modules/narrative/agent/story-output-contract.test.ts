import type { StoryCoreCandidateContent } from '@narrativeos/contracts';
import { describe, expect, it } from 'vitest';

import { storyCoreInstructionQualityErrorCode } from './story-output-contract';

describe('storyCoreInstructionQualityErrorCode', () => {
  it('rejects a story that leaves the user-locked location', () => {
    const content = storyCoreCandidate('她拿到地址赶去，却在楼梯间得知弟弟已经搬走。');

    expect(
      storyCoreInstructionQualityErrorCode(content, '所有追查只用家中和一次当面对质完成。'),
    ).toBe('STORY_CORE_SPATIAL_CONSTRAINT_FAILED');
  });

  it('rejects timing coincidence and renamed hidden funds when explicitly forbidden', () => {
    expect(
      storyCoreInstructionQualityErrorCode(
        storyCoreCandidate('她赶到时，弟弟刚好在两天前搬走，此后不知去向。'),
        '不要巧合制造结局。',
      ),
    ).toBe('STORY_CORE_CAUSALITY_CONSTRAINT_FAILED');
    expect(
      storyCoreInstructionQualityErrorCode(
        storyCoreCandidate('她在家中收到消息，弟弟两周前已经病逝。'),
        '不要巧合制造结局。',
      ),
    ).toBe('STORY_CORE_CAUSALITY_CONSTRAINT_FAILED');
    expect(
      storyCoreInstructionQualityErrorCode(
        storyCoreCandidate('老人拿出父亲托付的少量现金替姐弟还债。'),
        '不要隐藏遗产、托付现金或金钱救场。',
      ),
    ).toBe('STORY_CORE_FINANCIAL_CONSTRAINT_FAILED');
  });

  it('rejects replacing diverted rent with the tenant own wages in another field', () => {
    expect(
      storyCoreInstructionQualityErrorCode(
        storyCoreCandidate('老周用自己的工资补贴寄给小树，却又被指控少交了一半房租。'),
        '保留老周把部分房租转给与她断联的弟弟这一钩子。',
      ),
    ).toBe('STORY_CORE_RESOURCE_CONSTRAINT_FAILED');
  });

  it('accepts a causally earned loss inside the locked location', () => {
    expect(
      storyCoreInstructionQualityErrorCode(
        storyCoreCandidate('弟弟在电话中听见姐姐再次撒谎，主动拉黑她并退回最后一封信。'),
        '只用家中完成，不要巧合或隐藏遗产。',
      ),
    ).toBeNull();
    expect(
      storyCoreInstructionQualityErrorCode(
        storyCoreCandidate('作为房东，她在家中决定免除最后一期房租。'),
        '所有追查只用家中完成。',
      ),
    ).toBeNull();
  });

  it('rejects an unresolved rent authority chain when the user explicitly locks it', () => {
    expect(
      storyCoreInstructionQualityErrorCode(
        storyCoreCandidate(
          '小禾当场解约，老周交还钥匙，永久切断她得知弟弟下落的唯一通道。',
        ),
        strictLogicInstruction(),
      ),
    ).toBe('STORY_CORE_AUTHORITY_CONSTRAINT_FAILED');
  });

  it('rejects a deadline without a verifiable external consequence', () => {
    expect(
      storyCoreInstructionQualityErrorCode(
        storyCoreCandidate(
          '小禾是房屋唯一产权人；租约明确约定全部房租应付给小禾，老周未经授权分付，构成违约。两天内她必须弄清真相。',
        ),
        strictLogicInstruction(),
      ),
    ).toBe('STORY_CORE_DEADLINE_CONSTRAINT_FAILED');
  });

  it('rejects a temporary contact failure dressed up as permanent loss', () => {
    expect(
      storyCoreInstructionQualityErrorCode(
        storyCoreCandidate(
          '小禾是房屋唯一产权人；租约明确约定全部房租应付给小禾，老周未经授权分付，构成违约。两天后债务将逾期。老周挂断电话，令她永久失去与弟弟联系的唯一机会。',
        ),
        strictLogicInstruction(),
      ),
    ).toBe('STORY_CORE_PERMANENCE_CONSTRAINT_FAILED');
  });

  it('accepts an explicit rights chain and an enacted external deadline loss', () => {
    expect(
      storyCoreInstructionQualityErrorCode(
        storyCoreCandidate(
          '房屋登记在小禾名下；书面租约明确约定全部房租应付给小禾，老周未经授权分付，构成违约。小禾当场解除租约，老周主动签字结清并交还钥匙；她失去唯一稳定租金来源，两天后债务违约；弟弟拒绝联系只作为当下的关系结果。',
        ),
        strictLogicInstruction(),
      ),
    ).toBeNull();
  });
});

function strictLogicInstruction(): string {
  return '明确房屋所有权、租约、房租应付对象及老周有无分付权限；两天期限必须对应可验证外部后果。不能把挂断电话、拉黑或一次拒绝夸大成永远失去机会。';
}

function storyCoreCandidate(endingDirection: string): StoryCoreCandidateContent {
  return {
    decisionProposals: [],
    logline: '女儿必须在两天内突破租客阻挠，否则会永远失去弟弟。',
    openQuestions: [],
    rationale: '所有冲突都由人物选择造成，并严格留在用户限定空间内。',
    storyCore: {
      centralConflict: { dilemma: '承认伤害或继续撒谎。', opposition: '租客守住承诺。' },
      dramaticQuestion: '她愿意用失去关系换取真实吗？',
      emotionalPromise: { audienceExperience: '悬疑转为刺痛。', endingDirection },
      premise: '女儿在家中发现租客把房租寄给失联弟弟，必须限时查清真相。',
      protagonistDrive: {
        externalGoal: '两天内查清寄款原因。',
        innerNeed: '承认自己伤害过弟弟。',
        role: '负债的女儿。',
      },
      stakes: { personal: '失去自我辩护。', relational: '失去弟弟。', wider: '家庭债延续。' },
      storyEngine: {
        escalationPattern: '证据逼近真相。',
        recurringMechanism: '租客每次拒答都迫使她面对一段旧记录。',
      },
      thematicArgument: {
        counterPosition: '隐瞒可以保护关系。',
        position: '诚实必须承担代价。',
        transformation: '从自认受害者到承认施害。',
      },
    },
    themeDirection: '情感债不能靠钱偿还。',
    title: '爸，你的房间租出去了',
  };
}
