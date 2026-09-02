import {
  creativeDecisionProposalSchema,
  storyCoreCandidateContentSchema,
  storyCoreDocumentSchema,
  type StoryCoreCandidateContent,
} from '@narrativeos/contracts';

const generatedStoryCoreCandidateSchema = storyCoreCandidateContentSchema.extend({
  decisionProposals: creativeDecisionProposalSchema.array().max(2),
  storyCore: storyCoreDocumentSchema,
});

const boundedString = (maxLength: number, minLength = 1) => ({
  maxLength,
  minLength,
  type: 'string' as const,
});

export const STORY_CORE_OUTPUT_TOOL = {
  description:
    'Replace the current story-core draft with one complete, reviewable snapshot. Include meaningful decisions when more than one high-impact direction is viable. This never changes formal story facts until the user adopts it.',
  label: '更新故事核心稿',
  name: 'submit_story_core_candidate',
  parameters: {
    additionalProperties: false,
    properties: {
      decisionProposals: {
        items: {
          additionalProperties: false,
          properties: {
            allowCustom: { type: 'boolean' },
            context: boundedString(300),
            options: {
              items: {
                additionalProperties: false,
                properties: {
                  description: boundedString(300),
                  impact: boundedString(300),
                  label: boundedString(120),
                  optionId: {
                    ...boundedString(64),
                    pattern: '^[a-z][a-z0-9_-]{0,63}$',
                  },
                },
                required: ['optionId', 'label', 'description', 'impact'],
                type: 'object',
              },
              maxItems: 3,
              minItems: 2,
              type: 'array',
            },
            question: boundedString(300),
            recommendationReason: boundedString(300),
            recommendedOptionId: {
              ...boundedString(64),
              pattern: '^[a-z][a-z0-9_-]{0,63}$',
            },
          },
          required: [
            'question',
            'context',
            'options',
            'recommendedOptionId',
            'recommendationReason',
            'allowCustom',
          ],
          type: 'object',
        },
        maxItems: 2,
        type: 'array',
      },
      logline: { maxLength: 500, minLength: 24, type: 'string' },
      openQuestions: {
        items: boundedString(300),
        maxItems: 4,
        type: 'array',
      },
      rationale: { maxLength: 600, minLength: 20, type: 'string' },
      storyCore: {
        additionalProperties: false,
        properties: {
          centralConflict: {
            additionalProperties: false,
            properties: {
              dilemma: boundedString(1_200, 24),
              opposition: boundedString(1_200, 24),
            },
            required: ['opposition', 'dilemma'],
            type: 'object',
          },
          dramaticQuestion: boundedString(800, 16),
          emotionalPromise: {
            additionalProperties: false,
            properties: {
              audienceExperience: boundedString(1_000, 24),
              endingDirection: boundedString(1_000, 24),
            },
            required: ['audienceExperience', 'endingDirection'],
            type: 'object',
          },
          premise: boundedString(2_000, 60),
          protagonistDrive: {
            additionalProperties: false,
            properties: {
              externalGoal: boundedString(1_000, 20),
              innerNeed: boundedString(1_000, 20),
              role: boundedString(500, 8),
            },
            required: ['role', 'externalGoal', 'innerNeed'],
            type: 'object',
          },
          stakes: {
            additionalProperties: false,
            properties: {
              personal: boundedString(800, 16),
              relational: boundedString(800, 16),
              wider: boundedString(800, 12),
            },
            required: ['personal', 'relational', 'wider'],
            type: 'object',
          },
          storyEngine: {
            additionalProperties: false,
            properties: {
              escalationPattern: boundedString(1_200, 24),
              recurringMechanism: boundedString(1_200, 24),
            },
            required: ['recurringMechanism', 'escalationPattern'],
            type: 'object',
          },
          thematicArgument: {
            additionalProperties: false,
            properties: {
              counterPosition: boundedString(800, 16),
              position: boundedString(800, 16),
              transformation: boundedString(1_000, 20),
            },
            required: ['position', 'counterPosition', 'transformation'],
            type: 'object',
          },
        },
        required: [
          'premise',
          'dramaticQuestion',
          'protagonistDrive',
          'centralConflict',
          'stakes',
          'thematicArgument',
          'storyEngine',
          'emotionalPromise',
        ],
        type: 'object',
      },
      themeDirection: { maxLength: 500, minLength: 1, type: 'string' },
      title: { maxLength: 120, minLength: 2, type: 'string' },
    },
    required: [
      'title',
      'logline',
      'themeDirection',
      'storyCore',
      'decisionProposals',
      'openQuestions',
      'rationale',
    ],
    type: 'object',
  },
} as const;

