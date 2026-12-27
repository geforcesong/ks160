/* 昆山 160 分 - 程序化背景音乐引擎（纯 Web Audio 合成，零外部音频素材）
 *
 * 两首原创循环曲目：
 *   1. 水乡小调：D 宫五声音阶，古筝拨弦 + 笛子叠奏 + 暖色 Pad + 低音 + 轻沙锤，76 BPM（舒缓）
 *   2. 牌桌闲趣：F 大调轻爵士，FM 电钢 + 立式贝斯 + 颤音琴 + Swing 叮叮镲/刷子，96 BPM（摇摆）
 *
 * 全部音色用 Web Audio API 实时合成：
 *   - 拨弦/贝斯：Karplus-Strong 物理建模（噪声激励 + 延迟线 + 阻尼环路）
 *   - 电钢：FM 调频合成；颤音琴/笛子：正弦 + 泛音 + 延迟颤音；Pad：失谐锯齿波 + 低通
 *   - 打击乐：带通/高通滤波白噪声 + 正弦扫频
 * 不加载任何 mp3 / ogg / wav 文件，保持项目「零外部资源、file:// 直接打开」的轻量特性。
 */
(function (global) {
  'use strict';

  const KS160 = (global.KS160 = global.KS160 || {});

  // ==================== 音高 / 和弦工具 ====================

  const midiToFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);

  const NOTE_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

  function noteToMidi(name) {
    const m = /^([A-G])(#|b)?(-?\d)$/.exec(name);
    if (!m) throw new Error('bad note: ' + name);
    let pc = NOTE_PC[m[1]];
    if (m[2] === '#') pc += 1;
    else if (m[2] === 'b') pc -= 1;
    return 12 * (Number(m[3]) + 1) + pc;
  }

  const CHORD_QUALITIES = {
    '': [0, 4, 7],        // 大三和弦
    'm': [0, 3, 7],       // 小三和弦
    '7': [0, 4, 7, 10],   // 属七
    'maj7': [0, 4, 7, 11],
    'm7': [0, 3, 7, 10],
    'sus4': [0, 5, 7]
  };

  const chordCache = new Map();

  function parseChord(symbol) {
    let hit = chordCache.get(symbol);
    if (hit) return hit;
    const m = /^([A-G][#b]?)(.*)$/.exec(symbol);
    if (!m || !CHORD_QUALITIES[m[2]]) throw new Error('bad chord: ' + symbol);
    const rootPc = noteToMidi(m[1] + '4') % 12;
    hit = { symbol, rootPc, quality: m[2], intervals: CHORD_QUALITIES[m[2]] };
    chordCache.set(symbol, hit);
    return hit;
  }

  // 取和弦全部音级（音高类），从 lowMidi 起向上排列 count 个
  function chordMidis(chord, lowMidi, count) {
    const pcs = new Set(chord.intervals.map((iv) => (chord.rootPc + iv) % 12));
    const out = [];
    for (let m = Math.max(0, lowMidi); out.length < count && m < lowMidi + 36; m++) {
      if (pcs.has(m % 12)) out.push(m);
    }
    return out;
  }

  // 把和弦根音放进 [low, high] 区间内（保持低音区稳定）
  function normalizedRoot(chord, low, high) {
    let m = low + chord.rootPc;
    while (m > high) m -= 12;
    while (m < low) m += 12;
    return m;
  }

  // 解析每小节和弦：'Em A' 表示一小节均分两个和弦
  function groupSegmentsByBar(track) {
    const bars = Array.from({ length: track.bars }, () => []);
    track.chords.forEach((spec, bar) => {
      const syms = spec.trim().split(/\s+/);
      const each = track.beatsPerBar / syms.length;
      syms.forEach((sym, i) => {
        bars[bar].push({ bar, startBeat: i * each, durBeats: each, chord: parseChord(sym) });
      });
    });
    return bars;
  }

  function chordAt(segs, localBeat) {
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      if (localBeat >= s.startBeat - 1e-6 && localBeat < s.startBeat + s.durBeats - 1e-6) return s.chord;
    }
    return segs[segs.length - 1].chord;
  }

  // 解析旋律记谱："A4/1 D5/0.5 -/1"（音名/拍数，"-" 为休止）
  function parseMelodyBars(bars, beatsPerBar, trackName) {
    const out = [];
    bars.forEach((barStr, barIdx) => {
      let beat = 0;
      barStr.trim().split(/\s+/).forEach((tok) => {
        if (!tok) return;
        const parts = tok.split('/');
        const dur = parseFloat(parts[1]);
        if (!(dur > 0)) throw new Error('bad duration: ' + tok + ' in ' + trackName);
        if (parts[0] !== '-') {
          out.push({ bar: barIdx, beat: barIdx * beatsPerBar + beat, dur, midi: noteToMidi(parts[0]) });
        }
        beat += dur;
      });
      if (Math.abs(beat - beatsPerBar) > 1e-6) {
        throw new Error(trackName + ' bar ' + (barIdx + 1) + ' length = ' + beat + ' (expect ' + beatsPerBar + ')');
      }
    });
    return out;
  }

  function makePusher(events) {
    return function push(beat, voice, midi, dur, vel, opts) {
      events.push({
        beat,
        voice,
        midis: Array.isArray(midi) ? midi : [midi],
        dur: dur || 0.4,
        vel: vel == null ? 0.5 : vel,
        opts: opts || null
      });
    };
  }

  // ==================== 编曲：水乡小调 ====================

  function buildShuixiang(events, track) {
    const bpb = track.beatsPerBar;
    const push = makePusher(events);
    const barSegs = groupSegmentsByBar(track);

    // 古筝主旋律；B 段（第 9~15 小节）加笛子叠奏长音
    parseMelodyBars(track.melody, bpb, track.name).forEach((n) => {
      push(n.beat, 'pluck', n.midi, n.dur, 0.62, { bright: 0.95 });
      if (n.bar >= 8 && n.bar <= 14 && n.dur >= 0.75) {
        push(n.beat, 'flute', n.midi, n.dur, 0.42);
      }
    });

    for (let bar = 0; bar < track.bars; bar++) {
      const barStart = bar * bpb;

      barSegs[bar].forEach((seg) => {
        const abs = barStart + seg.startBeat;
        const chord = seg.chord;
        const rootMidi = normalizedRoot(chord, 43, 54);
        const third = chord.intervals[1];

        // 暖色 Pad：根音 + 上方两个和弦音
        const padNotes = [rootMidi];
        chordMidis(chord, rootMidi + 1, 2).forEach((m) => {
          if (!padNotes.includes(m)) padNotes.push(m);
        });
        push(abs, 'pad', padNotes, seg.durBeats, 0.5, { cutoff: 800 });

        // 低音：根音 → 五度
        const bassNote = rootMidi >= 48 ? rootMidi - 12 : rootMidi;
        push(abs, 'bass', bassNote, 1.5, 0.62);
        if (seg.durBeats >= 2) push(abs + 2, 'bass', bassNote + 7, 1.3, 0.48);

        // 古筝分解和弦（八分音符）
        const offsetsFull = [0, 7, 12, 12 + third, 19, 24, 19, 12 + third];
        const offsetsShort = [0, 7, 12, 12 + third, 12, 7, 12, 7];
        const offsets = seg.durBeats >= 4 ? offsetsFull : offsetsShort;
        const steps = Math.round(seg.durBeats / 0.5);
        for (let s = 0; s < steps; s++) {
          const localEighth = Math.round((seg.startBeat + s * 0.5) / 0.5);
          if (bar % 2 === 1 && localEighth === 6) continue; // 奇数小节倒数第二个八分留白
          const vel = (s === 0 ? 0.38 : 0.3) - (s % 2 === 1 ? 0.045 : 0);
          push(abs + s * 0.5, 'pluck', rootMidi + offsets[s % offsets.length], 0.4, vel, { bright: 0.7 });
        }
      });

      // 轻沙锤八分律动（B 段稍明显）
      const shGain = bar >= 8 ? 1.0 : 0.78;
      for (let e = 0; e < 8; e++) {
        const accent = e % 2 === 1 ? 0.6 : 0.38;
        push(barStart + e * 0.5, 'shaker', 0, 0.2, accent * shGain);
      }

      // 柔和的大鼓点：每两小节一次心跳
      if (bar % 2 === 0) {
        push(barStart, 'kick', 0, 0.5, 0.5, { f0: 90, f1: 52, decay: 0.3 });
        push(barStart + 2, 'kick', 0, 0.4, 0.28, { f0: 84, f1: 52, decay: 0.24 });
      }
    }
  }

  // ==================== 编曲：牌桌闲趣 ====================

  function buildPaizhuo(events, track) {
    const bpb = track.beatsPerBar;
    const push = makePusher(events);
    const barSegs = groupSegmentsByBar(track);

    // 颤音琴主旋律
    parseMelodyBars(track.melody, bpb, track.name).forEach((n) => {
      push(n.beat, 'vibes', n.midi, n.dur, n.bar >= 8 ? 0.56 : 0.5);
    });

    for (let bar = 0; bar < track.bars; bar++) {
      const barStart = bar * bpb;
      const segs = barSegs[bar];
      const root = normalizedRoot(segs[0].chord, 36, 47);

      // 电钢切分和弦（Charleston 律动）
      const compHits = bar % 2 === 0 ? [0, 1.5, 2.5] : [0, 1.5];
      compHits.forEach((hb, idx) => {
        const chord = chordAt(segs, hb);
        const notes = chordMidis(chord, 52, chord.intervals.length >= 4 ? 4 : 3);
        push(barStart + hb, 'ep', notes, idx === 0 ? 1.3 : 0.7, idx === 0 ? 0.5 : 0.33);
      });

      // 立式贝斯：根音 → 五度（或转位根音）→ 偶数小节末的经过音
      push(barStart, 'bass', root, 1.6, 0.72);
      if (segs.length === 1) {
        push(barStart + 2, 'bass', root + 7, 1.4, 0.56);
      } else {
        segs.slice(1).forEach((seg) => {
          if (seg.startBeat >= 2) {
            push(barStart + seg.startBeat, 'bass', normalizedRoot(seg.chord, 36, 47), 1.2, 0.6);
          }
        });
      }
      if (bar % 2 === 1) {
        const nextChord = barSegs[(bar + 1) % track.bars][0].chord;
        const nextRoot = normalizedRoot(nextChord, 36, 47);
        const approach = nextRoot - 1 < 35 ? nextRoot + 2 : nextRoot - 1;
        push(barStart + 3.5, 'bass', approach, 0.5, 0.5);
      }

      // Swing 叮叮镲：1、2、2&、3、4、4&
      const ridePattern = [[0, 0.42], [1, 0.32], [1.5, 0.24], [2, 0.42], [3, 0.32], [3.5, 0.24]];
      const rideScale = bar % 2 === 0 ? 1 : 0.85;
      ridePattern.forEach((p) => {
        push(barStart + p[0], 'ride', 0, 0.2, p[1] * rideScale);
      });

      // 刷子落在 2、4 拍；轻柔底鼓踩 1、3 拍
      push(barStart + 1, 'brush', 0, 0.2, 0.5);
      push(barStart + 3, 'brush', 0, 0.2, 0.46);
      push(barStart, 'kick', 0, 0.3, 0.46, { f0: 98, f1: 50, decay: 0.2 });
      push(barStart + 2, 'kick', 0, 0.3, 0.4, { f0: 98, f1: 50, decay: 0.2 });
    }
  }

  // ==================== 曲目定义 ====================

  const TRACK_DEFS = [
    {
      id: 'shuixiang',
      name: '水乡小调',
      shortName: '水乡',
      desc: '古筝 · 江南五声 · 舒缓',
      bpm: 76,
      beatsPerBar: 4,
      bars: 16,
      swing: 0,
      gain: 1.0,
      chords: [
        'D', 'Bm', 'Em', 'A',
        'D', 'Bm', 'Em A', 'D',
        'Bm', 'F#m', 'Em', 'A',
        'Bm', 'Em', 'A', 'D'
      ],
      melody: [
        'A4/1 D5/0.5 E5/0.5 F#5/1 A5/1',
        'B5/0.5 A5/0.5 F#5/1 E5/0.5 F#5/0.5 D5/1',
        'E5/0.5 F#5/0.5 A5/1 B5/1 A5/0.5 F#5/0.5',
        'E5/1.5 F#5/0.5 E5/1 A4/1',
        'A4/0.5 D5/0.5 E5/0.5 F#5/0.5 A5/1 B5/0.5 A5/0.5',
        'F#5/1 E5/0.5 D5/0.5 B4/1 D5/1',
        'E5/0.5 F#5/0.5 E5/0.5 D5/0.5 E5/1 A4/1',
        'F#5/0.5 E5/0.5 D5/1 -/1 B4/0.5 A4/0.5',
        'B5/1 A5/0.5 F#5/0.5 E5/0.5 F#5/0.5 A5/1',
        'F#5/0.5 A5/0.5 B5/1 A5/1 F#5/1',
        'E5/0.5 F#5/0.5 A5/1 B5/1.5 A5/0.5',
        'E5/1 A5/1 E5/0.5 F#5/0.5 E5/1',
        'D5/0.5 F#5/0.5 A5/0.5 B5/0.5 A5/1 F#5/1',
        'E5/0.5 F#5/0.5 E5/0.5 D5/0.5 B4/1 E5/1',
        'A4/0.5 E5/0.5 F#5/0.5 E5/0.5 D5/0.5 E5/0.5 A5/1',
        'D5/1.5 E5/0.5 D5/1 -/1'
      ],
      build: buildShuixiang
    },
    {
      id: 'paizhuo',
      name: '牌桌闲趣',
      shortName: '牌桌',
      desc: '电钢 · 轻爵士摇摆',
      bpm: 96,
      beatsPerBar: 4,
      bars: 16,
      swing: 0.63,
      gain: 0.9,
      chords: [
        'Fmaj7', 'Dm7', 'Gm7', 'C7',
        'Fmaj7', 'Dm7', 'Gm7 C7', 'Fmaj7',
        'Bbmaj7', 'Am7', 'Gm7', 'C7',
        'Fmaj7', 'Dm7', 'Gm7 C7', 'Fmaj7'
      ],
      melody: [
        'A4/1 C5/1 D5/0.5 C5/0.5 A4/1',
        'F4/0.5 A4/0.5 C5/1 D5/0.5 C5/0.5 A4/1',
        'Bb4/1 D5/1 G5/0.5 F5/0.5 D5/1',
        'C5/1.5 Bb4/0.5 G4/1 -/1',
        'A4/0.5 C5/0.5 D5/0.5 F5/0.5 E5/0.5 D5/0.5 C5/1',
        'D5/1 C5/0.5 A4/0.5 F4/1 A4/1',
        'Bb4/0.5 D5/0.5 G5/1 E5/0.5 C5/0.5 Bb4/0.5 G4/0.5',
        'F4/1.5 A4/0.5 C5/1 -/1',
        'D5/1 F5/1 D5/0.5 Bb4/0.5 D5/1',
        'C5/1 E5/1 C5/0.5 A4/0.5 C5/1',
        'Bb4/0.5 D5/0.5 G5/1 F5/0.5 D5/0.5 Bb4/1',
        'C5/0.5 E5/0.5 G5/1 E5/0.5 C5/0.5 Bb4/0.5 G4/0.5',
        'A4/0.5 C5/0.5 F5/1 E5/0.5 D5/0.5 C5/1',
        'D5/0.5 F5/0.5 A5/1 G5/0.5 F5/0.5 D5/1',
        'Bb4/0.5 D5/0.5 G5/0.5 F5/0.5 E5/0.5 C5/0.5 Bb4/0.5 G4/0.5',
        'F4/1 A4/1 C5/1 A4/0.5 F4/0.5'
      ],
      build: buildPaizhuo
    }
  ];

  // ==================== 音乐引擎 ====================

  class MusicEngine {
    constructor() {
      this.enabled = true;
      this.trackIndex = 0;

      this.ctx = null;
      this.playing = false;
      this.timer = null;
      this.level = 0.6;          // 音乐总线目标音量
      this.lookahead = 1.3;      // 前瞻排程秒数

      this.track = null;
      this.events = null;
      this.spb = 0.6;
      this.loopBeats = 64;
      this.startAt = 0;
      this.nextIndex = 0;
      this.loopCount = 0;

      this._graphCtx = null;
      this._src = new Set();
      this._pluckCache = new Map();
      this._visBound = false;
    }

    get trackCount() {
      return TRACK_DEFS.length;
    }

    getTrackDef(index) {
      return TRACK_DEFS[index] || TRACK_DEFS[0];
    }

    // 仅记录状态（用于页面初始化时恢复存档，不触发自动播放）
    setup(enabled, trackIndex) {
      this.enabled = enabled !== false;
      const idx = Number(trackIndex);
      this.trackIndex = Number.isInteger(idx) && idx >= 0 && idx < TRACK_DEFS.length ? idx : 0;
    }

    setEnabled(flag) {
      this.enabled = !!flag;
      if (this.enabled) this.play();
      else this._stopInternal(0.4);
    }

    setTrack(index) {
      const idx = Number(index);
      if (!Number.isInteger(idx) || idx < 0 || idx >= TRACK_DEFS.length) return;
      this.trackIndex = idx;
      if (this.enabled) this.play();
    }

    // 浏览器要求用户手势后才能出声：首次点击/触摸时尝试开始播放
    onUserGesture() {
      if (!this.enabled || this.playing) return;
      this.play();
    }

    play() {
      if (!this.enabled) return;
      const Sound = KS160.Sound;
      const ctx = Sound && Sound.getContext ? Sound.getContext() : null;
      if (!ctx) return;

      this.ctx = ctx;
      this._ensureGraph();

      const track = this.getTrackDef(this.trackIndex);
      const now = ctx.currentTime;
      const wasPlaying = this.playing;
      if (wasPlaying) this._stopInternal(0.22);

      this.track = track;
      this.events = this._arrange(track);
      this.spb = 60 / track.bpm;
      this.loopBeats = track.bars * track.beatsPerBar;
      this.nextIndex = 0;
      this.loopCount = 0;
      this.startAt = now + (wasPlaying ? 0.36 : 0.14);
      this.playing = true;

      const g = this.musicOut.gain;
      g.cancelScheduledValues(now);
      g.setValueAtTime(0.0001, now);
      g.linearRampToValueAtTime(this.level, now + (wasPlaying ? 0.9 : 1.6));

      this._pump();
      if (this.timer) clearInterval(this.timer);
      this.timer = setInterval(() => this._pump(), 200);
      this._bindVisibility();
    }

    stop() {
      this._stopInternal(0.4);
    }

    _stopInternal(fadeSec) {
      this.playing = false;
      if (this.timer) {
        clearInterval(this.timer);
        this.timer = null;
      }
      const ctx = this.ctx;
      if (!ctx || !this.musicOut) return;
      const now = ctx.currentTime;
      const g = this.musicOut.gain;
      g.cancelScheduledValues(now);
      g.setValueAtTime(Math.max(0.0001, g.value), now);
      g.linearRampToValueAtTime(0.0001, now + fadeSec);
      const stopAt = now + fadeSec + 0.04;
      this._src.forEach((s) => {
        try { s.stop(stopAt); } catch (e) { /* 已结束的源忽略 */ }
      });
    }

    _bindVisibility() {
      if (this._visBound) return;
      this._visBound = true;
      if (global.document && global.document.addEventListener) {
        global.document.addEventListener('visibilitychange', () => {
          if (!global.document.hidden && this.playing) this._pump();
        });
      }
    }

    // 前瞻排程：每次把未来 lookahead 秒内的事件全部提交给 Web Audio 时间轴
    _pump() {
      if (!this.playing || !this.ctx || !this.events) return;
      const now = this.ctx.currentTime;
      const horizon = now + this.lookahead;
      let guard = 0;
      while (guard++ < 128) {
        if (this.nextIndex >= this.events.length) {
          this.nextIndex = 0;
          this.loopCount += 1;
          continue;
        }
        const ev = this.events[this.nextIndex];
        const t = this.startAt + (this.loopCount * this.loopBeats + ev.beat) * this.spb;
        if (t > horizon) break;
        this._trigger(ev, t);
        this.nextIndex += 1;
      }
    }

    _arrange(track) {
      const events = [];
      track.build(events, track);
      if (track.swing) {
        // Swing：把落在反拍（x.5 拍）的音后移，得到 63:37 左右的摇摆八分
        const amount = track.swing - 0.5;
        for (let i = 0; i < events.length; i++) {
          const b = events[i].beat;
          const whole = Math.floor(b + 1e-6);
          if (Math.abs(b - whole - 0.5) < 0.02) events[i].beat = whole + 0.5 + amount;
        }
      }
      events.sort((a, b) => a.beat - b.beat);
      return events;
    }

    _trigger(ev, t) {
      const ctx = this.ctx;
      const trackGain = this.track && this.track.gain != null ? this.track.gain : 1;
      if (trackGain !== 1) ev = Object.assign({}, ev, { vel: ev.vel * trackGain });
      let tt = t;
      const isPerc = ev.voice === 'shaker' || ev.voice === 'brush' || ev.voice === 'ride' || ev.voice === 'kick';
      if (ev.voice !== 'pad' && !isPerc) tt += (Math.random() - 0.5) * 0.012; // 轻微人性化
      if (tt < ctx.currentTime + 0.003) tt = ctx.currentTime + 0.003;
      const durSec = ev.dur * this.spb;
      switch (ev.voice) {
        case 'pluck': this._vPluck(ev, tt, durSec); break;
        case 'flute': this._vFlute(ev, tt, durSec); break;
        case 'pad': this._vPad(ev, tt, durSec); break;
        case 'bass': this._vBass(ev, tt); break;
        case 'ep': this._vEp(ev, tt, durSec); break;
        case 'vibes': this._vVibes(ev, tt, durSec); break;
        case 'shaker': this._vShaker(ev, tt); break;
        case 'brush': this._vBrush(ev, tt); break;
        case 'ride': this._vRide(ev, tt); break;
        case 'kick': this._vKick(ev, tt); break;
        default: break;
      }
    }

    // ==================== 音频图搭建 ====================

    _ensureGraph() {
      const ctx = this.ctx;
      if (this._graphCtx === ctx) return;
      this._graphCtx = ctx;

      this.busIn = ctx.createGain();
      this.busIn.gain.value = 1;

      this.musicOut = ctx.createGain();
      this.musicOut.gain.value = 0.0001;
      this.musicOut.connect(ctx.destination);

      this.dryGain = ctx.createGain();
      this.dryGain.gain.value = 1;
      this.busIn.connect(this.dryGain).connect(this.musicOut);

      // 合成混响脉冲响应：指数衰减 + 高频随时间变暗的柔和厅堂尾音
      this.reverb = ctx.createConvolver();
      this.reverb.buffer = this._makeImpulse(2.4, 2.2);
      this.wetGain = ctx.createGain();
      this.wetGain.gain.value = 0.26;
      this.busIn.connect(this.reverb).connect(this.wetGain).connect(this.musicOut);

      // 共享白噪声缓冲（打击乐与气息声）
      const nLen = Math.floor(ctx.sampleRate * 1.5);
      this._noise = ctx.createBuffer(1, nLen, ctx.sampleRate);
      const nd = this._noise.getChannelData(0);
      for (let i = 0; i < nLen; i++) nd[i] = Math.random() * 2 - 1;

      this._pluckCache = new Map();
      this._src = new Set();
    }

    _makeImpulse(duration, decay) {
      const ctx = this.ctx;
      const sr = ctx.sampleRate;
      const len = Math.floor(sr * duration);
      const buf = ctx.createBuffer(2, len, sr);
      for (let ch = 0; ch < 2; ch++) {
        const d = buf.getChannelData(ch);
        let lp = 0;
        for (let i = 0; i < len; i++) {
          const x = i / len;
          const k = 0.25 + 0.55 * x;
          lp += k * ((Math.random() * 2 - 1) - lp);
          const fadeIn = Math.min(1, i / (sr * 0.012));
          d[i] = lp * Math.pow(1 - x, decay) * fadeIn;
        }
      }
      return buf;
    }

    _track(src) {
      this._src.add(src);
      src.onended = () => {
        this._src.delete(src);
        try { src.disconnect(); } catch (e) { /* ignore */ }
      };
    }

    // ==================== Karplus-Strong 拨弦缓冲 ====================

    _pluckBuffer(midi, bright) {
      const ctx = this.ctx;
      const sr = ctx.sampleRate;
      const freq = midiToFreq(midi);
      const key = midi + '|' + Math.round(bright * 20);
      const hit = this._pluckCache.get(key);
      if (hit) return hit;

      // 整数延迟线 + 播放速率修正，保证音准
      const N = Math.max(2, Math.round(sr / freq));
      const actualFreq = sr / N;
      const rate = freq / actualFreq;

      const t60 = Math.max(0.7, Math.min(2.6, 2.5 - (midi - 55) * 0.035)) * (0.55 + 0.55 * bright);
      const dur = Math.min(3.4, t60 * 1.05 + 0.15);
      const total = Math.floor(sr * dur);

      // 激励：低通白噪声 + 拨弦位置梳状滤波
      const exc = new Float32Array(N);
      const alpha = 0.25 + 0.55 * bright;
      let lp = 0;
      for (let i = 0; i < N; i++) {
        lp += alpha * ((Math.random() * 2 - 1) - lp);
        exc[i] = lp;
      }
      const pick = Math.max(1, Math.round(N * (0.18 + 0.08 * (1 - bright))));
      const ring = new Float32Array(N);
      for (let i = 0; i < N; i++) {
        ring[i] = exc[i] - 0.6 * exc[(i - pick + N) % N];
      }

      // 反馈环路：每周期衰减 + 环路低通（高频衰减更快，接近真实琴弦）
      const damping = Math.pow(10, -3 / (t60 * actualFreq));
      const loopLp = 0.5 + 0.35 * bright;
      const out = new Float32Array(total);
      let idx = 0;
      let peak = 0;
      for (let i = 0; i < total; i++) {
        const cur = ring[idx];
        const nxt = ring[idx + 1 === N ? 0 : idx + 1];
        out[i] = cur;
        if (cur > peak) peak = cur;
        else if (-cur > peak) peak = -cur;
        ring[idx] = (loopLp * cur + (1 - loopLp) * nxt) * damping;
        idx = idx + 1 === N ? 0 : idx + 1;
      }

      // 归一化 + 尾部线性淡出，避免循环点爆音
      const norm = peak > 1e-6 ? 0.85 / peak : 0;
      const fadeStart = Math.floor(total * 0.9);
      const fadeLen = Math.max(1, total - fadeStart);
      for (let i = 0; i < total; i++) {
        let v = out[i] * norm;
        if (i >= fadeStart) v *= (total - i) / fadeLen;
        out[i] = v;
      }

      const buffer = ctx.createBuffer(1, total, sr);
      buffer.getChannelData(0).set(out);
      const res = { buffer, rate };
      this._pluckCache.set(key, res);
      return res;
    }

    // ==================== 各声部合成 ====================

    _noiseVoice(t, dur, filterType, freq, q, peak, attack) {
      const ctx = this.ctx;
      const src = ctx.createBufferSource();
      src.buffer = this._noise;
      const offset = Math.random() * Math.max(0, this._noise.duration - dur - 0.06);
      const f = ctx.createBiquadFilter();
      f.type = filterType;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(peak, t + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(attack + 0.02, dur));
      src.connect(f).connect(g).connect(this.busIn);
      src.start(t, offset, dur + 0.04);
      src.stop(t + dur + 0.06);
      this._track(src);
    }

    // 古筝 / 琵琶拨弦
    _vPluck(ev, t, durSec) {
      const ctx = this.ctx;
      const midi = ev.midis[0];
      const bright = ev.opts && ev.opts.bright != null ? ev.opts.bright : 0.85;
      const c = this._pluckBuffer(midi, bright);
      const src = ctx.createBufferSource();
      src.buffer = c.buffer;
      src.playbackRate.value = c.rate;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 5200 + bright * 2600;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(ev.vel * 0.9, t + 0.008);
      src.connect(lp).connect(g).connect(this.busIn);
      // 长音轻微揉弦
      if (ev.dur >= 1.25) {
        const lfo = ctx.createOscillator();
        lfo.frequency.value = 5.4;
        const lg = ctx.createGain();
        lg.gain.setValueAtTime(0, t);
        lg.gain.linearRampToValueAtTime(0.0035, t + 0.4);
        lfo.connect(lg).connect(src.playbackRate);
        lfo.start(t);
        lfo.stop(t + Math.min(durSec + 0.3, 2.6));
        this._track(lfo);
      }
      src.start(t);
      this._track(src);
    }

    // 笛 / 箫：正弦基音 + 三角波泛音 + 延迟颤音 + 起音气息
    _vFlute(ev, t, durSec) {
      const ctx = this.ctx;
      const freq = midiToFreq(ev.midis[0]);
      const hold = Math.max(durSec, 0.3);
      const release = 0.32;
      const total = hold + release;

      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const osc2 = ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.value = freq;
      const mix2 = ctx.createGain();
      mix2.gain.value = 0.22;
      osc2.connect(mix2);

      const lfo = ctx.createOscillator();
      lfo.frequency.value = 4.9;
      const lg = ctx.createGain();
      lg.gain.setValueAtTime(0, t);
      lg.gain.linearRampToValueAtTime(freq * 0.008, t + Math.min(0.5, hold));
      lfo.connect(lg);
      lg.connect(osc.frequency);
      lg.connect(osc2.frequency);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 3600;
      lp.Q.value = 0.5;

      const g = ctx.createGain();
      const v = ev.vel * 0.2;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(v, t + 0.085);
      g.gain.linearRampToValueAtTime(v * 0.82, t + Math.min(0.55, hold));
      g.gain.setValueAtTime(v * 0.82, t + hold);
      g.gain.exponentialRampToValueAtTime(0.0001, t + total);

      osc.connect(lp);
      mix2.connect(lp);
      lp.connect(g).connect(this.busIn);

      this._noiseVoice(t, 0.14, 'bandpass', 1900, 1.4, ev.vel * 0.09, 0.05);

      osc.start(t);
      osc2.start(t);
      lfo.start(t);
      osc.stop(t + total + 0.02);
      osc2.stop(t + total + 0.02);
      lfo.stop(t + total + 0.02);
      this._track(osc);
      this._track(osc2);
      this._track(lfo);
    }

    // 暖色 Pad：失谐三角波/锯齿波 + 低通，慢起慢落
    _vPad(ev, t, durSec) {
      const ctx = this.ctx;
      const hold = Math.max(durSec, 0.6);
      const attack = Math.min(0.7, hold * 0.55);
      const release = 1.2;
      const cutoff = (ev.opts && ev.opts.cutoff) || 800;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = cutoff;
      lp.Q.value = 0.35;

      const g = ctx.createGain();
      const v = ev.vel * 0.1;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(v, t + attack);
      g.gain.setValueAtTime(v, t + hold);
      g.gain.exponentialRampToValueAtTime(0.0001, t + hold + release);
      lp.connect(g).connect(this.busIn);

      ev.midis.forEach((m) => {
        [-7, 6].forEach((det, k) => {
          const o = ctx.createOscillator();
          o.type = k === 0 ? 'triangle' : 'sawtooth';
          o.frequency.value = midiToFreq(m);
          o.detune.value = det;
          const og = ctx.createGain();
          og.gain.value = k === 0 ? 0.7 : 0.35;
          o.connect(og).connect(lp);
          o.start(t);
          o.stop(t + hold + release + 0.05);
          this._track(o);
        });
      });
    }

    // 立式贝斯：闷音 Karplus-Strong 拨弦 + 低通
    _vBass(ev, t) {
      const ctx = this.ctx;
      const c = this._pluckBuffer(ev.midis[0], 0.16);
      const src = ctx.createBufferSource();
      src.buffer = c.buffer;
      src.playbackRate.value = c.rate;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 720;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(ev.vel * 1.5, t + 0.012);
      src.connect(lp).connect(g).connect(this.busIn);
      src.start(t);
      this._track(src);
    }

    // FM 电钢：1:1 调制 + 快速衰减的调制指数
    _vEp(ev, t, durSec) {
      const ctx = this.ctx;
      const hold = Math.max(durSec, 0.45);
      const total = hold + 0.65;
      ev.midis.forEach((m) => {
        const f = midiToFreq(m);
        const carrier = ctx.createOscillator();
        carrier.type = 'sine';
        carrier.frequency.value = f;
        const mod = ctx.createOscillator();
        mod.type = 'sine';
        mod.frequency.value = f;
        const modG = ctx.createGain();
        modG.gain.setValueAtTime(f * 2.1, t);
        modG.gain.exponentialRampToValueAtTime(f * 0.35, t + 0.22);
        modG.gain.exponentialRampToValueAtTime(f * 0.1, t + Math.max(0.4, hold));
        mod.connect(modG).connect(carrier.frequency);

        const g = ctx.createGain();
        const v = ev.vel * 0.24;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(v, t + 0.01);
        g.gain.exponentialRampToValueAtTime(v * 0.34, t + 0.55);
        g.gain.setTargetAtTime(0.0001, t + Math.max(hold, 0.55), 0.16);

        carrier.connect(g).connect(this.busIn);
        carrier.start(t);
        mod.start(t);
        carrier.stop(t + total);
        mod.stop(t + total);
        this._track(carrier);
        this._track(mod);
      });
    }

    // 颤音琴：基音 + 4 倍频金属泛音 + 延迟颤音
    _vVibes(ev, t, durSec) {
      const ctx = this.ctx;
      const f = midiToFreq(ev.midis[0]);
      const hold = Math.max(durSec, 0.5);
      const total = hold + 0.95;
      const v = ev.vel * 0.26;

      const o1 = ctx.createOscillator();
      o1.type = 'sine';
      o1.frequency.value = f;
      const o2 = ctx.createOscillator();
      o2.type = 'sine';
      o2.frequency.value = f * 4;
      const g2 = ctx.createGain();
      g2.gain.setValueAtTime(v * 0.26, t);
      g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
      o2.connect(g2);

      const lfo = ctx.createOscillator();
      lfo.frequency.value = 5.1;
      const lg = ctx.createGain();
      lg.gain.setValueAtTime(0, t);
      lg.gain.linearRampToValueAtTime(f * 0.0045, t + 0.35);
      lfo.connect(lg);
      lg.connect(o1.frequency);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(v, t + 0.005);
      g.gain.setTargetAtTime(v * 0.22, t + 0.02, 0.45);
      g.gain.setTargetAtTime(0.0001, t + hold, 0.22);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 4200;
      o1.connect(lp);
      g2.connect(lp);
      lp.connect(g).connect(this.busIn);

      o1.start(t);
      o2.start(t);
      lfo.start(t);
      o1.stop(t + total);
      o2.stop(t + total);
      lfo.stop(t + total);
      this._track(o1);
      this._track(o2);
      this._track(lfo);
    }

    _vShaker(ev, t) {
      this._noiseVoice(t, 0.055, 'highpass', 5400, 0.6, ev.vel * 0.38, 0.012);
    }

    _vBrush(ev, t) {
      this._noiseVoice(t, 0.17, 'bandpass', 2400, 0.7, ev.vel * 0.9, 0.02);
    }

    _vRide(ev, t) {
      this._noiseVoice(t, 0.1, 'bandpass', 8200, 2.4, ev.vel * 1.0, 0.004);
    }

    _vKick(ev, t) {
      const ctx = this.ctx;
      const f0 = (ev.opts && ev.opts.f0) || 105;
      const f1 = (ev.opts && ev.opts.f1) || 52;
      const decay = (ev.opts && ev.opts.decay) || 0.22;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f0, t);
      osc.frequency.exponentialRampToValueAtTime(f1, t + decay * 0.7);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(ev.vel * 0.8, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
      osc.connect(g).connect(this.busIn);
      osc.start(t);
      osc.stop(t + decay + 0.03);
      this._track(osc);
    }
  }

  KS160.MusicEngine = MusicEngine;
  KS160.Music = new MusicEngine();
  KS160.BGM_TRACKS = TRACK_DEFS;
})(window);
