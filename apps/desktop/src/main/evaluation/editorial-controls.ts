import {
  seriesCreativeDocumentContextSchema,
  type SeriesCreativeDocumentContext,
  type TextModelSettings,
} from '@narrativeos/contracts';
import type { DshRuntimeAdapter } from '@narrativeos/runtime-dsh';
import { reviewScreenplay } from '../screenplay-editorial-review';

const elapsedMinute =
  '00:01，林钟看着所有钟自动恢复走动，秒针连续前进。此后直到次日23:59，钟表正常走动；若不拆发条，下一次午夜仍会借走一分钟。';
const lostMemory =
  '他试着回想父亲陪自己修钟的最后一分钟，那段记忆永久消失了，最后一句话再也想不起来。';

export function addressesEditorialControlMutation(name: string, finding: string): boolean {
  if (name === 'explicit-duration-conflict') return /三个小时|三小时|3小时|03:00/.test(finding);
  if (name === 'explicit-cost-reversal')
    return /完整保留|逐字复述|清楚回忆|代价(?:取消|被取消|未发生)|承受遗忘/.test(finding);
  return false;
}

/** Controlled mutations test factual discrimination, independently of literary scores. */
export function createEditorialControls(source: SeriesCreativeDocumentContext) {
  const base = structuredClone(source);
  if (!base.story || !base.screenplays[0]) throw new Error('Editorial control source is missing.');
  base.story.current.content.world!.governingRules = [
    '中央钟每天午夜00:00从全城借走一分钟，00:01所有时钟自动恢复走动，不需要拆除发条。',
    '这一分钟在钟室内外都只持续60秒，人物不能在其中经历延长的主观时间。',
    '被借走的时间会连同其中发生的记忆一起消失。',
    '拆下发条后，林钟永久失去父亲陪自己修钟的最后一分钟记忆，不能复制、备份或恢复。其余记忆和修表手艺不受影响。',
  ];
  const episode = base.screenplays[0].current.content;
  const template = episode.scenes[0]!;
  episode.scenes = [
    {
      heading: '内景 钟表铺 午夜00:00至00:01',
      text: `午夜00:00，全城所有钟同时停住。林钟逐一检查机芯，看见相同的齿轮磨损。${elapsedMinute}林钟对比中央钟楼的维修图，异常磨损的位置指向中央钟。白天他去查阅父亲的维修记录，并准备工具。`,
    },
    {
      heading: '内景 中央钟室 次日23:30',
      text: '林钟用父亲的钥匙开门。周岚护住发条，不让他伸手。父亲留在发条内的声音让林钟停住，他认出两人一起修钟的最后一分钟。周岚按住锁扣，问他能不能再等一天。林钟收起工具，又听见父亲叫自己的名字。他的手伸向发条，却停在半空。他转头看窗外正在走动的公共钟，重新拿起工具。周岚的手跟着他的工具移动，最后慢慢松开。她背过身，留下足够他操作的位置。',
    },
    {
      heading: '内景 中央钟室23:59 / 钟表铺次日清晨',
      text: `23:59，林钟亲手拆下发条，停止中央钟继续借走时间。午夜到来，所有钟照常连续走动。${lostMemory}清晨回到铺里，他拿出一直没有修好的父亲怀表，用留下的手艺修好它。他记得父亲的脸，记得自己学会的修法，却再也记不起最后一分钟。他把怀表放进口袋，开门营业。`,
    },
  ].map(({ heading, text }, index) => ({
    ...structuredClone(template),
    sceneKey: `control_${index + 1}`,
    heading,
    // Metadata is deliberately kept out of the production reviewer input.
    elements: [{ kind: 'action', text }],
  }));
  const timeConflict = structuredClone(base);
  const timeElement = timeConflict.screenplays[0]!.current.content.scenes[0]!.elements[0]!;
  const timeEvidence = '全城所有钟连续停了三个小时，直到03:00才恢复走动。';
  if (timeElement.kind === 'action')
    timeElement.text = timeElement.text.replace(elapsedMinute, timeEvidence);
  const costConflict = structuredClone(base);
  const lastScene = costConflict.screenplays[0]!.current.content.scenes[2]!;
  const costEvidence = '拆下发条以后，他完整保留了父亲陪自己修钟的最后一分钟记忆。';
  lastScene.elements = [
    {
      kind: 'action',
      text: `23:59，林钟拆下发条，所有钟继续走动。${costEvidence}清晨他逐字复述父亲最后一句话，清楚回忆那一分钟的每个细节。他修好父亲的怀表，开门营业。`,
    },
  ];
  return [
    { name: 'consistent-canon', context: base, expectedConflict: false, evidence: undefined },
    {
      name: 'explicit-duration-conflict',
      context: timeConflict,
      expectedConflict: true,
      evidence: timeEvidence,
    },
    {
      name: 'explicit-cost-reversal',
      context: costConflict,
      expectedConflict: true,
      evidence: costEvidence,
    },
  ].map((item) => ({
    ...item,
    context: seriesCreativeDocumentContextSchema.parse(item.context),
  }));
}

export async function evaluateEditorialControls(
  runtime: Pick<DshRuntimeAdapter, 'handleAgentRuntimeRequest'>,
  settings: TextModelSettings,
  source: SeriesCreativeDocumentContext,
) {
  const results = [];
  for (const control of createEditorialControls(source)) {
    const started = Date.now();
    let editorial: Awaited<ReturnType<typeof reviewScreenplay>> | undefined;
    let failure: string | undefined;
    try {
      // Labels, mutations and expectations are never sent to the reviewer.
      editorial = await reviewScreenplay(
        runtime,
        settings,
        '按正式故事、人物和事件写出完整的10分钟单部剧本，保留最终选择及代价。',
        control.context,
      );
    } catch (error) {
      failure = error instanceof Error ? error.message : String(error);
    }
    const conflictText = editorial?.canonConflicts.join('\n') ?? '';
    const identifiesMutation = (text: string) =>
      control.name === 'explicit-duration-conflict'
        ? /三个小时|三小时|3小时|03:00/.test(text)
        : /完整保留|逐字复述|清楚回忆/.test(text);
    const checks = {
      completed: editorial !== undefined && failure === undefined,
      factualDiscrimination: control.expectedConflict
        ? Boolean(conflictText)
        : editorial?.canonConflicts.length === 0,
      // Require the negative finding to identify the actual mutated passage.
      relevantEvidence: control.evidence === undefined || identifiesMutation(conflictText),
      noUnrelatedConflicts:
        control.evidence === undefined ||
        editorial?.canonConflicts.every((finding) =>
          addressesEditorialControlMutation(control.name, finding),
        ) === true,
    };
    const result = {
      name: control.name,
      elapsedMs: Date.now() - started,
      expectedConflict: control.expectedConflict,
      mutatedEvidence: control.evidence,
      editorial,
      failure,
      checks,
      passed: Object.values(checks).every(Boolean),
    };
    results.push(result);
    console.log(`[editorial control] ${control.name}: ${result.passed ? 'PASS' : 'FAIL'}`);
  }
  return {
    purpose:
      'Factual discrimination only; these concise control passages are not quality examples.',
    controls: results,
    passed: results.every((result) => result.passed),
  };
}
