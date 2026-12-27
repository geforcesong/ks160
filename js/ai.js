/* 昆山 160 分 - 智能电脑 AI 引擎（实时记牌 + 缺门/主牌追踪 + 2v2 团队配合 + 残局保底/抠底） */
(function (global) {
  'use strict';

  const KS160 = (global.KS160 = global.KS160 || {});
  const C = KS160.CONST;
  const R = KS160.Rules;

  // 创建单局记牌器（字段与 UI 记牌器面板保持完全兼容）
  function createTracker() {
    return {
      playedByKey: Object.create(null), // key -> 已出张数 (0..4)
      voidSuits: [new Set(), new Set(), new Set(), new Set()], // seat -> 已暴露缺门的有效花色
      playedPoints: 0,
      tricksPlayed: 0
    };
  }

  function recordTrick(tracker, trickPlays, trumpSuit, levelRank) {
    if (!trickPlays || trickPlays.length === 0) return;
    const leadPat = trickPlays[0].pattern || R.analyzePattern(trickPlays[0].cards, trumpSuit, levelRank);
    const leadSuit = leadPat.effSuit;

    for (let i = 0; i < trickPlays.length; i++) {
      const play = trickPlays[i];
      let hasNonLead = false;
      for (const c of play.cards) {
        tracker.playedByKey[c.key] = (tracker.playedByKey[c.key] || 0) + 1;
        tracker.playedPoints += c.points || 0;
        if (i > 0 && R.getEffectiveSuit(c, trumpSuit, levelRank) !== leadSuit) {
          hasNonLead = true;
        }
      }
      if (hasNonLead) {
        tracker.voidSuits[play.seat].add(leadSuit);
      }
    }
    tracker.tricksPlayed++;
  }

  // 列出某有效花色的全部牌键与牌力
  function getSuitKeySpecs(effSuit, trumpSuit, levelRank) {
    const list = [];
    if (effSuit === 'trump') {
      list.push({ key: 'joker:BJ', power: 1000 });
      list.push({ key: 'joker:SJ', power: 900 });
      if (trumpSuit) {
        list.push({ key: `${trumpSuit}:${levelRank}`, power: 800 });
      }
      for (const s of C.SUITS) {
        if (s !== trumpSuit) {
          list.push({ key: `${s}:${levelRank}`, power: 700 });
        }
      }
      if (trumpSuit) {
        for (const rk of C.RANKS) {
          if (rk === levelRank) continue;
          list.push({ key: `${trumpSuit}:${rk}`, power: 200 + C.RANK_VALUE[rk] });
        }
      }
    } else {
      for (const rk of C.RANKS) {
        if (rk === levelRank) continue;
        list.push({ key: `${effSuit}:${rk}`, power: C.RANK_VALUE[rk] });
      }
    }
    return list;
  }

  // 构建当前决策瞬间的“合法可见情报快照”（仅使用已出牌、当前墩、自己手牌及庄家自己的扣底牌）
  function buildLiveKnowledge(seat, hand, trickPlays, ctx) {
    const { trumpSuit, levelRank, dealerSeat, tracker, bottomCards } = ctx;
    const seenByKey = Object.create(null);

    if (tracker && tracker.playedByKey) {
      for (const k in tracker.playedByKey) {
        seenByKey[k] = tracker.playedByKey[k];
      }
    }
    for (const c of hand) {
      seenByKey[c.key] = (seenByKey[c.key] || 0) + 1;
    }
    if (seat === dealerSeat && Array.isArray(bottomCards)) {
      for (const c of bottomCards) {
        seenByKey[c.key] = (seenByKey[c.key] || 0) + 1;
      }
    }

    const voidSuits = [
      new Set(tracker ? tracker.voidSuits[0] : []),
      new Set(tracker ? tracker.voidSuits[1] : []),
      new Set(tracker ? tracker.voidSuits[2] : []),
      new Set(tracker ? tracker.voidSuits[3] : [])
    ];

    if (trickPlays && trickPlays.length > 0) {
      const leadPat = trickPlays[0].pattern || R.analyzePattern(trickPlays[0].cards, trumpSuit, levelRank);
      const leadSuit = leadPat.effSuit;
      for (let i = 0; i < trickPlays.length; i++) {
        const play = trickPlays[i];
        let hasNonLead = false;
        for (const c of play.cards) {
          seenByKey[c.key] = (seenByKey[c.key] || 0) + 1;
          if (i > 0 && R.getEffectiveSuit(c, trumpSuit, levelRank) !== leadSuit) {
            hasNonLead = true;
          }
        }
        if (hasNonLead) {
          voidSuits[play.seat].add(leadSuit);
        }
      }
    }

    const myTeam = C.SEATS[seat].team;
    const partnerSeat = (seat + 2) % 4;
    const oppSeats = [0, 1, 2, 3].filter(s => C.SEATS[s].team !== myTeam);

    // 计算当前墩排在自己后面尚未出牌的座位
    const afterSeats = [];
    if (trickPlays && trickPlays.length > 0) {
      const leadSeat = trickPlays[0].seat;
      for (let step = trickPlays.length + 1; step < 4; step++) {
        afterSeats.push((leadSeat + step) % 4);
      }
    } else {
      for (let step = 1; step < 4; step++) {
        afterSeats.push((seat + step) % 4);
      }
    }
    const afterOpponents = afterSeats.filter(s => C.SEATS[s].team !== myTeam);

    const suitSpecCache = Object.create(null);
    const getSpecs = (effSuit) => {
      if (!suitSpecCache[effSuit]) {
        suitSpecCache[effSuit] = getSuitKeySpecs(effSuit, trumpSuit, levelRank);
      }
      return suitSpecCache[effSuit];
    };

    const outsideCount = (key) => Math.max(0, C.DECK_COUNT - (seenByKey[key] || 0));

    const remainingOutsideSuit = (effSuit) => {
      let sum = 0;
      for (const item of getSpecs(effSuit)) {
        sum += outsideCount(item.key);
      }
      return sum;
    };

    // 检查某组牌在所有场外未见牌中是否已无更大同张数组压制
    const isBoss = (effSuit, power, count) => {
      for (const item of getSpecs(effSuit)) {
        if (item.power <= power) continue;
        if (outsideCount(item.key) >= count) return false;
      }
      return true;
    };

    const maxOutsidePower = (effSuit, count) => {
      let maxP = -1;
      for (const item of getSpecs(effSuit)) {
        if (outsideCount(item.key) >= count && item.power > maxP) {
          maxP = item.power;
        }
      }
      return maxP;
    };

    const remainTrumpsOutside = remainingOutsideSuit('trump');
    const allOpponentsVoidTrump = remainTrumpsOutside === 0 ||
      oppSeats.every(s => voidSuits[s].has('trump'));

    const canSeatRuff = (s, effSuit) => {
      if (effSuit === 'trump') return false;
      if (remainTrumpsOutside === 0) return false;
      return voidSuits[s].has(effSuit) && !voidSuits[s].has('trump');
    };

    const isAnyOpponentVoidCanRuff = (effSuit) => {
      if (effSuit === 'trump' || allOpponentsVoidTrump) return false;
      return oppSeats.some(s => canSeatRuff(s, effSuit));
    };

    const isPartnerVoidCanRuff = (effSuit) => canSeatRuff(partnerSeat, effSuit);

    // 关键分值局势紧张系数（临近 160 上台线或 80/240 升级线时更珍惜分牌）
    const defScore = ctx.defenderScore || 0;
    let pointUrgency = 1.0;
    if (defScore >= 120 && defScore < 160) pointUrgency = 1.38;
    else if ((defScore >= 55 && defScore < 80) || (defScore >= 205 && defScore < 240)) pointUrgency = 1.18;

    return {
      seat,
      myTeam,
      partnerSeat,
      oppSeats,
      afterSeats,
      afterOpponents,
      voidSuits,
      outsideCount,
      remainingOutsideSuit,
      remainTrumpsOutside,
      allOpponentsVoidTrump,
      isBoss,
      maxOutsidePower,
      canSeatRuff,
      isAnyOpponentVoidCanRuff,
      isPartnerVoidCanRuff,
      pointUrgency
    };
  }

  // ==================== 单张留牌价值与拆牌代价 ====================

  // 基础留牌价值（越高越舍不得丢掉）
  function getBaseKeepValue(card, trumpSuit, levelRank, knowledge) {
    const p = R.getCardPower(card, trumpSuit, levelRank);
    if (p >= 1000) return 122; // 大王
    if (p >= 900) return 100;  // 小王
    if (p >= 800) return 86;   // 主级牌
    if (p >= 700) return 70;   // 副级牌
    if (p >= 200) {
      // 普通主牌：5..A -> 23..45
      return 23 + (p - 205) * 2.4;
    }
    // 副牌：5..A
    let val = 4 + (p - 5) * 1.9;
    if (p === 14) val += 15;
    if (knowledge) {
      const eff = R.getEffectiveSuit(card, trumpSuit, levelRank);
      if (knowledge.isBoss(eff, p, 1)) val += 11;
    }
    return val;
  }

  // 从一个同张组（大小为 groupSize）中仅抽走 takeCnt 张的拆牌代价
  function getSplitPenalty(card, groupSize, takeCnt, trumpSuit, levelRank) {
    if (takeCnt >= groupSize || groupSize <= 1) return 0;
    const isT = R.isTrump(card, trumpSuit, levelRank);
    const p = R.getCardPower(card, trumpSuit, levelRank);
    const isHigh = isT ? p >= 211 : p >= 13;

    if (groupSize === 2) {
      return isT ? (isHigh ? 13 : 9) : (isHigh ? 9 : 6);
    }
    if (groupSize === 3) {
      if (takeCnt === 1) return isT ? (isHigh ? 22 : 16) : (isHigh ? 15 : 10);
      return isT ? (isHigh ? 18 : 13) : (isHigh ? 12 : 8);
    }
    // groupSize === 4
    return isT ? 28 : 18;
  }

  // 垫牌给对手时的单张损失代价（兼顾不送分、不扔大牌/王/级牌、尽量不拆对）
  function getDuckCardCost(card, groupSize, trumpSuit, levelRank, knowledge) {
    const keep = getBaseKeepValue(card, trumpSuit, levelRank, knowledge);
    const split = getSplitPenalty(card, groupSize, 1, trumpSuit, levelRank);
    const urgency = knowledge ? knowledge.pointUrgency : 1.0;
    const ptPenalty = (card.points || 0) * 3.8 * urgency;
    return keep + split + ptPenalty;
  }

  // 给稳赢队友顺分时的单张收益分（越高越优先出；绝不顺主/副级牌与大王/小王/A！）
  function getFeedCardScore(card, groupSize, trumpSuit, levelRank, knowledge) {
    const p = R.getCardPower(card, trumpSuit, levelRank);
    const keep = getBaseKeepValue(card, trumpSuit, levelRank, knowledge);
    const split = getSplitPenalty(card, groupSize, 1, trumpSuit, levelRank);
    const pts = card.points || 0;

    // 关键保护：打 5/10/K 时，级牌（power >= 700）虽带分，绝不能当作普通分牌顺给队友！
    if (p >= 700) {
      return -200 - keep - split;
    }

    if (pts > 0) {
      const urgency = knowledge ? knowledge.pointUrgency : 1.0;
      const isT = R.isTrump(card, trumpSuit, levelRank);
      // 优先顺副牌 10/K/5，次顺普通主牌 10/K/5；同等分值优先顺 10 而留 K
      const suitAdj = isT ? -14 : 0;
      return pts * 6.5 * urgency + suitAdj - keep * 0.45 - split * 0.85;
    }

    // 无分牌可顺时，退化为“扔最不值钱的垃圾牌”，保护 A、大主和好对子
    return -keep - split;
  }

  // ==================== 1. 叫主 / 反主决策 ====================

  function chooseDeclaration(seat, hand, levelRank, currentDeclaration, dealProgress) {
    const options = R.getAvailableDeclarations(hand, levelRank, currentDeclaration, seat);
    if (options.length === 0) return null;

    // 统计全局硬主牌力（大小王 + 所有花色级牌），影响抢庄和反主意愿
    let bjCnt = 0, sjCnt = 0, totalLevelCnt = 0;
    for (const c of hand) {
      if (c.rank === 'BJ') bjCnt++;
      else if (c.rank === 'SJ') sjCnt++;
      else if (c.rank === levelRank) totalLevelCnt++;
    }
    const globalTrumpBonus = bjCnt * 3.8 + sjCnt * 2.5 + totalLevelCnt * 1.4;

    const suitScore = {};
    for (const suit of C.SUITS) {
      const inSuit = hand.filter(c => c.suit === suit && c.rank !== levelRank);
      const levelCnt = hand.filter(c => c.suit === suit && c.rank === levelRank).length;
      const groups = R.groupByKey(inSuit, suit, levelRank);
      let score = inSuit.length * 2.3 + levelCnt * 7.8;
      for (const g of groups) {
        if (g.count >= 2) score += g.count * 2.1;
        if (g.rank === 'A') score += g.count * 2.4;
        if (g.rank === 'K') score += g.count * 1.1;
      }
      suitScore[suit] = score;
    }

    options.sort((a, b) => (suitScore[b.suit] + b.count * 4.5) - (suitScore[a.suit] + a.count * 4.5));
    const best = options[0];
    const bestScore = suitScore[best.suit];
    const effectiveScore = bestScore + globalTrumpBonus * 0.45;

    if (!currentDeclaration) {
      const threshold = dealProgress < 0.55 ? 22 : (dealProgress < 0.85 ? 16 : 11);
      if (best.count >= 2 && bestScore >= 16) return best;
      if (effectiveScore >= threshold) return best;
      return null;
    }

    // 自己已亮主 -> 拿到更多同花色级牌直接加固
    if (currentDeclaration.seat === seat) {
      return best;
    }

    // 队友已亮主 -> 除非自己 3 张以上级牌且花色压倒性更强，否则不抢队友
    const sameTeam = C.SEATS[currentDeclaration.seat].team === C.SEATS[seat].team;
    if (sameTeam) {
      if (best.count >= 3 && bestScore >= 32) return best;
      return null;
    }

    // 对手亮主 -> 对比反主花色与当前主花色在自己手里的质量，别反成一门极差的主
    const curSuitScore = suitScore[currentDeclaration.suit] || 0;
    if (best.count >= 3 && bestScore >= 20) return best;
    if (best.count >= 2 && bestScore >= 17 && bestScore >= curSuitScore - 3) {
      return best;
    }
    return null;
  }

  // ==================== 2. 庄家智能埋底（整门绝门规划 + 控分护底） ====================

  function chooseBuryCards(hand, trumpSuit, levelRank) {
    const target = C.BOTTOM_SIZE;
    const trumpCards = hand.filter(c => R.isTrump(c, trumpSuit, levelRank));
    const highTrumpCnt = trumpCards.filter(c => R.getCardPower(c, trumpSuit, levelRank) >= 700).length;
    const strongTrumpControl = trumpCards.length >= 21 && highTrumpCnt >= 5;
    const mediumTrumpControl = trumpCards.length >= 16;

    const sideSuits = C.SUITS.filter(s => s !== trumpSuit);
    const bySide = {};
    for (const s of sideSuits) {
      bySide[s] = hand.filter(c => R.getEffectiveSuit(c, trumpSuit, levelRank) === s);
    }

    const fullGroups = R.groupByKey(hand, trumpSuit, levelRank);
    const groupSizeMap = Object.create(null);
    for (const g of fullGroups) groupSizeMap[g.key] = g.count;

    // 评价单张牌埋底的代价（越低越适合埋底）
    const buryUnitCost = (card, groupSz) => {
      const isT = R.isTrump(card, trumpSuit, levelRank);
      if (isT) {
        return 180 + R.getCardPower(card, trumpSuit, levelRank) * 0.35;
      }
      const rv = C.RANK_VALUE[card.rank] || 5;
      let cost = rv * 2.2;
      if (card.rank === 'A') cost += 34;
      if (groupSz === 2) cost += 14;
      if (groupSz === 3) cost += 32;
      if (groupSz === 4) cost += 56;
      if (card.points > 0) {
        // 扣底放分极易被抠底翻倍，只有主牌极强时才允许略微埋分
        cost += card.points * (strongTrumpControl ? 1.5 : 4.2);
      }
      return cost;
    };

    // 给定必须清空的副花色集合 voidSet，构造 8 张埋底方案并评估总得分（越低越好）
    const evaluatePlan = (voidSuitsList) => {
      const buried = [];
      const buriedIds = new Set();
      for (const s of voidSuitsList) {
        for (const c of bySide[s]) {
          buried.push(c);
          buriedIds.add(c.id);
        }
      }
      if (buried.length > target) return null;

      // 剩余可埋名额：从非锁定牌中按组/单张贪心挑选代价最低的牌（避免无谓拆对）
      const needMore = target - buried.length;
      if (needMore > 0) {
        const pool = hand.filter(c => !buriedIds.has(c.id));
        const poolGroups = R.groupByKey(pool, trumpSuit, levelRank);

        // 构造候选单张列表，动态处理“刚好剩 >=2 个名额且低价值对子可整体埋掉”
        const remainingPool = pool.slice();
        const remKeyCnt = Object.create(null);
        for (const c of remainingPool) remKeyCnt[c.key] = (remKeyCnt[c.key] || 0) + 1;

        while (buried.length < target && remainingPool.length > 0) {
          const slotsLeft = target - buried.length;
          let bestPick = null;
          let bestAvgCost = Infinity;

          // 1) 单张埋入
          for (const c of remainingPool) {
            const gSz = remKeyCnt[c.key];
            const cost = buryUnitCost(c, gSz) + (gSz === 2 ? 7 : (gSz >= 3 ? 16 : 0));
            if (cost < bestAvgCost) {
              bestAvgCost = cost;
              bestPick = [c];
            }
          }

          // 2) 若还剩 >=2 个名额，考虑整对埋掉无分小对子（比拆两个对子或埋单张分牌更干净）
          if (slotsLeft >= 2) {
            for (const g of poolGroups) {
              const avail = remainingPool.filter(c => c.key === g.key);
              if (avail.length === 2 && !R.isTrump(avail[0], trumpSuit, levelRank)) {
                const pairAvg = buryUnitCost(avail[0], 1) + 4; // 整对埋掉不产生拆对惩罚
                if (pairAvg < bestAvgCost) {
                  bestAvgCost = pairAvg;
                  bestPick = avail.slice(0, 2);
                }
              }
            }
          }

          if (!bestPick) break;
          for (const c of bestPick) {
            buried.push(c);
            buriedIds.add(c.id);
            remKeyCnt[c.key]--;
            const idx = remainingPool.indexOf(c);
            if (idx !== -1) remainingPool.splice(idx, 1);
          }
        }
      }

      if (buried.length !== target) return null;

      // 计算整套方案的总代价
      let totalCost = 0;
      let buriedPts = 0;
      const buriedByKey = Object.create(null);
      for (const c of buried) {
        buriedByKey[c.key] = (buriedByKey[c.key] || 0) + 1;
        buriedPts += c.points || 0;
      }

      for (const c of buried) {
        const origCnt = groupSizeMap[c.key] || 1;
        const bCnt = buriedByKey[c.key] || 1;
        // 若把某对子/三张只埋了一半，额外加拆组罚分
        const splitAdj = (bCnt < origCnt && !R.isTrump(c, trumpSuit, levelRank)) ? 6 : 0;
        totalCost += buryUnitCost(c, bCnt === origCnt ? Math.min(origCnt, 2) : origCnt) + splitAdj;
      }

      // 扣底总分非线性惩罚（一次埋 25+ 分极危险，除非绝对主控）
      if (!strongTrumpControl && buriedPts >= 15) {
        totalCost += (buriedPts - 10) * 2.8;
      }

      // 完整绝门奖励：统计扣底后手中彻底清空的副花色数量
      let fullVoidCount = 0;
      for (const s of sideSuits) {
        const keptInSuit = bySide[s].filter(c => !buriedIds.has(c.id)).length;
        if (keptInSuit === 0 && bySide[s].length > 0) {
          fullVoidCount++;
        } else if (keptInSuit === 1) {
          // 留 1 张孤牌既没造出绝门又容易送人，略微扣分（除非那 1 张是 A）
          const lone = bySide[s].find(c => !buriedIds.has(c.id));
          if (lone && lone.rank !== 'A') totalCost += 8;
        }
      }

      const voidReward = mediumTrumpControl ? 34 : 22;
      totalCost -= fullVoidCount * voidReward;

      return { cards: buried, totalCost };
    };

    // 枚举副花色子集（3 个副花色共 2^3 = 8 种绝门规划）
    let bestPlan = null;
    const subsetCount = 1 << sideSuits.length;
    for (let mask = 0; mask < subsetCount; mask++) {
      const chosenSuits = [];
      let sumLen = 0;
      for (let i = 0; i < sideSuits.length; i++) {
        if (mask & (1 << i)) {
          chosenSuits.push(sideSuits[i]);
          sumLen += bySide[sideSuits[i]].length;
        }
      }
      if (sumLen > target) continue;
      const plan = evaluatePlan(chosenSuits);
      if (plan && (!bestPlan || plan.totalCost < bestPlan.totalCost)) {
        bestPlan = plan;
      }
    }

    return bestPlan ? bestPlan.cards : hand.slice(0, target);
  }

  // ==================== 3. 合法跟牌候选构造器 ====================

  // 在同一花色内按指定策略构造一套 100% 满足 req 强制跟牌要求的组合
  function buildFollowCandidate(handInSuit, leadCount, leadShape, req, trumpSuit, levelRank, mode, targetPower, knowledge, allowSplitHigherForPair) {
    // mode: 'duck' | 'feed' | 'beatMin' | 'beatBoss' | 'beatStrong'
    const groups = R.groupByKey(handInSuit, trumpSuit, levelRank);
    const chosen = [];
    const usedIds = new Set();

    const availCards = (g) => g.cards.filter(c => !usedIds.has(c.id));

    const pickFromGroup = (g, cnt) => {
      const avail = availCards(g);
      const take = avail.slice(0, cnt);
      for (const c of take) {
        chosen.push(c);
        usedIds.add(c.id);
      }
      return take.length;
    };

    // 对可用来填补 needSize 槽位的候选组排序（排在最前的最优）
    const sortGroups = (list, needSize, slotTargetPower) => {
      const copy = list.slice();
      copy.sort((a, b) => {
        const aAvail = availCards(a).length;
        const bAvail = availCards(b).length;
        const aCard = a.cards[0];
        const bCard = b.cards[0];

        if (mode === 'feed') {
          const aScore = getFeedCardScore(aCard, aAvail, trumpSuit, levelRank, knowledge) * needSize
            - getSplitPenalty(aCard, aAvail, needSize, trumpSuit, levelRank);
          const bScore = getFeedCardScore(bCard, bAvail, trumpSuit, levelRank, knowledge) * needSize
            - getSplitPenalty(bCard, bAvail, needSize, trumpSuit, levelRank);
          return bScore - aScore;
        }

        if (mode === 'duck') {
          const aCost = getDuckCardCost(aCard, aAvail, trumpSuit, levelRank, knowledge) * needSize
            + getSplitPenalty(aCard, aAvail, needSize, trumpSuit, levelRank);
          const bCost = getDuckCardCost(bCard, bAvail, trumpSuit, levelRank, knowledge) * needSize
            + getSplitPenalty(bCard, bAvail, needSize, trumpSuit, levelRank);
          return aCost - bCost;
        }

        // beatMin / beatBoss / beatStrong
        const aBeat = a.power > slotTargetPower ? 0 : 1;
        const bBeat = b.power > slotTargetPower ? 0 : 1;
        if (aBeat !== bBeat) return aBeat - bBeat;

        if (aBeat === 0) {
          if (mode === 'beatBoss') {
            const aBoss = knowledge && knowledge.isBoss(a.effSuit, a.power, needSize) ? 0 : 1;
            const bBoss = knowledge && knowledge.isBoss(b.effSuit, b.power, needSize) ? 0 : 1;
            if (aBoss !== bBoss) return aBoss - bBoss;
            // 同为绝大顶牌时，选代价最小的顶牌（例如小王已顶大就别交大王）
            const aCost = getBaseKeepValue(aCard, trumpSuit, levelRank, knowledge) * needSize
              + getSplitPenalty(aCard, aAvail, needSize, trumpSuit, levelRank);
            const bCost = getBaseKeepValue(bCard, trumpSuit, levelRank, knowledge) * needSize
              + getSplitPenalty(bCard, bAvail, needSize, trumpSuit, levelRank);
            if (aBoss === 0) return aCost - bCost;
            // 都不是绝大时，优先不拆更大同张、且不轻易交裸分牌（10/K），然后按牌力大优先
            const aRisk = (aCard.points || 0) * 1.5 + getSplitPenalty(aCard, aAvail, needSize, trumpSuit, levelRank);
            const bRisk = (bCard.points || 0) * 1.5 + getSplitPenalty(bCard, bAvail, needSize, trumpSuit, levelRank);
            if (b.power !== a.power) return (b.power - bRisk * 0.3) - (a.power - aRisk * 0.3);
            return aCost - bCost;
          }

          if (mode === 'beatStrong') {
            const aSplit = getSplitPenalty(aCard, aAvail, needSize, trumpSuit, levelRank);
            const bSplit = getSplitPenalty(bCard, bAvail, needSize, trumpSuit, levelRank);
            if (b.power !== a.power) return (b.power - bSplit * 0.4) - (a.power - aSplit * 0.4);
            return aSplit - bSplit;
          }

          // beatMin（4 号位或尽量省牌压过）：选总代价最低的能压过组合，顺手保自己分牌加分
          const aCost = getBaseKeepValue(aCard, trumpSuit, levelRank, knowledge) * needSize
            + getSplitPenalty(aCard, aAvail, needSize, trumpSuit, levelRank)
            - (aCard.points || 0) * needSize * 1.2;
          const bCost = getBaseKeepValue(bCard, trumpSuit, levelRank, knowledge) * needSize
            + getSplitPenalty(bCard, bAvail, needSize, trumpSuit, levelRank)
            - (bCard.points || 0) * needSize * 1.2;
          return aCost - bCost;
        }

        // 都压不过时退化为 duck 代价
        const aCost = getDuckCardCost(aCard, aAvail, trumpSuit, levelRank, knowledge);
        const bCost = getDuckCardCost(bCard, bAvail, trumpSuit, levelRank, knowledge);
        return aCost - bCost;
      });
      return copy;
    };

    const isBeatMode = mode === 'beatMin' || mode === 'beatBoss' || mode === 'beatStrong';
    let primaryBeaten = false;

    // 1. 满足四同张要求
    for (let i = 0; i < req.q4; i++) {
      const avail = groups.filter(g => availCards(g).length >= 4);
      if (avail.length === 0) break;
      const sorted = sortGroups(avail, 4, primaryBeaten ? -1 : targetPower);
      pickFromGroup(sorted[0], 4);
      if (isBeatMode && sorted[0].power > targetPower) primaryBeaten = true;
    }

    // 2. 满足三同张要求
    for (let i = 0; i < req.q3; i++) {
      const avail = groups.filter(g => availCards(g).length >= 3);
      if (avail.length === 0) break;
      const sorted = sortGroups(avail, 3, primaryBeaten ? -1 : targetPower);
      pickFromGroup(sorted[0], 3);
      if (isBeatMode && sorted[0].power > targetPower) primaryBeaten = true;
    }

    // 3. 满足对子要求（默认尊重“三同张可不拆”，仅在明确授权且想赢大墩时才允许拆三/四同张）
    for (let i = 0; i < req.q2; i++) {
      let avail = allowSplitHigherForPair
        ? groups.filter(g => availCards(g).length >= 2)
        : groups.filter(g => availCards(g).length === 2);
      if (avail.length === 0) {
        avail = groups.filter(g => availCards(g).length >= 2);
      }
      if (avail.length === 0) break;
      const sorted = sortGroups(avail, 2, primaryBeaten ? -1 : targetPower);
      pickFromGroup(sorted[0], 2);
      if (isBeatMode && sorted[0].power > targetPower) primaryBeaten = true;
    }

    // 4. 补齐剩余单张
    const remainNeed = leadCount - chosen.length;
    if (remainNeed > 0) {
      const leftover = handInSuit.filter(c => !usedIds.has(c.id));
      const remGroupSize = Object.create(null);
      for (const c of leftover) remGroupSize[c.key] = (remGroupSize[c.key] || 0) + 1;

      if (leadCount === 1 && isBeatMode) {
        // 单张争墩：用按组/单张精确估价选最优压牌
        leftover.sort((a, b) => {
          const ap = R.getCardPower(a, trumpSuit, levelRank);
          const bp = R.getCardPower(b, trumpSuit, levelRank);
          const ab = ap > targetPower ? 0 : 1;
          const bb = bp > targetPower ? 0 : 1;
          if (ab !== bb) return ab - bb;

          if (ab === 0) {
            const eff = R.getEffectiveSuit(a, trumpSuit, levelRank);
            if (mode === 'beatBoss') {
              const aBoss = knowledge && knowledge.isBoss(eff, ap, 1) ? 0 : 1;
              const bBoss = knowledge && knowledge.isBoss(eff, bp, 1) ? 0 : 1;
              if (aBoss !== bBoss) return aBoss - bBoss;
              const aCost = getBaseKeepValue(a, trumpSuit, levelRank, knowledge)
                + getSplitPenalty(a, remGroupSize[a.key], 1, trumpSuit, levelRank);
              const bCost = getBaseKeepValue(b, trumpSuit, levelRank, knowledge)
                + getSplitPenalty(b, remGroupSize[b.key], 1, trumpSuit, levelRank);
              if (aBoss === 0) {
                // 同为绝大牌时，优先顺手吃掉自己的顶大分牌（如已成顶牌的 K），再选省牌的
                return (aCost - (a.points || 0) * 1.6) - (bCost - (b.points || 0) * 1.6);
              }
              // 都不是绝大时，避免 2/3 号位盲目送裸 K/10 被对手 A 吃掉
              const aScore = ap - (a.points || 0) * 2.2 - getSplitPenalty(a, remGroupSize[a.key], 1, trumpSuit, levelRank) * 0.6;
              const bScore = bp - (b.points || 0) * 2.2 - getSplitPenalty(b, remGroupSize[b.key], 1, trumpSuit, levelRank) * 0.6;
              return bScore - aScore;
            }
            if (mode === 'beatStrong') {
              const aScore = ap - getSplitPenalty(a, remGroupSize[a.key], 1, trumpSuit, levelRank) * 0.8;
              const bScore = bp - getSplitPenalty(b, remGroupSize[b.key], 1, trumpSuit, levelRank) * 0.8;
              return bScore - aScore;
            }
            // beatMin（4 号位或省牌压）：成本最低的压牌，且顺手保住自己的分牌（如 K/10 压 Q/9）！
            const aCost = getBaseKeepValue(a, trumpSuit, levelRank, knowledge)
              + getSplitPenalty(a, remGroupSize[a.key], 1, trumpSuit, levelRank)
              - (a.points || 0) * 1.8;
            const bCost = getBaseKeepValue(b, trumpSuit, levelRank, knowledge)
              + getSplitPenalty(b, remGroupSize[b.key], 1, trumpSuit, levelRank)
              - (b.points || 0) * 1.8;
            return aCost - bCost;
          }
          return getDuckCardCost(a, remGroupSize[a.key], trumpSuit, levelRank, knowledge)
            - getDuckCardCost(b, remGroupSize[b.key], trumpSuit, levelRank, knowledge);
        });
      } else if (mode === 'feed') {
        leftover.sort((a, b) =>
          getFeedCardScore(b, remGroupSize[b.key], trumpSuit, levelRank, knowledge)
          - getFeedCardScore(a, remGroupSize[a.key], trumpSuit, levelRank, knowledge)
        );
      } else {
        // duck 或多张赢墩后的补牌：按最低损失代价垫牌
        leftover.sort((a, b) =>
          getDuckCardCost(a, remGroupSize[a.key], trumpSuit, levelRank, knowledge)
          - getDuckCardCost(b, remGroupSize[b.key], trumpSuit, levelRank, knowledge)
        );
      }

      for (let i = 0; i < remainNeed && i < leftover.length; i++) {
        chosen.push(leftover[i]);
      }
    }

    return chosen;
  }

  // ==================== 4. 智能主牌毙牌选择（修复跳对扔大王的 Bug） ====================

  function findBestRuff(trumpCards, leadShape, currentWinner, trumpSuit, levelRank, playersAfter, wantStrong, knowledge) {
    const groups = R.groupByKey(trumpCards, trumpSuit, levelRank);

    // 常见单组件结构（单/对/三/四）：精确评估每个可毙组，取综合代价最低者
    if (leadShape.length === 1) {
      const k = leadShape[0];
      const targetPower = currentWinner.isRuff ? currentWinner.powers[0] : -1;
      const candidates = groups.filter(g => g.count >= k && g.power > targetPower);
      if (candidates.length === 0) return null;

      let bestCand = null;
      let bestScore = Infinity;

      for (const g of candidates) {
        const card = g.cards[0];
        const base = getBaseKeepValue(card, trumpSuit, levelRank, knowledge) * k;
        const split = getSplitPenalty(card, g.count, k, trumpSuit, levelRank);
        const pts = (card.points || 0) * k;
        const isBossTrump = knowledge && knowledge.isBoss('trump', g.power, k);

        let cost = base + split;
        if (playersAfter > 0 && !isBossTrump) {
          // 后面还有对手时，用带分普通主牌（主10/主K/主5）毙牌容易被超毙送分
          if (pts > 0 && g.power < 700) cost += pts * 2.4;
          // 如果后面对手也缺门（wantStrong=true），鼓励用较高主牌防止被轻松超毙
          if (wantStrong) {
            if (g.power >= 700) cost -= 16;
            else cost -= (g.power - 205) * 1.1;
          }
        } else if (playersAfter === 0 && pts > 0 && g.power < 700) {
          // 4 号位用普通主牌 10/K/5 毙牌相当于稳稳保分/抓分，给奖励！
          cost -= pts * 1.4;
        }

        if (cost < bestScore) {
          bestScore = cost;
          bestCand = g.cards.slice(0, k);
        }
      }
      return bestCand;
    }

    // 多组件甩牌毙牌：先尝试按代价从低到高构造，不够大再尝试按牌力从高到低构造
    const buildMulti = (orderedGroups) => {
      const used = new Set();
      const chosen = [];
      for (const need of leadShape) {
        const cand = orderedGroups.find(g => g.cards.filter(c => !used.has(c.id)).length >= need);
        if (!cand) return null;
        const take = cand.cards.filter(c => !used.has(c.id)).slice(0, need);
        for (const c of take) {
          used.add(c.id);
          chosen.push(c);
        }
      }
      const powers = R.matchStructurePowers(chosen, leadShape, trumpSuit, levelRank);
      if (!powers) return null;
      if (currentWinner.isRuff && !R.isPowerVectorGreater(powers, currentWinner.powers)) return null;
      return chosen;
    };

    const byCostAsc = groups.slice().sort((a, b) => {
      const ca = getBaseKeepValue(a.cards[0], trumpSuit, levelRank, knowledge);
      const cb = getBaseKeepValue(b.cards[0], trumpSuit, levelRank, knowledge);
      return ca - cb;
    });
    const cheap = buildMulti(byCostAsc);
    if (cheap && !wantStrong) return cheap;

    const byPowerDesc = groups.slice().sort((a, b) => b.power - a.power);
    return buildMulti(byPowerDesc) || cheap;
  }

  // ==================== 5. 缺门/补牌垫牌选择（支持造绝门与安全顺分） ====================

  function pickDiscardCards(pool, count, trumpSuit, levelRank, feedPoints, knowledge) {
    if (count <= 0 || pool.length === 0) return [];
    const groupSize = Object.create(null);
    const suitCount = Object.create(null);
    for (const c of pool) {
      groupSize[c.key] = (groupSize[c.key] || 0) + 1;
      const eff = R.getEffectiveSuit(c, trumpSuit, levelRank);
      suitCount[eff] = (suitCount[eff] || 0) + 1;
    }

    const sorted = pool.slice().sort((a, b) => {
      const aT = R.isTrump(a, trumpSuit, levelRank) ? 1 : 0;
      const bT = R.isTrump(b, trumpSuit, levelRank) ? 1 : 0;
      if (aT !== bT) return aT - bT; // 始终优先垫副牌，绝不轻易浪费主牌

      const aEff = R.getEffectiveSuit(a, trumpSuit, levelRank);
      const bEff = R.getEffectiveSuit(b, trumpSuit, levelRank);

      if (feedPoints) {
        const aScore = getFeedCardScore(a, groupSize[a.key], trumpSuit, levelRank, knowledge)
          + (!aT && suitCount[aEff] <= 2 ? 6 : 0);
        const bScore = getFeedCardScore(b, groupSize[b.key], trumpSuit, levelRank, knowledge)
          + (!bT && suitCount[bEff] <= 2 ? 6 : 0);
        return bScore - aScore;
      }

      // 防止送分，同时倾向清理短门（1~2 张无大牌的副花色）顺手造绝门
      const aVoidBonus = (!aT && suitCount[aEff] <= 2 && a.rank !== 'A' && (a.points || 0) === 0) ? -4.5 : 0;
      const bVoidBonus = (!bT && suitCount[bEff] <= 2 && b.rank !== 'A' && (b.points || 0) === 0) ? -4.5 : 0;
      const aCost = getDuckCardCost(a, groupSize[a.key], trumpSuit, levelRank, knowledge) + aVoidBonus;
      const bCost = getDuckCardCost(b, groupSize[b.key], trumpSuit, levelRank, knowledge) + bVoidBonus;
      return aCost - bCost;
    });

    return sorted.slice(0, count);
  }

  // ==================== 6. 智能首家出牌决策 ====================

  // 在候选组件中挑出「牌力最小的绝大组件」
  // 关键：同样能稳赢时，必须用最小的顶大牌出手，把大王/小王/主级牌留给关键大墩、残局保底与抠底
  function pickCheapestBoss(groups, effSuit, knowledge, minCount, maxCount) {
    let best = null;
    for (const g of groups) {
      if (g.count < minCount) continue;
      if (maxCount != null && g.count > maxCount) continue;
      if (!knowledge.isBoss(effSuit, g.power, g.count)) continue;
      if (!best || g.power < best.power || (g.power === best.power && g.count < best.count)) {
        best = g;
      }
    }
    return best;
  }

  function chooseLeadPlay(seat, hand, ctx) {
    const { trumpSuit, levelRank, dealerSeat, tracker, bottomCards } = ctx;
    const knowledge = buildLiveKnowledge(seat, hand, [], ctx);
    const isDealerTeam = C.SEATS[seat].team === C.SEATS[dealerSeat].team;

    const byEffSuit = { trump: [], spade: [], heart: [], club: [], diamond: [] };
    for (const c of hand) {
      byEffSuit[R.getEffectiveSuit(c, trumpSuit, levelRank)].push(c);
    }

    const trumpCards = byEffSuit.trump;
    const sideSuits = C.SUITS.filter(s => s !== trumpSuit && byEffSuit[s].length > 0);
    const tGroups = R.groupByKey(trumpCards, trumpSuit, levelRank);

    // 庄家是否需要保底（庄家自己知道底牌是否有分；队友默认底牌可能有分）
    const knownBottomZero = (seat === dealerSeat && Array.isArray(bottomCards) && R.sumPoints(bottomCards) === 0);
    const needProtectBottom = isDealerTeam && !knownBottomZero;

    // 检查某花色是否存在 100% 安全的绝大甩牌
    const checkSafeThrow = (effSuit, cards) => {
      if (cards.length < 2) return null;
      if (effSuit !== 'trump') {
        if (knowledge.isAnyOpponentVoidCanRuff(effSuit)) return null;
        // 若场外该副花色已剩不多且对手还有主，别轻易大把甩分牌遭毙
        const remOut = knowledge.remainingOutsideSuit(effSuit);
        if (!knowledge.allOpponentsVoidTrump && remOut < 7) return null;
      }
      const groups = R.groupByKey(cards, trumpSuit, levelRank);
      const bosses = groups.filter(g => knowledge.isBoss(effSuit, g.power, g.count));
      if (bosses.length >= 2) {
        // 关键：按“甩出去最不心疼”排序，绝不把王/级牌混进甩牌（留着控场、抠底、保底更值钱）
        bosses.sort((a, b) => {
          const ac = getBaseKeepValue(a.cards[0], trumpSuit, levelRank, knowledge) - (a.cards[0].points || 0) * 1.5;
          const bc = getBaseKeepValue(b.cards[0], trumpSuit, levelRank, knowledge) - (b.cards[0].points || 0) * 1.5;
          return ac - bc;
        });
        const take = bosses.slice(0, 3);
        const flat = [];
        for (const g of take) flat.push(...g.cards);
        // 副牌甩牌如果包含大量分牌且场外余张偏紧，放弃冒险甩牌改单出
        if (effSuit !== 'trump' && !knowledge.allOpponentsVoidTrump) {
          const pts = R.sumPoints(flat);
          if (pts >= 15 && knowledge.remainingOutsideSuit(effSuit) < 11) return null;
        }
        // 主牌甩牌里若含大小王且场外还有主牌，放弃：王必须留在手里控场
        if (effSuit === 'trump' && knowledge.remainTrumpsOutside > 0 &&
            flat.some(c => R.getCardPower(c, trumpSuit, levelRank) >= 900)) {
          return null;
        }
        return flat;
      }
      return null;
    };

    const inEndgame = hand.length <= 8;

    // ---------- 阶段 A：残局收官保底 / 冲抠底规划 ----------
    if (inEndgame) {
      // 1) 若全手牌同花色且全部顶大，直接一次甩完必胜（闲家还能拿最高抠底倍数）
      if (sideSuits.length === 0 && trumpCards.length === hand.length) {
        const allBoss = tGroups.every(g => knowledge.isBoss('trump', g.power, g.count));
        if (allBoss) {
          if (tGroups.length >= 2) return trumpCards.slice();
          return tGroups[0].cards.slice();
        }
      }

      // 2) 仅剩主牌且已到最后 2 墩（手牌 <= 4、两组牌）时的精准保底 / 冲抠底留牌
      if (sideSuits.length === 0 && hand.length <= 4 && tGroups.length === 2) {
        const bossT = tGroups.find(g => knowledge.isBoss('trump', g.power, g.count));
        const weakT = tGroups.find(g => !knowledge.isBoss('trump', g.power, g.count));
        if (bossT && weakT && !knowledge.allOpponentsVoidTrump) {
          // 庄家保底或闲家留强主冲最后一墩抠底：先交弱主，保留绝大主吃最后一墩！
          if (needProtectBottom || !isDealerTeam) {
            return weakT.cards.slice();
          }
        }
      }

      // 3) 闲家残局冲抠底：手握强主多张（对/三/四）或顶大主且仍有副牌时，先清副牌，把强主留到最后冲抠底
      if (!isDealerTeam && sideSuits.length > 0 && trumpCards.length >= 2) {
        const hasKoudiWeapon = tGroups.some(g =>
          (g.count >= 2 && g.power >= 210) || knowledge.isBoss('trump', g.power, g.count)
        );
        if (hasKoudiWeapon) {
          const safeSideBoss = findBestSideBossLead(sideSuits, byEffSuit, knowledge, trumpSuit, levelRank, hand.length, false);
          if (safeSideBoss) return safeSideBoss;
          const probe = findBestSideProbeLead(sideSuits, byEffSuit, knowledge, trumpSuit, levelRank, isDealerTeam);
          if (probe) return probe;
        }
      }
    }

    // ---------- 阶段 B：优先收安全的副牌绝大甩牌与顶大多张（对/三/四） ----------
    // 先把稳拿牌权的副牌大对/大三/甩牌收割，既保牌权又能让队友顺分，再考虑吊主！
    for (const s of sideSuits) {
      const safeThrow = checkSafeThrow(s, byEffSuit[s]);
      if (safeThrow) return safeThrow;
    }
    const bossSideMulti = findBestSideBossLead(sideSuits, byEffSuit, knowledge, trumpSuit, levelRank, hand.length, true);
    if (bossSideMulti) return bossSideMulti;

    // ---------- 阶段 C：庄家方主动吊主 / 闲家绝对主控反吊主 ----------
    const shouldPullTrump = !knowledge.allOpponentsVoidTrump && (
      (isDealerTeam && (
        (trumpCards.length >= 10 && tracker.tricksPlayed < 11) ||
        (trumpCards.length >= 7 && trumpCards.length >= knowledge.remainTrumpsOutside * 0.58)
      )) ||
      (!isDealerTeam && !inEndgame && trumpCards.length >= 15 && trumpCards.length >= knowledge.remainTrumpsOutside * 0.68)
    );

    if (shouldPullTrump) {
      // 吊主核心原则：先用普通主牌把对手的大主逼出来，王/级牌是战略储备，留给关键分墩、保底与抠底
      // 同时绝不用带分主牌（主10/主K/主5）吊主——那等于直接把分送给对手
      // 1) 顶大主多张：优先用普通主牌（power < 700）的顶大对/三/四，清主效率最高且不浪费王
      //    排序上优先无分牌（主10/主K 吊主有风险），但顶大能稳赢时带分也接受
      const bossMultiT = pickCheapestBoss(tGroups, "trump", knowledge, 2);
      if (bossMultiT && bossMultiT.power < 700) return bossMultiT.cards.slice();

      // 2) 安全主牌甩牌（非残局留底期）
      if (!inEndgame) {
        const safeTThrow = checkSafeThrow('trump', trumpCards);
        if (safeTThrow) return safeTThrow;
      }

      // 3) 普通主牌顶大单张：能稳赢又不耗战略储备，最理想的吊主牌
      const cheapBossSingleT = pickCheapestBoss(tGroups, "trump", knowledge, 1, 1);
      if (cheapBossSingleT && cheapBossSingleT.power < 700) return cheapBossSingleT.cards.slice();

      // 4) 无顶大普通主牌可吊：用无分中等主牌吊主（把对手的大主逼出来）
      //    仅在自己没有副牌顶大单 A 可收时才吊，避免白白交出牌权让对手先收副牌
      const hasSafeSideAce = !!findBestSideBossLead(sideSuits, byEffSuit, knowledge, trumpSuit, levelRank, hand.length, false);
      if (!hasSafeSideAce) {
        const cleanMidT = tGroups
          .filter(g => g.count === 1 && g.power < 700 && (g.cards[0].points || 0) === 0)
          .sort((a, b) => b.power - a.power)[0];
        if (cleanMidT) return cleanMidT.cards.slice();
      }

      // 5) 只剩王/级牌或带分牌能稳赢：仅在对手主牌将尽（清主收官）或残局时才动用
      const oppTrumpsLeft = knowledge.remainTrumpsOutside;
      if (bossMultiT && (oppTrumpsLeft <= 4 || inEndgame)) return bossMultiT.cards.slice();
      if (cheapBossSingleT && (oppTrumpsLeft <= 3 || inEndgame)) return cheapBossSingleT.cards.slice();
    }

    // ---------- 阶段 D：收安全的副牌顶大单张（A 或已成顶大的 K/Q） ----------
    const bossSideSingle = findBestSideBossLead(sideSuits, byEffSuit, knowledge, trumpSuit, levelRank, hand.length, false);
    if (bossSideSingle) return bossSideSingle;

    // ---------- 阶段 E：喂队友绝门毙牌（用无分小单张安全送队友毙牌拿权） ----------
    if (sideSuits.length > 0 && !knowledge.allOpponentsVoidTrump) {
      for (const s of sideSuits) {
        if (knowledge.isPartnerVoidCanRuff(s) && !knowledge.isAnyOpponentVoidCanRuff(s)) {
          const groups = R.groupByKey(byEffSuit[s], trumpSuit, levelRank);
          const safeLow = groups
            .filter(g => g.count === 1 && (g.cards[0].points || 0) === 0)
            .sort((a, b) => a.power - b.power)[0];
          if (safeLow) return safeLow.cards.slice();
        }
      }
    }

    // ---------- 阶段 F：副牌多张控场 / 造绝门 / 安全试探 ----------
    if (sideSuits.length > 0) {
      const probe = findBestSideProbeLead(sideSuits, byEffSuit, knowledge, trumpSuit, levelRank, isDealerTeam);
      if (probe) return probe;
    }

    // ---------- 阶段 G：仅剩主牌的兜底出牌 ----------
    const safeTrumpThrow = checkSafeThrow('trump', trumpCards);
    if (safeTrumpThrow) return safeTrumpThrow;

    // 残局（闲家冲抠底或庄家保底）且还有多组主牌：保留最强组到最后，先出小主
    if ((needProtectBottom || !isDealerTeam) && inEndgame && tGroups.length >= 2) {
      const asc = tGroups.slice().sort((a, b) => {
        const ap = (a.cards[0].points || 0) * 10 + a.power;
        const bp = (b.cards[0].points || 0) * 10 + b.power;
        return ap - bp;
      });
      return asc[0].cards.slice();
    }

    // 顶大主：出最小的顶大组（把王留给关键墩）
    const bossT = pickCheapestBoss(tGroups, 'trump', knowledge, 1);
    if (bossT) return bossT.cards.slice();

    // 无任何顶大主：优先出无分中小主牌探路，绝不拿王/级牌当废牌扔
    const cheapT = tGroups
      .filter(g => g.power < 700 && R.sumPoints(g.cards) === 0)
      .sort((a, b) => a.power - b.power)[0];
    if (cheapT) return cheapT.cards.slice();

    // 仍无干净牌：出代价最低的一组（用 keep 价值衡量，避免随手丢王）
    const byCost = tGroups.slice().sort((a, b) =>
      getBaseKeepValue(a.cards[0], trumpSuit, levelRank, knowledge) -
      getBaseKeepValue(b.cards[0], trumpSuit, levelRank, knowledge)
    );
    return byCost[0].cards.slice();
  }

  // 从副牌中挑选最安全的顶大牌出牌（onlyMulti=true 仅看对/三/四，false 包含顶大单张）
  function findBestSideBossLead(sideSuits, byEffSuit, knowledge, trumpSuit, levelRank, handLen, onlyMulti) {
    let best = null;
    let bestScore = -Infinity;

    for (const s of sideSuits) {
      if (knowledge.isAnyOpponentVoidCanRuff(s)) continue;

      const remOut = knowledge.remainingOutsideSuit(s);
      const groups = R.groupByKey(byEffSuit[s], trumpSuit, levelRank);
      for (const g of groups) {
        if (onlyMulti && g.count < 2) continue;
        if (!knowledge.isBoss(s, g.power, g.count)) continue;

        // 场外余张太少且对手还有主时，别拿带大分（如 K 对）去冒险被暗绝毙
        const pts = R.sumPoints(g.cards);
        if (!knowledge.allOpponentsVoidTrump && pts >= 10 && remOut < 5 && handLen > 6) continue;

        let score = 40 + g.count * 20 + Math.min(remOut, 20) * 1.1;
        if (g.count === 1 && g.rank === 'A') score += 6;
        if (pts > 0 && knowledge.allOpponentsVoidTrump) score += pts * 0.8;
        // 同为顶大时，优先出牌力更小的（把 A 留给后面更关键的争墩）
        score -= g.power * 0.4;

        if (score > bestScore) {
          bestScore = score;
          best = g.cards.slice();
        }
      }
    }
    return best;
  }

  // 副牌无顶大时的最优试探/造绝门出牌（充分尊重 4 副牌中无分三同张/对子的控场优势）
  function findBestSideProbeLead(sideSuits, byEffSuit, knowledge, trumpSuit, levelRank, isDealerTeam) {
    const candidates = [];
    for (const s of sideSuits) {
      const oppCanRuff = knowledge.isAnyOpponentVoidCanRuff(s);
      const partnerCanRuff = knowledge.isPartnerVoidCanRuff(s);
      const suitLen = byEffSuit[s].length;
      const groups = R.groupByKey(byEffSuit[s], trumpSuit, levelRank);

      for (const g of groups) {
        const card = g.cards[0];
        const pts = (card.points || 0) * g.count;
        let score = 0;

        if (oppCanRuff) score -= 30;
        if (partnerCanRuff && !oppCanRuff && pts === 0) score += 16;

        // 4 副牌中，无分三同张/四同张/对子很难被主牌毙（需对应主多张），控场与逼牌价值极高！
        if (g.count >= 4) score += (pts === 0 ? 22 : 4);
        else if (g.count === 3) score += (pts === 0 ? 17 : -2);
        else if (g.count === 2) score += (pts === 0 ? 11 : -8);

        // 造绝门奖励：短门（1~2张）且不送分时，顺手打空造绝门
        if (suitLen <= 2 && g.count === suitLen && pts === 0 && g.power < 14) {
          score += 11;
        }

        // 严防主动送分（10/K/5）
        if (pts > 0) {
          score -= pts * (isDealerTeam ? 2.4 : 2.0);
        }

        score -= g.power * 0.65;
        candidates.push({ cards: g.cards.slice(), score });
      }
    }

    candidates.sort((a, b) => b.score - a.score);
    return candidates.length > 0 ? candidates[0].cards : null;
  }

  // ==================== 7. 智能后家跟牌决策 ====================

  function chooseFollowPlay(seat, hand, trickPlays, ctx) {
    const { trumpSuit, levelRank, dealerSeat } = ctx;
    const knowledge = buildLiveKnowledge(seat, hand, trickPlays, ctx);
    const lead = trickPlays[0];
    const leadPat = lead.pattern || R.analyzePattern(lead.cards, trumpSuit, levelRank);
    const leadSuit = leadPat.effSuit;
    const leadCount = lead.cards.length;
    const leadShape = leadPat.shape;

    const curWinner = R.evaluateTrickWinner(trickPlays, trumpSuit, levelRank);
    const partnerWinning = C.SEATS[curWinner.seat].team === knowledge.myTeam;
    const playersAfter = knowledge.afterSeats.length; // 2(二号位) | 1(三号位) | 0(四号位)
    const trickPts = trickPlays.reduce((acc, p) => acc + R.sumPoints(p.cards), 0);
    const isLastTrick = hand.length === leadCount;

    // 精确判断队友是否稳赢（仅考察排在我后面的对手！）
    const afterOppCanRuff = knowledge.afterOpponents.some(s => knowledge.canSeatRuff(s, leadSuit));
    const afterOppAny = knowledge.afterOpponents.length > 0;

    let partnerSecure = false;
    if (partnerWinning) {
      if (!afterOppAny) {
        // 4 号位，后面无人 -> 100% 稳赢
        partnerSecure = true;
      } else if (curWinner.isRuff) {
        // 队友主牌毙牌：后面对手没缺门、或后面对手无主、或队友的毙牌已绝大 -> 稳赢
        partnerSecure = !afterOppCanRuff ||
          knowledge.isBoss('trump', curWinner.powers[0], leadShape[0]);
      } else {
        // 队友同门领先：队友牌已绝大，且后面对手不能（或极低概率）毙牌
        const winnerIsBoss = knowledge.isBoss(leadSuit, curWinner.powers[0], leadShape[0]);
        if (leadSuit === 'trump') {
          partnerSecure = winnerIsBoss;
        } else {
          const remOut = knowledge.remainingOutsideSuit(leadSuit);
          partnerSecure = winnerIsBoss && !afterOppCanRuff &&
            (knowledge.allOpponentsVoidTrump || remOut >= 3);
        }
      }
    }

    const handInSuit = hand.filter(c => R.getEffectiveSuit(c, trumpSuit, levelRank) === leadSuit);
    let chosen = null;

    // ===== 分支 1：手中该花色充足（必须纯跟该花色） =====
    if (handInSuit.length > leadCount) {
      const req = R.computeFollowRequirements(leadShape, handInSuit, trumpSuit, levelRank);
      const targetPower = curWinner.isRuff ? 99999 : curWinner.powers[0];

      if (partnerSecure) {
        // 队友稳赢 -> 安全顺分（绝不顺级牌/王/A）
        chosen = buildFollowCandidate(handInSuit, leadCount, leadShape, req, trumpSuit, levelRank, 'feed', targetPower, knowledge, false);
      } else if (curWinner.isRuff) {
        // 已被主牌毙牌，副牌无力回天 -> 最小代价垫牌
        chosen = buildFollowCandidate(handInSuit, leadCount, leadShape, req, trumpSuit, levelRank, 'duck', targetPower, knowledge, false);
      } else {
        // 同花色争墩评估
        const isPairLead = leadShape.length === 1 && leadShape[0] === 2;
        const allowSplitTriple = isPairLead && (
          isLastTrick ||
          trickPts >= 20 ||
          (playersAfter === 0 && trickPts >= 10)
        );
        const tryReq = (allowSplitTriple && req.q2 === 0) ? { q4: 0, q3: 0, q2: 1 } : req;

        // 候选牌策略：4 号位用最省的能压过的牌；2/3 号位用顶大牌抢牌权。
        // 王/级牌是否值得交出，统一由 decideBeatOrDuck 按「本墩分值 vs 储备价值」判断，
        // 避免把战略储备牌浪费在 5 分小墩上。
        const beatMode = playersAfter === 0 ? 'beatMin' : 'beatBoss';
        const beatCand = buildFollowCandidate(
          handInSuit, leadCount, leadShape, tryReq, trumpSuit, levelRank,
          beatMode, targetPower, knowledge, allowSplitTriple
        );
        const beatPowers = R.matchStructurePowers(beatCand, leadShape, trumpSuit, levelRank);
        const canBeat = !!(beatPowers && R.isPowerVectorGreater(beatPowers, curWinner.powers));

        const duckCand = buildFollowCandidate(
          handInSuit, leadCount, leadShape, req, trumpSuit, levelRank,
          'duck', targetPower, knowledge, false
        );

        if (canBeat) {
          chosen = decideBeatOrDuck({
            beatCand,
            duckCand,
            beatPowers,
            curWinner,
            leadSuit,
            leadShape,
            partnerWinning,
            playersAfter,
            trickPts,
            isLastTrick,
            handLen: hand.length,
            isDealerTeam: C.SEATS[seat].team === C.SEATS[dealerSeat].team,
            trumpSuit,
            levelRank,
            knowledge
          });
        } else {
          chosen = duckCand;
        }
      }
    }
    // ===== 分支 2：完全缺门（评估主牌毙牌 vs 垫牌/顺分） =====
    else if (handInSuit.length === 0) {
      const trumpCards = hand.filter(c => R.isTrump(c, trumpSuit, levelRank));

      // 若队友已稳赢，绝不超毙队友！仅当队友没稳赢且（对手领先 或 后面对手也缺门可能超毙队友且分多）才考虑毙牌
      const shouldConsiderRuff = leadSuit !== 'trump' && trumpCards.length >= leadCount && (
        !partnerWinning ||
        (!partnerSecure && afterOppCanRuff && trickPts >= 20)
      );

      if (shouldConsiderRuff) {
        const wantStrongRuff = playersAfter > 0 && afterOppCanRuff && trickPts >= 15;
        const ruffCand = findBestRuff(
          trumpCards, leadShape, curWinner, trumpSuit, levelRank,
          playersAfter, wantStrongRuff, knowledge
        );

        if (ruffCand) {
          const ruffPower = R.matchStructurePowers(ruffCand, leadShape, trumpSuit, levelRank)[0];
          const leaderIsBossSide = !curWinner.isRuff && knowledge.isBoss(leadSuit, curWinner.powers[0], leadShape[0]);
          const effPts = trickPts * knowledge.pointUrgency;

          let worthRuff = false;
          if (isLastTrick) {
            worthRuff = true;
          } else if (ruffPower < 700) {
            // 普通主牌毙牌门槛低：有分、4号位捡5分、对手出了顶大副牌（如A，防对家顺10/K！）、或毙多张牌
            worthRuff =
              effPts >= 10 ||
              (playersAfter === 0 && trickPts >= 5) ||
              (!partnerWinning && leaderIsBossSide && playersAfter > 0) ||
              (!partnerWinning && leadCount >= 2);
          } else if (ruffPower === 700) {
            // 副级牌毙牌：需至少 15 分，或 4 号位 10 分，或毙多张大牌
            worthRuff = effPts >= 15 || (playersAfter === 0 && effPts >= 10) || (leadCount >= 2 && effPts >= 10);
          } else if (ruffPower === 800) {
            // 主级牌毙牌：需至少 20 分，或 4 号位 15 分
            worthRuff = effPts >= 20 || (playersAfter === 0 && effPts >= 15);
          } else {
            // 大小王毙牌：战略储备，非大墩分不轻动
            // 残局（手牌少）时放宽，为抠底/保底服务
            const reserveFactor = hand.length <= 8 ? 0.6 : (hand.length <= 14 ? 0.85 : 1.0);
            worthRuff = effPts >= 30 * reserveFactor || (hand.length <= 10 && effPts >= 18 * reserveFactor);
          }

          if (worthRuff) {
            chosen = ruffCand;
          }
        }
      }

      if (!chosen) {
        chosen = pickDiscardCards(hand, leadCount, trumpSuit, levelRank, partnerSecure, knowledge);
      }
    }
    // ===== 分支 3：手中该花色不足（全出该花色 + 智能补垫） =====
    else {
      const others = hand.filter(c => R.getEffectiveSuit(c, trumpSuit, levelRank) !== leadSuit);
      const fillers = pickDiscardCards(others, leadCount - handInSuit.length, trumpSuit, levelRank, partnerSecure, knowledge);
      chosen = handInSuit.concat(fillers);
    }

    // 安全兜底校验：确保 100% 合法
    const check = R.validatePlay(chosen, hand, lead, trumpSuit, levelRank);
    if (check.valid) return chosen;

    return buildGuaranteedLegalFollow(hand, lead, trumpSuit, levelRank);
  }

  // 决定在“可以压过”时，究竟是出手压过还是战略忍让（避免送 K/10 给后面 A、避免 0 分瞎交王、支持三号位接队友弱牌）
  function decideBeatOrDuck(p) {
    const {
      beatCand, duckCand, beatPowers, curWinner, leadSuit, leadShape,
      partnerWinning, playersAfter, trickPts, isLastTrick, handLen,
      trumpSuit, levelRank, knowledge
    } = p;

    if (isLastTrick) return beatCand;

    const myPower = beatPowers[0];
    const myIsBoss = knowledge.isBoss(leadSuit, myPower, leadShape[0]);
    const myPts = R.sumPoints(beatCand);
    const effPts = trickPts * knowledge.pointUrgency;

    // 战略储备评估：压牌要交出的牌力越高（王 > 主级牌 > 副级牌 > 普通牌），本墩必须越值钱才值得
    const isJoker = myPower >= 900;
    const isLevelCard = myPower >= 700 && myPower < 900;
    const highValue = isJoker || isLevelCard;
    // 残局（手牌不多）时战略储备意义下降，为保底/抠底可以更积极动用
    const reserveFactor = handLen <= 8 ? 0.5 : (handLen <= 14 ? 0.8 : 1.0);

    // 情况 1：3 号位且队友当前暂时领先，但队友并未坐稳（partnerSecure === false）
    if (partnerWinning) {
      // 核心：队友已经领先，绝不能用王/级牌去压队友的牌！
      // 只有当队友的牌确实弱（后面对手能吃掉）且本墩有足够分值时，才值得用高价值牌加固防线
      if (myIsBoss) {
        if (highValue) {
          // 王/级牌压队友：只有本墩分值很高才值得（否则是白扔战略储备）
          const need = (isJoker ? 28 : 18) * reserveFactor;
          if (effPts < need && handLen > 6) return duckCand;
          // 即使分值够，队友牌力已不低时也没必要加固
          if (curWinner.powers[0] >= 700 && effPts < need * 1.5) return duckCand;
          return beatCand;
        }
        // 普通牌顶大：接管成本低，果断接管（队友弱牌会被后面对手白吃）
        if (leadSuit === 'trump' && curWinner.powers[0] >= 700 && effPts < 10) {
          return duckCand;
        }
        return beatCand;
      }
      // 三家出大：队友领副牌弱单（<= 10）且我手里有较大无分牌（Q/J），主动盖高逼 4 号位交大牌！
      if (leadSuit !== 'trump' && leadShape[0] === 1 && curWinner.powers[0] <= 10 && myPower >= 11 && myPts === 0 && !highValue) {
        return beatCand;
      }
      // 非顶大但本墩有重分（>=15）且队友很弱，加高防线（同样不用王/级牌）
      if (effPts >= 15 && leadSuit !== 'trump' && curWinner.powers[0] <= 10 && myPts === 0 && !highValue) {
        return beatCand;
      }
      return duckCand;
    }

    // 情况 2：对手当前领先
    // 2.1 4 号位（playersAfter === 0）：能赢就尽量赢，但动用王/级牌必须本墩足够值钱
    if (playersAfter === 0) {
      if (isJoker) {
        // 王是最强储备：只有大墩（>=25分）、残局收官或局势紧张时才值得交
        const need = 25 * reserveFactor;
        if (effPts < need && handLen > 6) return duckCand;
      } else if (isLevelCard) {
        const need = 15 * reserveFactor;
        if (effPts < need && handLen > 6) return duckCand;
      }
      return beatCand;
    }

    // 2.2 2 号位或 3 号位（后面还有对手未出）
    // 防呆 A：副牌单张，自己压牌是一张非顶大的分牌（10/K），且后面对手还有更大牌 -> 别白送 10 分给后面 A！
    if (leadSuit !== 'trump' && !myIsBoss && myPts >= 10 && effPts < 15) {
      return duckCand;
    }

    // 防呆 B：二家出小原则——2 号位面对对手领出无分小副单（<= 10），若我无顶大牌则不白白交出 Q/J 给 3 号位吃
    if (playersAfter === 2 && leadSuit !== 'trump' && leadShape[0] === 1 && !myIsBoss && effPts === 0 && curWinner.powers[0] <= 10) {
      return duckCand;
    }

    // 防呆 C：主牌小墩不要盲目交出大王/小王/主级牌，留着争大墩或保底/抠底
    if (leadSuit === 'trump' && myPower >= 800 && effPts < 10 && handLen > 8) {
      if (leadShape[0] === 1) return duckCand;
    }

    // 防呆 D（非顶大压牌）：后面还有对手，用王/级牌压一个非顶大的小墩极易被超毙白送
    if (highValue && !myIsBoss) {
      const need = (isJoker ? 30 : 20) * reserveFactor;
      if (effPts < need && handLen > 8) return duckCand;
    }

    // 防呆 E：2/3 号位用顶大王/级牌压小墩——即使暂时领先也不划算，王要留给后面的大墩
    if (highValue && myIsBoss && playersAfter > 0) {
      const need = (isJoker ? 22 : 14) * reserveFactor;
      if (effPts < need && handLen > 10) return duckCand;
    }

    return beatCand;
  }

  // 确定性合法跟牌兜底构造器
  function buildGuaranteedLegalFollow(hand, lead, trumpSuit, levelRank) {
    const leadPat = lead.pattern || R.analyzePattern(lead.cards, trumpSuit, levelRank);
    const leadSuit = leadPat.effSuit;
    const leadCount = lead.cards.length;
    const handInSuit = hand.filter(c => R.getEffectiveSuit(c, trumpSuit, levelRank) === leadSuit);

    if (handInSuit.length <= leadCount) {
      const others = hand.filter(c => R.getEffectiveSuit(c, trumpSuit, levelRank) !== leadSuit);
      return handInSuit.concat(others.slice(0, leadCount - handInSuit.length));
    }
    const req = R.computeFollowRequirements(leadPat.shape, handInSuit, trumpSuit, levelRank);
    return buildFollowCandidate(handInSuit, leadCount, leadPat.shape, req, trumpSuit, levelRank, 'duck', 0, null, false);
  }

  // 统一入口（同时供电脑出牌与玩家“提示”按钮调用）
  function choosePlay(seat, hand, trickPlays, ctx) {
    if (!trickPlays || trickPlays.length === 0) {
      return chooseLeadPlay(seat, hand, ctx);
    }
    return chooseFollowPlay(seat, hand, trickPlays, ctx);
  }

  KS160.AI = {
    createTracker,
    recordTrick,
    chooseDeclaration,
    chooseBuryCards,
    choosePlay
  };
})(window);
