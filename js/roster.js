// 球員、難度、場館
// 全部是虛構角色（2026-11-30 使用者要參考網球名宿）：每人跟一位名宿同樣的姓名縮寫、國籍、球風，名字本身不同，不是本人
// id 沿用舊的（戰績存檔用），country = 國籍代碼（計分板、排名表用），lefty = 左手持拍

// 能力倍率（1 = 標準）
// speed：跑速；power：球速上限、球比較平；reach：擊球範圍；control：準度；serve：發球球速
export const TYPES = {
  allround: { speed: 1, power: 1, reach: 1, control: 1, serve: 1 },
  power: { speed: 0.9, power: 1.12, reach: 0.95, control: 0.95, serve: 1.1 },
  speed: { speed: 1.12, power: 0.9, reach: 1.1, control: 1.03, serve: 0.92 },
};

// tweak：同類型之間的微調；look：外觀（身高倍率、膚色、髮色、髮型、衣服顏色、配件 gear：cap 帽子／visor 遮陽帽／headband 頭帶）
// weakness：弱點（電腦打到這種球時時機比較不準）：backhand 反拍、forehand 正拍、highBall 高球、lowBall 低球
export const ROSTER = [
  { id: 'kai', weakness: 'highBall', name: 'Remo Falk', swing: { follow: 1.1, finish: 1.12 }, country: 'SUI', gender: 'm', type: 'allround', tweak: { control: 0.03 },
    look: { height: 1.0, skin: 0xd9a77e, hair: 0x1c1a18, hairStyle: 'short', shirt: 0xe8573a, shorts: 0x22252b, gear: 'cap', gearColor: 0xf4f4f4 } },
  { id: 'elena', weakness: 'backhand', name: 'Svenja Gerdes', swing: { finish: 1.08 }, country: 'GER', gender: 'f', type: 'allround', tweak: { speed: 0.03 },
    look: { height: 0.94, skin: 0xc68e62, hair: 0x3b2417, hairStyle: 'ponytail', shirt: 0x7a4fd6, shorts: 0xf2f2f2, gear: 'visor', gearColor: 0xf4f4f4 } },
  { id: 'viktor', weakness: 'lowBall', name: 'Paul Sanders', swing: { backswing: 1.3, follow: 0.85 }, country: 'USA', gender: 'm', type: 'power', tweak: { serve: 0.04 },
    look: { height: 1.06, skin: 0xeac0a0, hair: 0xc9a66b, hairStyle: 'short', shirt: 0x1f2a44, shorts: 0x1f2a44 } },
  { id: 'ama', weakness: 'backhand', name: 'Simone Waters', swing: { finish: 1.25, follow: 0.95 }, country: 'USA', gender: 'f', type: 'power', tweak: { power: 0.03 },
    look: { height: 0.98, skin: 0x6b4630, hair: 0x15100d, hairStyle: 'bun', shirt: 0xf2c230, shorts: 0x2b2b2b, gear: 'headband', gearColor: 0xf4f4f4 } },
  { id: 'jonas', weakness: 'forehand', name: 'Raúl Navas', swing: { finish: 1.35, follow: 1.15 }, country: 'ESP', lefty: true, gender: 'm', type: 'power', tweak: { reach: 0.03 },
    look: { height: 1.02, skin: 0xd9a580, hair: 0x1c140e, hairStyle: 'short', shirt: 0x2e8b57, shorts: 0xf2f2f2, gear: 'headband', gearColor: 0x1f2a44 } },
  { id: 'mika', weakness: 'highBall', name: 'Carrie Ellison', swing: { backswing: 0.88 }, country: 'USA', gender: 'f', type: 'speed', tweak: { control: 0.03 },
    look: { height: 0.95, skin: 0xf0cdb0, hair: 0x9a6a3a, hairStyle: 'ponytail', shirt: 0xf06292, shorts: 0x22252b, gear: 'visor', gearColor: 0xf06292 } },
  { id: 'lucas', weakness: 'lowBall', name: 'Nikola Dragović', swing: { backswing: 0.72, follow: 1.35 }, country: 'SRB', gender: 'm', type: 'speed', tweak: { speed: 0.03 },
    look: { height: 1.0, skin: 0xd6a07a, hair: 0x2a1c12, hairStyle: 'short', shirt: 0x29a3d6, shorts: 0x22252b, gear: 'cap', gearColor: 0x22252b } },
  { id: 'sofia', weakness: 'forehand', name: 'Markéta Novotná', swing: { prep: 0.7, finish: 0.95 }, country: 'CZE', lefty: true, gender: 'f', type: 'speed', tweak: { reach: 0.03 },
    look: { height: 0.95, skin: 0xf3d2b8, hair: 0xe0c27a, hairStyle: 'bun', shirt: 0xf2f2f2, shorts: 0x2b4f8f } },
];

