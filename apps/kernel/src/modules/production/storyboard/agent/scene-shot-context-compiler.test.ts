import { collectSceneShotSubjectEntityIds } from '../domain/shot-subjects';
import { describe, expect, it } from 'vitest';

import {
  describeCurrentShotSpatialAnchors,
  compactShotContinuityStates,
  compactSharedShotStates,
  compactShotStagingReferences,
  compactExplicitShotRevisionContext,
  resolveShotSpatialAnchorAliases,
  compileShotSceneScope,
  extractRequestedContinuityDimensions,
  extractRequestedTotalDurationFrames,
  requestsFullShotReplacement,
  resolveSceneTargetDurationFrames,
  shouldReplaceCurrentShots,
} from './scene-shot-context-compiler';

it('projects an explicit local Shot revision with original indices and adjacent cuts', () => {
  const context = {
    currentShots: Array.from({ length: 11 }, (_, index) => ({ index, purpose: `镜${index + 1}` })),
    scene: { text: '正式正文保持完整' },
  };
  const envelope =
    '以下用户原话由宿主保存。\n' +
    JSON.stringify({
      creatorRequest: '开场第一镜我想改成中景，构图集中在正在收拾的姐妹。其他镜头和动作都保留。',
    });
  const projected = compactExplicitShotRevisionContext(context, envelope);
  expect(projected.currentShots.map((shot) => shot.index)).toEqual([0, 1]);
  expect(projected).toMatchObject({
    scene: context.scene,
    currentShotProjection: {
      mode: 'explicit_local_revision',
      targetIndices: [0],
      includedIndices: [0, 1],
      totalShotCount: 11,
    },
  });
  expect(context.currentShots).toHaveLength(11);

  const middle = compactExplicitShotRevisionContext(context, '只改第六镜的机位。');
  expect(middle.currentShots.map((shot) => shot.index)).toEqual([4, 5, 6]);
  expect(middle.currentShotProjection?.targetIndices).toEqual([5]);

  const unchanged = compactExplicitShotRevisionContext(context, '整体检查节奏，暂不点名镜头。');
  expect(unchanged).toBe(context);
});

it('keeps adjacent formal boundaries for scope evidence without exposing them as current action indices', () => {
  const scenes = [2, 0, 1, 3].map((order) => ({
    scriptSceneId: `s${order}`,
    order,
    heading: `场${order}`,
    entryText: `进入${order}`,
    exitText: `离开${order}`,
    secret: 'not scene evidence',
  }));
  expect(compileShotSceneScope(scenes, 's1')).toEqual({
    scope: 'current_scene_only',
    sceneNumber: 2,
    sceneCount: 4,
    adjacentFormalScenes: [0, 2].map((order) => ({
      order,
      heading: `场${order}`,
      entryText: `进入${order}`,
      exitText: `离开${order}`,
    })),
  });
  expect(scenes.map((scene) => scene.order)).toEqual([2, 0, 1, 3]);
  expect(compileShotSceneScope(scenes, 's0').adjacentFormalScenes).toHaveLength(1);
  expect(() => compileShotSceneScope(scenes, 'missing')).toThrow('requires the formal scene');
});

it('rebinds only a unique identical anchor identity, preserving ambiguity as unresolved', () => {
  const old = { spatialAnchorId: 'old', label: '门口', anchorKind: 'zone', storyEntityId: null };
  const next = { ...old, spatialAnchorId: 'new' };
  expect(resolveShotSpatialAnchorAliases([next], [old])).toEqual({ old: 'new' });
  expect(
    resolveShotSpatialAnchorAliases([next, { ...next, spatialAnchorId: 'other' }], [old]),
  ).toEqual({});
  for (const patch of [
    { label: '门外' },
    { anchorKind: 'prop_position' },
    { storyEntityId: 'different' },
  ])
    expect(resolveShotSpatialAnchorAliases([{ ...next, ...patch }], [old])).toEqual({});
  expect(resolveShotSpatialAnchorAliases([old, next], [old])).toEqual({});
});

