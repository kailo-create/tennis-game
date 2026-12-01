// 累積戰績：存在這台裝置的瀏覽器裡（localStorage），換瀏覽器或清除網站資料就會不見
const KEY = 'tennis.records';
const RECENT_MAX = 10;

const wl = () => ({ played: 0, won: 0 });

export function emptyRecords() {
  return {
    version: 1,
    matches: wl(),
    byDifficulty: {},
    byVenue: {},
    byPlayer: {},
    totals: {
      pointsPlayed: 0, pointsWon: 0, aces: 0, doubleFaults: 0, winners: 0, unforcedErrors: 0,
      firstServes: 0, firstServesIn: 0, breakPointsWon: 0, breakPointChances: 0,
    },
    best: { fastestServe: 0, longestRally: 0 },
    tournaments: { played: 0, titles: 0 },
    practice: { shots: 0, good: 0, serves: 0, servesIn: 0 },
    recent: [],
  };
}

export function loadRecords(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem(KEY);
    if (!raw) return emptyRecords();
    const rec = JSON.parse(raw);
    // 舊版或欄位不齊時補上預設值
    return { ...emptyRecords(), ...rec, totals: { ...emptyRecords().totals, ...rec.totals } };
  } catch {
    return emptyRecords();
  }
}

export function saveRecords(rec, storage = globalThis.localStorage) {
  try { storage?.setItem(KEY, JSON.stringify(rec)); } catch { /* 無痕模式等不能存的情況就算了 */ }
}

const bump = (table, key, won) => {
  table[key] = table[key] || wl();
  table[key].played++;
  if (won) table[key].won++;
};

// 一場比賽結束：me = 玩家那一方的數據（stats.js 的格式），longestRally = 這場最長來回
export function addMatch(rec, { won, difficulty, venue, player, opponent, me, longestRally, score, date = Date.now() }) {
  rec.matches.played++;
  if (won) rec.matches.won++;
  bump(rec.byDifficulty, difficulty, won);
  bump(rec.byVenue, venue, won);
  bump(rec.byPlayer, player, won);
  const t = rec.totals;
  for (const k of ['aces', 'doubleFaults', 'winners', 'unforcedErrors', 'firstServes', 'firstServesIn', 'breakPointsWon', 'breakPointChances']) {
    t[k] += me[k] || 0;
  }
  t.pointsWon += me.pointsWon || 0;
  t.pointsPlayed += (me.pointsWon || 0) + (me.pointsLost || 0);
  rec.best.fastestServe = Math.max(rec.best.fastestServe, me.fastestServe || 0);
  rec.best.longestRally = Math.max(rec.best.longestRally, longestRally || 0);
  rec.recent.unshift({ date, won, opponent, venue, difficulty, score });
  rec.recent.length = Math.min(rec.recent.length, RECENT_MAX);
  return rec;
}

export function addTournament(rec, { champion }) {
  rec.tournaments.played++;
  if (champion) rec.tournaments.titles++;
  return rec;
}

export function addPractice(rec, { shots = 0, good = 0, serves = 0, servesIn = 0 }) {
  rec.practice.shots += shots;
  rec.practice.good += good;
  rec.practice.serves += serves;
  rec.practice.servesIn += servesIn;
  return rec;
}

export const winRate = (x) => (x && x.played ? Math.round((100 * x.won) / x.played) : 0);
