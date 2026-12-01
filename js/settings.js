// 遊戲設定：輔助提示、重播、移動輔助、畫質；存在瀏覽器裡（localStorage）
import { QUALITY_IDS } from './quality.js';

const KEY = 'tennis.settings';

// 開關類的設定（volume 是 0 ~ 1 的數字、quality 是畫質等級，另外處理）
export const SETTING_IDS = ['landingRing', 'timingCue', 'reachRing', 'shotPreview', 'moveAssist', 'replays', 'umpireVoice'];

export const DEFAULT_SETTINGS = {
  landingRing: true, // 對手打過來時，地上顯示預測落點
  timingCue: true, // 來回球的時機提示圈
  reachRing: true, // 腳下的擊球範圍圈
  shotPreview: true, // 手機滑的時候，對面場地顯示瞄準點
  moveAssist: true, // 球打過來時自動跑位
  replays: true, // Ace 和 Winner 自動慢動作重播
  umpireVoice: true, // 主審用語音報分
  volume: 0.8, // 音量（主審語音；之後的音效也用這個）
  quality: 'auto', // 畫質：auto / high / medium / low
  returnStance: 'normal', // 手機接發球站位：front / normal / back
};

export function loadSettings(storage = globalThis.localStorage) {
  const s = { ...DEFAULT_SETTINGS };
  try {
    const saved = JSON.parse(storage?.getItem(KEY) || '{}');
    for (const id of SETTING_IDS) if (typeof saved[id] === 'boolean') s[id] = saved[id];
    if (typeof saved.volume === 'number') s.volume = Math.max(0, Math.min(1, saved.volume));
    if (QUALITY_IDS.includes(saved.quality)) s.quality = saved.quality;
    if (['front', 'normal', 'back'].includes(saved.returnStance)) s.returnStance = saved.returnStance;
  } catch { /* 沒存過或壞掉就用預設 */ }
  return s;
}

export function saveSettings(s, storage = globalThis.localStorage) {
  try { storage?.setItem(KEY, JSON.stringify(s)); } catch { /* 不能存就算了 */ }
}