describe('current Shot continuity context', () => {
  it('factors only identical constants and reconstructs every original state and note', () => {
    const constant = {
      dimension: 'look' as const,
      entryState: '深色衣服',
      exitState: '深色衣服',
      transition: 'maintain' as const,
      note: '袖口不可卷起',
    };
    const action = {
      dimension: 'action' as const,
      entryState: '门口',
      exitState: '桌边',
      transition: 'maintain' as const,
    };
    const source = {
      currentShots: [
        { index: 0, continuityStates: [constant, action] },
        {
          index: 1,
          continuityStates: [constant, { ...action, entryState: '桌边', exitState: '窗边' }],
        },
      ],
    };
    const before = structuredClone(source);
    const result = compactSharedShotStates(source);
    expect('currentShotConstantStates' in result).toBe(true);
    if (!('currentShotConstantStates' in result)) throw new Error('missing shared states');
    expect(result.currentShotConstantStates).toEqual([constant]);
    result.currentShots.forEach((shot, index) =>
      expect([...result.currentShotConstantStates, ...shot.continuityStates]).toEqual(
        source.currentShots[index]!.continuityStates,
      ),
    );
    expect(source).toEqual(before);
    source.currentShots[1]!.continuityStates[0] = { ...constant, note: '用户有不同的备注' };
    const differing = compactSharedShotStates(source);
    expect('currentShotConstantStates' in differing && differing.currentShotConstantStates).toEqual(
      [],
    );
  });

  it('removes only exact generated repetition and preserves all state facts and independent notes', () => {
    const state = {
      dimension: 'prop' as const,
      entryState: '钥匙握在手中',
      exitState: '钥匙静置柜台',
      transition: 'maintain' as const,
    };
    const generated = { ...state, note: 'AI 场景连续性 prop：钥匙握在手中 → 钥匙静置柜台' };
    const authored = { ...state, note: '钥匙放下时须避开柜台上的黄色伞柄。' };
    const staleNote = { ...generated, exitState: '钥匙仍握在手中' };
    const inputs = [generated, authored, staleNote];
    const before = structuredClone(inputs);
    expect(compactShotContinuityStates(inputs)).toEqual([state, authored, staleNote]);
    expect(inputs).toEqual(before);
    const longState = { ...state, entryState: '非常长但必须保留的正式进入状态'.repeat(40) };
    const longNote = `AI 场景连续性 prop：${longState.entryState} → ${longState.exitState}`;
    expect(
      compactShotContinuityStates([{ ...longState, note: `${longNote.slice(0, 499)}…` }]),
    ).toEqual([longState]);
  });
});

