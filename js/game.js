/* 昆山 160 分 - 主游戏流程状态机与无限连打控制器 */
(function (global) {
  'use strict';

  const KS160 = (global.KS160 = global.KS160 || {});
  const C = KS160.CONST;
  const R = KS160.Rules;
  const AI = KS160.AI;
  const Sound = KS160.Sound;
  const Music = KS160.Music;

  class Kunshan160Game {
    constructor() {
      this.ui = new KS160.UI();
      this.roundToken = 0;

      // 持久化状态（支持无限连打、刷新后继续当前级别与战绩）
      const loaded = this.loadSave();
      this.saveData = loaded.data;
      this.speedKey = this.saveData.speedKey || 'normal';
      this.soundEnabled = this.saveData.soundEnabled !== false;
      this.musicEnabled = this.saveData.musicEnabled !== false;
      this.musicTrack = this.saveData.musicTrack;
      this.trackerVisible = !!this.saveData.trackerVisible;
      this.autoPlay = false;

      // 全新开局随机换一套牌搭子昵称；已有存档（含旧版无昵称存档）保持原班人马
      if (loaded.isNew) {
        const avoid = [1, 2, 3].map(i => C.SEATS[i].name);
        this.saveData.players = this.rollPlayers(avoid);
      } else {
        const roster = this.saveData.players || KS160.Players.getDefaults();
        this.saveData.players = roster;
        KS160.Players.apply(roster);
      }
      this.ui.applyPlayers();

      Sound.setEnabled(this.soundEnabled);
      Music.setup(this.musicEnabled, this.musicTrack);

      // 单局运行时状态
      this.state = {
        phase: 'idle', // idle | dealing | declareWait | bury | play | settled
        roundNumber: this.saveData.roundNumber || 1,
        isFirstRoundGrabDealer: this.saveData.dealerSeat < 0,
        teamLevels: this.saveData.teamLevels.slice(), // [team0Idx, team1Idx]
        dealerSeat: this.saveData.dealerSeat,         // -1 表示首局抢庄
        levelRank: '5',
        trumpSuit: null,
        declaration: null, // { seat, suit, count, cards }
        humanDeclinedDeclare: false, // 发牌中玩家明确选择“不亮主”
        hands: [[], [], [], []],
        bottomCards: [],
        defenderScore: 0,
        currentTurn: -1,
        currentTrick: [], // [{ seat, cards, pattern }]
        lastTrick: null,
        tracker: AI.createTracker(),
        career: Object.assign({}, this.saveData.career)
      };

      if (loaded.isNew) this.persistSave();

      this.selectedIds = new Set();
      this.pendingResolve = null;

      this.bindUIEvents();
      this.syncToolbarPrefs();
      this.armMusicOnLoad();
      this.ui.updateTopHUD(this.state);
      this.ui.setDockMode('status');
      this.ui.setStatusText('欢迎体验正统昆山 160 分，准备就绪！', true);

      // 首次打开自动开局，减少多余点击，立即进入发牌体验
      setTimeout(() => {
        if (this.state.phase === 'idle') {
          this.startRound();
        }
      }, 360);
    }

    loadSave() {
      const defaults = {
        roundNumber: 1,
        teamLevels: [0, 0], // 从 5 打起
        dealerSeat: -1,
        speedKey: 'normal',
        soundEnabled: true,
        musicEnabled: true,
        musicTrack: 0,
        trackerVisible: false,
        players: null,
        career: { rounds: 0, usWins: 0, usClears: 0, themClears: 0 }
      };
      try {
        const raw = global.localStorage.getItem(C.STORAGE_KEY);
        if (!raw) return { data: defaults, isNew: true };
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') return { data: defaults, isNew: true };
        return {
          isNew: false,
          data: {
            roundNumber: Math.max(1, Number(parsed.roundNumber) || 1),
            teamLevels: Array.isArray(parsed.teamLevels) && parsed.teamLevels.length === 2
              ? [
                  Math.min(C.LEVEL_ORDER.length - 1, Math.max(0, Number(parsed.teamLevels[0]) || 0)),
                  Math.min(C.LEVEL_ORDER.length - 1, Math.max(0, Number(parsed.teamLevels[1]) || 0))
                ]
              : [0, 0],
            dealerSeat: typeof parsed.dealerSeat === 'number' && parsed.dealerSeat >= -1 && parsed.dealerSeat <= 3
              ? parsed.dealerSeat : -1,
            speedKey: C.SPEED_CONFIG[parsed.speedKey] ? parsed.speedKey : 'normal',
            soundEnabled: parsed.soundEnabled !== false,
            musicEnabled: parsed.musicEnabled !== false,
            musicTrack: Math.min(
              Music.trackCount - 1,
              Math.max(0, Math.floor(Number(parsed.musicTrack)) || 0)
            ),
            trackerVisible: !!parsed.trackerVisible,
            players: KS160.Players.normalize(parsed.players),
            career: Object.assign({ rounds: 0, usWins: 0, usClears: 0, themClears: 0 }, parsed.career || {})
          }
        };
      } catch (e) {
        return { data: defaults, isNew: true };
      }
    }

    // 重新抽取牌搭子昵称并同步到座位与界面
    rollPlayers(avoidNames) {
      const current = avoidNames || [1, 2, 3].map(i => C.SEATS[i].name);
      const roster = KS160.Players.generate(current);
      KS160.Players.apply(roster);
      return roster;
    }

    persistSave() {
      try {
        const payload = {
          roundNumber: this.state.roundNumber,
          teamLevels: this.state.teamLevels,
          dealerSeat: this.state.dealerSeat,
          speedKey: this.speedKey,
          soundEnabled: this.soundEnabled,
          musicEnabled: this.musicEnabled,
          musicTrack: this.musicTrack,
          trackerVisible: this.trackerVisible,
          players: this.saveData.players,
          career: this.state.career
        };
        global.localStorage.setItem(C.STORAGE_KEY, JSON.stringify(payload));
      } catch (e) {
        // 隐私模式下忽略存储异常
      }
    }

    syncToolbarPrefs() {
      this.ui.el.btnSpeed.textContent = C.SPEED_CONFIG[this.speedKey].label;
      this.ui.el.btnSound.textContent = this.soundEnabled ? '音效 开' : '音效 关';
      this.ui.el.btnSound.classList.toggle('active', this.soundEnabled);
      const musicDef = Music.getTrackDef(this.musicTrack);
      this.ui.el.btnMusic.textContent = this.musicEnabled ? `音乐 ${musicDef.shortName}` : '音乐 关';
      this.ui.el.btnMusic.classList.toggle('active', this.musicEnabled);
      this.syncMusicMenu();
      this.updateMusicHint();
      this.ui.el.btnTracker.classList.toggle('active', this.trackerVisible);
      this.ui.el.trackerPanel.classList.toggle('hidden', !this.trackerVisible);
      this.ui.el.btnAuto.classList.toggle('active', this.autoPlay);
      this.ui.el.seatAuto0.classList.toggle('hidden', !this.autoPlay);
    }

    // 刷新背景音乐下拉菜单的选中态
    syncMusicMenu() {
      const menu = this.ui.el.musicMenu;
      if (!menu) return;
      menu.querySelectorAll('[data-music-option]').forEach((btn) => {
        const opt = btn.getAttribute('data-music-option');
        const active = opt === 'off'
          ? !this.musicEnabled
          : this.musicEnabled && opt === `track:${this.musicTrack}`;
        btn.classList.toggle('active', active);
      });
    }

    // 关闭背景音乐下拉菜单
    closeMusicMenu() {
      if (this.ui.el.musicMenu) this.ui.el.musicMenu.classList.add('hidden');
    }

    // 页面加载后立即启动 / 排程背景音乐：
    // - 浏览器允许自动播放（站点设为允许等）时，打开页面即出声；
    // - 被自动播放策略拦截时，音乐已排程待命（playing=true，AudioContext 挂起），
    //   首次点击 / 触摸 / 按键任意位置恢复上下文后即开始播放，并在此期间显示待命提示。
    armMusicOnLoad() {
      if (!this.musicEnabled) {
        this.updateMusicHint();
        return;
      }
      Music.onUserGesture();
      const ctx = Music.ctx || (KS160.Sound && KS160.Sound.ctx);
      if (ctx && !this._musicStateBound) {
        this._musicStateBound = true;
        ctx.addEventListener('statechange', () => {
          if (Music.playing && Music.ctx && Music.ctx.state === 'running') Music._pump();
          this.updateMusicHint();
        });
      }
      // resume() 是异步的：稍后再核对一次提示状态，避免允许自动播放时闪现提示
      setTimeout(() => this.updateMusicHint(), 220);
    }

    // 音乐已开启但被浏览器自动播放策略挂起时，显示“点击任意位置开启音乐”的提示
    updateMusicHint() {
      const hint = this.ui.el.musicHint;
      if (!hint) return;
      const ctx = Music.ctx;
      const waiting = this.musicEnabled && Music.playing && ctx && ctx.state !== 'running';
      hint.classList.toggle('hidden', !waiting);
    }

    // 任意用户手势：恢复 AudioContext，并让待命的背景音乐立即开始播放
    unlockAudioOnGesture() {
      Sound.getContext();
      Music.onUserGesture();
      setTimeout(() => this.updateMusicHint(), 150);
    }

    bindUIEvents() {
      const el = this.ui.el;

      // 任意点击 / 触摸 / 按键都算用户手势：解锁 Web Audio，并启动已排程待命的背景音乐
      const handleGesture = () => this.unlockAudioOnGesture();
      document.addEventListener('pointerdown', handleGesture, { passive: true });
      document.addEventListener('keydown', handleGesture);
      if (el.musicHint) {
        el.musicHint.addEventListener('click', handleGesture);
      }

      // 手牌选牌回调
      this.ui.onCardToggle = (cardId, willSelect) => {
        if (this.state.phase !== 'play' && this.state.phase !== 'bury') return;
        if (this.state.phase === 'play' && (this.state.currentTurn !== 0 || this.autoPlay)) return;
        if (this.state.phase === 'bury' && this.state.dealerSeat !== 0) return;

        if (willSelect) this.selectedIds.add(cardId);
        else this.selectedIds.delete(cardId);

        Sound.playSelect(willSelect);
        this.ui.syncSelectedClasses(this.selectedIds);
        this.refreshHumanActionButtons();
      };

      // 顶部功能按钮
      el.btnSound.addEventListener('click', () => {
        this.soundEnabled = !this.soundEnabled;
        Sound.setEnabled(this.soundEnabled);
        this.syncToolbarPrefs();
        this.persistSave();
      });

      // 背景音乐：点击按钮展开曲目菜单
      el.btnMusic.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!el.musicMenu) return;
        el.musicMenu.classList.toggle('hidden');
      });

      if (el.musicMenu) {
        el.musicMenu.addEventListener('click', (e) => {
          const btn = e.target.closest('[data-music-option]');
          if (!btn) return;
          const opt = btn.getAttribute('data-music-option');
          if (opt === 'off') {
            this.musicEnabled = false;
          } else {
            const idx = Number(opt.split(':')[1]) || 0;
            this.musicEnabled = true;
            this.musicTrack = Math.min(Music.trackCount - 1, Math.max(0, idx));
          }
          Music.setup(this.musicEnabled, this.musicTrack);
          Music.setEnabled(this.musicEnabled);
          this.syncToolbarPrefs();
          this.persistSave();
          this.closeMusicMenu();
        });
      }

      // 点击空白处或按 Esc 收起音乐菜单
      document.addEventListener('click', (e) => {
        if (!el.musicMenu || el.musicMenu.classList.contains('hidden')) return;
        if (el.musicWrap && el.musicWrap.contains(e.target)) return;
        this.closeMusicMenu();
      });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') this.closeMusicMenu();
      });

      el.btnSpeed.addEventListener('click', () => {
        const order = ['slow', 'normal', 'fast'];
        this.speedKey = order[(order.indexOf(this.speedKey) + 1) % order.length];
        this.syncToolbarPrefs();
        this.persistSave();
        this.ui.showCenterBanner(`已切换为「${C.SPEED_CONFIG[this.speedKey].label}」节奏`, 1300);
      });

      el.btnTracker.addEventListener('click', () => {
        this.trackerVisible = !this.trackerVisible;
        this.syncToolbarPrefs();
        this.persistSave();
        this.ui.updateTrackerPanel(this.state.tracker, this.state.hands[0], this.state.trumpSuit, this.state.levelRank);
      });

      el.btnAuto.addEventListener('click', () => {
        this.autoPlay = !this.autoPlay;
        this.syncToolbarPrefs();
        if (this.autoPlay && this.pendingResolve) {
          // 若当前正轮到玩家操作，立即由托管接管
          this.triggerAutoActionIfWaiting();
        }
      });

      el.btnLastTrick.addEventListener('click', () => {
        if (this.state.lastTrick) {
          this.ui.showLastTrickModal(this.state.lastTrick, this.state.trumpSuit, this.state.levelRank);
        }
      });
      el.closeLastTrick.addEventListener('click', () => el.modalLastTrick.classList.add('hidden'));
      el.modalLastTrick.addEventListener('click', (e) => {
        if (e.target === el.modalLastTrick) el.modalLastTrick.classList.add('hidden');
      });

      el.btnRules.addEventListener('click', () => el.modalRules.classList.remove('hidden'));
      el.closeRules.addEventListener('click', () => el.modalRules.classList.add('hidden'));
      el.btnRulesOk.addEventListener('click', () => el.modalRules.classList.add('hidden'));
      el.modalRules.addEventListener('click', (e) => {
        if (e.target === el.modalRules) el.modalRules.classList.add('hidden');
      });

      el.btnReset.addEventListener('click', () => {
        this.state.teamLevels = [0, 0];
        this.state.dealerSeat = -1;
        this.state.isFirstRoundGrabDealer = true;
        this.state.roundNumber = 1;
        this.autoPlay = false;
        // 重打视为重新开局，换一套牌搭子
        this.saveData.players = this.rollPlayers();
        this.ui.applyPlayers();
        this.syncToolbarPrefs();
        this.persistSave();
        this.ui.hideSettlementModal();
        this.startRound();
      });

      el.btnStartGame.addEventListener('click', () => this.startRound());

      // 扣底操作按钮
      el.btnBurySuggest.addEventListener('click', () => {
        if (this.state.phase !== 'bury' || this.state.dealerSeat !== 0) return;
        const suggested = AI.chooseBuryCards(this.state.hands[0], this.state.trumpSuit, this.state.levelRank);
        this.selectedIds.clear();
        for (const c of suggested) this.selectedIds.add(c.id);
        Sound.playSelect(true);
        this.ui.syncSelectedClasses(this.selectedIds);
        this.refreshHumanActionButtons();
      });

      el.btnBuryClear.addEventListener('click', () => {
        this.selectedIds.clear();
        Sound.playSelect(false);
        this.ui.syncSelectedClasses(this.selectedIds);
        this.refreshHumanActionButtons();
      });

      el.btnBuryConfirm.addEventListener('click', () => {
        if (this.state.phase !== 'bury' || this.state.dealerSeat !== 0) return;
        const selected = this.getSelectedCards();
        if (selected.length !== C.BOTTOM_SIZE) return;
        if (this.pendingResolve) {
          const fn = this.pendingResolve;
          this.pendingResolve = null;
          fn(selected);
        }
      });

      // 出牌操作按钮
      el.btnHint.addEventListener('click', () => {
        if (this.state.phase !== 'play' || this.state.currentTurn !== 0) return;
        const suggested = AI.choosePlay(0, this.state.hands[0], this.state.currentTrick, this.getAIContext(0));
        this.selectedIds.clear();
        for (const c of suggested) this.selectedIds.add(c.id);
        Sound.playSelect(true);
        this.ui.syncSelectedClasses(this.selectedIds);
        this.refreshHumanActionButtons();
      });

      el.btnClearSel.addEventListener('click', () => {
        this.selectedIds.clear();
        Sound.playSelect(false);
        this.ui.syncSelectedClasses(this.selectedIds);
        this.refreshHumanActionButtons();
      });

      el.btnPlay.addEventListener('click', () => {
        if (this.state.phase !== 'play' || this.state.currentTurn !== 0) return;
        const selected = this.getSelectedCards();
        const leadPlay = this.state.currentTrick.length > 0 ? this.state.currentTrick[0] : null;
        const check = R.validatePlay(selected, this.state.hands[0], leadPlay, this.state.trumpSuit, this.state.levelRank);
        if (!check.valid) return;
        if (this.pendingResolve) {
          const fn = this.pendingResolve;
          this.pendingResolve = null;
          fn(selected);
        }
      });

      // 结算继续下一局（支持无限畅玩）
      el.btnNextRound.addEventListener('click', () => {
        this.ui.hideSettlementModal();
        this.startRound();
      });
    }

    getSelectedCards() {
      return this.state.hands[0].filter(c => this.selectedIds.has(c.id));
    }

    getAIContext(seat) {
      return {
        trumpSuit: this.state.trumpSuit,
        levelRank: this.state.levelRank,
        dealerSeat: this.state.dealerSeat,
        defenderScore: this.state.defenderScore,
        bottomCards: seat === this.state.dealerSeat ? this.state.bottomCards : null,
        tracker: this.state.tracker
      };
    }

    refreshHumanActionButtons() {
      const selected = this.getSelectedCards();
      if (this.state.phase === 'bury' && this.state.dealerSeat === 0) {
        this.ui.updateBuryUI(selected);
      } else if (this.state.phase === 'play' && this.state.currentTurn === 0) {
        const leadPlay = this.state.currentTrick.length > 0 ? this.state.currentTrick[0] : null;
        const check = R.validatePlay(selected, this.state.hands[0], leadPlay, this.state.trumpSuit, this.state.levelRank);
        this.ui.updatePlayValidationUI(check, selected.length);
      }
    }

    sleep(ms, token) {
      return new Promise((resolve, reject) => {
        setTimeout(() => {
          if (token !== this.roundToken) reject(new Error('ROUND_CANCELLED'));
          else resolve();
        }, ms);
      });
    }

    triggerAutoActionIfWaiting() {
      if (!this.pendingResolve) return;
      const fn = this.pendingResolve;
      if (this.state.phase === 'declareWait') {
        this.pendingResolve = null;
        fn(null);
      } else if (this.state.phase === 'bury' && this.state.dealerSeat === 0) {
        this.pendingResolve = null;
        fn(AI.chooseBuryCards(this.state.hands[0], this.state.trumpSuit, this.state.levelRank));
      } else if (this.state.phase === 'play' && this.state.currentTurn === 0) {
        this.pendingResolve = null;
        fn(AI.choosePlay(0, this.state.hands[0], this.state.currentTrick, this.getAIContext(0)));
      }
    }

    // ==================== 完整一局流程 ====================
    async startRound() {
      const token = ++this.roundToken;
      this.pendingResolve = null;
      this.selectedIds.clear();

      // 确定本局级牌（若已定庄家，用庄家队伍的级别；首局抢庄双方均为 5）
      const dealerTeam = this.state.dealerSeat >= 0 ? C.SEATS[this.state.dealerSeat].team : 0;
      const levelRank = C.LEVEL_ORDER[this.state.teamLevels[dealerTeam]];

      this.state.phase = 'dealing';
      this.state.isFirstRoundGrabDealer = this.state.dealerSeat < 0;
      this.state.levelRank = levelRank;
      this.state.trumpSuit = null;
      this.state.declaration = null;
      this.state.humanDeclinedDeclare = false;
      this.state.hands = [[], [], [], []];
      this.state.bottomCards = [];
      this.state.defenderScore = 0;
      this.state.currentTurn = -1;
      this.state.currentTrick = [];
      this.state.lastTrick = null;
      this.state.tracker = AI.createTracker();

      this.ui.el.btnLastTrick.disabled = true;
      this.ui.clearPlayedZones();
      this.ui.clearDealFx();
      this.ui.setActiveSeat(-1);
      this.ui.updateTopHUD(this.state);
      this.ui.renderBottomPile(0);
      this.ui.setDockMode('status');
      this.ui.updateCardCounts(this.state.hands, 0);
      this.ui.renderHumanHand(this.state.hands[0], this.selectedIds, this.state);
      this.ui.setStatusText(`第 ${this.state.roundNumber} 局发牌中（本局打 ${levelRank}）...`, false);
      this.ui.showCenterBanner(`第 ${this.state.roundNumber} 局 · 本局打 ${levelRank}`, 1500);

      try {
        await this.runDealingPhase(token);
        await this.runDeclareConfirmPhase(token);
        await this.runBuryPhase(token);
        await this.runPlayPhase(token);
      } catch (err) {
        if (err && err.message === 'ROUND_CANCELLED') return;
        console.error('KS160 game loop error:', err);
      }
    }

    // 1. 发牌阶段（逐轮发牌动画，同步支持实时亮主 / 反主 / 不亮主）
    async runDealingPhase(token) {
      const deck = R.shuffleDeck(R.createDeck());
      const dealPool = deck.slice(0, C.HAND_SIZE * 4);
      this.state.bottomCards = deck.slice(C.HAND_SIZE * 4);
      const totalDeal = C.HAND_SIZE * 4;

      const startSeat = this.state.dealerSeat >= 0 ? this.state.dealerSeat : Math.floor(Math.random() * 4);
      let idx = 0;

      // 展示中央牌堆，稍作停顿让玩家看清发牌开始
      this.ui.showDealPile(totalDeal);
      this.ui.setActiveSeat(startSeat);
      await this.sleep(260, token);

      let lastHumanDeclareSig = '';

      for (let round = 0; round < C.HAND_SIZE; round++) {
        const speed = C.SPEED_CONFIG[this.speedKey];
        const roundStartSeat = (startSeat + round) % 4; // 发牌起始家每轮轮转，更接近真实发牌

        // 一张一张依次发向四家，让每一张牌的落点都看得清
        for (let step = 0; step < 4; step++) {
          const seat = (roundStartSeat + step) % 4;
          this.state.hands[seat].push(dealPool[idx++]);
          this.ui.animateDealCard(seat, speed.dealStep);
          this.ui.updateDealPile(totalDeal - idx);
          this.ui.updateCardCounts(this.state.hands, 0);
          if (seat === 0) {
            this.ui.renderHumanHand(this.state.hands[0], this.selectedIds, this.state);
          }
          if (round % 2 === 0 && step === 0) Sound.playDeal();
          await this.sleep(speed.dealStep, token);
        }

        // 电脑在发牌中后段智能评估亮主/反主
        if (round >= 14 && round % 5 === 0) {
          const progress = (round + 1) / C.HAND_SIZE;
          for (const aiSeat of [1, 2, 3]) {
            const pick = AI.chooseDeclaration(
              aiSeat,
              this.state.hands[aiSeat],
              this.state.levelRank,
              this.state.declaration,
              progress
            );
            if (pick) {
              this.applyDeclaration(aiSeat, pick);
              break;
            }
          }
        }

        // 每轮结束实时刷新亮主栏（可亮主 / 反主 / 加固 / 不亮主）
        this.refreshLiveDeclareBarDuringDeal();

        // 出现新的亮主/反主机会时停下来，给玩家看牌、思考花色和是否亮主的时间
        const humanOpts = (!this.state.humanDeclinedDeclare && !this.autoPlay)
          ? R.getAvailableDeclarations(
              this.state.hands[0],
              this.state.levelRank,
              this.state.declaration,
              0
            )
          : [];
        const humanSig = humanOpts.map(o => `${o.actionType}:${o.suit}:${o.count}`).join(',');
        if (humanSig && humanSig !== lastHumanDeclareSig) {
          lastHumanDeclareSig = humanSig;
          const optLabels = humanOpts.map(o => o.label).join(' / ');
          this.ui.showCenterBanner(`摸到 ${optLabels}，看看手牌再决定是否亮主`, speed.declarePause + 600);
          await this.sleep(speed.declarePause, token);
        } else if ((round + 1) % 10 === 0 && round < C.HAND_SIZE - 1) {
          // 每满 10 轮给一个短暂的看牌停顿
          this.ui.showCenterBanner(`已各发 ${round + 1} 张牌，稍作看牌`, speed.milestonePause + 450);
          await this.sleep(speed.milestonePause, token);
        }
      }

      // 发牌结束：收起中央牌堆，亮出 8 张底牌牌背
      this.ui.hideDealPile();
      this.ui.setActiveSeat(-1);
      this.ui.renderBottomPile(C.BOTTOM_SIZE, '底牌 8 张');

      // 全部 40 张发完，整理手牌
      for (let s = 0; s < 4; s++) {
        this.state.hands[s] = R.sortHand(this.state.hands[s], this.state.trumpSuit, this.state.levelRank);
      }
      this.ui.updateCardCounts(this.state.hands, 0);
      this.ui.renderHumanHand(this.state.hands[0], this.selectedIds, this.state);
    }

    refreshLiveDeclareBarDuringDeal() {
      if (this.state.phase !== 'dealing') return;

      // 玩家已明确选择“不亮主”：本次发牌期间不再打扰
      if (this.state.humanDeclinedDeclare) {
        this.ui.setDockMode('status');
        this.ui.setStatusText(`发牌中（本局打 ${this.state.levelRank}）· 你已选择不亮主`, false);
        return;
      }

      const opts = R.getAvailableDeclarations(
        this.state.hands[0],
        this.state.levelRank,
        this.state.declaration,
        0
      );
      if (opts.length > 0 && !this.autoPlay) {
        const hasDecl = !!this.state.declaration;
        const label = hasDecl
          ? `发牌中 · 可反主 / 加固：`
          : `发牌中 · 可亮主（也可选择不亮主）：`;
        const passText = '不亮主';
        const sig = `${label}|${passText}|${opts.map(o => `${o.actionType}:${o.suit}:${o.count}`).join(',')}`;
        this.ui.setDockMode('declare');
        this.ui.renderDeclareOptions(opts, label, passText, (pick) => {
          this.applyDeclaration(0, pick);
          this.refreshLiveDeclareBarDuringDeal();
        }, sig);
        this.ui.el.btnDeclarePass.onclick = () => {
          this.state.humanDeclinedDeclare = true;
          Sound.playSelect(false);
          this.ui.showSeatToast(0, '你选择不亮主', false, 1600);
          this.ui.setDockMode('status');
          this.ui.setStatusText(`发牌中（本局打 ${this.state.levelRank}）· 你已选择不亮主`, false);
        };
      } else {
        this.ui.setDockMode('status');
        this.ui.setStatusText(`发牌中（本局打 ${this.state.levelRank}）...`, false);
      }
    }

    applyDeclaration(seat, opt) {
      const isCounter = !!(this.state.declaration && this.state.declaration.seat !== seat);
      const isReinforce = !!(this.state.declaration && this.state.declaration.seat === seat);

      this.state.declaration = {
        seat,
        suit: opt.suit,
        count: opt.count,
        cards: opt.cards
      };
      this.state.trumpSuit = opt.suit;

      // 首局抢庄模式下，最新亮主/反主者即为庄家
      if (this.state.isFirstRoundGrabDealer) {
        this.state.dealerSeat = seat;
      }

      const suitMeta = C.SUIT_META[opt.suit];
      const actionWord = isCounter ? '反主' : (isReinforce ? '加固' : '亮主');
      const toastText = `${suitMeta.symbol}${this.state.levelRank}×${opt.count} ${actionWord}！`;

      Sound.playDeclare(isCounter);
      this.ui.updateTopHUD(this.state);
      this.ui.showSeatToast(seat, toastText, isCounter, 2200);
      this.ui.showCenterBanner(`${C.SEATS[seat].name} 用 ${suitMeta.symbol}${this.state.levelRank}×${opt.count} ${actionWord}`, 1800);
      this.ui.renderPlayedCards(seat, opt.cards, this.state.trumpSuit, this.state.levelRank);
      this.ui.renderHumanHand(this.state.hands[0], this.selectedIds, this.state);
    }

    // 2. 发牌后最终亮主/反主确认阶段
    async runDeclareConfirmPhase(token) {
      this.state.phase = 'declareWait';
      this.ui.setDockMode('status');
      this.ui.setStatusText('发牌结束，正在确认主花色...', false);

      // 先让电脑做一次发完牌后的完整评估
      for (const aiSeat of [1, 2, 3]) {
        const pick = AI.chooseDeclaration(
          aiSeat,
          this.state.hands[aiSeat],
          this.state.levelRank,
          this.state.declaration,
          1.0
        );
        if (pick) {
          await this.sleep(320, token);
          this.applyDeclaration(aiSeat, pick);
        }
      }

      // 若人类玩家此时还可以亮主 / 反主 / 加固，且尚未选择“不亮主”，给玩家明确选择窗口
      const humanOpts = R.getAvailableDeclarations(
        this.state.hands[0],
        this.state.levelRank,
        this.state.declaration,
        0
      );

      if (humanOpts.length > 0 && !this.autoPlay && !this.state.humanDeclinedDeclare) {
        const hasDecl = !!this.state.declaration;
        const promptLabel = hasDecl
          ? `当前主花色为 ${C.SUIT_META[this.state.trumpSuit].name}，是否反主/加固？`
          : '无人亮主，是否亮主定花色？';

        this.ui.setDockMode('declare');
        const picked = await new Promise((resolve) => {
          this.pendingResolve = resolve;
          const passText = hasDecl ? '不反，开始扣底' : '不亮，翻底定主';
          const sig = `confirm|${promptLabel}|${passText}|${humanOpts.map(o => `${o.actionType}:${o.suit}:${o.count}`).join(',')}`;
          this.ui.renderDeclareOptions(humanOpts, promptLabel, passText, (opt) => {
            this.pendingResolve = null;
            resolve(opt);
          }, sig);
          this.ui.el.btnDeclarePass.onclick = () => {
            this.state.humanDeclinedDeclare = true;
            this.pendingResolve = null;
            resolve(null);
          };
        });

        if (token !== this.roundToken) throw new Error('ROUND_CANCELLED');

        if (picked) {
          this.applyDeclaration(0, picked);
          await this.sleep(500, token);
          // 玩家刚亮/反主后，检查电脑是否有更多级牌反主
          for (const aiSeat of [1, 2, 3]) {
            const counter = AI.chooseDeclaration(
              aiSeat,
              this.state.hands[aiSeat],
              this.state.levelRank,
              this.state.declaration,
              1.0
            );
            if (counter) {
              await this.sleep(380, token);
              this.applyDeclaration(aiSeat, counter);
            }
          }
        }
      }

      // 如果全程无人亮主：按昆山 160 分规则翻底牌第 3 张定主花色（王则随机花色）
      if (!this.state.trumpSuit) {
        const third = this.state.bottomCards[2];
        const chosenSuit = (third && third.suit !== 'joker')
          ? third.suit
          : C.SUITS[Math.floor(Math.random() * 4)];
        this.state.trumpSuit = chosenSuit;
        if (this.state.dealerSeat < 0) {
          this.state.dealerSeat = Math.floor(Math.random() * 4);
        }
        const m = C.SUIT_META[chosenSuit];
        Sound.playDeclare(false);
        this.ui.showCenterBanner(`无人亮主，翻底定主：${m.symbol} ${m.name}（${C.SEATS[this.state.dealerSeat].name} 坐庄）`, 2000);
        await this.sleep(850, token);
      }

      this.ui.clearPlayedZones();
      for (let s = 0; s < 4; s++) {
        this.state.hands[s] = R.sortHand(this.state.hands[s], this.state.trumpSuit, this.state.levelRank);
      }
      this.ui.updateTopHUD(this.state);
      this.ui.renderHumanHand(this.state.hands[0], this.selectedIds, this.state);
    }

    // 3. 庄家收底 8 张并埋底 8 张
    async runBuryPhase(token) {
      this.state.phase = 'bury';
      const dealer = this.state.dealerSeat;
      this.ui.setActiveSeat(dealer);

      // 庄家收入 8 张底牌（手牌变 48 张）
      this.state.hands[dealer] = R.sortHand(
        this.state.hands[dealer].concat(this.state.bottomCards),
        this.state.trumpSuit,
        this.state.levelRank
      );
      this.state.bottomCards = [];
      this.ui.renderBottomPile(0);
      this.ui.updateCardCounts(this.state.hands, 0);

      if (dealer === 0) {
        this.selectedIds.clear();
        this.ui.renderHumanHand(this.state.hands[0], this.selectedIds, this.state);
        this.ui.setDockMode('bury');
        this.ui.updateBuryUI([]);
        this.ui.showCenterBanner('你是本局庄家，已收进 8 张底牌，请选出 8 张扣底', 2600);

        let buried = null;
        if (this.autoPlay) {
          await this.sleep(500, token);
          buried = AI.chooseBuryCards(this.state.hands[0], this.state.trumpSuit, this.state.levelRank);
        } else {
          buried = await new Promise((resolve) => {
            this.pendingResolve = resolve;
          });
        }
        if (token !== this.roundToken) throw new Error('ROUND_CANCELLED');

        const buriedIds = new Set(buried.map(c => c.id));
        this.state.hands[0] = this.state.hands[0].filter(c => !buriedIds.has(c.id));
        this.state.bottomCards = buried;
        this.selectedIds.clear();
        Sound.playCardDrop(4);
      } else {
        this.ui.setDockMode('status');
        this.ui.setStatusText(`庄家 ${C.SEATS[dealer].name} 正在思考扣底...`, false);
        this.ui.showCenterBanner(`庄家 ${C.SEATS[dealer].name} 拿底牌扣底中`, 1500);
        await this.sleep(C.SPEED_CONFIG[this.speedKey].aiThink + 320, token);

        const buried = AI.chooseBuryCards(this.state.hands[dealer], this.state.trumpSuit, this.state.levelRank);
        const buriedIds = new Set(buried.map(c => c.id));
        this.state.hands[dealer] = this.state.hands[dealer].filter(c => !buriedIds.has(c.id));
        this.state.bottomCards = buried;
        Sound.playCardDrop(2);
        this.ui.showSeatToast(dealer, '扣底完成', false, 1200);
      }

      this.ui.renderBottomPile(C.BOTTOM_SIZE, '已扣底 8 张');
      this.ui.updateCardCounts(this.state.hands, 0);
      this.ui.renderHumanHand(this.state.hands[0], this.selectedIds, this.state);
      this.ui.updateTrackerPanel(this.state.tracker, this.state.hands[0], this.state.trumpSuit, this.state.levelRank);
      await this.sleep(450, token);
    }

    // 4. 出牌主循环（直到所有人出完 40 张手牌）
    async runPlayPhase(token) {
      this.state.phase = 'play';
      this.ui.renderBottomPile(0); // 出牌阶段收起中央底牌堆，腾出清爽出牌区
      let leaderSeat = this.state.dealerSeat;
      let lastTrickWinnerSeat = leaderSeat;
      let lastTrickWinningCards = [];

      while (this.state.hands[0].length > 0) {
        this.state.currentTrick = [];
        this.ui.clearPlayedZones();

        for (let step = 0; step < 4; step++) {
          const seat = (leaderSeat + step) % 4;
          this.state.currentTurn = seat;
          this.ui.setActiveSeat(seat);

          let chosenCards = null;
          if (seat === 0) {
            this.selectedIds.clear();
            this.ui.renderHumanHand(this.state.hands[0], this.selectedIds, this.state);

            if (this.autoPlay) {
              this.ui.setDockMode('status');
              this.ui.setStatusText('托管中，正在为你智能出牌...', false);
              await this.sleep(C.SPEED_CONFIG[this.speedKey].aiThink, token);
              chosenCards = AI.choosePlay(0, this.state.hands[0], this.state.currentTrick, this.getAIContext(0));
            } else {
              this.ui.setDockMode('play');
              this.refreshHumanActionButtons();
              chosenCards = await new Promise((resolve) => {
                this.pendingResolve = resolve;
              });
            }
          } else {
            this.ui.setDockMode('status');
            this.ui.setStatusText(`等待 ${C.SEATS[seat].name} 出牌...`, false);
            await this.sleep(C.SPEED_CONFIG[this.speedKey].aiThink, token);
            chosenCards = AI.choosePlay(seat, this.state.hands[seat], this.state.currentTrick, this.getAIContext(seat));
          }

          if (token !== this.roundToken) throw new Error('ROUND_CANCELLED');

          // 首家甩牌校验：若甩牌失败，给出醒目提示并强出最小组件
          let finalCards = chosenCards;
          let finalPattern = R.analyzePattern(finalCards, this.state.trumpSuit, this.state.levelRank);

          if (step === 0 && finalPattern.type === 'throw') {
            const throwCheck = R.evaluateThrow(
              finalCards,
              seat,
              this.state.hands,
              this.state.trumpSuit,
              this.state.levelRank
            );
            if (!throwCheck.success) {
              Sound.playThrowFail();
              const blockerName = C.SEATS[throwCheck.blockerSeat].name;
              this.ui.showSeatToast(seat, '甩牌失败！强出最小牌型', true, 2400);
              this.ui.showCenterBanner(
                `${C.SEATS[seat].name} 甩牌被 ${blockerName} 压制，强制打出最小组件`,
                2200
              );
              finalCards = throwCheck.cards;
              finalPattern = throwCheck.pattern;
              await this.sleep(520, token);
            } else {
              this.ui.showSeatToast(seat, `甩牌成功 (${finalCards.length}张)`, false, 1600);
            }
          }

          // 从手牌移除已出牌
          const usedIds = new Set(finalCards.map(c => c.id));
          this.state.hands[seat] = this.state.hands[seat].filter(c => !usedIds.has(c.id));
          if (seat === 0) this.selectedIds.clear();

          // 记录本家出牌并判断是否为毙牌
          const prevWinner = this.state.currentTrick.length > 0
            ? R.evaluateTrickWinner(this.state.currentTrick, this.state.trumpSuit, this.state.levelRank)
            : null;

          const playRecord = { seat, cards: finalCards, pattern: finalPattern };
          this.state.currentTrick.push(playRecord);

          const curWinner = R.evaluateTrickWinner(this.state.currentTrick, this.state.trumpSuit, this.state.levelRank);
          const didRuff = step > 0 && curWinner.seat === seat && curWinner.isRuff;

          if (didRuff) {
            Sound.playRuff();
            const isOverRuff = prevWinner && prevWinner.isRuff;
            this.ui.showSeatToast(seat, isOverRuff ? '超毙！' : '主牌毙牌！', false, 1500);
          } else {
            Sound.playCardDrop(finalCards.length);
          }

          this.ui.renderPlayedCards(seat, finalCards, this.state.trumpSuit, this.state.levelRank);
          this.ui.updateCardCounts(this.state.hands, this.selectedIds.size);
          if (seat === 0) {
            this.ui.renderHumanHand(this.state.hands[0], this.selectedIds, this.state);
          }

          const trickPtsSoFar = this.state.currentTrick.reduce((acc, p) => acc + R.sumPoints(p.cards), 0);
          this.ui.updateTrickPoints(trickPtsSoFar);
          this.ui.setWinningSeat(curWinner.seat);
        }

        // 本墩 4 家出完，判墩并记分
        const trickResult = R.evaluateTrickWinner(this.state.currentTrick, this.state.trumpSuit, this.state.levelRank);
        const winnerSeat = trickResult.seat;
        const winnerPlay = this.state.currentTrick.find(p => p.seat === winnerSeat);
        const trickPoints = this.state.currentTrick.reduce((acc, p) => acc + R.sumPoints(p.cards), 0);

        const dealerTeam = C.SEATS[this.state.dealerSeat].team;
        const winnerTeam = C.SEATS[winnerSeat].team;

        if (trickPoints > 0 && winnerTeam !== dealerTeam) {
          this.state.defenderScore += trickPoints;
          Sound.playScore(trickPoints);
          this.ui.showSeatToast(winnerSeat, `抓分 +${trickPoints}`, false, 1500);
          this.ui.updateTopHUD(this.state);
        } else if (trickPoints > 0) {
          this.ui.showSeatToast(winnerSeat, `庄家保住 ${trickPoints} 分`, false, 1300);
        }

        // 更新记牌器与上一轮记录
        AI.recordTrick(this.state.tracker, this.state.currentTrick, this.state.trumpSuit, this.state.levelRank);
        this.state.lastTrick = {
          plays: this.state.currentTrick.slice(),
          winnerSeat
        };
        this.ui.el.btnLastTrick.disabled = false;
        this.ui.updateTrackerPanel(this.state.tracker, this.state.hands[0], this.state.trumpSuit, this.state.levelRank);

        lastTrickWinnerSeat = winnerSeat;
        lastTrickWinningCards = winnerPlay.cards;
        leaderSeat = winnerSeat;

        await this.sleep(C.SPEED_CONFIG[this.speedKey].trickPause, token);
      }

      // 5. 所有手牌出完 -> 末轮抠底与升级结算
      this.finishRound(lastTrickWinnerSeat, lastTrickWinningCards);
    }

    finishRound(lastTrickWinnerSeat, lastTrickWinningCards) {
      this.state.phase = 'settled';
      this.ui.setActiveSeat(-1);
      this.ui.setDockMode('status');
      this.ui.setStatusText('本局已结束，点击结算弹窗即可继续下一局', false);

      const settlement = R.settleRound({
        dealerSeat: this.state.dealerSeat,
        teamLevels: this.state.teamLevels,
        defenderScore: this.state.defenderScore,
        bottomCards: this.state.bottomCards,
        lastTrickWinnerSeat,
        lastTrickWinningCards,
        trumpSuit: this.state.trumpSuit,
        levelRank: this.state.levelRank
      });

      // 更新全局战绩与下一局状态
      this.state.defenderScore = settlement.totalDefenderScore;
      this.state.teamLevels = settlement.newTeamLevels;
      this.state.dealerSeat = settlement.nextDealerSeat;
      this.state.isFirstRoundGrabDealer = false;
      this.state.roundNumber += 1;

      this.state.career.rounds += 1;
      if (settlement.winnerTeam === 0) this.state.career.usWins += 1;
      if (settlement.clearedCycleTeam === 0) this.state.career.usClears += 1;
      if (settlement.clearedCycleTeam === 1) this.state.career.themClears += 1;

      this.persistSave();
      this.ui.updateTopHUD(this.state);
      Sound.playRoundEnd(settlement.winnerTeam === 0);

      this.ui.showSettlementModal(
        settlement,
        this.state.bottomCards,
        this.state.trumpSuit,
        this.state.levelRank,
        this.state.career
      );
    }
  }

  // 启动游戏
  document.addEventListener('DOMContentLoaded', () => {
    KS160.game = new Kunshan160Game();
  });
})(window);
