import type {
  MainAgentCharacterDesignContent,
  MainAgentStorylineDesignContent,
  StoryDocumentWriteContent,
} from '@narrativeos/contracts';

/** A second, grounded genre: no supernatural rule or off-screen decisive character. */
export function realisticStoryContent(): StoryDocumentWriteContent {
  return {
    title: '最后一张票',
    logline:
      '渡船停航前，急着赶火车的女儿发现父亲一直在等最后一位乘客，她必须决定要不要买下那张船票。',
    themeDirection: '承认亲人的劳动和失落，同时保留彼此独立的人生。',
    world: {
      timeAndPlace: '当代中国虚构滨河小城，通车新桥旁的老渡口，停航日17:55至18:25。',
      governingRules: [
        '普通现实世界；渡船按公告18:00最后一次往返，18:20返回原码头，此后永久停航。',
        '从原码头去火车站需要45分钟。许宁原定火车19:00开，车票可以付费改签到21:30同方向列车，不影响第二天的工作，但会损失费用并很晚到家。',
        '渡船单次往返票价一元，可以正常卖票；许国平是船员，只有许宁在本次故事中作为乘客出现。没有事故、重病、救援或临时提前开船。',
      ],
      worldPremise: '新桥已取代渡船，公共便利留下了一位退休船工难以体面结束的最后一天。',
    },
    storyCore: {
      premise: '一个按时下班很容易、承认再也没人需要自己却很难的傍晚。',
      dramaticQuestion: '许宁能否看见父亲真正等待的东西，而非替他安排一个退休仪式？',
      centralConflict: {
        dilemma: '按原计划赶火车，还是付出实际代价陪父亲完成最后一班。',
        opposition: '女儿用效率表达关心，父亲用工作规矩掩饰被时代留下的失落。',
      },
      emotionalPromise: {
        audienceExperience: '从催促和尴尬中逐渐看见亲情，以具体行动获得克制的暖意。',
        endingDirection: '一次被认真对待的劳动结束，两人仍然走向各自生活。',
      },
      protagonistDrive: {
        role: '回乡接父亲下班的年轻女儿。',
        externalGoal: '让父亲赶紧收工，自己按时去车站。',
        innerNeed: '学会询问和陪伴，不把安排等同于理解。',
      },
      stakes: {
        personal: '赶不上原定火车，要损失改签费用和晚间休息。',
        relational: '若只催父亲走，两人的关心会再次变成互相敷衍。',
        wider: '一个普通劳动者的最后一班可能在无人乘坐中草草结束。',
      },
      storyEngine: {
        recurringMechanism: '女儿每替父亲完成一项收工手续，他就找出另一件尚未结束的工作。',
        escalationPattern: '从收拾工具、拒绝摆拍，到认出他真正等待的是一位付钱上船的乘客。',
      },
      thematicArgument: {
        position: '理解需要付出时间，并尊重对方自己完成告别。',
        counterPosition: '只要替对方安排好下一步，就尽到了关心。',
        transformation: '许宁从催父亲下班，转为以乘客身份陪他完成最后一班。',
      },
    },
    completeStory: {
      synopsis:
        '许宁回到渡口接父亲退休下班，想在18:00前出发去赶19:00火车。父亲反复整理船票和缆绳，拒绝女儿安排的纪念照。她看到最后一页空白的售票记录，才明白他不是不会退休，而是不愿把最后一班当作从未存在。许宁付费改签，拿出一元买票。父亲没有再推辞，按公告开出最后一班。18:20两人返航，一起系好最后一根缆绳。女儿保留票根，父亲亲手摘下营业牌，送她去坐21:30的车。',
      causalSpine: {
        causalChain: [
          {
            cause: '许宁赶火车，主动替父亲收拾。',
            effect: '父亲用未完成的工作拖延，催促加重两人隔阂。',
          },
          {
            cause: '纪念照被拒绝，女儿注意到空白售票页和仍摆正的上船踏板。',
            effect: '她明白父亲需要认真完成最后一班，而非被安排告别。',
          },
          { cause: '女儿改签并买票。', effect: '父亲以船员身份完成最后航次，再主动收工。' },
        ],
        setupPayoffs: [
          {
            introducedInEpisode: 1,
            payoffEpisode: 1,
            setup: '父亲一直捋平未用的最后一张船票。',
            payoff: '女儿买下它，父亲把完整票根交到她手里。',
          },
        ],
        storyTruth:
          '许国平知道渡船应该停航；他拖延不是反对新桥，也不是想束缚女儿，而是希望自己的最后一班仍被当作真正的工作。',
      },
      ending: {
        protagonistChoice: '许宁自己付费改签火车，买票成为最后一位乘客。',
        cost: '她损失改签费用、取消当晚原有安排，要坐21:30的车并很晚到家。费用与等待不会被神奇退回。',
        centralQuestionAnswer: '她用自己付出的时间认真对待父亲的工作，不再替他规定如何告别。',
        finalState: '渡船按公告永久停航，父亲亲手收工；女儿继续原有工作和生活。',
        relationshipOutcome: '两人能直接提出小小的需要，不再只用催促和借口交流。',
      },
      episodes: [
        {
          episodeNumber: 1,
          title: '最后一张票',
          openingHook: '许宁已把父亲的工具箱拎走，他却又把上船踏板放了回去。',
          episodeGoal: '让父亲按时收工，赶上原定火车。',
          complication: '父亲拒绝摆拍，也不肯跟她离开，最后一班还有五分钟。',
          revelation: '他仍在等待一位真正的乘客。',
          decision: '许宁改签并付钱买票，按乘客的方式陪父亲。',
          stateChange: '从替对方安排，变成理解后主动付出。',
          closingHook: '父亲摘下营业牌；女儿把最后一张票收好，问他什么时候陪自己坐一次火车。',
          synopsis:
            '在最后一班渡船前，许宁明白父亲的等待，改变自己的行程，陪他完成航次，随后各自继续生活。',
        },
      ],
      seasons: [
        {
          seasonNumber: 1,
          title: '最后一班',
          startEpisodeNumber: 1,
          endEpisodeNumber: 1,
          seasonGoal: '父女完成一次彼此理解的告别。',
          centralConflict: '效率式关心与劳动者的尊严发生冲突。',
          climax: '许宁付费改签，买下一元船票。',
          endingState: '渡船停航，两人的关系松动而各自生活保留。',
          nextSeasonHook: null,
        },
      ],
    },
  };
}

