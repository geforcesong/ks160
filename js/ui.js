/* 昆山 160 分 - 牌桌 UI 渲染与手牌交互模块 */
(function (global) {
  'use strict';

  const KS160 = (global.KS160 = global.KS160 || {});
  const C = KS160.CONST;
  const R = KS160.Rules;
  const CR = KS160.CardRenderer;

  class TableUI {
    constructor() {
      this.el = {
        levelUs: document.getElementById('level-us'),
        levelThem: document.getElementById('level-them'),
        dealerTagUs: document.getElementById('dealer-tag-us'),
        dealerTagThem: document.getElementById('dealer-tag-them'),
        trumpDisplay: document.getElementById('trump-display'),
        currentLevelRank: document.getElementById('current-level-rank'),
        defenderScoreLabel: document.getElementById('defender-score-label'),
        scoreValue: document.getElementById('score-value'),
        scoreBarFill: document.getElementById('score-bar-fill'),
        tableRoundInfo: document.getElementById('table-round-info'),
        centerBanner: document.getElementById('center-banner'),
        trickPointsBadge: document.getElementById('trick-points-badge'),
        trickPointsNum: document.getElementById('trick-points-num'),
        dealPile: document.getElementById('deal-pile'),
        dealPileStack: document.getElementById('deal-pile-stack'),
        dealPileLabel: document.getElementById('deal-pile-label'),
        dealFxLayer: document.getElementById('deal-fx-layer'),

        bottomPile: document.getElementById('bottom-pile'),
        bottomPileCards: document.getElementById('bottom-pile-cards'),
        bottomPileLabel: document.getElementById('bottom-pile-label'),

        trackerPanel: document.getElementById('tracker-panel'),
        trackerRemainPts: document.getElementById('tracker-remain-pts'),
        trackerGrid: document.getElementById('tracker-grid'),

        selectedCount: document.getElementById('selected-count'),
        seatAuto0: document.getElementById('seat-auto-0'),

        declareBar: document.getElementById('declare-bar'),
        declareLabel: document.getElementById('declare-label'),
        declareButtons: document.getElementById('declare-buttons'),
        btnDeclarePass: document.getElementById('btn-declare-pass'),

        buryBar: document.getElementById('bury-bar'),
        buryHint: document.getElementById('bury-hint'),
        btnBurySuggest: document.getElementById('btn-bury-suggest'),
        btnBuryClear: document.getElementById('btn-bury-clear'),
        btnBuryConfirm: document.getElementById('btn-bury-confirm'),

        playBar: document.getElementById('play-bar'),
        validationChip: document.getElementById('validation-chip'),
        btnHint: document.getElementById('btn-hint'),
        btnClearSel: document.getElementById('btn-clear-sel'),
        btnPlay: document.getElementById('btn-play'),

        statusBar: document.getElementById('status-bar'),
        statusText: document.getElementById('status-text'),
        btnStartGame: document.getElementById('btn-start-game'),

        handRowTop: document.getElementById('hand-row-top'),
        handCardsTop: document.getElementById('hand-cards-top'),
        rowTagTop: document.getElementById('row-tag-top'),
        handRowBottom: document.getElementById('hand-row-bottom'),
        handCardsBottom: document.getElementById('hand-cards-bottom'),
        rowTagBottom: document.getElementById('row-tag-bottom'),

        btnTracker: document.getElementById('btn-tracker'),
        btnLastTrick: document.getElementById('btn-last-trick'),
        btnSpeed: document.getElementById('btn-speed'),
        btnAuto: document.getElementById('btn-auto'),
        btnSound: document.getElementById('btn-sound'),
        btnMusic: document.getElementById('btn-music'),
        musicWrap: document.getElementById('music-menu-wrap'),
        musicMenu: document.getElementById('music-menu'),
        musicHint: document.getElementById('music-hint'),
        btnRules: document.getElementById('btn-rules'),
        btnReset: document.getElementById('btn-reset'),

        modalSettlement: document.getElementById('modal-settlement'),
        settleTitle: document.getElementById('settle-title'),
        settleBadge: document.getElementById('settle-badge'),
        settleSummaryGrid: document.getElementById('settle-summary-grid'),
        settleBottomNote: document.getElementById('settle-bottom-note'),
        settleBottomCards: document.getElementById('settle-bottom-cards'),
        settleCareer: document.getElementById('settle-career'),
        btnNextRound: document.getElementById('btn-next-round'),

        modalLastTrick: document.getElementById('modal-last-trick'),
        closeLastTrick: document.getElementById('close-last-trick'),
        lastTrickBody: document.getElementById('last-trick-body'),

        modalRules: document.getElementById('modal-rules'),
        closeRules: document.getElementById('close-rules'),
        btnRulesOk: document.getElementById('btn-rules-ok')
      };

      this.badges = [0, 1, 2, 3].map(i => document.getElementById(`badge-${i}`));
      this.counts = [0, 1, 2, 3].map(i => document.getElementById(`count-${i}`));
      this.playedZones = [0, 1, 2, 3].map(i => document.getElementById(`played-${i}`));
      this.seatDealers = [0, 1, 2, 3].map(i => document.getElementById(`seat-dealer-${i}`));
      this.toasts = [0, 1, 2, 3].map(i => document.getElementById(`toast-${i}`));
      this.toastTimers = [null, null, null, null];
      this.bannerTimer = null;

      // 拖拽滑选状态
      this.isDragging = false;
      this.dragTargetState = true;
      this.dragTouchedIds = new Set();
      this.onCardToggle = null;

      this.bindDragEvents();
    }

    bindDragEvents() {
      global.addEventListener('mouseup', () => {
        this.isDragging = false;
        this.dragTouchedIds.clear();
      });
      global.addEventListener('resize', () => {
        this.adjustHandOverlap();
      });
    }

    updateTopHUD(state) {
      const usRank = C.LEVEL_ORDER[state.teamLevels[0]];
      const themRank = C.LEVEL_ORDER[state.teamLevels[1]];
      this.el.levelUs.textContent = usRank;
      this.el.levelThem.textContent = themRank;

      const dealerTeam = state.dealerSeat >= 0 ? C.SEATS[state.dealerSeat].team : -1;
      this.el.dealerTagUs.classList.toggle('hidden', dealerTeam !== 0);
      this.el.dealerTagThem.classList.toggle('hidden', dealerTeam !== 1);

      for (let i = 0; i < 4; i++) {
        this.seatDealers[i].classList.toggle('hidden', state.dealerSeat !== i);
      }

      // 主花色与当前级牌展示
      if (state.trumpSuit && C.SUIT_META[state.trumpSuit]) {
        const m = C.SUIT_META[state.trumpSuit];
        this.el.trumpDisplay.innerHTML =
          `<span class="trump-suit-icon ${m.color}">${m.symbol} ${m.name}</span>` +
          `<span class="trump-level-rank">打 ${state.levelRank}</span>`;
      } else {
        this.el.trumpDisplay.innerHTML =
          `<span class="trump-suit-icon muted">待定</span>` +
          `<span class="trump-level-rank">打 ${state.levelRank}</span>`;
      }

      // 抓分进度条（满分按 240 显示进度，160 处在 66.66% 标线）
      const defLabel = dealerTeam === 0 ? '对方抓分' : (dealerTeam === 1 ? '我方抓分' : '闲家抓分');
      this.el.defenderScoreLabel.textContent = defLabel;
      this.el.scoreValue.innerHTML = `${state.defenderScore} <small>/ 160</small>`;
      const pct = Math.min(100, (state.defenderScore / 240) * 100);
      this.el.scoreBarFill.style.width = `${pct}%`;

      this.el.tableRoundInfo.textContent =
        `第 ${state.roundNumber} 局 · 我方通关 ${state.career.usClears} 次`;
    }

    // 将当前座位昵称同步到牌桌上的玩家名牌与头像字
    applyPlayers() {
      [1, 2, 3].forEach((seat) => {
        const badge = this.badges[seat];
        if (!badge) return;
        const nameEl = badge.querySelector('.player-name');
        const avatarEl = badge.querySelector('.avatar');
        const info = C.SEATS[seat];
        if (nameEl) nameEl.textContent = info.name;
        if (avatarEl) avatarEl.textContent = info.avatar || info.name.slice(-1);
      });
    }

    updateCardCounts(hands, selectedSize) {
      for (let i = 0; i < 4; i++) {
        this.counts[i].textContent = String(hands[i].length);
      }
      this.el.selectedCount.textContent = String(selectedSize);
    }

    setActiveSeat(seat) {
      for (let i = 0; i < 4; i++) {
        this.badges[i].classList.toggle('active-turn', i === seat);
      }
    }

    setWinningSeat(seat) {
      for (let i = 0; i < 4; i++) {
        this.badges[i].classList.toggle('winning-trick', i === seat);
        this.playedZones[i].classList.toggle('winner-glow', i === seat);
      }
    }

    showSeatToast(seat, text, isAlert, durationMs) {
      const el = this.toasts[seat];
      if (!el) return;
      if (this.toastTimers[seat]) clearTimeout(this.toastTimers[seat]);
      el.textContent = text;
      el.classList.toggle('toast-alert', !!isAlert);
      el.classList.add('show');
      this.toastTimers[seat] = setTimeout(() => {
        el.classList.remove('show');
      }, durationMs || 1800);
    }

    showCenterBanner(text, durationMs) {
      const el = this.el.centerBanner;
      if (this.bannerTimer) clearTimeout(this.bannerTimer);
      if (!text) {
        el.classList.add('hidden');
        return;
      }
      el.textContent = text;
      el.classList.remove('hidden');
      if (durationMs) {
        this.bannerTimer = setTimeout(() => {
          el.classList.add('hidden');
        }, durationMs);
      }
    }

    updateTrickPoints(pts) {
      if (pts > 0) {
        this.el.trickPointsNum.textContent = `+${pts}`;
        this.el.trickPointsBadge.classList.remove('hidden');
      } else {
        this.el.trickPointsBadge.classList.add('hidden');
      }
    }

    // ==================== 发牌流程视觉 ====================
    showDealPile(totalCount) {
      if (!this.el.dealPile) return;
      this.el.dealPile.classList.remove('hidden');
      this.el.dealPileStack.innerHTML = '';
      // 叠放 4 张牌背营造牌堆厚度
      for (let i = 0; i < 4; i++) {
        const cardEl = CR.createCardElement(null, { back: true });
        cardEl.style.transform = `translate(${i * 2}px, ${-i * 2}px)`;
        cardEl.style.zIndex = String(i);
        this.el.dealPileStack.appendChild(cardEl);
      }
      this.updateDealPile(totalCount);
    }

    updateDealPile(remaining) {
      if (!this.el.dealPileLabel) return;
      const left = Math.max(0, remaining);
      this.el.dealPileLabel.textContent = left > 0
        ? `发牌中 · 余 ${left} 张`
        : '发牌完毕';
      const stack = this.el.dealPileStack;
      if (stack) {
        const ratio = left / Math.max(1, C.HAND_SIZE * 4);
        stack.style.transform = `scale(${0.82 + ratio * 0.18})`;
      }
    }

    hideDealPile() {
      if (!this.el.dealPile) return;
      this.el.dealPile.classList.add('hidden');
      this.el.dealPileStack.innerHTML = '';
    }

    clearDealFx() {
      if (this.el.dealFxLayer) this.el.dealFxLayer.innerHTML = '';
    }

    getDealTargetPoint(seat) {
      const targetEl = seat === 0
        ? document.getElementById('hand-tray')
        : this.badges[seat];
      if (!targetEl) return { x: global.innerWidth / 2, y: global.innerHeight / 2 };
      const r = targetEl.getBoundingClientRect();
      if (seat === 0) {
        return { x: r.left + r.width * 0.55, y: r.top + Math.min(r.height * 0.36, 64) };
      }
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }

    animateDealCard(seat, delayMs) {
      const layer = this.el.dealFxLayer;
      const stack = this.el.dealPileStack;
      if (!layer || !stack || stack.children.length === 0) return;

      const startRect = stack.getBoundingClientRect();
      const sx = startRect.left + startRect.width / 2;
      const sy = startRect.top + startRect.height / 2;
      const target = this.getDealTargetPoint(seat);

      const fly = CR.createCardElement(null, { back: true });
      fly.classList.add('deal-fly');
      fly.style.left = `${sx - 23}px`;
      fly.style.top = `${sy - 32}px`;
      layer.appendChild(fly);

      const dx = target.x - sx;
      const dy = target.y - sy;
      const rot = (seat === 1 ? 10 : seat === 3 ? -10 : (Math.random() * 8 - 4));
      const dur = Math.max(180, Math.min(420, (delayMs || 60) * 4.2));

      fly.style.transitionDuration = `${dur}ms`;
      // 强制读取布局后触发飞牌过渡
      void fly.offsetWidth;
      fly.style.transform = `translate(${dx}px, ${dy}px) rotate(${rot}deg) scale(0.72)`;
      fly.style.opacity = '0.12';

      setTimeout(() => {
        if (fly.parentNode) fly.parentNode.removeChild(fly);
      }, dur + 60);

      // 目标座位轻脉冲反馈
      const badge = this.badges[seat];
      if (badge) {
        badge.classList.remove('deal-receive');
        void badge.offsetWidth;
        badge.classList.add('deal-receive');
        setTimeout(() => badge.classList.remove('deal-receive'), 280);
      }
    }

    renderBottomPile(count, label) {
      if (count <= 0) {
        this.el.bottomPile.classList.add('hidden');
        return;
      }
      this.el.bottomPile.classList.remove('hidden');
      this.el.bottomPileLabel.textContent = label || `底牌 ${count} 张`;
      this.el.bottomPileCards.innerHTML = '';
      for (let i = 0; i < count; i++) {
        this.el.bottomPileCards.appendChild(CR.createCardElement(null, { back: true }));
      }
    }

    clearPlayedZones() {
      for (let i = 0; i < 4; i++) {
        this.playedZones[i].innerHTML = '';
        this.playedZones[i].classList.remove('winner-glow');
        this.badges[i].classList.remove('winning-trick');
      }
      this.updateTrickPoints(0);
    }

    renderPlayedCards(seat, cards, trumpSuit, levelRank) {
      const zone = this.playedZones[seat];
      zone.innerHTML = '';
      const sorted = R.sortHand(cards, trumpSuit, levelRank);
      for (const card of sorted) {
        const el = CR.createCardElement(card, {
          isTrump: R.isTrump(card, trumpSuit, levelRank),
          isLevel: R.isLevelCard(card, levelRank)
        });
        zone.appendChild(el);
      }
    }

    // 渲染底部玩家手牌（双行主副分区 + 动态重叠自适应 + 拖拽滑选 + 跟牌花色引导）
    renderHumanHand(hand, selectedIds, state) {
      const { trumpSuit, levelRank, phase, currentTurn, currentTrick } = state;
      const sorted = R.sortHand(hand, trumpSuit, levelRank);

      // 玩家处于跟牌阶段时，若手中存在首家花色，微弱压暗其他无关花色（绝不禁止点击，仅作视觉舒适引导）
      let highlightSuit = null;
      if (phase === 'play' && currentTurn === 0 && currentTrick.length > 0) {
        const leadPat = currentTrick[0].pattern || R.analyzePattern(currentTrick[0].cards, trumpSuit, levelRank);
        const leadSuit = leadPat.effSuit;
        const hasLeadSuit = sorted.some(c => R.getEffectiveSuit(c, trumpSuit, levelRank) === leadSuit);
        if (hasLeadSuit) highlightSuit = leadSuit;
      }

      const trumpCards = sorted.filter(c => R.isTrump(c, trumpSuit, levelRank));
      const sideCards = sorted.filter(c => !R.isTrump(c, trumpSuit, levelRank));

      // 手牌 <= 16 张时单行展示，清爽不空旷；多于 16 张且同时有主副牌时采用舒适双行排布
      const useSingleRow = sorted.length <= 16 || trumpCards.length === 0 || sideCards.length === 0;

      if (useSingleRow) {
        this.el.handRowTop.classList.add('empty');
        this.el.handRowBottom.classList.remove('empty');
        this.el.rowTagBottom.innerHTML = `<span>手牌</span><span class="row-tag-num">${sorted.length}</span>`;
        this.fillHandRow(this.el.handCardsBottom, sorted, selectedIds, trumpSuit, levelRank, highlightSuit);
      } else {
        this.el.handRowTop.classList.remove('empty');
        this.el.handRowBottom.classList.remove('empty');
        this.el.rowTagTop.innerHTML = `<span>主牌</span><span class="row-tag-num">${trumpCards.length}</span>`;
        this.el.rowTagBottom.innerHTML = `<span>副牌</span><span class="row-tag-num">${sideCards.length}</span>`;
        this.fillHandRow(this.el.handCardsTop, trumpCards, selectedIds, trumpSuit, levelRank, highlightSuit);
        this.fillHandRow(this.el.handCardsBottom, sideCards, selectedIds, trumpSuit, levelRank, highlightSuit);
      }

      this.el.selectedCount.textContent = String(selectedIds.size);
      this.adjustHandOverlap();
    }

    fillHandRow(container, cards, selectedIds, trumpSuit, levelRank, highlightSuit) {
      container.innerHTML = '';
      let prevEffSuit = null;

      for (const card of cards) {
        const effSuit = R.getEffectiveSuit(card, trumpSuit, levelRank);
        const cardEl = CR.createCardElement(card, {
          isTrump: effSuit === 'trump',
          isLevel: R.isLevelCard(card, levelRank)
        });

        if (prevEffSuit && prevEffSuit !== effSuit) {
          cardEl.classList.add('suit-gap');
        }
        prevEffSuit = effSuit;

        if (selectedIds.has(card.id)) {
          cardEl.classList.add('selected');
        }
        if (highlightSuit && effSuit !== highlightSuit) {
          cardEl.classList.add('suit-dimmed');
        }

        // 点击与按住拖拽滑选交互
        cardEl.addEventListener('mousedown', (ev) => {
          if (ev.button !== 0) return;
          ev.preventDefault();
          const willSelect = !cardEl.classList.contains('selected');
          this.isDragging = true;
          this.dragTargetState = willSelect;
          this.dragTouchedIds.clear();
          this.dragTouchedIds.add(card.id);
          if (this.onCardToggle) this.onCardToggle(card.id, willSelect);
        });

        cardEl.addEventListener('mouseenter', () => {
          if (!this.isDragging || this.dragTouchedIds.has(card.id)) return;
          this.dragTouchedIds.add(card.id);
          if (this.onCardToggle) this.onCardToggle(card.id, this.dragTargetState);
        });

        container.appendChild(cardEl);
      }
    }

    // 仅更新选中样式（避免每次点击牌全量重建 SVG DOM，手感极致丝滑）
    syncSelectedClasses(selectedIds) {
      const allCards = document.querySelectorAll('.hand-cards .poker-card');
      allCards.forEach(el => {
        const id = Number(el.dataset.cardId);
        el.classList.toggle('selected', selectedIds.has(id));
      });
      this.el.selectedCount.textContent = String(selectedIds.size);
    }

    // 根据每行牌数和容器宽度自适应重叠间距，保证 40/48 张牌清晰不溢出
    adjustHandOverlap() {
      const rows = [this.el.handCardsTop, this.el.handCardsBottom];
      for (const row of rows) {
        const count = row.children.length;
        if (count <= 1) continue;
        const sample = row.children[0];
        const cardW = sample.getBoundingClientRect().width || 78;
        const availW = Math.max(320, row.clientWidth - 46);
        const gapCount = row.querySelectorAll('.suit-gap').length;
        const extraGap = gapCount * 14;

        // 期望露出宽度：牌少时宽松（最多 44px），牌多时自动紧凑但不小于 22px
        const step = Math.min(44, Math.max(22, (availW - cardW - extraGap) / (count - 1)));
        const overlap = Math.round(step - cardW);
        row.style.setProperty('--card-overlap', `${overlap}px`);
      }
    }

    // 切换底部工具栏模式：'status' | 'declare' | 'bury' | 'play'
    setDockMode(mode) {
      this.el.statusBar.classList.toggle('hidden', mode !== 'status');
      this.el.declareBar.classList.toggle('hidden', mode !== 'declare');
      this.el.buryBar.classList.toggle('hidden', mode !== 'bury');
      this.el.playBar.classList.toggle('hidden', mode !== 'play');
      if (mode !== 'declare') this._declareSig = '';
    }

    setStatusText(text, showStartBtn) {
      this.el.statusText.textContent = text;
      this.el.btnStartGame.classList.toggle('hidden', !showStartBtn);
    }

    // 更新亮主/反主按钮条（signature 相同时不重建 DOM，避免发牌过程中点击被刷新打断）
    renderDeclareOptions(options, label, passText, onPick, signature) {
      if (signature && signature === this._declareSig) return;
      this._declareSig = signature || '';
      this.el.declareLabel.textContent = label || '可亮主 / 反主：';
      this.el.btnDeclarePass.textContent = passText || '不亮';
      this.el.declareButtons.innerHTML = '';

      for (const opt of options) {
        const btn = document.createElement('button');
        const meta = C.SUIT_META[opt.suit];
        btn.className = `declare-suit-btn ${meta.color}`;
        btn.textContent = opt.label;
        btn.addEventListener('click', () => onPick(opt));
        this.el.declareButtons.appendChild(btn);
      }
    }

    // 更新扣底条（未满 8 张时按钮置灰）
    updateBuryUI(selectedCards) {
      const cnt = selectedCards.length;
      const pts = R.sumPoints(selectedCards);
      const ptsNote = pts > 0 ? ` · 含分 ${pts} 分（谨防被抠底）` : '';
      this.el.buryHint.textContent = `请选择 8 张牌扣底（已选 ${cnt} / 8${ptsNote}）`;
      this.el.btnBuryConfirm.disabled = cnt !== C.BOTTOM_SIZE;
    }

    // 智能出牌按钮：根据规则引擎校验结果实时启用/置灰，并给出清晰中文提示
    updatePlayValidationUI(validation, selectedCount) {
      const chip = this.el.validationChip;
      chip.classList.remove('valid', 'invalid');

      if (selectedCount === 0) {
        chip.textContent = validation.reason || '请选择要出的牌';
        this.el.btnPlay.disabled = true;
        this.el.btnPlay.textContent = '出牌';
        return;
      }

      chip.textContent = validation.reason;
      if (validation.valid) {
        chip.classList.add('valid');
        this.el.btnPlay.disabled = false;
        this.el.btnPlay.textContent = validation.isRuff ? '毙牌' : '出牌';
      } else {
        chip.classList.add('invalid');
        this.el.btnPlay.disabled = true;
        this.el.btnPlay.textContent = '出牌';
      }
    }

    // 更新精简记牌辅助面板
    updateTrackerPanel(tracker, humanHand, trumpSuit, levelRank) {
      if (this.el.trackerPanel.classList.contains('hidden')) return;

      const remainPts = Math.max(0, C.TOTAL_POINTS - tracker.playedPoints);
      this.el.trackerRemainPts.textContent = `场外+手牌余分 ${remainPts}`;

      const myCounts = Object.create(null);
      for (const c of humanHand) myCounts[c.key] = (myCounts[c.key] || 0) + 1;

      const countOutside = (key) => {
        const played = tracker.playedByKey[key] || 0;
        const mine = myCounts[key] || 0;
        return Math.max(0, C.DECK_COUNT - played - mine);
      };

      const rows = [
        { label: '场外大王', val: countOutside('joker:BJ') },
        { label: '场外小王', val: countOutside('joker:SJ') }
      ];

      if (trumpSuit) {
        const m = C.SUIT_META[trumpSuit];
        rows.push({ label: `主${m.symbol}${levelRank}`, val: countOutside(`${trumpSuit}:${levelRank}`) });
      }

      let offLevel = 0;
      for (const s of C.SUITS) {
        if (s !== trumpSuit) offLevel += countOutside(`${s}:${levelRank}`);
      }
      rows.push({ label: `副级${levelRank}`, val: offLevel });

      for (const s of C.SUITS) {
        const m = C.SUIT_META[s];
        const rk = levelRank === 'A' ? 'K' : 'A';
        rows.push({ label: `${m.symbol}${rk}`, val: countOutside(`${s}:${rk}`) });
      }

      this.el.trackerGrid.innerHTML = rows.map(r =>
        `<div class="tracker-item ${r.val === 0 ? 'zero' : ''}"><span>${r.label}</span><strong>${r.val}</strong></div>`
      ).join('');
    }

    // 展示上一轮出牌回顾弹窗
    showLastTrickModal(lastTrick, trumpSuit, levelRank) {
      if (!lastTrick) return;
      const body = this.el.lastTrickBody;
      body.innerHTML = '';

      for (const play of lastTrick.plays) {
        const row = document.createElement('div');
        row.className = 'last-trick-row' + (play.seat === lastTrick.winnerSeat ? ' winner' : '');
        const seatInfo = C.SEATS[play.seat];
        const tag = play.seat === lastTrick.winnerSeat ? ' · 赢墩' : '';
        const info = document.createElement('div');
        info.innerHTML = `<strong>${seatInfo.name}</strong> <span style="color:var(--text-muted);font-size:12px">(${seatInfo.title}${tag})</span>`;

        const cardsWrap = document.createElement('div');
        cardsWrap.className = 'last-trick-cards';
        const sorted = R.sortHand(play.cards, trumpSuit, levelRank);
        for (const c of sorted) {
          cardsWrap.appendChild(CR.createCardElement(c, {
            isTrump: R.isTrump(c, trumpSuit, levelRank),
            isLevel: R.isLevelCard(c, levelRank)
          }));
        }

        row.appendChild(info);
        row.appendChild(cardsWrap);
        body.appendChild(row);
      }

      this.el.modalLastTrick.classList.remove('hidden');
    }

    // 展示本局结算与抠底复盘弹窗
    showSettlementModal(settlement, bottomCards, trumpSuit, levelRank, career) {
      const humanWon = settlement.winnerTeam === 0;
      this.el.settleTitle.textContent = settlement.clearedCycleTeam === 0
        ? '通关大捷！已打过 A 级'
        : (settlement.clearedCycleTeam === 1 ? '对方通关！新一轮从 5 再战' : '本局结算');

      this.el.settleBadge.textContent = humanWon ? '我方胜利' : '对方胜利';
      this.el.settleBadge.className = `settle-badge ${humanWon ? 'win' : 'lose'}`;

      const koudiText = settlement.isKoudi
        ? `抠底成功 ×${settlement.koudiMultiplier}（+${settlement.koudiBonus} 分）`
        : '庄家守底成功（未抠底）';

      const nextDealerName = C.SEATS[settlement.nextDealerSeat].name;
      const winTeamName = settlement.winnerTeam === 0 ? '我方（南/北）' : '对方（东/西）';

      this.el.settleSummaryGrid.innerHTML = `
        <div class="settle-stat">
          <div class="settle-stat-label">闲家最终总分</div>
          <div class="settle-stat-value">${settlement.totalDefenderScore} 分</div>
          <div class="settle-stat-sub">牌面抓分 ${settlement.baseScore} + 抠底 ${settlement.koudiBonus}</div>
        </div>
        <div class="settle-stat">
          <div class="settle-stat-label">胜负与升级</div>
          <div class="settle-stat-value">${settlement.resultLabel}</div>
          <div class="settle-stat-sub">${winTeamName}：${settlement.oldLevelRank} → ${settlement.newLevelRank}</div>
        </div>
        <div class="settle-stat">
          <div class="settle-stat-label">末轮抠底结果</div>
          <div class="settle-stat-value" style="font-size:14px">${koudiText}</div>
          <div class="settle-stat-sub">底牌原分 ${settlement.bottomRawPoints} 分</div>
        </div>
        <div class="settle-stat">
          <div class="settle-stat-label">下一局庄家</div>
          <div class="settle-stat-value">${nextDealerName}</div>
          <div class="settle-stat-sub">我方打 ${C.LEVEL_ORDER[settlement.newTeamLevels[0]]} · 对方打 ${C.LEVEL_ORDER[settlement.newTeamLevels[1]]}</div>
        </div>
      `;

      this.el.settleBottomNote.textContent = settlement.bottomRawPoints > 0
        ? `含分 ${settlement.bottomRawPoints} 分`
        : '无分牌';

      this.el.settleBottomCards.innerHTML = '';
      const sortedBottom = R.sortHand(bottomCards, trumpSuit, levelRank);
      for (const c of sortedBottom) {
        this.el.settleBottomCards.appendChild(CR.createCardElement(c, {
          isTrump: R.isTrump(c, trumpSuit, levelRank),
          isLevel: R.isLevelCard(c, levelRank)
        }));
      }

      const winRate = career.rounds > 0 ? Math.round((career.usWins / career.rounds) * 100) : 0;
      this.el.settleCareer.textContent =
        `累计对战 ${career.rounds} 局 · 我方胜 ${career.usWins} 局（胜率 ${winRate}%）· 我方通关 ${career.usClears} 次 / 对方通关 ${career.themClears} 次`;

      this.el.modalSettlement.classList.remove('hidden');
    }

    hideSettlementModal() {
      this.el.modalSettlement.classList.add('hidden');
    }
  }

  KS160.UI = TableUI;
})(window);
