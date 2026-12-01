// 錦標賽：8 人籤表，八強 → 四強 → 決賽
// 你的比賽實際打；其他場次照雙方能力隨機模擬結果
import { DIFFICULTY_IDS, ROSTER, findPlayer, playerStats } from './roster.js';

export const ROUNDS = ['qf', 'sf', 'final'];
// 年終總決賽（循環賽，2026-11-30 使用者要照真的賽制）：8 人分兩組、每組 4 人互打一輪（3 天）→ 各組前 2 名打四強（交叉）→ 決賽
export const RR_ROUNDS = ['rr1', 'rr2', 'rr3', 'sf', 'final'];
export const roundsOf = (t) => (t.kind === 'rr' ? RR_ROUNDS : ROUNDS);

function shuffle(list, rand) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// 球員整體實力：五項能力平均
export function rating(id) {
  const s = playerStats(findPlayer(id));
  return (s.speed + s.power + s.reach + s.control + s.serve) / 5;
}

// seeds：照排名排好的 id（世界巡迴賽用）：第 1 種子在最上面、第 2 種子在最下面、3、4 種子分開兩半，其他隨機
export function createTournament({ playerId, venue, difficulty, format, rand = Math.random, seeds = null, roundRobin = false }) {
  if (roundRobin) return createRoundRobin({ playerId, venue, difficulty, format, rand, seeds });
  const draw = seeds ? seededDraw(seeds, rand) : shuffle(ROSTER.map((p) => p.id), rand);
  return {
    playerId, venue, difficulty, format, seeds,
    round: 0,
    // 每一輪的對戰：[[a, b], ...]，winner 打完才有
    matches: [pairUp(draw)],
    status: 'playing', // playing | champion | eliminated
  };
}

function seededDraw(seeds, rand) {
  const [s1, s2, s3, s4, ...rest] = seeds;
  const others = shuffle(rest, rand);
  // 位置 0、7 = 1、2 種子；3、4 種子隨機放在 2 或 5（分在兩個半區）
  const swap = rand() < 0.5;
  const d = new Array(8);
  d[0] = s1; d[7] = s2;
  d[swap ? 2 : 5] = s3; d[swap ? 5 : 2] = s4;
  for (const i of [1, 3, 4, 6]) d[i] = others.shift();
  return d;
}

// ---------- 循環賽 ----------
// 分組照種子蛇形：A 組 1、4、5、8 種子，B 組 2、3、6、7 種子；每天每組打 2 場
function createRoundRobin({ playerId, venue, difficulty, format, rand, seeds }) {
  const order = seeds || shuffle(ROSTER.map((p) => p.id), rand);
  const groups = { A: [order[0], order[3], order[4], order[7]], B: [order[1], order[2], order[5], order[6]] };
  const day = (i, j, k, l) => Object.entries(groups).flatMap(([gid, g]) => [
    { a: g[i], b: g[j], winner: null, score: '', group: gid }, { a: g[k], b: g[l], winner: null, score: '', group: gid },
  ]);
  return {
    kind: 'rr', playerId, venue, difficulty, format, groups, seeds,
    round: 0,
    matches: [day(0, 3, 1, 2), day(0, 2, 1, 3), day(0, 1, 2, 3)],
    status: 'playing',
  };
}

// 小組排名：勝場多的前面；兩個人同勝場看他們之間誰贏；再看實力
export function groupStandings(t, gid) {
  const games = t.matches.slice(0, 3).flat().filter((m) => m.group === gid);
  const wins = Object.fromEntries(t.groups[gid].map((id) => [id, 0]));
  const played = Object.fromEntries(t.groups[gid].map((id) => [id, 0]));
  for (const m of games) if (m.winner) { wins[m.winner]++; played[m.a]++; played[m.b]++; }
  const h2h = (a, b) => games.find((m) => (m.a === a && m.b === b) || (m.a === b && m.b === a))?.winner;
  return t.groups[gid].slice().sort((a, b) => wins[b] - wins[a] || (h2h(a, b) === a ? -1 : h2h(a, b) === b ? 1 : 0) || rating(b) - rating(a))
    .map((id) => ({ id, wins: wins[id], losses: played[id] - wins[id] }));
}