export function realisticCharacterContent(): MainAgentCharacterDesignContent {
  const daughter = {
    characterKey: 'xu_ning',
    name: '许宁',
    role: 'protagonist' as const,
    aliases: [],
    description: '28岁，在外地工作的普通职员，回乡接父亲退休下班。',
    appearance: {
      everydayStyle: '衬衣长裤、通勤包，鞋跟沾着码头灰。',
      hairAndMakeup: '扎起的头发，淡妆。',
      identityMarkers: ['手机壳里夹着行程便签。'],
      stablePhysicalTraits: ['手指细长。'],
    },
    desire: '把父亲的退休安排妥当，证明自己能照顾家里。',
    externalGoal: '18:00前带父亲离开码头，赶上19:00火车。',
    fear: '父亲退休后无人需要，自己又不能常回家。',
    internalNeed: '先看见他的需要，再决定怎样关心。',
    centralConflict: '自己的行程与父亲最后一次工作的需要相撞。',
    blindSpot: '把提高效率误当成关心。',
    bottomLine: '不逼父亲放弃尊严，也不许诺放弃自己的生活。',
    arcDirection: '从代办和催促转向主动询问与陪伴。',
    personalityTraits: ['利落', '嘴硬', '肯承担'],
    prohibitedBehaviors: ['不会突然辞职留乡，也不会假装火车取消。'],
    resources: ['手机', '可付费改签的车票', '随身零钱'],
    limitations: ['不会开船；不能控制火车或渡船班次。'],
    secrets: ['嘴上嫌父亲慢，其实担心退休后他不再给自己打电话。'],
    speechStyle: '先讲具体安排和时间；心虚时补充细节。情绪变化后句子变短，少替对方作决定。',
    storyFunction: '从误解出发并承担改变行程的代价。',
    episodeStates: [
      {
        episodeNumber: 1,
        action: '改签、买票并登上最后一班渡船。',
        consequence: '很晚才能回家，但和父亲真正说上了话。',
        knownFacts: ['今天最后停航，父亲退休。', '最后往返18:00出发、18:20返回。'],
        mistakenBeliefs: ['父亲只是不习惯退休，拍张照片就能哄走。'],
        relationshipPosition: '像安排事务一样安排父亲。',
        resistance: '不停看时间，不愿承认自己误解了他。',
        resources: ['原定19:00的车票', '零钱'],
        trigger: '父亲把已经收起的上船踏板重新放下。',
      },
    ],
  };
  return {
    summary: '父女都在关心对方，但一个习惯安排，一个习惯找借口；一张真正买来的船票让他们说出需要。',
    characters: [
      daughter,
      {
        ...daughter,
        characterKey: 'xu_guoping',
        name: '许国平',
        role: 'opponent',
        description: '58岁，老渡船船员，知道新桥方便大家，今天按公告完成最后一班后退休。',
        appearance: {
          everydayStyle: '洗旧的船员工装，袖口磨薄。',
          hairAndMakeup: '短发夹白。',
          identityMarkers: ['腰间挂着一小串工作钥匙。'],
          stablePhysicalTraits: ['掌心有常年系缆磨出的厚茧。'],
        },
        desire: '把最后一班当作真正的工作完成。',
        externalGoal: '等到18:00按公告开最后一班。',
        fear: '自己的几十年劳动最终像空白的一页，从来没人需要。',
        internalNeed: '承认自己想要陪伴，而不是只会用工作作借口。',
        centralConflict: '想留住女儿陪最后一班，又怕耽误她的生活。',
        blindSpot: '不肯直接说想让她留下。',
        bottomLine: '不违反班次和安全操作，不骗女儿。',
        arcDirection: '从拖延和拒绝摆拍，到接受她的陪伴并主动收工。',
        personalityTraits: ['细致', '倔强', '怕麻烦别人'],
        prohibitedBehaviors: ['不会装病、藏车票或阻止女儿回去工作。'],
        resources: ['驾驶渡船和系缆的经验', '船票本', '工作钥匙'],
        limitations: ['不能恢复停航后的班次，不能替女儿改签。'],
        secrets: ['反复捋平最后一张船票，希望有人真买它。'],
        speechStyle: '用上船、收票、系绳等日常短话沟通。被看穿时先处理手上的东西，少讲感慨。',
        storyFunction: '用具体工作行为抵抗被草率安排退休，让女儿改变相处方式。',
        episodeStates: [
          {
            episodeNumber: 1,
            action: '接受女儿买票，完成末班并亲手摘下营业牌。',
            consequence: '承认劳动结束，也相信两人以后仍能见面。',
            knownFacts: ['新桥已通车，今天18:20后永久停航。', '女儿原定19:00的火车。'],
            mistakenBeliefs: ['说想让她陪会显得自己没用。'],
            relationshipPosition: '躲开女儿的安排，却留意她每一次看手机。',
            resistance: '以未到下班时间和需要检查缆绳推开催促。',
            resources: ['船票本', '值班钥匙'],
            trigger: '女儿要他放下工作摆拍退休纪念照。',
          },
        ],
      },
    ],
    relationships: [
      {
        relationshipKey: 'father_daughter',
        fromCharacterKey: 'xu_ning',
        toCharacterKey: 'xu_guoping',
        label: '父女',
        type: 'parent_child',
        coreTension: '互相关心，却把需要藏在安排和借口后面。',
        fromWants: '父亲能安心退休，让自己放心离开。',
        toWants: '女儿真心陪最后一班，又不用牺牲她的事业。',
        startState: '互相催促和回避。',
        finalState: '能提出小而具体的陪伴请求，各自的生活得到尊重。',
        withheldTruth: ['父亲在等女儿主动买票，而不是扮演安排告别的人。'],
        changes: [
          {
            episodeNumber: 1,
            before: '女儿替父亲规定退休仪式。',
            after: '父女分别以乘客和船员身份完成最后一班。',
            cause: '女儿看懂空白售票页，主动承担改签代价。',
          },
        ],
      },
    ],
  };
}