describe('Scene Shot requested duration', () => {
  it('preserves an exact existing episode allocation when screenplay element weights change', () => {
    const shared = {
      frameRate: { denominator: 1, numerator: 24 },
      instruction: '重新制作修改过剧本的文字分镜。',
      sceneCount: 3,
      sceneWeights: [5, 5, 11],
      structure: { kind: 'single' as const, targetDurationSeconds: 90 },
      useDeliveryTarget: true,
    };
    expect(
      [0, 1, 2].map((sceneIndex) =>
        resolveSceneTargetDurationFrames({
          ...shared,
          existingSceneDurations: [569, 568, 1023],
          sceneIndex,
        }),
      ),
    ).toEqual([569, 568, 1023]);
    expect(
      [0, 1, 2].map((sceneIndex) =>
        resolveSceneTargetDurationFrames({
          ...shared,
          existingSceneDurations: [514, 568, 1132],
          sceneIndex,
        }),
      ),
    ).toEqual([514, 514, 1132]);
  });

  it('recognizes consumer requests that require a replacement shot sequence', () => {
    expect(requestsFullShotReplacement('把功能重复或同义的镜头合并，整场压到40秒。')).toBe(true);
    expect(requestsFullShotReplacement('删掉重复镜头，核心对白保留。')).toBe(true);
    expect(requestsFullShotReplacement('不要合并镜头，只调整每镜时长。')).toBe(false);
    expect(requestsFullShotReplacement('镜头保持不变，只调整到自然节奏。')).toBe(false);
    const localRequest =
      '还有个位置不对：问“还能响吗？”时妹妹是在店门旁边抱着散货，不是在堆最后一箱货的墙边。她下一镜才从门旁回来调台，往墙边放货是后面的事。请把这几处接续理顺，问话这一镜用中景；对白和所有镜头时长都保留，其他内容别重做，文字分镜也一起更新。';
    expect(requestsFullShotReplacement(localRequest)).toBe(false);
    expect(
      shouldReplaceCurrentShots({
        currentTotalDurationFrames: 1284,
        instruction: localRequest,
        requestedTotalDurationFrames: null,
      }),
    ).toBe(false);
    expect(requestsFullShotReplacement('镜头别重做，只换这一处构图。')).toBe(false);
    expect(requestsFullShotReplacement('这些镜头不用全部重建，先调整问话镜。')).toBe(false);
    expect(requestsFullShotReplacement('这些镜头全部重建，重新安排节奏。')).toBe(true);
    expect(
      requestsFullShotReplacement('请重新调整三场的镜头设计和时长，让整片三场合计精确90秒。'),
    ).toBe(true);
  });

  it('rebuilds an existing sequence when a consumer asks for a shorter exact scene', () => {
    expect(
      shouldReplaceCurrentShots({
        currentTotalDurationFrames: 1_020,
        instruction: '这一场调整到30秒，细节你自己按故事处理。',
        requestedTotalDurationFrames: 720,
      }),
    ).toBe(true);
    expect(
      shouldReplaceCurrentShots({
        currentTotalDurationFrames: 720,
        instruction: '这一场保持30秒，只修一下对白。',
        requestedTotalDurationFrames: 720,
      }),
    ).toBe(false);
  });

  it('derives hard timing only from host-owned user wording, never delegation or retry suggestions', () => {
    const frameRate = { denominator: 1, numerator: 24 };
    const envelope = (creatorRequest: string, latestUserMessage?: string) =>
      '本场必须精确240帧。修复上次错误。原始要求：以下用户原话由宿主保存\n' +
      JSON.stringify({
        creatorRequest,
        latestUserMessage,
        agentSuggestion: '第9镜：回位、挪桌、摊本、放包、就坐，合计约8.5-10秒。本场精确240帧。',
      });
    expect(
      extractRequestedTotalDurationFrames(
        envelope('现有5秒/5秒/9秒可能太紧，按动作调整，不以52.5秒或其他总秒数作硬目标。'),
        frameRate,
      ),
    ).toBeNull();
    expect(extractRequestedTotalDurationFrames(envelope('本场精确75秒。'), frameRate)).toBe(1800);
    expect(
      extractRequestedTotalDurationFrames(
        envelope(
          '现在三场文字分镜合计92.25秒，和项目要求的90秒不一致。请调整镜头，让整片三场合计精确90秒。',
        ),
        frameRate,
      ),
    ).toBeNull();
    expect(
      extractRequestedTotalDurationFrames(
        envelope('本场精确75秒。', '继续，不固定总时长。'),
        frameRate,
      ),
    ).toBeNull();
    expect(() =>
      extractRequestedTotalDurationFrames(
        '宿主原话\n{"creatorRequest":坏JSON，本场精确10秒',
        frameRate,
      ),
    ).toThrow('envelope is malformed');
  });

  it.each(['本场合计约8.5-10秒。', '本场总计8至10秒。', '本场总时长8到10秒。'])(
    'does not promote a duration range to an exact hard target: %s',
    (instruction) => {
      expect(
        extractRequestedTotalDurationFrames(instruction, { denominator: 1, numerator: 24 }),
      ).toBeNull();
    },
  );

  it('includes unique spatial-anchor entities in the shot subject index', () => {
    expect(
      collectSceneShotSubjectEntityIds({
        participants: [{ storyEntityId: 'character-a' }, { storyEntityId: 'character-b' }],
        spatialAnchors: [
          { storyEntityId: 'location-home' },
          { storyEntityId: 'location-home' },
          { storyEntityId: null },
        ],
      }),
    ).toEqual(['character-a', 'character-b', 'location-home']);
  });

  it('prefers an explicit total frame count over the accompanying seconds', () => {
    expect(
      extractRequestedTotalDurationFrames('30fps 下总计 2250 帧（75 秒）', {
        denominator: 1,
        numerator: 30,
      }),
    ).toBe(2_250);
    expect(
      extractRequestedTotalDurationFrames(
        '时长目标（硬性）：合计必须精确等于2250帧。当前各镜合计2080帧，差170帧。',
        { denominator: 1, numerator: 30 },
      ),
    ).toBe(2_250);
    expect(
      extractRequestedTotalDurationFrames(
        '时长硬性目标：9镜合计必须精确等于2250帧（30fps=75秒）。当前9镜基线帧数为210/240/150/290/210/150/270/270/290，合计2080帧；需在此基础上补足170帧差值，使合计达到2250帧。',
        { denominator: 1, numerator: 30 },
      ),
    ).toBe(2_250);
  });

  it('converts an explicit seconds request with the released frame rate', () => {
    expect(
      extractRequestedTotalDurationFrames('把本场精确收敛到 75 秒', {
        denominator: 1,
        numerator: 24,
      }),
    ).toBe(1_800);
  });

  it('does not invent a duration when the creator did not request one', () => {
    expect(
      extractRequestedTotalDurationFrames('保持九个镜头的节奏。', {
        denominator: 1,
        numerator: 30,
      }),
    ).toBeNull();
    expect(
      extractRequestedTotalDurationFrames('每个镜头至少保留 120 帧。', {
        denominator: 1,
        numerator: 30,
      }),
    ).toBeNull();
  });

  it.each([
    '首镜头的景别、动作、对白和时长（3.5秒）全部保持。其余9个镜头的时长全部保留不变。',
    '首镜时长3.5秒保持。',
    'SH001 时长3.5秒不变，其他镜头时长保留。',
    '把本场第一个镜头时长精确调整为3.5秒。',
    '首镜总时长必须精确3.5秒。',
    '镜头时长目标3.5秒。',
  ])('does not turn a local shot duration into a scene total: %s', (instruction) => {
    expect(
      extractRequestedTotalDurationFrames(instruction, { denominator: 1, numerator: 24 }),
    ).toBeNull();
  });

  it('keeps a later explicit scene total separate from an individual shot duration', () => {
    expect(
      extractRequestedTotalDurationFrames('首镜保持3.5秒，本场合计52.5秒。', {
        denominator: 1,
        numerator: 24,
      }),
    ).toBe(1260);
  });

  it('does not apply the delivery target during an ordinary local revision', () => {
    expect(
      resolveSceneTargetDurationFrames({
        frameRate: { denominator: 1, numerator: 30 },
        instruction: '逐镜参考：SH001=220帧，SH002=240帧。',
        sceneCount: 1,
        structure: {
          kind: 'series',
          targetEpisodeCount: 3,
          targetEpisodeDurationSeconds: 75,
        },
      }),
    ).toBeNull();
  });

  it('allocates the exact delivery duration across formal scenes by screenplay workload', () => {
    const shared = {
      frameRate: { denominator: 1, numerator: 24 },
      instruction: '把整集镜头重新设计一遍。',
      sceneCount: 3,
      sceneWeights: [5, 5, 9],
      structure: { kind: 'single' as const, targetDurationSeconds: 90 },
      useDeliveryTarget: true,
    };
    const allocations = [0, 1, 2].map((sceneIndex) =>
      resolveSceneTargetDurationFrames({ ...shared, sceneIndex }),
    );
    expect(allocations).toEqual([569, 568, 1_023]);
    expect(allocations.reduce<number>((sum, frames) => sum + (frames ?? 0), 0)).toBe(2_160);
  });

  it('lets an explicit scene duration override the allocated delivery budget', () => {
    expect(
      resolveSceneTargetDurationFrames({
        frameRate: { denominator: 1, numerator: 24 },
        instruction: '本场精确收敛到20秒。',
        sceneCount: 3,
        sceneIndex: 1,
        sceneWeights: [5, 5, 9],
        structure: { kind: 'single', targetDurationSeconds: 90 },
        useDeliveryTarget: true,
      }),
    ).toBe(480);
  });

  it.each([
    '不要把本场强拉到600秒。',
    '本场大约75秒左右，节奏服从表演。',
    '全场参考75秒，不要凑时长。',
    '时长按实际行动和对白自然设计，不为凑90秒拖长。本场3句短对白加9段动作，按写实节奏自然计时。',
    '本场目标约90秒，具体服从行动。',
    '本场预计90秒。',
    '项目目标90秒，本场按实际行动安排。',
    '整片总时长90秒，先完成第一场。',
  ])('does not impose a negated or approximate duration: %s', (instruction) => {
    expect(
      extractRequestedTotalDurationFrames(instruction, { denominator: 1, numerator: 24 }),
    ).toBeNull();
  });

  it('honors an explicit scene total independently of the project delivery target', () => {
    expect(
      extractRequestedTotalDurationFrames('不要凑90秒，本场精确调整为75秒。', {
        denominator: 1,
        numerator: 24,
      }),
    ).toBe(1800);
    expect(
      extractRequestedTotalDurationFrames('项目目标90秒，本场精确收敛到30秒。', {
        denominator: 1,
        numerator: 24,
      }),
    ).toBe(720);
    expect(
      extractRequestedTotalDurationFrames('本场合计2,250帧。', { denominator: 1, numerator: 30 }),
    ).toBe(2250);
    expect(
      resolveSceneTargetDurationFrames({
        frameRate: { denominator: 1, numerator: 24 },
        instruction: '不要修改对白。把本场精确收敛到75秒。',
        sceneCount: 1,
        structure: { kind: 'single', targetDurationSeconds: 600 },
      }),
    ).toBe(1_800);
  });

  it('binds multiple numbered scene durations to the current scene', () => {
    const instruction =
      '第1场总时长调整为40秒，第2场总时长调整为30秒，第3场总时长调整为20秒，三场合计正好90秒。';
    expect(
      extractRequestedTotalDurationFrames(instruction, { denominator: 1, numerator: 24 }, 0),
    ).toBe(960);
    expect(
      extractRequestedTotalDurationFrames(instruction, { denominator: 1, numerator: 24 }, 1),
    ).toBe(720);
    expect(
      extractRequestedTotalDurationFrames(instruction, { denominator: 1, numerator: 24 }, 2),
    ).toBe(480);

    const consumerInstruction = '第一场40秒，第二场30秒，第三场20秒，镜头和人物动作你自己接顺。';
    expect(
      extractRequestedTotalDurationFrames(
        consumerInstruction,
        { denominator: 1, numerator: 24 },
        0,
      ),
    ).toBe(960);
    expect(
      extractRequestedTotalDurationFrames(
        consumerInstruction,
        { denominator: 1, numerator: 24 },
        1,
      ),
    ).toBe(720);
    expect(
      extractRequestedTotalDurationFrames(
        consumerInstruction,
        { denominator: 1, numerator: 24 },
        2,
      ),
    ).toBe(480);
    expect(
      extractRequestedTotalDurationFrames(
        '继续把第一场做好，整理成40秒。',
        {
          denominator: 1,
          numerator: 24,
        },
        0,
      ),
    ).toBe(960);
  });

  it('accepts concise consumer wording without requiring the phrase total duration', () => {
    const request =
      '三场还没达到90秒，请继续处理好：第1场40秒，第2场30秒，第3场20秒。你自己按故事把镜头整理顺。';
    const frameRate = { denominator: 1, numerator: 24 };
    expect(extractRequestedTotalDurationFrames(request, frameRate, 0)).toBe(960);
    expect(extractRequestedTotalDurationFrames(request, frameRate, 1)).toBe(720);
    expect(extractRequestedTotalDurationFrames(request, frameRate, 2)).toBe(480);
  });

  it('does not turn camera repair diagnostics into a user-required continuity dimension', () => {
    const envelope =
      '修复 camera_patch 的 camera 字段。原始用户要求：\n' +
      JSON.stringify({
        creatorRequest: '只改这一镜的景别和构图，其他动作和对白都保留。',
        agentSuggestion: '更新 camera 和 screen_direction。',
      });
    expect(extractRequestedContinuityDimensions(envelope)).toEqual([]);
    expect(
      extractRequestedContinuityDimensions(
        '修复 camera 字段。\n' +
          JSON.stringify({
            creatorRequest: '每镜补齐 spatial 连续性。',
            latestUserMessage: '继续，保留 sound 连续性。',
          }),
      ),
    ).toEqual(['spatial', 'sound']);
  });

  it('extracts only explicitly requested continuity dimensions', () => {
    expect(
      extractRequestedContinuityDimensions(
        '每镜补齐 action、prop、spatial、screen_direction、sound、lighting 六类连续性。',
      ),
    ).toEqual(['action', 'prop', 'spatial', 'screen_direction', 'sound', 'lighting']);
    expect(extractRequestedContinuityDimensions('保持现有连续性。')).toEqual([]);
  });
});