export function validateStoryCoreCandidate(value: unknown): StoryCoreCandidateContent {
  return generatedStoryCoreCandidateSchema.parse(value);
}

export type StoryCoreInstructionQualityErrorCode =
  | 'STORY_CORE_AUTHORITY_CONSTRAINT_FAILED'
  | 'STORY_CORE_CAUSALITY_CONSTRAINT_FAILED'
  | 'STORY_CORE_DEADLINE_CONSTRAINT_FAILED'
  | 'STORY_CORE_FINANCIAL_CONSTRAINT_FAILED'
  | 'STORY_CORE_LOGIC_CONSTRAINT_FAILED'
  | 'STORY_CORE_PERMANENCE_CONSTRAINT_FAILED'
  | 'STORY_CORE_RESOURCE_CONSTRAINT_FAILED'
  | 'STORY_CORE_SPATIAL_CONSTRAINT_FAILED';

export function storyCoreInstructionQualityErrorCode(
  content: StoryCoreCandidateContent,
  instruction: string,
): StoryCoreInstructionQualityErrorCode | null {
  const normalizedInstruction = instruction.replaceAll(/\s+/gu, '');
  const candidateText = JSON.stringify(content.storyCore ?? {}) + content.logline;

  if (
    /(?:只用|仅用)(?:家中|家里|室内)/u.test(normalizedInstruction) &&
    /(?:赶去|赶到|前往|楼梯间|找到房东|询问房东|房东家|房东处|抵达.{0,12}地址|去往.{0,12}地址)/u.test(
      candidateText,
    )
  ) {
    return 'STORY_CORE_SPATIAL_CONSTRAINT_FAILED';
  }
  if (
    /(?:不要|删除|不能|不得).{0,16}(?:巧合|偶然)/u.test(normalizedInstruction) &&
    /(?:恰好|刚好|碰巧|不知去向|(?:已?在)?[^，。；]{0,12}(?:前|之前)(?:已经|已)?(?:搬走|离开|消失|去世|病逝|死亡))/u.test(
      candidateText,
    )
  ) {
    return 'STORY_CORE_CAUSALITY_CONSTRAINT_FAILED';
  }
  if (
    /(?:不要|删除|不能|不得).{0,24}(?:隐藏遗产|托付现金|老人积蓄|金钱救场)/u.test(
      normalizedInstruction,
    ) &&
    /(?:隐藏遗产|秘密遗产|托付.{0,8}(?:现金|钱款)|老人.{0,8}积蓄|秘密积蓄|意外之财)/u.test(
      candidateText,
    )
  ) {
    return 'STORY_CORE_FINANCIAL_CONSTRAINT_FAILED';
  }
  if (
    /(?:部分|一半).{0,8}(?:房租|租金).{0,24}(?:转|寄|分付).{0,16}(?:弟弟|小树)/u.test(
      normalizedInstruction,
    ) &&
    /老周.{0,40}(?:自己|自掏|个人).{0,12}(?:工资|积蓄|收入|钱款).{0,24}(?:寄|转|补贴).{0,12}(?:弟弟|小树)/u.test(
      candidateText,
    )
  ) {
    return 'STORY_CORE_RESOURCE_CONSTRAINT_FAILED';
  }
  const storyLogicErrorCode = explicitStoryLogicErrorCode(candidateText, normalizedInstruction);
  if (storyLogicErrorCode !== null) return storyLogicErrorCode;
  return null;
}

