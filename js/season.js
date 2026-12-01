// 世界巡迴賽：一整年的賽季＋世界排名（2026-11-30 使用者：做成像世界巡迴比賽那種感覺，選了「一整年賽季＋世界排名」）
// 一年 10 站（4 個大滿貫、大師賽、500、250、年終總決賽），每站都是 8 人籤表（tournament.js），照打到哪一輪拿積分
// 排名：開季時帶著上一季的積分（照實力排），每打完一站上一季的積分少十分之一，再加上這一季拿的；季末就全是這一季的
// 你沒打的場次照實力模擬；你被淘汰後，這一站剩下的比賽也自動打完。不碰 Three.js，可以測試
import { ROSTER } from './roster.js';
import { createTournament, finishTournament, rating, roundRobinPoints, ROUNDS } from './tournament.js';

const KEY = 'tennis.season';
export const SEASON_YEAR = 2027;

// 賽程：id、等級、場館（4 座場館輪流用）、時段（auto = 照場館）
export const CALENDAR = [
  { id: 'harbour', level: 't250', venue: 'summer', time: 'day', month: 1 },
  { id: 'southernBay', level: 'slam', venue: 'summer', time: 'auto', month: 1 },
  { id: 'palmValley', level: 'm1000', venue: 'city', time: 'day', month: 3 },
  { id: 'riviera', level: 'm1000', venue: 'clay', time: 'auto', month: 4 },
  { id: 'seine', level: 'slam', venue: 'clay', time: 'auto', month: 5 },
  { id: 'roseGarden', level: 't500', venue: 'grass', time: 'auto', month: 6 },
  { id: 'ashbury', level: 'slam', venue: 'grass', time: 'auto', month: 7 },
  { id: 'maple', level: 'm1000', venue: 'city', time: 'day', month: 8 },
  { id: 'empireCity', level: 'slam', venue: 'city', time: 'auto', month: 8 },
  { id: 'finals', level: 'finals', venue: 'city', time: 'night', month: 11 },
];

// 積分：[八強輸、四強輸、決賽輸、冠軍]
export const POINTS = {
  slam: [360, 720, 1200, 2000],
  m1000: [180, 360, 600, 1000],
  t500: [90, 180, 300, 500],
  t250: [45, 90, 150, 250],
  finals: [200, 400, 900, 1500], // 年終總決賽實際照勝場算（tournament.js RR_POINTS：小組賽每勝 200、四強 400、決賽 500），這裡給畫面顯示大概
};
// 拿冠軍的金幣獎勵（一般錦標賽是 career.js REWARD.champion）
export const CHAMPION_COINS = { slam: 600, m1000: 400, t500: 250, t250: 150, finals: 500 };

// 上一季的積分：照實力排，第 1 名 4200 分、往下遞減
const PRIOR = [4200, 3400, 2800, 2300, 1900, 1550, 1250, 1000];

export function createSeason({ playerId, difficulty, format }) {
  const order = ROSTER.map((p) => p.id).sort((a, b) => rating(b) - rating(a));
  const prior = Object.fromEntries(order.map((id, i) => [id, PRIOR[i]]));
  const earned = Object.fromEntries(ROSTER.map((p) => [p.id, 0]));
  return { year: SEASON_YEAR, playerId, difficulty, format, index: 0, prior, earned, results: [], current: null, done: false };
}

// 現在的排名積分：上一季的（照已經打完幾站遞減）＋這一季拿的
export function rankingPoints(s, id) {
  const left = 1 - s.index / CALENDAR.length;
  return Math.round(s.prior[id] * left) + s.earned[id];
}

// 排名表：[{ id, points, rank }]，同分照實力
export function rankings(s) {
  return ROSTER.map((p) => ({ id: p.id, points: rankingPoints(s, p.id) }))
    .sort((a, b) => b.points - a.points || rating(b.id) - rating(a.id))
    .map((r, i) => ({ ...r, rank: i + 1 }));
}

export const nextEvent = (s) => (s.done ? null : CALENDAR[s.index]);

// 開始這一站：照排名排種子（第 1、2 種子分在上下兩半）
export function startEvent(s, rand = Math.random) {
  const ev = nextEvent(s);
  if (!ev) return null;
  if (s.current) return s.current;
  const seeds = rankings(s).map((r) => r.id);
  // 年終總決賽是循環賽（分兩組）
  const t = createTournament({ playerId: s.playerId, venue: ev.venue, difficulty: s.difficulty, format: s.format, seeds, rand, roundRobin: ev.level === 'finals' });
  t.time = ev.time;
  t.tourEvent = s.index;
  s.current = t;
  return t;
}

// 每個人在這一站打到哪：0 八強輸（循環賽：小組賽出局）、1 四強輸、2 決賽輸、3 冠軍
export function roundsReached(t) {
  if (t.kind === 'rr') {
    const out = Object.fromEntries([...t.groups.A, ...t.groups.B].map((id) => [id, 0]));
    for (const m of t.matches[3] || []) { out[m.a] = 1; out[m.b] = 1; }
    for (const m of t.matches[4] || []) { out[m.a] = 2; out[m.b] = 2; if (m.winner) out[m.winner] = 3; }
    return out;
  }
  const out = {};
  t.matches.forEach((round, i) => {
    for (const m of round) {
      for (const id of [m.a, m.b]) out[id] = Math.max(out[id] ?? 0, i);
      if (i === ROUNDS.length - 1 && m.winner) out[m.winner] = ROUNDS.length;
    }
  });
  return out;
}

// 這一站打完（冠軍或被淘汰）：剩下的比賽自動打完、加積分、換下一站
// 回傳 { event, reached, points }（你的成績）
export function finishEvent(s, rand = Math.random) {
  const t = s.current;
  const ev = nextEvent(s);
  if (!t || !ev || t.status === 'playing') return null;
  finishTournament(t, rand);
  const reached = roundsReached(t);
  const table = POINTS[ev.level];
  // 循環賽照贏幾場算（每場勝利都有分）；淘汰賽照打到哪一輪
  // 記下這一站前的名次（排名表顯示升降）
  s.lastRanks = Object.fromEntries(rankings(s).map((r) => [r.id, r.rank]));
  const pts = t.kind === 'rr' ? roundRobinPoints(t) : Object.fromEntries(Object.entries(reached).map(([id, r]) => [id, table[Math.min(3, r)]]));
  s.index++;
  for (const [id, v] of Object.entries(pts)) s.earned[id] += v;
  const mine = reached[s.playerId] ?? 0;
  const last = t.matches[t.matches.length - 1];
  const result = { event: ev.id, reached: mine, points: pts[s.playerId] ?? 0, champion: last?.length === 1 ? last[0].winner : null };
  s.results.push(result);
  s.current = null;
  if (s.index >= CALENDAR.length) s.done = true;
  return result;
}

export function loadSeason(storage = globalThis.localStorage) {
  try {
    const s = JSON.parse(storage?.getItem(KEY) || 'null');
    if (!s || typeof s.index !== 'number' || !s.prior || !s.earned) return null;
    // 球員名單改過：補上新的、拿掉沒有的
    for (const p of ROSTER) { s.prior[p.id] ??= 1000; s.earned[p.id] ??= 0; }
    return s;
  } catch { return null; }
}

export function saveSeason(s, storage = globalThis.localStorage) {
  try {
    if (s) storage?.setItem(KEY, JSON.stringify(s));
    else storage?.removeItem(KEY);
  } catch { /* 不能存就算了 */ }
}
