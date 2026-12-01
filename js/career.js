// 成長系統（2026-11-29 使用者要求：購買新球拍、升級各種能力；選了「金幣＋商店＋能力點」）
// 打比賽賺金幣（贏得多、難度越高、比賽越長賺越多）→ 商店買球拍（屬性不同）、升級球員能力
// 只有遊戲幣，不接真的金流。存在瀏覽器（localStorage）。不碰 Three.js，可以測試
const KEY = 'tennis.career';

// 能力：跟 roster.js TYPES 同一組（speed 跑速、power 球速、reach 擊球範圍、control 準度、serve 發球）
export const STATS = ['power', 'speed', 'control', 'serve', 'reach'];

// 球拍：bonus = 能力加減（0.05 = +5%）；color = 拍框顏色
export const RACKETS = [
  { id: 'starter', cost: 0, bonus: {}, color: 0x2a2d33 },
  { id: 'control', cost: 300, bonus: { control: 0.06, power: -0.02 }, color: 0x2b6cb0 },
  { id: 'power', cost: 450, bonus: { power: 0.06, control: -0.03 }, color: 0xc53030 },
  { id: 'oversize', cost: 500, bonus: { reach: 0.05, power: -0.01 }, color: 0x2f855a },
  { id: 'serve', cost: 650, bonus: { serve: 0.07 }, color: 0x805ad5 },
  { id: 'champion', cost: 1500, bonus: { power: 0.05, control: 0.05, reach: 0.03, serve: 0.03 }, color: 0xd69e2e },
];
export const findRacket = (id) => RACKETS.find((r) => r.id === id) || RACKETS[0];

// 能力升級：每級 +2.5%，最多 6 級；越高級越貴
export const UPGRADE = { step: 0.025, max: 6, cost: (level) => 120 + level * 90 };

// 一場比賽的金幣：難度底數 × 比賽長度 ×（贏了 2 倍）；錦標賽拿冠軍另外加
export const REWARD = {
  difficulty: { rookie: 15, easy: 25, normal: 40, hard: 60, pro: 90, elite: 130, legend: 180 },
  format: { oneGame: 0.35, set3: 0.7, set6: 1, bestOf3: 1.8 },
  win: 2,
  champion: 300,
};

export function createCareer() {
  return { coins: 0, owned: ['starter'], racket: 'starter', levels: Object.fromEntries(STATS.map((s) => [s, 0])) };
}

export function loadCareer(storage = globalThis.localStorage) {
  const c = createCareer();
  try {
    const saved = JSON.parse(storage?.getItem(KEY) || 'null');
    if (saved) {
      c.coins = Math.max(0, Math.floor(saved.coins) || 0);
      c.owned = [...new Set(['starter', ...(saved.owned || []).filter((id) => RACKETS.some((r) => r.id === id))])];
      c.racket = c.owned.includes(saved.racket) ? saved.racket : 'starter';
      for (const s of STATS) c.levels[s] = Math.max(0, Math.min(UPGRADE.max, Math.floor(saved.levels?.[s]) || 0));
    }
  } catch { /* 沒存過或壞掉就從頭開始 */ }
  return c;
}

export function saveCareer(c, storage = globalThis.localStorage) {
  try { storage?.setItem(KEY, JSON.stringify(c)); } catch { /* 不能存就算了 */ }
}

export function matchReward({ won, difficulty, format }) {
  const base = REWARD.difficulty[difficulty] ?? REWARD.difficulty.normal;
  return Math.round(base * (REWARD.format[format] ?? 1) * (won ? REWARD.win : 1));
}

// 買球拍：回傳 'ok' / 'owned'（已經有了）/ 'poor'（錢不夠）；買了自動換上
export function buyRacket(c, id) {
  const r = findRacket(id);
  if (c.owned.includes(r.id)) return 'owned';
  if (c.coins < r.cost) return 'poor';
  c.coins -= r.cost;
  c.owned.push(r.id);
  c.racket = r.id;
  return 'ok';
}

export function equipRacket(c, id) {
  if (c.owned.includes(id)) c.racket = id;
}

// 升級一項能力：回傳 'ok' / 'max' / 'poor'
export function upgradeStat(c, stat) {
  const lv = c.levels[stat] ?? 0;
  if (lv >= UPGRADE.max) return 'max';
  const cost = UPGRADE.cost(lv);
  if (c.coins < cost) return 'poor';
  c.coins -= cost;
  c.levels[stat] = lv + 1;
  return 'ok';
}

// 球員能力套上升級和球拍：stats 是 roster.js playerStats 算出來的倍率
export function applyCareer(stats, c) {
  const r = findRacket(c.racket);
  const out = { ...stats };
  for (const s of STATS) out[s] = stats[s] * (1 + (c.levels[s] || 0) * UPGRADE.step + (r.bonus[s] || 0));
  return out;
}
