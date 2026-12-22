/* 昆山 160 分 - 正统规则引擎（纯函数模块） */
(function (global) {
  'use strict';

  const KS160 = (global.KS160 = global.KS160 || {});
  const C = KS160.CONST;

  // 创建并洗牌：4 副牌去掉 2、3、4，共 168 张
  function createDeck() {
    const deck = [];
    let id = 0;
    for (let d = 0; d < C.DECK_COUNT; d++) {
      for (const suit of C.SUITS) {
        for (const rank of C.RANKS) {
          deck.push({
            id: id++,
            deckIndex: d,
            suit,
            rank,
            key: `${suit}:${rank}`,
            points: C.CARD_POINTS[rank] || 0
          });
        }
      }
      deck.push({ id: id++, deckIndex: d, suit: 'joker', rank: 'SJ', key: 'joker:SJ', points: 0 });
      deck.push({ id: id++, deckIndex: d, suit: 'joker', rank: 'BJ', key: 'joker:BJ', points: 0 });
    }
    return deck;
  }

  function shuffleDeck(deck) {
    const arr = deck.slice();
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  function isLevelCard(card, levelRank) {
    return card.suit !== 'joker' && card.rank === levelRank;
  }

  function isTrump(card, trumpSuit, levelRank) {
    if (card.suit === 'joker') return true;
    if (card.rank === levelRank) return true;
    if (trumpSuit && card.suit === trumpSuit) return true;
    return false;
  }

  function getEffectiveSuit(card, trumpSuit, levelRank) {
    return isTrump(card, trumpSuit, levelRank) ? 'trump' : card.suit;
  }

  function getSuitLabel(effSuit, trumpSuit) {
    if (effSuit === 'trump') {
      if (trumpSuit && C.SUIT_META[trumpSuit]) {
        return `主牌(${C.SUIT_META[trumpSuit].name})`;
      }
      return '主牌';
    }
    return C.SUIT_META[effSuit] ? C.SUIT_META[effSuit].name : effSuit;
  }

  // 单张牌大小权重（同有效花色内可严格比较；副级牌均返回 700 表示同大，先出者胜）
  function getCardPower(card, trumpSuit, levelRank) {
    if (card.suit === 'joker') {
      return card.rank === 'BJ' ? 1000 : 900;
    }
    if (card.rank === levelRank) {
      return (trumpSuit && card.suit === trumpSuit) ? 800 : 700;
    }
    const base = C.RANK_VALUE[card.rank] || 0;
    if (trumpSuit && card.suit === trumpSuit) {
      return 200 + base;
    }
    return base;
  }

  // 手牌排序：主牌在前（大王 -> 小王 -> 主级 -> 副级 -> 主花色 A..5），副牌按黑红梅方交错排列，从大到小
  function sortHand(cards, trumpSuit, levelRank) {
    const suitOrder = buildSideSuitOrder(trumpSuit);
    return cards.slice().sort((a, b) => {
      const aTrump = isTrump(a, trumpSuit, levelRank);
      const bTrump = isTrump(b, trumpSuit, levelRank);
      if (aTrump !== bTrump) return aTrump ? -1 : 1;

      if (aTrump) {
        const pDiff = getCardPower(b, trumpSuit, levelRank) - getCardPower(a, trumpSuit, levelRank);
        if (pDiff !== 0) return pDiff;
        // 副级牌按花色聚在一起，便于一眼看清对子/三张
        const sDiff = (C.SUIT_META[a.suit]?.order ?? 9) - (C.SUIT_META[b.suit]?.order ?? 9);
        if (sDiff !== 0) return sDiff;
        return a.id - b.id;
      }

      const sDiff = suitOrder[a.suit] - suitOrder[b.suit];
      if (sDiff !== 0) return sDiff;
      const pDiff = getCardPower(b, trumpSuit, levelRank) - getCardPower(a, trumpSuit, levelRank);
      if (pDiff !== 0) return pDiff;
      return a.id - b.id;
    });
  }

  // 副牌红黑交错排序，视觉更易分辨相邻花色
  function buildSideSuitOrder(trumpSuit) {
    const all = ['spade', 'heart', 'club', 'diamond'].filter(s => s !== trumpSuit);
    const order = {};
    all.forEach((s, idx) => { order[s] = idx; });
    if (trumpSuit) order[trumpSuit] = -1;
    return order;
  }

  // 按 exact key (suit:rank) 分组为组件
  function groupByKey(cards, trumpSuit, levelRank) {
    const map = new Map();
    for (const card of cards) {
      let g = map.get(card.key);
      if (!g) {
        g = {
          key: card.key,
          suit: card.suit,
          rank: card.rank,
          effSuit: getEffectiveSuit(card, trumpSuit, levelRank),
          power: getCardPower(card, trumpSuit, levelRank),
          cards: []
        };
        map.set(card.key, g);
      }
      g.cards.push(card);
    }
    const groups = Array.from(map.values());
    for (const g of groups) {
      g.count = g.cards.length;
    }
    groups.sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      if (b.power !== a.power) return b.power - a.power;
      return (C.SUIT_META[a.suit]?.order ?? 9) - (C.SUIT_META[b.suit]?.order ?? 9);
    });
    return groups;
  }

  function sumPoints(cards) {
    let total = 0;
    for (const c of cards) total += c.points || 0;
    return total;
  }

  // 解析牌型信息（首出合法牌型：单/对/三同张/四同张/同有效花色甩牌）
  function analyzePattern(cards, trumpSuit, levelRank) {
    if (!cards || cards.length === 0) {
      return { valid: false, type: 'empty', label: '', components: [], shape: [] };
    }
    const effSuits = new Set(cards.map(c => getEffectiveSuit(c, trumpSuit, levelRank)));
    const groups = groupByKey(cards, trumpSuit, levelRank);
    const shape = groups.map(g => g.count); // 降序，如 [4], [3], [2], [1], [3, 2], [2, 1]
    const maxCount = shape[0] || 0;

    if (effSuits.size > 1) {
      return {
        valid: false,
        type: 'mixed',
        label: '跨花色',
        effSuit: null,
        components: groups,
        shape,
        maxCount
      };
    }

    const effSuit = effSuits.values().next().value;
    let type = 'throw';
    let label = `甩牌 (${cards.length}张)`;
    if (groups.length === 1) {
      if (maxCount === 1) { type = 'single'; label = '单牌'; }
      else if (maxCount === 2) { type = 'pair'; label = '对子'; }
      else if (maxCount === 3) { type = 'triple'; label = '三同张'; }
      else if (maxCount === 4) { type = 'quad'; label = '四同张'; }
    }

    return {
      valid: true,
      type,
      label,
      effSuit,
      components: groups,
      shape,
      maxCount
    };
  }

  // 检查某组牌的计数数组能否满足目标牌型需求（支持高同张向下拆解，如选了三张可用于满足对子需求）
  function canCoverDemand(selectedGroupCounts, req) {
    const counts = selectedGroupCounts.slice().sort((a, b) => b - a);

    // 1. 满足四同张需求
    for (let i = 0; i < req.q4; i++) {
      const idx = counts.findIndex(c => c >= 4);
      if (idx === -1) return false;
      counts[idx] -= 4;
    }
    // 2. 满足三同张需求
    for (let i = 0; i < req.q3; i++) {
      counts.sort((a, b) => b - a);
      const idx = counts.findIndex(c => c >= 3);
      if (idx === -1) return false;
      counts[idx] -= 3;
    }
    // 3. 满足对子需求
    for (let i = 0; i < req.q2; i++) {
      counts.sort((a, b) => b - a);
      const idx = counts.findIndex(c => c >= 2);
      if (idx === -1) return false;
      counts[idx] -= 2;
    }
    return true;
  }

  // 根据首家出牌的 shape 与玩家该花色手牌，计算昆山 160 分强制跟牌要求（含“打对子，三同张可不拆”）
  function computeFollowRequirements(leadShape, handInSuit, trumpSuit, levelRank) {
    const groups = groupByKey(handInSuit, trumpSuit, levelRank);
    // 可用池计数副本
    const pool = groups.map(g => g.count);

    let need4 = 0, need3 = 0, need2 = 0;
    for (const k of leadShape) {
      if (k === 4) need4++;
      else if (k === 3) need3++;
      else if (k === 2) need2++;
    }

    let req4 = 0;
    let req3 = 0;
    let req2 = 0;

    // 第一阶段：首家四同张 -> 优先跟四同张，无四同张优先跟三同张，无三同张需跟两对对子
    let unmet4 = 0;
    for (let i = 0; i < need4; i++) {
      const idx4 = pool.findIndex(c => c === 4);
      if (idx4 !== -1) {
        pool[idx4] -= 4;
        req4++;
      } else {
        unmet4++;
      }
    }
    // 未满足的四同张先由三同张补位
    let stillUnmet4 = 0;
    for (let i = 0; i < unmet4; i++) {
      const idx3 = pool.findIndex(c => c === 3);
      if (idx3 !== -1) {
        pool[idx3] -= 3;
        req3++;
      } else {
        stillUnmet4++;
      }
    }
    // 仍未满足的四同张转为 2 个对子需求
    need2 += stillUnmet4 * 2;

    // 第二阶段：首家三同张 -> 优先跟三同张（含剩余四同张可拆三张），无三同张转为 1 个对子需求
    for (let i = 0; i < need3; i++) {
      let idx = pool.findIndex(c => c === 3);
      if (idx === -1) idx = pool.findIndex(c => c >= 3);
      if (idx !== -1) {
        pool[idx] -= 3;
        req3++;
      } else {
        need2 += 1;
      }
    }

    // 第三阶段：对子需求 -> 昆山 160 分特色“打对子，三同张可不拆”！
    // 只强制手中剩余的纯对子（pool[i] === 2），绝不强拆剩余的三同张或四同张
    for (let i = 0; i < need2; i++) {
      const idx2 = pool.findIndex(c => c === 2);
      if (idx2 !== -1) {
        pool[idx2] -= 2;
        req2++;
      }
    }

    return { q4: req4, q3: req3, q2: req2 };
  }

  // 验证单次选牌是否合法（驱动“出牌”按钮亮起/置灰与实时原因提示）
  function validatePlay(selectedCards, hand, leadPlay, trumpSuit, levelRank) {
    if (!selectedCards || selectedCards.length === 0) {
      return { valid: false, reason: '请选择要出的牌', pattern: null };
    }

    // 校验所选牌均在手牌中且无重复
    const handIds = new Set(hand.map(c => c.id));
    const seen = new Set();
    for (const c of selectedCards) {
      if (!handIds.has(c.id) || seen.has(c.id)) {
        return { valid: false, reason: '选牌状态异常，请重选', pattern: null };
      }
      seen.add(c.id);
    }

    const selPattern = analyzePattern(selectedCards, trumpSuit, levelRank);

    // ===== 1. 首家出牌校验 =====
    if (!leadPlay) {
      if (!selPattern.valid) {
        return {
          valid: false,
          reason: '首出必须为同一花色（或全为主牌），不可跨花色混合',
          pattern: selPattern
        };
      }
      return {
        valid: true,
        reason: selPattern.type === 'throw'
          ? `可甩牌：${selPattern.label}（若被压制将强出最小牌型）`
          : `合法牌型：${selPattern.label}`,
        pattern: selPattern
      };
    }

    // ===== 2. 后家跟牌校验 =====
    const leadCards = leadPlay.cards;
    const leadCount = leadCards.length;
    const leadPattern = leadPlay.pattern || analyzePattern(leadCards, trumpSuit, levelRank);
    const leadSuit = leadPattern.effSuit;
    const suitName = getSuitLabel(leadSuit, trumpSuit);

    if (selectedCards.length !== leadCount) {
      const diff = leadCount - selectedCards.length;
      return {
        valid: false,
        reason: diff > 0
          ? `需跟出 ${leadCount} 张牌（还差 ${diff} 张）`
          : `只需出 ${leadCount} 张牌（多选了 ${-diff} 张）`,
        pattern: selPattern
      };
    }

    const handInSuit = hand.filter(c => getEffectiveSuit(c, trumpSuit, levelRank) === leadSuit);
    const selInSuit = selectedCards.filter(c => getEffectiveSuit(c, trumpSuit, levelRank) === leadSuit);

    // 情况 A：手中该花色张数 <= 首家张数（缺门或刚好够）
    if (handInSuit.length <= leadCount) {
      if (selInSuit.length < handInSuit.length) {
        return {
          valid: false,
          reason: `手中还有 ${handInSuit.length} 张${suitName}，必须全部跟出`,
          pattern: selPattern
        };
      }
      // 判断是否构成主牌毙牌
      const isRuff = handInSuit.length === 0 && leadSuit !== 'trump'
        && selPattern.effSuit === 'trump'
        && canMatchRuffStructure(selectedCards, leadPattern.shape, trumpSuit, levelRank);

      return {
        valid: true,
        reason: isRuff ? `主牌毙牌（${selPattern.label}）` : (handInSuit.length === 0 ? '缺门垫牌' : `补牌跟出${suitName}`),
        pattern: selPattern,
        isRuff
      };
    }

    // 情况 B：手中该花色充足 -> 必须全部出该花色
    if (selInSuit.length < leadCount) {
      return {
        valid: false,
        reason: `必须跟出${suitName}，不可混出其他花色`,
        pattern: selPattern
      };
    }

    // 检查牌型强制优先级（含昆山“三同张可不拆”）
    const req = computeFollowRequirements(leadPattern.shape, handInSuit, trumpSuit, levelRank);
    const selCounts = selPattern.components.map(g => g.count);

    if (!canCoverDemand(selCounts, req)) {
      if (req.q4 > 0) {
        return { valid: false, reason: `手中有${suitName}四同张，须优先跟出`, pattern: selPattern };
      }
      if (req.q3 > 0) {
        return { valid: false, reason: `手中有${suitName}三同张，须优先跟出`, pattern: selPattern };
      }
      if (req.q2 > 0) {
        return {
          valid: false,
          reason: req.q2 >= 2
            ? `手中有 ${req.q2} 对${suitName}对子，须优先跟对`
            : `手中有${suitName}对子，须优先跟对（三同张可不拆）`,
          pattern: selPattern
        };
      }
    }

    return {
      valid: true,
      reason: `合法跟出${suitName}（${selPattern.label}）`,
      pattern: selPattern
    };
  }

  // 检查一组牌（同花色或全主牌）能否在结构上完全覆盖首家 shape，并返回各槽位匹配到的最大牌力数组
  // 返回 null 表示结构不匹配（只能算垫牌或不能压人）
  function matchStructurePowers(cards, leadShape, trumpSuit, levelRank) {
    const groups = groupByKey(cards, trumpSuit, levelRank);
    // 可用桶：[{ power, count }]，按 power 从大到小
    const buckets = groups
      .map(g => ({ power: g.power, count: g.count }))
      .sort((a, b) => b.power - a.power);

    const matchedPowers = [];
    // leadShape 已按组件大小降序排列（如 [4], [3, 2], [2, 1]）
    for (const need of leadShape) {
      // 优先从正好 >= need 且牌力最大的桶里取
      let bestIdx = -1;
      for (let i = 0; i < buckets.length; i++) {
        if (buckets[i].count >= need) {
          bestIdx = i;
          break; // 已按 power 降序
        }
      }
      if (bestIdx === -1) return null;
      matchedPowers.push(buckets[bestIdx].power);
      buckets[bestIdx].count -= need;
    }
    return matchedPowers;
  }

  function canMatchRuffStructure(cards, leadShape, trumpSuit, levelRank) {
    return matchStructurePowers(cards, leadShape, trumpSuit, levelRank) !== null;
  }

  // 比较两个同结构匹配向量，a 严格大于 b 返回 true（同等大小先出为大）
  function isPowerVectorGreater(a, b) {
    const len = Math.min(a.length, b.length);
    for (let i = 0; i < len; i++) {
      if (a[i] !== b[i]) return a[i] > b[i];
    }
    return false;
  }

  // 甩牌成败检验：检查其余三家同有效花色内是否存在更大同张数组件
  function evaluateThrow(selectedCards, leaderSeat, hands, trumpSuit, levelRank) {
    const pattern = analyzePattern(selectedCards, trumpSuit, levelRank);
    if (!pattern.valid || pattern.type !== 'throw') {
      return { success: true, cards: selectedCards, pattern };
    }

    const effSuit = pattern.effSuit;
    let failedComp = null;
    let blockerSeat = -1;

    for (const comp of pattern.components) {
      for (let seat = 0; seat < 4; seat++) {
        if (seat === leaderSeat) continue;
        const otherInSuit = hands[seat].filter(c => getEffectiveSuit(c, trumpSuit, levelRank) === effSuit);
        const otherGroups = groupByKey(otherInSuit, trumpSuit, levelRank);
        const beater = otherGroups.find(g => g.count >= comp.count && g.power > comp.power);
        if (beater) {
          failedComp = comp;
          blockerSeat = seat;
          break;
        }
      }
      if (failedComp) break;
    }

    if (!failedComp) {
      return { success: true, cards: selectedCards, pattern };
    }

    // 甩牌失败：收回多余牌，强制出甩出牌中点数最小的组件（点数相同取张数更小的组件）
    const sortedAsc = pattern.components.slice().sort((a, b) => {
      if (a.power !== b.power) return a.power - b.power;
      return a.count - b.count;
    });
    const forcedComp = sortedAsc[0];
    const forcedCards = forcedComp.cards.slice();
    return {
      success: false,
      cards: forcedCards,
      pattern: analyzePattern(forcedCards, trumpSuit, levelRank),
      failedComp,
      blockerSeat
    };
  }

  // 判定一墩（1~4家已出牌）中当前领先者（也可用于 4 家出完判墩）
  function evaluateTrickWinner(trickPlays, trumpSuit, levelRank) {
    if (!trickPlays || trickPlays.length === 0) return null;

    const lead = trickPlays[0];
    const leadPattern = lead.pattern || analyzePattern(lead.cards, trumpSuit, levelRank);
    const leadSuit = leadPattern.effSuit;
    const leadShape = leadPattern.shape;

    let winner = {
      seat: lead.seat,
      isRuff: false,
      powers: matchStructurePowers(lead.cards, leadShape, trumpSuit, levelRank) || [0]
    };

    for (let i = 1; i < trickPlays.length; i++) {
      const play = trickPlays[i];
      const pat = play.pattern || analyzePattern(play.cards, trumpSuit, levelRank);

      // 只有全为 leadSuit 或（leadSuit !== 'trump' 且全为主牌）才可能胜出
      if (pat.effSuit === leadSuit) {
        if (winner.isRuff) continue; // 已被主牌毙牌，副牌无法盖过
        const powers = matchStructurePowers(play.cards, leadShape, trumpSuit, levelRank);
        if (powers && isPowerVectorGreater(powers, winner.powers)) {
          winner = { seat: play.seat, isRuff: false, powers };
        }
      } else if (leadSuit !== 'trump' && pat.effSuit === 'trump') {
        const powers = matchStructurePowers(play.cards, leadShape, trumpSuit, levelRank);
        if (!powers) continue; // 结构未覆盖首家（例如首出对子，出两张主单），视为垫牌
        if (!winner.isRuff || isPowerVectorGreater(powers, winner.powers)) {
          winner = { seat: play.seat, isRuff: true, powers };
        }
      }
    }

    return winner;
  }

  // 计算抠底倍数（单×2、对×4、三×8、四×16；甩牌取所含最大同张数对应倍数）
  function getKoudiMultiplier(winningCards, trumpSuit, levelRank) {
    const pat = analyzePattern(winningCards, trumpSuit, levelRank);
    const maxCnt = pat.maxCount || 1;
    if (maxCnt >= 4) return 16;
    if (maxCnt === 3) return 8;
    if (maxCnt === 2) return 4;
    return 2;
  }

  // 结算一局：计算抠底、抓分方最终总分、胜负、升级数与下一局庄家
  function settleRound(params) {
    const {
      dealerSeat,
      teamLevels, // [team0LevelIdx, team1LevelIdx]
      defenderScore,
      bottomCards,
      lastTrickWinnerSeat,
      lastTrickWinningCards,
      trumpSuit,
      levelRank
    } = params;

    const dealerTeam = C.SEATS[dealerSeat].team;
    const defenderTeam = 1 - dealerTeam;
    const winnerTeamLastTrick = C.SEATS[lastTrickWinnerSeat].team;

    const bottomRawPoints = sumPoints(bottomCards);
    const isKoudi = winnerTeamLastTrick === defenderTeam;
    const koudiMultiplier = isKoudi ? getKoudiMultiplier(lastTrickWinningCards, trumpSuit, levelRank) : 0;
    const koudiBonus = isKoudi ? bottomRawPoints * koudiMultiplier : 0;
    const totalDefenderScore = defenderScore + koudiBonus;

    let winnerTeam = dealerTeam;
    let levelGain = 0;
    let resultLabel = '';
    let nextDealerSeat = (dealerSeat + 2) % 4; // 庄家胜 -> 对家轮庄

    if (totalDefenderScore === 0) {
      winnerTeam = dealerTeam;
      levelGain = 3;
      resultLabel = '大光！庄家连升 3 级';
    } else if (totalDefenderScore < 80) {
      winnerTeam = dealerTeam;
      levelGain = 2;
      resultLabel = '小光！庄家连升 2 级';
    } else if (totalDefenderScore < C.WIN_THRESHOLD) {
      winnerTeam = dealerTeam;
      levelGain = 1;
      resultLabel = '庄家保庄升 1 级';
    } else {
      winnerTeam = defenderTeam;
      nextDealerSeat = (dealerSeat + 1) % 4; // 闲家上台 -> 原庄家下家坐庄
      levelGain = Math.floor((totalDefenderScore - C.WIN_THRESHOLD) / 80);
      if (levelGain === 0) {
        resultLabel = '闲家破 160 分成功上台';
      } else {
        resultLabel = `闲家上台并连升 ${levelGain} 级`;
      }
    }

    const newTeamLevels = teamLevels.slice();
    let clearedCycleTeam = -1;
    const oldLevelIdx = newTeamLevels[winnerTeam];
    const targetIdx = oldLevelIdx + levelGain;

    if (targetIdx >= C.LEVEL_ORDER.length) {
      // 打过 A，通关一次并回到 5 继续循环畅玩
      clearedCycleTeam = winnerTeam;
      newTeamLevels[winnerTeam] = 0;
    } else {
      newTeamLevels[winnerTeam] = targetIdx;
    }

    return {
      dealerTeam,
      defenderTeam,
      winnerTeam,
      baseScore: defenderScore,
      bottomRawPoints,
      isKoudi,
      koudiMultiplier,
      koudiBonus,
      totalDefenderScore,
      levelGain,
      resultLabel,
      nextDealerSeat,
      oldLevelRank: C.LEVEL_ORDER[oldLevelIdx],
      newLevelRank: C.LEVEL_ORDER[newTeamLevels[winnerTeam]],
      newTeamLevels,
      clearedCycleTeam
    };
  }

  // 检查某玩家手牌里可用的亮主/反主选项
  function getAvailableDeclarations(hand, levelRank, currentDeclaration, seat) {
    const options = [];
    // 不能反自己，但可以续牌加固自己已亮的花色
    const counts = { spade: [], heart: [], club: [], diamond: [] };
    for (const c of hand) {
      if (c.suit !== 'joker' && c.rank === levelRank) {
        counts[c.suit].push(c);
      }
    }

    for (const suit of C.SUITS) {
      const list = counts[suit];
      if (list.length === 0) continue;

      if (!currentDeclaration) {
        // 首次亮主：按手中最大张数提供，或允许 1..n 亮主（实用起见默认提供最稳妥的最高张数，若 >=2 也允许单亮）
        for (let cnt = 1; cnt <= list.length; cnt++) {
          options.push({
            suit,
            count: cnt,
            cards: list.slice(0, cnt),
            actionType: 'declare',
            label: `${C.SUIT_META[suit].symbol}${levelRank}×${cnt} 亮主`
          });
        }
      } else if (currentDeclaration.seat === seat) {
        // 原亮主方只能同花色加固，不可反自己换花色
        if (suit === currentDeclaration.suit && list.length > currentDeclaration.count) {
          options.push({
            suit,
            count: list.length,
            cards: list.slice(),
            actionType: 'reinforce',
            label: `${C.SUIT_META[suit].symbol}${levelRank}×${list.length} 加固`
          });
        }
      } else {
        // 其他玩家反主：必须严格多于当前亮主张数
        if (list.length > currentDeclaration.count) {
          options.push({
            suit,
            count: list.length,
            cards: list.slice(),
            actionType: 'counter',
            label: `${C.SUIT_META[suit].symbol}${levelRank}×${list.length} 反主`
          });
        }
      }
    }

    // 精简显示：首次亮主时每个花色默认只展示当前手里的最大张数（和1张如果大于1张，防止按钮太多）
    if (!currentDeclaration) {
      const compact = [];
      for (const suit of C.SUITS) {
        const list = counts[suit];
        if (list.length === 0) continue;
        compact.push({
          suit,
          count: list.length,
          cards: list.slice(),
          actionType: 'declare',
          label: list.length > 1
            ? `${C.SUIT_META[suit].symbol}${levelRank}×${list.length} 亮主`
            : `${C.SUIT_META[suit].symbol}${levelRank} 亮主`
        });
      }
      return compact;
    }

    return options;
  }

  KS160.Rules = {
    createDeck,
    shuffleDeck,
    isLevelCard,
    isTrump,
    getEffectiveSuit,
    getSuitLabel,
    getCardPower,
    sortHand,
    groupByKey,
    sumPoints,
    analyzePattern,
    computeFollowRequirements,
    canCoverDemand,
    validatePlay,
    matchStructurePowers,
    canMatchRuffStructure,
    isPowerVectorGreater,
    evaluateThrow,
    evaluateTrickWinner,
    getKoudiMultiplier,
    settleRound,
    getAvailableDeclarations
  };
})(window);