it('keeps unresolved spatial identities visible without emitting invalid indices', () => {
  expect(describeCurrentShotSpatialAnchors(['door', 'old-wall'], ['counter', 'door'])).toEqual({
    spatialAnchorIndices: [1],
    unresolvedSpatialAnchorIds: ['old-wall'],
    requiresExplicitSpatialChoice: true,
  });
  expect(describeCurrentShotSpatialAnchors(['door'], ['counter', 'door'])).toEqual({
    spatialAnchorIndices: [1],
  });
});

it('losslessly factors repeated staging evidence without modifying review sources', () => {
  const anchor = {
    index: 2,
    label: '桌边',
    kind: 'zone' as const,
    subjectIndex: 1,
    subjectName: '小林',
  };
  const other = { ...anchor, index: 7, label: '书架旁' };
  const action = { index: 3, text: '走到书架取书，再返回桌边。'.repeat(30) };
  const source = {
    staging: {
      spatialAxis: '桌边到书架',
      entryStateMeaning: '动作前',
      movements: Array.from({ length: 8 }, (_, index) => ({
        index,
        order: index,
        beatIndex: 0,
        scriptElementIndex: 3,
        description: `第${index}段`,
        sourceAction: action,
        fromSpatialAnchorIndex: 2,
        toSpatialAnchorIndex: 7,
        fromAnchor: anchor,
        toAnchor: other,
        subjectIndex: 1,
        subjectName: '小林',
        interactionSubjectIndex: null,
      })),
      participants: [
        {
          subjectIndex: 1,
          subjectName: '小林',
          entrySpatialAnchorIndex: 2,
          exitSpatialAnchorIndex: 7,
          entryAnchor: anchor,
          exitAnchor: other,
          initialFacing: 'scene_front' as const,
          finalFacing: 'scene_front' as const,
          initialEyelineSubjectIndex: null,
        },
      ],
    },
  };
  const before = JSON.stringify(source);
  const result = compactShotStagingReferences(source);
  const restored = {
    ...result.staging,
    movements: result.staging.movements.map((m) => ({
      ...m,
      fromAnchor: result.stagingSharedAnchors[m.fromAnchor.stagingAnchorIndex],
      toAnchor: result.stagingSharedAnchors[m.toAnchor.stagingAnchorIndex],
      sourceAction:
        m.sourceAction === null
          ? null
          : result.stagingSharedActions[m.sourceAction.stagingActionIndex],
    })),
    participants: result.staging.participants.map((p) => ({
      ...p,
      entryAnchor: result.stagingSharedAnchors[p.entryAnchor.stagingAnchorIndex],
      exitAnchor: result.stagingSharedAnchors[p.exitAnchor.stagingAnchorIndex],
    })),
  };
  expect(restored).toEqual(source.staging);
  expect(JSON.stringify(source)).toBe(before);
  expect(JSON.stringify(result).length).toBeLessThan(before.length);
  expect(result.stagingSharedAnchors).toEqual([anchor, other]);
  expect(result.stagingSharedActions).toEqual([action]);
});