export function realisticStorylineContent(): MainAgentStorylineDesignContent {
  const participants = [
    { characterKey: 'xu_ning', role: 'actor' as const },
    { characterKey: 'xu_guoping', role: 'target' as const },
  ];
  const events = [
    {
      eventKey: 'pack_up',
      title: '收不完的工具',
      objective: '许宁要父亲18:00前收工去车站。',
      trigger: '17:55她拎走工具箱，父亲重新放下上船踏板。',
      action: '女儿帮忙收工具、提议拍照，父亲把船票与缆绳重新摆好。',
      turn: '父亲拒绝拍照，仍朝空荡的码头入口看。',
      outcome: '许宁停下催促，注意到空白的最后一页售票记录。',
      before: '相信安排好退休仪式就能离开。',
      after: '开始意识到父亲另有需要。',
    },
    {
      eventKey: 'buy_ticket',
      title: '买下最后一张票',
      objective: '让父亲真正完成最后一班，自己承担行程代价。',
      trigger: '许宁看到他捋平最后一张票，不停摆正上船踏板。',
      action:
        '她看一眼原定车票，付费改签到21:30，取出零钱买一元船票。父亲看见手机提示，又看向她伸出的手。',
      turn: '父亲没有替她退钱或假装没看见，而是认真找零、撕票。',
      outcome: '许宁以乘客身份上船，最后一班18:00按时出发。',
      before: '女儿站在岸上安排父亲下班。',
      after: '女儿改变自己的行程，父亲接受她的陪伴。',
    },
    {
      eventKey: 'last_crossing',
      title: '最后一次往返',
      objective: '让父女把没有说清的需要放到共同完成的事里。',
      trigger: '船离开码头，父亲照常提醒女儿坐稳。',
      action:
        '他照常驾驶，女儿保留票根。两人从具体的小事谈到退休后的生活；父亲坦白不知下班以后该先做什么，女儿不替他承诺答案。',
      turn: '父亲不再拿工作拖时间，主动按公告返航。',
      outcome: '18:20船返回原码头，两人准备亲手结束营业。',
      before: '用工作和效率避开真正的需要。',
      after: '能够承认退休的不习惯和陪伴的需要。',
    },
    {
      eventKey: 'close_pier',
      title: '收好票根',
      objective: '结束渡船工作而保留各自生活与未来联系。',
      trigger: '18:20最后返航靠岸，码头没有下一班。',
      action:
        '父亲系好最后一根缆绳，女儿递还工具，他亲手摘下营业牌。女儿收好票根，保留已付费改签的21:30车票。',
      turn: '父亲主动问她几点要去车站，不再找工作借口留下。',
      outcome: '渡船永久停航。女儿问父亲以后什么时候陪自己坐一次火车，两人带着工具离开。',
      before: '担心收工等于不再被需要。',
      after: '工作结束，父女仍有下一次见面，各自人生继续。',
    },
  ];
  return {
    summary: '收工争执使女儿看懂父亲的等待，她改签买票，父女完成最后一班并共同收工。',
    events: events.map((event, index) => ({
      episodeNumber: 1,
      sequenceInEpisode: index + 1,
      eventKey: event.eventKey,
      title: event.title,
      eventType: index === 0 ? 'discovery' : 'decision',
      objective: event.objective,
      trigger: event.trigger,
      action: event.action,
      turn: event.turn,
      outcome: event.outcome,
      participants,
      predecessorEventKeys: index === 0 ? [] : [events[index - 1]!.eventKey],
      stakes: '原定车票、晚间休息与父亲最后一次工作的尊严无法毫无代价地兼得。',
      knowledgeChange: { audienceLearns: [event.after], characterUpdates: [], withheld: [] },
      stateChanges: [
        {
          kind: index === 1 ? 'decision' : 'relationship',
          before: event.before,
          after: event.after,
        },
      ],
      episodeEndHook:
        index === events.length - 1 ? '工作结束，父女为下一次相见留下一个具体约定。' : null,
    })),
  };
}