function advanceRoundRobin(t) {
  if (t.round < 2) { t.round++; return; }
  if (t.round === 2) {
    const A = groupStandings(t, 'A'), B = groupStandings(t, 'B');
    t.matches.push([{ a: A[0].id, b: B[1].id, winner: null, score: '' }, { a: B[0].id, b: A[1].id, winner: null, score: '' }]);
    t.round = 3;
    return;
  }
  if (t.round === 3) {
    t.matches.push(pairUp(t.matches[3].map((m) => m.winner)));
    t.round = 4;
  }
}

function reportRoundRobin(t, won) {
  const r = t.round;
  if (r <= 2) {
    advanceRoundRobin(t);
    // 小組賽打完沒擠進前 2 名：淘汰
    if (r === 2 && !t.matches[3].some((m) => m.a === t.playerId || m.b === t.playerId)) t.status = 'eliminated';
    return t;
  }
  if (!won) { t.status = 'eliminated'; return t; }
  if (r === 4) { t.status = 'champion'; return t; }
  advanceRoundRobin(t);
  return t;
}

// 年終總決賽的積分：小組賽每贏一場 200、四強贏 400、決賽贏 500（全勝冠軍 1500）
export const RR_POINTS = { group: 200, sf: 400, final: 500 };
export function roundRobinPoints(t) {
  const pts = Object.fromEntries([...t.groups.A, ...t.groups.B].map((id) => [id, 0]));
  t.matches.forEach((round, i) => {
    for (const m of round) if (m.winner) pts[m.winner] += i <= 2 ? RR_POINTS.group : i === 3 ? RR_POINTS.sf : RR_POINTS.final;
  });
  return pts;
}

// 你被淘汰（或拿冠軍）之後：剩下的輪次照實力模擬打完（世界巡迴賽要算每個人的積分）
export function finishTournament(t, rand = Math.random) {
  if (t.kind === 'rr') {
    for (;;) {
      for (const m of t.matches[t.round]) if (!m.winner) simulate(m, rand);
      if (t.round >= 4) return t;
      advanceRoundRobin(t);
    }
  }
  for (;;) {
    const round = t.matches[t.matches.length - 1];
    for (const m of round) if (!m.winner) simulate(m, rand);
    if (t.matches.length >= ROUNDS.length) return t;
    t.matches.push(pairUp(round.map((m) => m.winner)));
  }
}

function pairUp(ids) {
  const m = [];
  for (let i = 0; i < ids.length; i += 2) m.push({ a: ids[i], b: ids[i + 1], winner: null, score: '' });
  return m;
}

export function currentMatch(t) {
  if (t.status !== 'playing') return null;
  const m = t.matches[t.round].find((x) => x.a === t.playerId || x.b === t.playerId);
  if (!m) return null;
  return { round: roundsOf(t)[t.round], opponent: m.a === t.playerId ? m.b : m.a, match: m };
}

// 這一輪電腦的難度：八強照你選的、四強高一級、決賽高兩級（最高傳奇），越後面越難打（2026-11-30）
export function roundDifficulty(t) {
  const i = DIFFICULTY_IDS.indexOf(t.difficulty);
  if (i < 0) return t.difficulty;
  // 循環賽：小組賽照選的、四強高一級、決賽高兩級
  const step = t.kind === 'rr' ? Math.max(0, t.round - 2) : t.round;
  return DIFFICULTY_IDS[Math.min(DIFFICULTY_IDS.length - 1, i + step)];
}

// 其他場次：實力高的比較容易贏，但不一定
function simulate(m, rand) {
  const ra = rating(m.a), rb = rating(m.b);
  const pA = 1 / (1 + Math.exp(-(ra - rb) * 25));
  m.winner = rand() < pA ? m.a : m.b;
  m.score = rand() < 0.5 ? '6-4' : rand() < 0.5 ? '7-5' : '6-3';
}

// 你的比賽打完：記結果、模擬其他場次、進下一輪
export function reportResult(t, { won, score }, rand = Math.random) {
  const cur = currentMatch(t);
  if (!cur) return t;
  cur.match.winner = won ? t.playerId : cur.opponent;
  cur.match.score = score;
  for (const m of t.matches[t.round]) if (!m.winner) simulate(m, rand);
  if (t.kind === 'rr') return reportRoundRobin(t, won);
  if (!won) {
    t.status = 'eliminated';
    return t;
  }
  if (t.round === ROUNDS.length - 1) {
    t.status = 'champion';
    return t;
  }
  t.round++;
  t.matches.push(pairUp(t.matches[t.round - 1].map((m) => m.winner)));
  return t;
}
