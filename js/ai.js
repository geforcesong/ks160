/* 昆山 160 分 - 智能电脑 AI 引擎（全局记牌 + 缺门追踪 + 2v2 团队配合） */
(function (global) {
  'use strict';

  const KS160 = (global.KS160 = global.KS160 || {});
  const C = KS160.CONST;
  const R = KS160.Rules;

  // 创建单局记牌器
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

  // 检查某花色某组牌在“未出且非我手牌”的剩余牌中，是否已无更大同张数牌压制（绝大顶牌判断）
  function isBossComponent(comp, myHand, tracker, trumpSuit, levelRank) {
    const myCounts = Object.create(null);
    for (const c of myHand) {
      myCounts[c.key] = (myCounts[c.key] || 0) + 1;
    }

    const effSuit = comp.effSuit;
    const candidateKeys = [];

    if (effSuit === 'trump') {
      candidateKeys.push({ key: 'joker:BJ', power: 1000 });
      candidateKeys.push({ key: 'joker:SJ', power: 900 });
      if (trumpSuit) {
        candidateKeys.push({ key: `${trumpSuit}:${levelRank}`, power: 800 });
      }
      for (const s of C.SUITS) {
        if (s !== trumpSuit) {
          candidateKeys.push({ key: `${s}:${levelRank}`, power: 700 });
        }
      }
      if (trumpSuit) {
        for (const rk of C.RANKS) {
          if (rk === levelRank) continue;
          candidateKeys.push({ key: `${trumpSuit}:${rk}`, power: 200 + C.RANK_VALUE[rk] });
        }
      }
    } else {
      for (const rk of C.RANKS) {
        if (rk === levelRank) continue;
        candidateKeys.push({ key: `${effSuit}:${rk}`, power: C.RANK_VALUE[rk] });
      }
    }

    for (const item of candidateKeys) {
      if (item.power <= comp.power) continue;
      const played = tracker.playedByKey[item.key] || 0;
      const mine = myCounts[item.key] || 0;
      const outside = Math.max(0, C.DECK_COUNT - played - mine);
      // 如果外界剩余张数 >= comp.count，就可能存在更大同张牌
      if (outside >= comp.count) {
        return false;
      }
    }
    return true;
  }

  // 检查对手是否已暴露在某副花色缺门（防止大副牌直接送给对手主毙）
  function isOpponentVoid(seat, effSuit, tracker) {
    const myTeam = C.SEATS[seat].team;
    for (let s = 0; s < 4; s++) {
      if (C.SEATS[s].team !== myTeam && tracker.voidSuits[s].has(effSuit)) {
        return true;
      }
    }
    return false;
  }

  // 评估发牌过程中的叫主 / 反主决策
  function chooseDeclaration(seat, hand, levelRank, currentDeclaration, dealProgress) {
    const options = R.getAvailableDeclarations(hand, levelRank, currentDeclaration, seat);
    if (options.length === 0) return null;

    // 评估各花色作为主花色的牌力
    const suitScore = {};
    for (const suit of C.SUITS) {
      const inSuit = hand.filter(c => c.suit === suit && c.rank !== levelRank);
      const levelCnt = hand.filter(c => c.suit === suit && c.rank === levelRank).length;
      const groups = R.groupByKey(inSuit, suit, levelRank);
      let score = inSuit.length * 2.2 + levelCnt * 7.5;
      for (const g of groups) {
        if (g.count >= 2) score += g.count * 2.0;
        if (g.rank === 'A') score += g.count * 2.2;
        if (g.rank === 'K') score += g.count * 1.1;
      }
      suitScore[suit] = score;
    }

    // 选择分数最高的可用选项
    options.sort((a, b) => (suitScore[b.suit] + b.count * 4) - (suitScore[a.suit] + a.count * 4));
    const best = options[0];
    const bestScore = suitScore[best.suit];

    if (!currentDeclaration) {
      // 发牌早期若拿到两张及以上级牌且该花色不错，果断亮主；后期有一张不错的花色也亮主
      const threshold = dealProgress < 0.55 ? 21 : (dealProgress < 0.85 ? 16 : 10);
      if (best.count >= 2 || bestScore >= threshold) {
        return best;
      }
      return null;
    }

    // 自己加固
    if (currentDeclaration.seat === seat) {
      return best;
    }

    // 队友已亮主：尽量不反队友，除非自己手握 3 张以上级牌且花色显著更强
    const sameTeam = C.SEATS[currentDeclaration.seat].team === C.SEATS[seat].team;
    if (sameTeam) {
      if (best.count >= 3 && bestScore >= 30) return best;
      return null;
    }

    // 对手亮主：只要花色不差就果断反主抢主动权
    if (best.count >= 2 && bestScore >= 16) {
      return best;
    }
    return null;
  }

  // 庄家智能埋底：48 张手牌中精准挑选 8 张扣底
  function chooseBuryCards(hand, trumpSuit, levelRank) {
    const target = C.BOTTOM_SIZE;
    const trumpCards = hand.filter(c => R.isTrump(c, trumpSuit, levelRank));
    const strongTrumpControl = trumpCards.length >= 21;

    // 统计各副花色数量，优先构造绝门（短门副牌整体埋空）
    const sideSuits = C.SUITS.filter(s => s !== trumpSuit);
    const suitCounts = {};
    for (const s of sideSuits) {
      suitCounts[s] = hand.filter(c => R.getEffectiveSuit(c, trumpSuit, levelRank) === s).length;
    }

    // 给每张牌计算“留牌价值”（越低越适合埋底）
    const groupMap = new Map();
    for (const g of R.groupByKey(hand, trumpSuit, levelRank)) {
      groupMap.set(g.key, g);
    }

    // 如果有 1~5 张的短门副花色，且不含大三张/大对 A，给该花色减分鼓励清空绝门
    const voidBonusSuit = {};
    for (const s of sideSuits) {
      const len = suitCounts[s];
      if (len > 0 && len <= 5) {
        const sCards = hand.filter(c => R.getEffectiveSuit(c, trumpSuit, levelRank) === s);
        const aceCnt = sCards.filter(c => c.rank === 'A').length;
        if (aceCnt <= 1) {
          voidBonusSuit[s] = -18 + len * 2.2;
        }
      }
    }

    const scored = hand.map(card => {
      const isT = R.isTrump(card, trumpSuit, levelRank);
      const eff = R.getEffectiveSuit(card, trumpSuit, levelRank);
      const g = groupMap.get(card.key);
      let keepScore = 0;

      if (isT) {
        // 尽量绝不埋主牌（王与级牌极高分）
        keepScore += 140 + R.getCardPower(card, trumpSuit, levelRank) * 0.25;
      } else {
        const rv = C.RANK_VALUE[card.rank] || 5;
        keepScore += rv * 2.4;
        if (card.rank === 'A') keepScore += 32;
        if (g.count === 2) keepScore += 18;
        if (g.count === 3) keepScore += 34;
        if (g.count === 4) keepScore += 55;

        // 扣底放分风险惩罚：除非主牌极强，否则极力避免把 10/K/5 埋底送对手抠底
        if (card.points > 0) {
          keepScore += strongTrumpControl ? (card.points * 0.9) : (card.points * 3.8);
        }

        if (voidBonusSuit[eff]) {
          keepScore += voidBonusSuit[eff];
        }
      }

      return { card, keepScore };
    });

    scored.sort((a, b) => a.keepScore - b.keepScore);
    return scored.slice(0, target).map(x => x.card);
  }

  // 生成所有在某有效花色下满足昆山 160 分规则的合法跟牌候选组合（高效启发式构造）
  function buildFollowCandidate(handInSuit, leadCount, req, trumpSuit, levelRank, mode, targetPower) {
    // mode: 'min'（最小牌且尽量不放分）, 'feed'（尽量送分）, 'beatMin'（最小压过）, 'beatMax'（顶大牌压过）
    const groups = R.groupByKey(handInSuit, trumpSuit, levelRank);
    const chosen = [];
    const usedIds = new Set();

    const pickFromGroup = (g, cnt) => {
      const avail = g.cards.filter(c => !usedIds.has(c.id));
      const take = avail.slice(0, cnt);
      for (const c of take) {
        chosen.push(c);
        usedIds.add(c.id);
      }
      return take.length;
    };

    // 组排序策略
    const sortGroupsForPick = (list, needSize) => {
      const copy = list.slice();
      if (mode === 'beatMin') {
        // 先找刚好 > targetPower 中最小的，再找其余最小的
        copy.sort((a, b) => {
          const aBeat = a.power > targetPower ? 0 : 1;
          const bBeat = b.power > targetPower ? 0 : 1;
          if (aBeat !== bBeat) return aBeat - bBeat;
          if (aBeat === 0) return a.power - b.power;
          return a.power - b.power;
        });
      } else if (mode === 'beatMax') {
        copy.sort((a, b) => b.power - a.power);
      } else if (mode === 'feed') {
        // 顺分模式：优先 10/K/5，但尽量不送 A/王/级牌
        copy.sort((a, b) => {
          const aPts = a.cards[0].points || 0;
          const bPts = b.cards[0].points || 0;
          if (bPts !== aPts) return bPts - aPts;
          return a.power - b.power;
        });
      } else {
        // 'min'：最小非分牌优先，尽量不拆更大的同张组
        copy.sort((a, b) => {
          const aExact = a.count === needSize ? 0 : 1;
          const bExact = b.count === needSize ? 0 : 1;
          if (aExact !== bExact) return aExact - bExact;
          const aPts = a.cards[0].points || 0;
          const bPts = b.cards[0].points || 0;
          if (aPts !== bPts) return aPts - bPts;
          return a.power - b.power;
        });
      }
      return copy;
    };

    // 1. 满足四同张要求
    for (let i = 0; i < req.q4; i++) {
      const avail = groups.filter(g => g.cards.filter(c => !usedIds.has(c.id)).length >= 4);
      if (avail.length === 0) break;
      const sorted = sortGroupsForPick(avail, 4);
      pickFromGroup(sorted[0], 4);
    }

    // 2. 满足三同张要求
    for (let i = 0; i < req.q3; i++) {
      const avail = groups.filter(g => g.cards.filter(c => !usedIds.has(c.id)).length >= 3);
      if (avail.length === 0) break;
      const sorted = sortGroupsForPick(avail, 3);
      pickFromGroup(sorted[0], 3);
    }

    // 3. 满足对子要求（在 min 模式下尊重“三同张可不拆”，优先用纯对子；beat 模式下可选压人的对子）
    for (let i = 0; i < req.q2; i++) {
      let avail = groups.filter(g => g.cards.filter(c => !usedIds.has(c.id)).length === 2);
      if (avail.length === 0) {
        avail = groups.filter(g => g.cards.filter(c => !usedIds.has(c.id)).length >= 2);
      }
      if (avail.length === 0) break;
      const sorted = sortGroupsForPick(avail, 2);
      pickFromGroup(sorted[0], 2);
    }

    // 4. 补齐剩余张数
    const remainNeed = leadCount - chosen.length;
    if (remainNeed > 0) {
      const leftover = handInSuit.filter(c => !usedIds.has(c.id));
      // 计算剩余每张牌所属组的当前剩余张数，尽量不拆对子/三同张
      const remGroupSize = Object.create(null);
      for (const c of leftover) remGroupSize[c.key] = (remGroupSize[c.key] || 0) + 1;

      leftover.sort((a, b) => {
        if (mode === 'feed') {
          if ((b.points || 0) !== (a.points || 0)) return (b.points || 0) - (a.points || 0);
          return R.getCardPower(a, trumpSuit, levelRank) - R.getCardPower(b, trumpSuit, levelRank);
        }
        if (mode === 'beatMin' && leadCount === 1) {
          const ap = R.getCardPower(a, trumpSuit, levelRank);
          const bp = R.getCardPower(b, trumpSuit, levelRank);
          const ab = ap > targetPower ? 0 : 1;
          const bb = bp > targetPower ? 0 : 1;
          if (ab !== bb) return ab - bb;
          return ap - bp;
        }
        if (mode === 'beatMax' && leadCount === 1) {
          return R.getCardPower(b, trumpSuit, levelRank) - R.getCardPower(a, trumpSuit, levelRank);
        }
        // min 垫小牌：先单张，再无分，再低点数
        if (remGroupSize[a.key] !== remGroupSize[b.key]) return remGroupSize[a.key] - remGroupSize[b.key];
        if ((a.points || 0) !== (b.points || 0)) return (a.points || 0) - (b.points || 0);
        return R.getCardPower(a, trumpSuit, levelRank) - R.getCardPower(b, trumpSuit, levelRank);
      });

      for (let i = 0; i < remainNeed && i < leftover.length; i++) {
        chosen.push(leftover[i]);
      }
    }

    return chosen;
  }

  // 在主牌中寻找满足 leadShape 且严格压过 currentWinPowers 的最小毙牌组合
  function findCheapestRuff(trumpCards, leadShape, currentWinner, trumpSuit, levelRank) {
    const groups = R.groupByKey(trumpCards, trumpSuit, levelRank);
    // 按牌力从小到大尝试构造结构匹配
    const sortedAsc = groups.slice().sort((a, b) => a.power - b.power);

    // 针对常见单组件结构（[1], [2], [3], [4]）精确找最小能盖过的组
    if (leadShape.length === 1) {
      const k = leadShape[0];
      const targetPower = currentWinner.isRuff ? currentWinner.powers[0] : -1;
      for (const g of sortedAsc) {
        if (g.count >= k && g.power > targetPower) {
          // 尽量不拆更大的同张组（除非没有刚好相等张数的能盖过）
          const exact = sortedAsc.find(x => x.count === k && x.power > targetPower);
          const pick = exact || g;
          return pick.cards.slice(0, k);
        }
      }
      return null;
    }

    // 针对甩牌结构（多组件）贪心从最小满足条件的组开始配对
    const used = new Set();
    const chosen = [];
    for (const need of leadShape) {
      const candidate = sortedAsc.find(g => {
        const avail = g.cards.filter(c => !used.has(c.id));
        return avail.length >= need;
      });
      if (!candidate) return null;
      const take = candidate.cards.filter(c => !used.has(c.id)).slice(0, need);
      for (const c of take) {
        used.add(c.id);
        chosen.push(c);
      }
    }

    const powers = R.matchStructurePowers(chosen, leadShape, trumpSuit, levelRank);
    if (!powers) return null;
    if (currentWinner.isRuff && !R.isPowerVectorGreater(powers, currentWinner.powers)) {
      // 尝试用最大主牌重配超毙
      const sortedDesc = groups.slice().sort((a, b) => b.power - a.power);
      const used2 = new Set();
      const chosen2 = [];
      for (const need of leadShape) {
        const cand = sortedDesc.find(g => g.cards.filter(c => !used2.has(c.id)).length >= need);
        if (!cand) return null;
        const take = cand.cards.filter(c => !used2.has(c.id)).slice(0, need);
        for (const c of take) {
          used2.add(c.id);
          chosen2.push(c);
        }
      }
      const powers2 = R.matchStructurePowers(chosen2, leadShape, trumpSuit, levelRank);
      if (!powers2 || !R.isPowerVectorGreater(powers2, currentWinner.powers)) return null;
      return chosen2;
    }
    return chosen;
  }

  // 选择缺门/补牌时的垫牌（feed=true 顺分给队友，feed=false 垫垃圾小牌保分）
  function pickDiscardCards(pool, count, trumpSuit, levelRank, feedPoints) {
    if (count <= 0) return [];
    const groupSize = Object.create(null);
    for (const c of pool) groupSize[c.key] = (groupSize[c.key] || 0) + 1;

    const sorted = pool.slice().sort((a, b) => {
      const aT = R.isTrump(a, trumpSuit, levelRank) ? 1 : 0;
      const bT = R.isTrump(b, trumpSuit, levelRank) ? 1 : 0;
      if (aT !== bT) return aT - bT; // 优先垫副牌，不浪费主牌

      if (feedPoints) {
        // 顺分给队友：优先送出 10/K/5，单张优先于拆对
        const ap = a.points || 0;
        const bp = b.points || 0;
        if (bp !== ap) return bp - ap;
        if (groupSize[a.key] !== groupSize[b.key]) return groupSize[a.key] - groupSize[b.key];
        return R.getCardPower(a, trumpSuit, levelRank) - R.getCardPower(b, trumpSuit, levelRank);
      }

      // 防止给对手送分：无分单小牌最先垫
      const ap = a.points || 0;
      const bp = b.points || 0;
      if (ap !== bp) return ap - bp;
      if (groupSize[a.key] !== groupSize[b.key]) return groupSize[a.key] - groupSize[b.key];
      return R.getCardPower(a, trumpSuit, levelRank) - R.getCardPower(b, trumpSuit, levelRank);
    });

    return sorted.slice(0, count);
  }

  // 智能首家出牌决策
  function chooseLeadPlay(seat, hand, ctx) {
    const { trumpSuit, levelRank, dealerSeat, tracker } = ctx;
    const isDealerTeam = C.SEATS[seat].team === C.SEATS[dealerSeat].team;

    const byEffSuit = { trump: [], spade: [], heart: [], club: [], diamond: [] };
    for (const c of hand) {
      byEffSuit[R.getEffectiveSuit(c, trumpSuit, levelRank)].push(c);
    }

    const trumpCards = byEffSuit.trump;
    const sideSuits = C.SUITS.filter(s => s !== trumpSuit && byEffSuit[s].length > 0);

    // 1. 检查是否存在“全顶大安全甩牌”（同花色内多个绝大组件）
    const checkSafeThrow = (effSuit, cards) => {
      if (cards.length < 2) return null;
      if (effSuit !== 'trump' && isOpponentVoid(seat, effSuit, tracker)) return null;
      const groups = R.groupByKey(cards, trumpSuit, levelRank);
      const bosses = groups.filter(g => isBossComponent(g, hand, tracker, trumpSuit, levelRank));
      if (bosses.length >= 2) {
        // 最多一次甩 3 个组件，避免单次出完留不住尾牌控场
        const take = bosses.slice(0, 3);
        const flat = [];
        for (const g of take) flat.push(...g.cards);
        return flat;
      }
      return null;
    };

    // 残局（手牌 <= 8）：如果是抓分方，优先保留最大主牌对/三/四到最后一手冲抠底！
    const inEndgame = hand.length <= 8;
    const reserveForKoudi = !isDealerTeam && inEndgame && trumpCards.length >= 2;

    // 2. 优先出安全的副牌大四/大三/大对或安全甩牌（对手未缺门）
    for (const s of sideSuits) {
      if (isOpponentVoid(seat, s, tracker)) continue;
      const safeThrow = checkSafeThrow(s, byEffSuit[s]);
      if (safeThrow && (!reserveForKoudi || safeThrow.length < hand.length)) {
        return safeThrow;
      }
      const groups = R.groupByKey(byEffSuit[s], trumpSuit, levelRank);
      for (const g of groups) {
        if (g.count >= 2 && isBossComponent(g, hand, tracker, trumpSuit, levelRank)) {
          return g.cards.slice();
        }
      }
    }

    // 3. 庄家方若主牌充裕且未清完对手主牌，主动吊主（出顶大主或中等主单/主对）
    if (isDealerTeam && trumpCards.length >= 10 && tracker.tricksPlayed < 10) {
      const tGroups = R.groupByKey(trumpCards, trumpSuit, levelRank);
      const bossT = tGroups.find(g => isBossComponent(g, hand, tracker, trumpSuit, levelRank) && g.count >= 2);
      if (bossT) return bossT.cards.slice();
      const bigSingle = tGroups.find(g => g.count === 1 && isBossComponent(g, hand, tracker, trumpSuit, levelRank));
      if (bigSingle) return bigSingle.cards.slice();
      // 吊一张中等主牌
      const midSingle = tGroups.filter(g => g.count === 1 && g.power < 700).sort((a, b) => b.power - a.power)[0];
      if (midSingle) return midSingle.cards.slice();
    }

    // 4. 出安全的副牌单 A / 顶大单张（对手未缺门）
    for (const s of sideSuits) {
      if (isOpponentVoid(seat, s, tracker)) continue;
      const groups = R.groupByKey(byEffSuit[s], trumpSuit, levelRank);
      const bossSingle = groups.find(g => g.count === 1 && isBossComponent(g, hand, tracker, trumpSuit, levelRank));
      if (bossSingle) return bossSingle.cards.slice();
    }

    // 5. 残局留大主抠底时，先清掉副牌散牌
    if (sideSuits.length > 0) {
      // 优先选择非对手缺门、无分的中小对子/三张或小单牌试探
      const candidates = [];
      for (const s of sideSuits) {
        const oppVoid = isOpponentVoid(seat, s, tracker);
        const groups = R.groupByKey(byEffSuit[s], trumpSuit, levelRank);
        for (const g of groups) {
          let score = 0;
          if (oppVoid) score -= 25;
          if (g.count >= 3) score += 14;
          else if (g.count === 2) score += 10;
          if (g.cards[0].points > 0) score -= 18; // 尽量不主动送 10/K/5
          score -= g.power * 0.6;
          candidates.push({ cards: g.cards.slice(), score });
        }
      }
      candidates.sort((a, b) => b.score - a.score);
      if (candidates.length > 0) return candidates[0].cards;
    }

    // 6. 仅剩主牌：先查安全主甩牌（非冲抠底或已是最后一手）
    const safeTrumpThrow = checkSafeThrow('trump', trumpCards);
    if (safeTrumpThrow && (safeTrumpThrow.length === hand.length || !reserveForKoudi)) {
      return safeTrumpThrow;
    }

    const tGroups = R.groupByKey(trumpCards, trumpSuit, levelRank);
    if (reserveForKoudi && tGroups.length >= 2) {
      // 留最大多张主牌到最后冲抠底，先出小主单
      const asc = tGroups.slice().sort((a, b) => a.power - b.power);
      return asc[0].cards.slice();
    }

    // 默认出最强的组合或中等主牌
    return tGroups[0].cards.slice();
  }

  // 智能后家跟牌决策（含 2v2 顺分、主牌毙牌、昆山三张不拆）
  function chooseFollowPlay(seat, hand, trickPlays, ctx) {
    const { trumpSuit, levelRank, tracker } = ctx;
    const lead = trickPlays[0];
    const leadPat = lead.pattern || R.analyzePattern(lead.cards, trumpSuit, levelRank);
    const leadSuit = leadPat.effSuit;
    const leadCount = lead.cards.length;
    const leadShape = leadPat.shape;

    const curWinner = R.evaluateTrickWinner(trickPlays, trumpSuit, levelRank);
    const myTeam = C.SEATS[seat].team;
    const partnerWinning = C.SEATS[curWinner.seat].team === myTeam;
    const playersAfter = 3 - trickPlays.length;
    const trickPts = trickPlays.reduce((acc, p) => acc + R.sumPoints(p.cards), 0);

    // 队友是否坐稳（4 号位，或队友出了高主/顶大牌）
    const partnerSecure = partnerWinning && (
      playersAfter === 0 ||
      (curWinner.isRuff && curWinner.powers[0] >= 700) ||
      (!curWinner.isRuff && curWinner.powers[0] >= 900) ||
      (leadSuit !== 'trump' && !curWinner.isRuff && curWinner.powers[0] === 14 && !isOpponentVoid(seat, leadSuit, tracker))
    );

    const handInSuit = hand.filter(c => R.getEffectiveSuit(c, trumpSuit, levelRank) === leadSuit);

    let chosen = null;

    // ===== 分支 1：手中该花色充足（必须纯跟该花色） =====
    if (handInSuit.length > leadCount) {
      const req = R.computeFollowRequirements(leadShape, handInSuit, trumpSuit, levelRank);
      const targetPower = curWinner.isRuff ? 99999 : curWinner.powers[0];

      if (partnerSecure) {
        // 队友稳赢 -> 优先顺分（10/K/5）！
        chosen = buildFollowCandidate(handInSuit, leadCount, req, trumpSuit, levelRank, 'feed', targetPower);
      } else if (curWinner.isRuff) {
        // 已被主牌毙牌，副牌无论怎么跟都赢不了 -> 最小非分牌垫掉
        chosen = buildFollowCandidate(handInSuit, leadCount, req, trumpSuit, levelRank, 'min', targetPower);
      } else {
        // 尝试赢墩
        // 若首家出对子、我无纯对子但有三同张：先评估是否值得拆三同张来压
        const isPairLead = leadShape.length === 1 && leadShape[0] === 2;
        const canBeatWithSplit = isPairLead && req.q2 === 0 && (trickPts >= 20 || (playersAfter === 0 && trickPts >= 10));

        const tryReq = canBeatWithSplit ? { q4: 0, q3: 0, q2: 1 } : req;
        const beatMode = playersAfter === 0 ? 'beatMin' : 'beatMax';
        const beatCand = buildFollowCandidate(handInSuit, leadCount, tryReq, trumpSuit, levelRank, beatMode, targetPower);
        const beatPowers = R.matchStructurePowers(beatCand, leadShape, trumpSuit, levelRank);
        const canBeat = beatPowers && R.isPowerVectorGreater(beatPowers, curWinner.powers);

        if (canBeat && (!partnerWinning || (trickPts >= 15 && !partnerSecure))) {
          // 如果 2/3 号位且本墩没分、需要交出大王/级牌，不如留着大牌等有分再抢
          const spendBigTrump = leadSuit === 'trump' && beatPowers[0] >= 800 && trickPts < 10 && playersAfter > 0 && hand.length > 8;
          if (spendBigTrump) {
            chosen = buildFollowCandidate(handInSuit, leadCount, req, trumpSuit, levelRank, 'min', targetPower);
          } else {
            chosen = beatCand;
          }
        } else {
          // 赢不了（或队友暂领先且没必要抢）-> 垫最小非分牌（保留三同张不拆！）
          chosen = buildFollowCandidate(handInSuit, leadCount, req, trumpSuit, levelRank, 'min', targetPower);
        }
      }
    }
    // ===== 分支 2：完全缺门（可选择主牌毙牌或垫牌/顺分） =====
    else if (handInSuit.length === 0) {
      const trumpCards = hand.filter(c => R.isTrump(c, trumpSuit, levelRank));
      const shouldConsiderRuff = leadSuit !== 'trump' && (!partnerWinning || (!partnerSecure && trickPts >= 20));

      if (shouldConsiderRuff && trumpCards.length >= leadCount) {
        const ruffCand = findCheapestRuff(trumpCards, leadShape, curWinner, trumpSuit, levelRank);
        if (ruffCand) {
          const ruffPower = R.matchStructurePowers(ruffCand, leadShape, trumpSuit, levelRank)[0];
          const isLastTrick = hand.length === leadCount;
          // 有分（>=10 分）或 4 号位捡分（>=5 分）或用普通主牌抢牌权，果断毙牌！
          const worthRuff =
            isLastTrick ||
            trickPts >= 10 ||
            (playersAfter === 0 && trickPts >= 5) ||
            (ruffPower < 700 && leadCount >= 2);
          if (worthRuff) {
            chosen = ruffCand;
          }
        }
      }

      if (!chosen) {
        chosen = pickDiscardCards(hand, leadCount, trumpSuit, levelRank, partnerSecure);
      }
    }
    // ===== 分支 3：手中该花色不足（全出该花色 + 补垫） =====
    else {
      const others = hand.filter(c => R.getEffectiveSuit(c, trumpSuit, levelRank) !== leadSuit);
      const fillers = pickDiscardCards(others, leadCount - handInSuit.length, trumpSuit, levelRank, partnerSecure);
      chosen = handInSuit.concat(fillers);
    }

    // 安全兜底校验：确保 AI 100% 永不出非法牌
    const check = R.validatePlay(chosen, hand, lead, trumpSuit, levelRank);
    if (check.valid) return chosen;

    return buildGuaranteedLegalFollow(hand, lead, trumpSuit, levelRank);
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
    return buildFollowCandidate(handInSuit, leadCount, req, trumpSuit, levelRank, 'min', 0);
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
