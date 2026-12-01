// 音效：擊球、彈地、觀眾（素材是 Pixabay 的錄音，assets/sounds/，授權見 LICENSE.txt）
// 用 Web Audio 播放：依球的位置左右聲道、遠近音量；觀眾在來回中安靜、得分後鼓掌
const DIR = 'assets/sounds/';
export const SOUND_FILES = [
  'hit1', 'hit2', 'hit3', 'hit4', 'hit5',
  'bounce1', 'bounce2', 'bounce3', 'bounce4',
  'applause_big', 'applause_small', 'cheer', 'crowd_loop',
];

// 鏡頭在近端底線後面：球離得越遠越小聲；左右照球的 x
export function spatial(x, z) {
  const dist = Math.hypot(x, z - 20);
  return {
    gain: Math.max(0.25, Math.min(1, 10 / dist)),
    pan: Math.max(-0.8, Math.min(0.8, x / 8)),
  };
}

// 一個遊戲事件要播哪些聲音（不碰 Web Audio，方便測試）
// pick(n) = 隨機選 0 ~ n-1；回傳 [{ name, gain, rate, pan, delay }]
export function reactions(e, { pick = (n) => Math.floor(Math.random() * n), pressure = false } = {}) {
  if (e.type === 'hit') {
    const s = spatial(e.x, e.z);
    // 球越快越響、音調稍微高一點；發球用比較清脆的兩個
    const speed = Math.min(1, e.speed / 50);
    const name = e.serve ? `hit${1 + pick(2)}` : `hit${1 + pick(5)}`;
    return [{ name, gain: s.gain * (0.55 + 0.45 * speed), rate: 0.94 + 0.12 * speed + (e.power ? 0.04 : 0), pan: s.pan }];
  }
  if (e.type === 'bounce') {
    const s = spatial(e.x, e.z);
    const hard = Math.min(1, (e.impact || 5) / 12);
    if (hard < 0.08) return [];
    return [{ name: `bounce${1 + pick(4)}`, gain: s.gain * (0.35 + 0.5 * hard), rate: 0.95 + pick(10) / 100, pan: s.pan }];
  }
  if (e.type === 'net') {
    const s = spatial(e.x || 0, 0);
    return [{ name: `bounce${1 + pick(4)}`, gain: s.gain * 0.45, rate: 0.7, pan: s.pan }];
  }
  if (e.type === 'point') {
    // 精彩球或關鍵分：大鼓掌＋歡呼；一般得分：小鼓掌
    const big = e.reason === 'ace' || e.reason === 'winner' || pressure;
    return big
      ? [{ name: 'applause_big', gain: 0.75, rate: 1, pan: 0, delay: 0.15 }, { name: 'cheer', gain: 0.5, rate: 1, pan: 0, delay: 0.1 }]
      : [{ name: 'applause_small', gain: 0.6, rate: 1, pan: 0, delay: 0.25 }];
  }
  if (e.type === 'game' || e.type === 'set') return [{ name: 'cheer', gain: e.type === 'set' ? 0.8 : 0.55, rate: 1, pan: 0, delay: 0.3 }];
  if (e.type === 'match') return [{ name: 'applause_big', gain: 1, rate: 1, pan: 0, delay: 0.2 }, { name: 'cheer', gain: 0.9, rate: 1, pan: 0, delay: 0.2 }];
  return [];
}

export function createSound() {
  const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
  let ctx = null, master = null, crowdGain = null, crowdSrc = null;
  const buffers = {};
  let volume = 0.8;
  let loading = null;

  // 瀏覽器規定：要使用者點過或按過鍵才能出聲，所以第一次互動時才建立
  function unlock() {
    if (!AC) return;
    if (!ctx) {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = volume;
      master.connect(ctx.destination);
      crowdGain = ctx.createGain();
      crowdGain.gain.value = 0;
      crowdGain.connect(master);
      loading = Promise.all(SOUND_FILES.map(async (n) => {
        try {
          const res = await fetch(`${DIR}${n}.mp3`);
          buffers[n] = await ctx.decodeAudioData(await res.arrayBuffer());
        } catch { /* 少一個聲音也照樣玩 */ }
      }));
    }
    if (ctx.state === 'suspended') ctx.resume();
  }
  for (const ev of ['pointerdown', 'keydown', 'touchend']) addEventListener(ev, unlock, { passive: true });

  let played = 0;
  function play({ name, gain = 1, rate = 1, pan = 0, delay = 0 }, out = master) {
    const buf = buffers[name];
    if (!ctx || !buf) return null;
    played++;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = gain;
    let node = src;
    if (ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      src.connect(p);
      node = p;
    }
    node.connect(g);
    g.connect(out);
    src.start(ctx.currentTime + delay);
    return src;
  }

  return {
    get ready() { return !!ctx && ctx.state === 'running'; },
    setVolume(v) {
      volume = v;
      if (master) master.gain.setTargetAtTime(v, ctx.currentTime, 0.05);
    },
    onEvents(events, opts) {
      if (!ctx) return;
      for (const e of events) for (const r of reactions(e, opts)) play(r);
    },
    // 觀眾背景聲：level 0 ~ 1（來回中小聲、分與分之間大聲一點）；0 = 關掉
    crowd(level) {
      if (!ctx || !buffers.crowd_loop) return;
      if (!crowdSrc && level > 0) {
        crowdSrc = ctx.createBufferSource();
        crowdSrc.buffer = buffers.crowd_loop;
        crowdSrc.loop = true;
        crowdSrc.connect(crowdGain);
        crowdSrc.start();
      }
      crowdGain.gain.setTargetAtTime(level * 0.5, ctx.currentTime, 0.6);
    },
    stopAll() {
      if (crowdGain && ctx) crowdGain.gain.setTargetAtTime(0, ctx.currentTime, 0.2);
    },
    loaded: () => loading,
    // 開發用：播過幾個聲音、載入了哪些
    get stats() { return { state: ctx?.state, played, loaded: Object.keys(buffers).length }; },
  };
}
