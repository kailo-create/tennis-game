import { CHALLENGES, MATCH_FORMATS } from './config.js';
import { other } from './rules.js';

const pair = (v = 0) => ({ near: v, far: v });

export function createMatch(formatId, firstServer = 'near') {
  return {
    formatId,
    format: MATCH_FORMATS[formatId],
    sets: pair(),
    games: pair(),
    points: pair(),
    setHistory: [], // 每盤結束時的局數，例如 { near: 6, far: 4, tiebreak: { near: 7, far: 5 } }
    tiebreak: false,
    tbFirstServer: null,
    gameServer: firstServer,
    challenges: pair(CHALLENGES.perSet),
    winner: null,
  };
}

export function cloneMatch(m) {
  return {
    ...m,
    sets: { ...m.sets },
    games: { ...m.games },
    points: { ...m.points },
    setHistory: m.setHistory.slice(),
    challenges: { ...m.challenges },
  };
}

// 這一分誰發球、從哪一區發
export function serveInfo(m) {
  if (m.tiebreak) {
    const n = m.points.near + m.points.far;
    const A = m.tbFirstServer, B = other(A);
    const server = n === 0 ? A : (Math.floor((n - 1) / 2) % 2 === 0 ? B : A);
    return { server, court: n % 2 === 0 ? 'deuce' : 'ad' };
  }
  const n = m.points.near + m.points.far;
  return { server: m.gameServer, court: n % 2 === 0 ? 'deuce' : 'ad' };
}

function winSet(m, side, events) {
  const record = { near: m.games.near, far: m.games.far };
  if (m.tiebreak) record.tiebreak = { near: m.points.near, far: m.points.far };
  m.setHistory.push(record);
  const totalGames = m.games.near + m.games.far;
  m.sets[side]++;
  events.push({ type: 'set', winner: side });
  if (m.tiebreak) m.gameServer = other(m.tbFirstServer);
  m.games = pair();
  m.points = pair();
  m.tiebreak = false;
  m.challenges = pair(CHALLENGES.perSet);
  if (m.sets[side] >= m.format.setsToWin) {
    m.winner = side;
    events.push({ type: 'match', winner: side });
    return;
  }
  if (totalGames % 2 === 1) events.push({ type: 'changeEnds' });
}

function winGame(m, side, events) {
  const broke = side !== m.gameServer;
  m.games[side]++;
  m.points = pair();
  events.push({ type: 'game', winner: side, broke });
  m.gameServer = other(m.gameServer);
  const { gamesToWin, tiebreakAt } = m.format;
  const g = m.games[side], o = m.games[other(side)];
  if (g >= gamesToWin && (g - o >= 2 || gamesToWin === 1)) {
    winSet(m, side, events);
    return;
  }
  if (tiebreakAt !== null && m.games.near === tiebreakAt && m.games.far === tiebreakAt) {
    m.tiebreak = true;
    m.tbFirstServer = m.gameServer;
    m.challenges.near += CHALLENGES.tiebreakBonus;
    m.challenges.far += CHALLENGES.tiebreakBonus;
    events.push({ type: 'tiebreak' });
  }
  if ((m.games.near + m.games.far) % 2 === 1) events.push({ type: 'changeEnds' });
}

// 某一方贏了一分，回傳這一分造成的事件（game / set / match / tiebreak / changeEnds）
export function pointWon(m, side) {
  const events = [];
  if (m.winner) return events;
  m.points[side]++;
  const p = m.points[side], o = m.points[other(side)];
  if (m.tiebreak) {
    if (p >= 7 && p - o >= 2) {
      m.games[side]++;
      winSet(m, side, events);
    } else if ((m.points.near + m.points.far) % 6 === 0) {
      events.push({ type: 'changeEnds' });
    }
  } else if (p >= 4 && p - o >= 2) {
    winGame(m, side, events);
  }
  return events;
}

const CALLS = ['0', '15', '30', '40'];

// 計分板上每個人的分數文字
export function pointText(m, side) {
  if (m.tiebreak) return String(m.points[side]);
  const p = m.points[side], o = m.points[other(side)];
  if (p >= 3 && o >= 3) return p > o ? 'AD' : (p === o ? '40' : '');
  return CALLS[Math.min(p, 3)];
}

// 兩邊都 40 以上時的狀態：'deuce'、{ advantage: side } 或 null
export function deuceState(m) {
  if (m.tiebreak) return null;
  const { near, far } = m.points;
  if (near < 3 || far < 3) return null;
  if (near === far) return 'deuce';
  return { advantage: near > far ? 'near' : 'far' };
}

// 下一分是不是 Break Point / Set Point / Match Point（回傳最重要的那個）
export function pressurePoint(m) {
  if (m.winner) return null;
  let label = null;
  for (const side of ['near', 'far']) {
    const sim = cloneMatch(m);
    const ev = pointWon(sim, side);
    if (ev.some((e) => e.type === 'match')) return { type: 'matchPoint', side };
    if (ev.some((e) => e.type === 'set')) label = { type: 'setPoint', side };
    else if (!label && ev.some((e) => e.type === 'game' && e.broke)) label = { type: 'breakPoint', side };
  }
  return label;
}