// 揮拍風格（2026-12-02 使用者：8 位球員揮起來都一樣）：只改畫面，物理不變
// backswing = 引拍幅度、finish = 收拍繞多遠、follow = 送拍播放速度（快 = 甩得俐落）、prep = 多早開始引拍
// 力量型：大引拍、大收拍、早準備；速度型：小引拍、快送拍、晚準備；每個人再各自調一點（roster 的 swing）
const SWING_STYLE = {
  allround: { backswing: 1, finish: 1, follow: 1, prep: 1 },
  power: { backswing: 1.2, finish: 1.15, follow: 0.9, prep: 1.12 },
  speed: { backswing: 0.8, finish: 0.88, follow: 1.25, prep: 0.82 },
};
const styleCache = new WeakMap(); // 每格都會讀，算一次就好
export function swingStyle(entry) {
  if (!entry) return SWING_STYLE.allround;
  let s = styleCache.get(entry);
  if (!s) { s = { ...(SWING_STYLE[entry.type] || SWING_STYLE.allround), ...(entry.swing || {}) }; styleCache.set(entry, s); }
  return s;
}

export function playerStats(entry) {
  const base = TYPES[entry.type];
  const stats = { ...base };
  for (const [k, v] of Object.entries(entry.tweak || {})) stats[k] += v;
  return stats;
}

export const findPlayer = (id) => ROSTER.find((p) => p.id === id) || ROSTER[0];

// 弱點的影響：碰到弱點的球，電腦時機誤差乘上這個倍數
export const WEAKNESS_FACTOR = 2.2;

// 這一拍是不是打到弱點：forehand = 用正拍、height = 擊球高度
export function hitsWeakness(weakness, { forehand, height }) {
  if (weakness === 'backhand') return !forehand;
  if (weakness === 'forehand') return forehand;
  if (weakness === 'highBall') return height > 1.3;
  if (weakness === 'lowBall') return height < 0.6;
  return false;
}

// 電腦難度
// reaction：反應時間；timingNoise / serveTimingNoise：擊球、發球時機誤差（秒）
// aimRisk：瞄得多靠邊（越大越敢打邊角）；backhandPenalty：多喜歡繞去打正拍；netRush：打完一拍後上網的機率
// 難度 7 級（2026-11-29 使用者覺得 3 級太少也太簡單）：easy／normal／hard 數值跟以前一樣（舊戰績照算）
// reaction = 反應時間、timingNoise = 擊球時機誤差（越小越少失誤）、aimRisk = 瞄多邊多深、netRush = 上網機率、pace = 球速倍數
// dropShot = 對手在底線後、自己在場內時放小球的機率（職業以上才會）
export const DIFFICULTY = {
  rookie: { servePace: 0.78, reaction: 0.4, timingNoise: 0.21, serveTimingNoise: 0.32, aimRisk: 0.4, backhandPenalty: 0.3, netRush: 0.02, pace: 0.9 },
  easy: { servePace: 0.84, reaction: 0.3, timingNoise: 0.165, serveTimingNoise: 0.26, aimRisk: 0.55, backhandPenalty: 0.5, netRush: 0.04, pace: 0.95 },
  normal: { servePace: 0.9, reaction: 0.18, timingNoise: 0.12, serveTimingNoise: 0.2, aimRisk: 0.85, backhandPenalty: 0.8, netRush: 0.1, pace: 1 },
  hard: { servePace: 0.95, reaction: 0.1, timingNoise: 0.085, serveTimingNoise: 0.15, aimRisk: 1.0, backhandPenalty: 1.0, netRush: 0.16, pace: 1.02 },
  pro: { servePace: 0.98, dropShot: 0.12, reaction: 0.07, timingNoise: 0.065, serveTimingNoise: 0.12, aimRisk: 1.1, backhandPenalty: 1.0, netRush: 0.22, pace: 1.05 },
  elite: { servePace: 1.0, dropShot: 0.15, reaction: 0.05, timingNoise: 0.05, serveTimingNoise: 0.1, aimRisk: 1.2, backhandPenalty: 1.0, netRush: 0.28, pace: 1.08 },
  legend: { servePace: 1.03, dropShot: 0.18, reaction: 0.03, timingNoise: 0.038, serveTimingNoise: 0.08, aimRisk: 1.3, backhandPenalty: 1.0, netRush: 0.32, pace: 1.1 },
};
export const DIFFICULTY_IDS = ['rookie', 'easy', 'normal', 'hard', 'pro', 'elite', 'legend'];

// 場館：氣氛參考四大賽，但名稱、外觀都是原創（不用真實賽事名稱和 Logo）
export const VENUES = {
  summer: { surface: 'hard', court: 0x3a6db3, surround: 0x23477a, line: 0xf4f6f8, sky: 0x8fb4d9, stands: 0x3b4658, night: false },
  clay: { surface: 'clay', court: 0xc0623a, surround: 0xb25832, line: 0xf7f1e8, sky: 0x9cbfe0, stands: 0x4a3f3a, night: false },
  grass: { surface: 'grass', court: 0x5c9b45, surround: 0x4e8a3a, line: 0xf7f7f2, sky: 0xa8c8e4, stands: 0x2f4a3a, night: false },
  city: { surface: 'hardFast', court: 0x3c5ea6, surround: 0x3d7a52, line: 0xf4f6f8, sky: 0x0d1424, stands: 0x252a33, night: true },
};
export const VENUE_IDS = ['summer', 'clay', 'grass', 'city'];
