/* 昆山 160 分 - Web Audio API 拟真扑克与棋牌音效合成器（零外部音频依赖） */
(function (global) {
  'use strict';

  const KS160 = (global.KS160 = global.KS160 || {});

  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.enabled = true;
      this.volume = 0.65;
      this.selectPitchStep = 0;
      this.lastSelectTime = 0;
    }

    // 获取（或创建）共享 AudioContext：音效与背景音乐共用同一个上下文
    getContext() {
      if (!this.ctx) {
        const AudioCtx = global.AudioContext || global.webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    unlock() {
      if (!this.enabled) return null;
      return this.getContext();
    }

    setEnabled(flag) {
      this.enabled = !!flag;
    }

    // 生成短白噪声缓冲用于模拟真实扑克牌纸张摩擦与拍桌声
    createNoiseBuffer(ctx, duration) {
      const sampleRate = ctx.sampleRate;
      const length = Math.max(1, Math.floor(sampleRate * duration));
      const buffer = ctx.createBuffer(1, length, sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (length * 0.35));
      }
      return buffer;
    }

    // 发牌清脆刷牌声
    playDeal() {
      const ctx = this.unlock();
      if (!ctx) return;
      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = this.createNoiseBuffer(ctx, 0.045);

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1900 + Math.random() * 500, now);
      filter.Q.value = 1.6;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.14 * this.volume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);

      src.connect(filter).connect(gain).connect(ctx.destination);
      src.start(now);
    }

    // 选牌/取消选牌轻脆咔哒声（连续滑选时柔和升调）
    playSelect(isSelected) {
      const ctx = this.unlock();
      if (!ctx) return;
      const now = ctx.currentTime;
      if (now - this.lastSelectTime < 0.25) {
        this.selectPitchStep = Math.min(this.selectPitchStep + 1, 8);
      } else {
        this.selectPitchStep = 0;
      }
      this.lastSelectTime = now;

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const baseFreq = isSelected ? 520 + this.selectPitchStep * 36 : 380;

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(baseFreq, now);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * (isSelected ? 1.25 : 0.8), now + 0.045);

      gain.gain.setValueAtTime(0.12 * this.volume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);

      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.055);
    }

    // 普通出牌：真实扑克牌拍在呢绒桌面的清脆低沉复合声
    playCardDrop(count) {
      const ctx = this.unlock();
      if (!ctx) return;
      const now = ctx.currentTime;
      const heavy = count >= 3;

      // 纸张拍击噪声
      const noise = ctx.createBufferSource();
      noise.buffer = this.createNoiseBuffer(ctx, heavy ? 0.11 : 0.075);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(heavy ? 950 : 1350, now);
      bp.Q.value = 1.1;

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime((heavy ? 0.36 : 0.24) * this.volume, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.11 : 0.075));
      noise.connect(bp).connect(nGain).connect(ctx.destination);
      noise.start(now);

      // 桌面低频闷响
      const osc = ctx.createOscillator();
      const oGain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(heavy ? 150 : 190, now);
      osc.frequency.exponentialRampToValueAtTime(52, now + (heavy ? 0.11 : 0.07));
      oGain.gain.setValueAtTime((heavy ? 0.28 : 0.16) * this.volume, now);
      oGain.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.12 : 0.08));
      osc.connect(oGain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.13);
    }

    // 主牌毙牌 / 大牌四同张重击音效
    playRuff() {
      const ctx = this.unlock();
      if (!ctx) return;
      const now = ctx.currentTime;
      this.playCardDrop(4);

      const freqs = [220, 330, 440];
      freqs.forEach((f, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        const t = now + idx * 0.035;
        osc.frequency.setValueAtTime(f, t);
        osc.frequency.exponentialRampToValueAtTime(f * 1.12, t + 0.12);

        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 1400;

        gain.gain.setValueAtTime(0.09 * this.volume, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);

        osc.connect(lp).connect(gain).connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.19);
      });
    }

    // 亮主 / 反主清亮号角和弦
    playDeclare(isCounter) {
      const ctx = this.unlock();
      if (!ctx) return;
      const now = ctx.currentTime;
      const notes = isCounter ? [523.25, 659.25, 783.99, 1046.5] : [440, 554.37, 659.25];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const t = now + idx * 0.06;
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.16 * this.volume, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
        osc.connect(gain).connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.36);
      });
    }

    // 吃分清脆金币叮当声
    playScore(points) {
      const ctx = this.unlock();
      if (!ctx) return;
      const now = ctx.currentTime;
      const tones = points >= 20 ? [880, 1174.66, 1567.98] : [783.99, 1046.5];
      tones.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const t = now + idx * 0.055;
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.14 * this.volume, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
        osc.connect(gain).connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.27);
      });
    }

    // 甩牌失败滑落提示音
    playThrowFail() {
      const ctx = this.unlock();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(420, now);
      osc.frequency.exponentialRampToValueAtTime(160, now + 0.26);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 900;

      gain.gain.setValueAtTime(0.14 * this.volume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc.connect(lp).connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.3);
    }

    // 结算胜利 / 失败和弦
    playRoundEnd(isWin) {
      const ctx = this.unlock();
      if (!ctx) return;
      const now = ctx.currentTime;
      const seq = isWin
        ? [523.25, 659.25, 783.99, 1046.5, 1318.5]
        : [392.0, 349.23, 329.63, 261.63];

      seq.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const t = now + idx * 0.095;
        osc.type = isWin ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.16 * this.volume, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
        osc.connect(gain).connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.48);
      });
    }
  }

  KS160.Sound = new SoundEngine();
})(window);
