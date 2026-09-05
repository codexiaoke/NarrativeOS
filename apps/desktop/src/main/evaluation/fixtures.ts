import type {
  MainAgentCharacterDesignContent,
  MainAgentStorylineDesignContent,
  StoryDocumentWriteContent,
} from '@narrativeos/contracts';

// Synthetic formal documents shared by isolated Agent evaluations.
export function storyContent(): StoryDocumentWriteContent {
  return {
    completeStory: {
      causalSpine: {
        causalChain: [
          { cause: '全城的钟每夜同时停顿一分钟。', effect: '林钟发现客人们丢失了相同的记忆。' },
          { cause: '林钟追查停顿的机械声。', effect: '他找到父亲留下的中央钟室钥匙。' },
          {
            cause: '他用钥匙打开被封闭的钟室。',
            effect: '他必须在保留父亲记忆与归还全城时间之间选择。',
          },
        ],
        setupPayoffs: [
          {
            introducedInEpisode: 1,
            payoff: '钥匙打开中央钟室，迫使他面对真相。',
            payoffEpisode: 1,
            setup: '林钟一直随身带着父亲的旧钥匙。',
          },
        ],
        storyTruth:
          '父亲曾为保住儿子最后一段童年记忆，让中央钟每天从全城借走一分钟；这份爱逐渐变成所有人的缺口。',
      },
      ending: {
        centralQuestionAnswer: '林钟选择让时间重新属于每个人，而不是独占父亲留下的记忆。',
        cost: '他永久失去了父亲陪他修钟的最后一分钟记忆。',
        finalState: '全城的钟重新连续走动，林钟开始用当下的生活继续纪念父亲。',
        protagonistChoice: '他亲手拆下保存私人记忆的发条，把被借走的时间归还全城。',
        relationshipOutcome: '他不再把父亲当成必须占有的过去，而是接受那段关系已经完成。',
      },
      episodes: [
        {
          closingHook: '全城的钟恢复走动，林钟却已听不见父亲的声音。',
          complication: '每次他靠近真相，自己对父亲的记忆就更鲜明，放手也更困难。',
          decision: '林钟决定拆下发条，不再让全城为他的私人记忆付出代价。',
          episodeGoal: '林钟要在下一次停顿前找出全城失时的原因。',
          episodeNumber: 1,
          openingHook: '午夜到来，全城所有钟同时停了一分钟。',
          revelation: '林钟发现中央钟里存着父亲留下的最后一分钟记忆。',
          stateChange: '他从拼命保留过去，转为主动承担失去并归还全城的时间。',
          synopsis:
            '全城每夜同时失去一分钟，林钟从客人的记忆缺口追到中央钟室。守钟人周岚拦住他，怕拆除发条会让师父最后的声音消失。他发现父亲为留住一段爱而让全城代为付费。周岚最终松开护住发条的手，林钟亲手拆下发条，归还时间并承受失去最后一分钟记忆的代价。',
          title: '失时',
        },
      ],
      seasons: [
        {
          centralConflict: '林钟必须在保留私人记忆与归还公共时间之间持续作出选择。',
          climax: '第一集结尾，林钟亲手拆下保存父亲记忆的发条。',
          endEpisodeNumber: 1,
          endingState: '全城时间恢复连续流动，林钟接受父亲的记忆无法继续被占有。',
          nextSeasonHook: null,
          seasonGoal: '查明全城失时的真相，并让公共时间重新属于每个人。',
          seasonNumber: 1,
          startEpisodeNumber: 1,
          title: '归还时间',
        },
      ],
      synopsis:
        '林钟发现全城每夜都会丢失同一分钟与相关记忆。他沿着钟表的异常声追到父亲封存的中央钟室，看见父亲为保住两人最后一段回忆，让整座城市持续付出时间。在留住父亲与归还全城之间，他选择拆掉发条，失去那段记忆，也让所有钟重新向前。',
    },
    logline: '一名修表师必须在留住亡父最后一分钟记忆与归还全城被偷走的时间之间做出选择。',
    storyCore: {
      centralConflict: {
        dilemma: '留住父亲，还是归还全城的时间。',
        opposition: '中央钟将他的爱与全城的损失绑在一起。',
      },
      dramaticQuestion: '林钟能否接受失去，让时间重新属于每个人？',
      emotionalPromise: {
        audienceExperience: '在悬疑倒计时中经历一次关于爱与放手的选择。',
        endingDirection: '以主动牺牲完成情感释放。',
      },
      premise: '在一座每天丢失一分钟的城市，修表师发现被偷走的时间藏着亡父留给他的记忆。',
      protagonistDrive: {
        externalGoal: '找出全城钟表停顿的原因并修复它。',
        innerNeed: '接受爱不需要通过永久占有记忆来证明。',
        role: '对时间异常最敏感的年轻修表师。',
      },
      stakes: {
        personal: '他可能永久失去父亲的最后记忆。',
        relational: '他与城市中每个被偷走时间的人站在对立面。',
        wider: '整座城市的记忆和时间将继续崩解。',
      },
      storyEngine: {
        escalationPattern: '每次停顿都夺走更重要的记忆，也让父亲的形象更清晰。',
        recurringMechanism: '修复一枚异常钟表，就揭开一段被偷走的时间。',
      },
      thematicArgument: {
        counterPosition: '只要记忆不消失，失去的人就仍然属于自己。',
        position: '爱的价值在于改变当下，不在于永久占有过去。',
        transformation: '林钟从守住记忆转为承受遗忘，并选择继续生活。',
      },
    },
    themeDirection: '爱与放手：真正的纪念不是让世界为私人记忆付费。',
    title: '失落的一分钟',
    world: {
      governingRules: [
        '中央钟每天午夜从全城借走一分钟。',
        '被借走的时间会连同其中发生的记忆一起消失。',
      ],
      timeAndPlace: '当代架空城市，以中央钟楼和林钟的钟表铺为核心地点。',
      worldPremise: '城市的公共时间被一枚保存私人记忆的发条持续侵占。',
    },
  };
}