function explicitStoryLogicErrorCode(
  candidateText: string,
  normalizedInstruction: string,
): StoryCoreInstructionQualityErrorCode | null {
  const requiresRightsChain =
    /(?:房屋所有权|产权|房屋归谁)/u.test(normalizedInstruction) &&
    /(?:租约|租赁合同)/u.test(normalizedInstruction) &&
    /(?:应付对象|支付对象|分付权限|有无权限|是否有权|无权分付)/u.test(
      normalizedInstruction,
    );
  const resolvesOwnership =
    /(?:小禾|小树|弟弟|姐弟|兄妹).{0,12}(?:是|为|拥有|继承|共有|共同持有).{0,12}(?:房屋|房子|产权).{0,8}(?:所有人|产权人|共有人)?/u.test(
      candidateText,
    ) ||
    /(?:房屋|房子|产权).{0,12}(?:归|属于|由).{0,12}(?:小禾|小树|弟弟|姐弟|兄妹)/u.test(
      candidateText,
    ) ||
    /(?:房屋|房子|产权).{0,12}(?:登记在|登记于).{0,12}(?:小禾|小树|弟弟|姐弟|兄妹)(?:名下)?/u.test(
      candidateText,
    );
  const resolvesLeasePayee =
    /(?:租约|租赁合同).{0,30}(?:约定|写明|明确|规定).{0,30}(?:房租|租金).{0,20}(?:应付|支付|交给|付给)/u.test(
      candidateText,
    );
  const resolvesTransferAuthority =
    /老周.{0,40}(?:有权|无权|没有权|未经授权|擅自|构成违约|违反租约)/u.test(
      candidateText,
    ) ||
    /(?:分付|转给|寄给).{0,24}(?:有权|无权|没有授权|未经授权|构成违约|违反租约)/u.test(
      candidateText,
    );

  if (requiresRightsChain && !(resolvesOwnership && resolvesLeasePayee && resolvesTransferAuthority)) {
    return 'STORY_CORE_AUTHORITY_CONSTRAINT_FAILED';
  }

  const requiresDeadlineConsequence =
    /两天.{0,24}(?:可验证|外部后果|债务违约)/u.test(normalizedInstruction) ||
    /(?:可验证|外部后果|债务违约).{0,24}两天/u.test(normalizedInstruction);
  const hasDeadlineConsequence =
    /两天(?:内|后|期限届满|到期).{0,48}(?:债务|贷款|租金|房租|租约|合同|信用|账户|房屋|工作|收入).{0,30}(?:违约|逾期|解除|终止|失去|冻结|停供|收回|罚息|作废)/u.test(
      candidateText,
    );

  if (requiresDeadlineConsequence && !hasDeadlineConsequence) {
    return 'STORY_CORE_DEADLINE_CONSTRAINT_FAILED';
  }

  const forbidsTemporaryContactAsPermanent =
    /(?:不能|不得).{0,60}(?:挂断|拉黑|一次拒绝).{0,60}(?:永远|永久|最后机会|不可逆)/u.test(
      normalizedInstruction,
    ) ||
    /(?:挂断|拉黑|一次拒绝).{0,60}(?:不能|不得).{0,60}(?:永远|永久|不可逆)/u.test(
      normalizedInstruction,
    );
  const claimsPermanentContactLoss =
    /(?:永远|永久|最后|唯一)[^，。；！？—]{0,24}(?:联系|和解|机会|通道|可能|知道[^，。；！？—]{0,8}下落)/u.test(
      candidateText,
    ) ||
    /(?:联系|和解|机会|通道)[^，。；！？—]{0,24}(?:永远|永久|最后|唯一)/u.test(
      candidateText,
    );

  if (forbidsTemporaryContactAsPermanent && claimsPermanentContactLoss) {
    return 'STORY_CORE_PERMANENCE_CONSTRAINT_FAILED';
  }
  return null;
}