export function characterContent(): MainAgentCharacterDesignContent {
  const episodeState = {
    action: '进入中央钟室追查真相。',
    consequence: '被迫面对记忆的代价。',
    episodeNumber: 1,
    knownFacts: ['全城的钟会在午夜同时停摆。'],
    mistakenBeliefs: [],
    relationshipPosition: '彼此隐瞒核心动机。',
    resistance: '不愿相信对方会承担代价。',
    resources: ['中央钟室钥匙。'],
    trigger: '午夜钟声突然消失。',
  };
  const shared = {
    aliases: [],
    appearance: {
      everydayStyle: '磨旧的深色工装。',
      hairAndMakeup: '自然短发，不刻意修饰。',
      identityMarkers: ['随身携带铜制怀表。'],
      stablePhysicalTraits: ['右手有一道修表留下的旧伤。'],
    },
    arcDirection: '从逃避失去转为主动承担。',
    blindSpot: '把沉默误认为保护。',
    bottomLine: '不让无辜者继续承担代价。',
    centralConflict: '私人记忆与公共时间无法同时保全。',
    description: '守着旧钟表铺、对时间异常格外敏感的修表师。',
    desire: '保住与父亲有关的最后记忆。',
    episodeStates: [episodeState],
    externalGoal: '恢复全城正常流动的时间。',
    fear: '再也无法回想父亲陪自己修钟的最后一分钟。',
    internalNeed: '接受爱不依赖永久占有记忆。',
    limitations: ['只能用修表技术拆除发条，无法复制其中的记忆。'],
    personalityTraits: ['克制', '执拗'],
    prohibitedBehaviors: ['不会主动牺牲无辜者。'],
    resources: ['修表技术', '父亲留下的钥匙'],
    secrets: ['一直不肯修好父亲留下的怀表，怕再也没有等待他的理由。'],
    speechStyle: '寡言、遇到情感问题就转说机械故障；着急时省掉主语，不说主题金句。',
    storyFunction: '推动真相调查并做出最终选择。',
  };
  return {
    characters: [
      { ...shared, characterKey: 'lin', name: '林钟', role: 'protagonist' },
      {
        ...shared,
        characterKey: 'zhou',
        name: '周岚',
        role: 'opponent',
        description: '年长的钟楼值守人，林钟父亲曾教她修钟。',
        desire: '保存师父留下的唯一声音。',
        externalGoal: '在午夜前阻止林钟拆走发条。',
        internalNeed: '承认保护过去不能以陌生人的损失为代价。',
        fear: '失去师父的声音后，自己的值守不再有意义。',
        speechStyle: '说话耐心、习惯先安排实际事务；被逼急时会用规矩堵人，不用钟表比喻。',
        secrets: ['知道发条里保存的是师父与儿子共同修钟的最后一分钟。'],
        resources: ['钟楼值守经验', '中央钟室的日常维护知识'],
        episodeStates: [
          {
            ...episodeState,
            action: '挡住林钟伸向发条的手，最后主动松开。',
            consequence: '与林钟一起承担失去声音的代价。',
            knownFacts: ['发条保存林钟父亲的最后一分钟记忆。'],
            resources: ['值守钥匙'],
            resistance: '不肯承认守护记忆正在伤害全城。',
          },
        ],
        storyFunction: '阻止主角拆除中央钟，迫使他正视记忆的价值。',
      },
    ],
    relationships: [
      {
        changes: [
          {
            after: '共同承担公开真相的后果。',
            before: '彼此隐瞒。',
            cause: '林钟打开中央钟室并看见完整真相。',
            episodeNumber: 1,
          },
        ],
        coreTension: '林钟要归还时间，周岚要保住记忆。',
        finalState: '共同承担公开真相的后果。',
        fromCharacterKey: 'lin',
        fromWants: '让时间重新流动。',
        label: '守钟同盟',
        relationshipKey: 'lin_zhou',
        startState: '彼此隐瞒。',
        toCharacterKey: 'zhou',
        toWants: '保住中央钟里的记忆。',
        type: 'opposition',
        withheldTruth: ['中央钟保存的是林钟父亲的最后记忆。'],
      },
    ],
    summary: '两个守钟人围绕私人记忆与公共时间形成核心对抗。',
  };
}

export function storylineContent(): MainAgentStorylineDesignContent {
  const event = {
    episodeNumber: 1,
    knowledgeChange: {
      audienceLearns: ['中央钟正在夺走全城的时间。'],
      characterUpdates: [],
      withheld: [],
    },
    participants: [{ characterKey: 'lin', role: 'actor' as const }],
    stakes: '下一次停摆会让更多人永久失去重要记忆。',
  };
  return {
    events: [
      {
        ...event,
        action: '林钟逐一比对停摆钟表的齿轮磨损。',
        episodeEndHook: null,
        eventKey: 'clock_stops',
        eventType: 'discovery',
        objective: '找出全城钟表同时停摆的共同原因。',
        outcome: '他确认所有异常都指向中央钟楼。',
        predecessorEventKeys: [],
        sequenceInEpisode: 1,
        stateChanges: [{ after: '确认异常源头。', before: null, kind: 'information' }],
        title: '钟表同时停摆',
        trigger: '午夜到来，全城钟表同时缺失一分钟。',
        turn: '普通机械故障不可能留下完全相同的磨损。',
      },
      {
        ...event,
        action: '林钟用父亲留下的钥匙打开中央钟，周岚护住发条不让他拆除。',
        episodeEndHook: null,
        participants: [
          { characterKey: 'lin', role: 'actor' },
          { characterKey: 'zhou', role: 'target' },
        ],
        eventKey: 'open_clock',
        eventType: 'decision',
        objective: '在下一次停摆前关闭夺取时间的装置。',
        outcome: '他看见发条中封存着父亲最后一分钟的记忆。',
        predecessorEventKeys: ['clock_stops'],
        sequenceInEpisode: 2,
        stateChanges: [{ after: '决定拆除发条。', before: '只想修复故障。', kind: 'decision' }],
        title: '打开中央钟',
        trigger: '所有异常钟表在同一刻指向中央钟楼。',
        turn: '关闭装置也会永久删除父亲留下的记忆。',
      },
      {
        ...event,
        action:
          '周岚松开护住发条的手，林钟亲手拆下发条；回到钟表铺，他想不起父亲教的最后一句话，却独自把怀表修好。',
        episodeEndHook: '全城的钟恢复走动，林钟已听不见父亲的声音，他把修好的怀表放回口袋。',
        eventKey: 'return_time',
        eventType: 'decision',
        sequenceInEpisode: 3,
        participants: [
          { characterKey: 'lin', role: 'actor' },
          { characterKey: 'zhou', role: 'affected' },
        ],
        objective: '把公共时间归还每个人，不再让全城付出代价。',
        outcome:
          '时间恢复连续流动；林钟失去与父亲共同修钟的最后一分钟记忆，仍用留下的手艺继续生活。',
        predecessorEventKeys: ['open_clock'],
        stateChanges: [
          {
            kind: 'decision',
            before: '想保住发条里的父亲声音。',
            after: '亲手拆除发条，接受失去最后一分钟记忆。',
          },
        ],
        title: '归还一分钟',
        trigger: '下一次午夜停摆将至，周岚护住发条的手开始发抖。',
        turn: '他只能记住父亲最后的话或归还全城的时间，两者无法兼得。',
      },
    ],
    summary: '林钟追查失时，在周岚的阻拦下发现父亲记忆的代价，最终拆除发条、归还时间并承受失去。',
  };
}
