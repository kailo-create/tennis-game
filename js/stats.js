// 比賽數據：從遊戲事件統計雙方的發球、擊球數據
import { other } from './rules.js';

const blank = () => ({
  pointsWon: 0,
  pointsLost: 0,
  aces: 0,
  doubleFaults: 0,
  firstServes: 0,
  firstServesIn: 0,
  fastestServe: 0, // km/h
  winners: 0,
  unforcedErrors: 0,
  forcedErrors: 0,
  breakPointsWon: 0, // 拿下的破發點
  breakPointChances: 0, // 拿到的破發機會
});

export function createMatchStats() {
  return {
    near: blank(), far: blank(),
    longestRally: 0, // 一分最多幾拍（含發球）
    _rallyHits: 0,
    _lastHit: { near: null, far: null },
    _serveNumber: 1,
    _server: null,
    _breakPoint: null,
  };
}

// breakPointFor：這一分如果是 Break Point，傳入有機會破發的那一方
export function startPoint(st, { server, serveNumber, breakPointFor = null }) {
  st._server = server;
  st._serveNumber = serveNumber;
  if (serveNumber === 1) {
    st._rallyHits = 0;
    st._breakPoint = breakPointFor;
  }
}

export function recordEvent(st, e) {
  if (e.type === 'hit') {
    st._rallyHits++;
    st._lastHit[e.side] = e;
    if (e.serve) {
      const s = st[e.side];
      if (st._serveNumber === 1) s.firstServes++;
      s.fastestServe = Math.max(s.fastestServe, Math.round(e.speed * 3.6));
    }
  }
  if (e.type === 'rallyEnd') {
    // 一發沒進（Fault 或 Let 不算進）
    const s = st[st._server];
    if (e.kind === 'point' && st._serveNumber === 1 && st._rallyHits > 0) s.firstServesIn++;
    if (e.kind === 'let' && st._serveNumber === 1) s.firstServes--;
  }
  if (e.type === 'point') {
    const winner = e.winner, loser = other(winner);
    st[winner].pointsWon++;
    st[loser].pointsLost++;
    st.longestRally = Math.max(st.longestRally, st._rallyHits);
    if (e.reason === 'ace') st[winner].aces++;
    if (e.reason === 'winner') st[winner].winners++;
    if (e.reason === 'doubleFault') st[loser].doubleFaults++;
    if (e.reason === 'out' || e.reason === 'net' || e.reason === 'short') {
      const last = st._lastHit[loser];
      // 發球出界不算在這裡（是 Fault），這裡只算來回中的失誤
      if (last && !last.serve) {
        if (last.stretched) st[loser].forcedErrors++;
        else st[loser].unforcedErrors++;
      }
    }
    if (st._breakPoint) {
      const receiver = st._breakPoint;
      st[receiver].breakPointChances++;
      if (winner === receiver) st[receiver].breakPointsWon++;
    }
    st._rallyHits = 0;
    st._lastHit = { near: null, far: null };
    st._breakPoint = null;
  }
}

export const firstServePct = (s) => (s.firstServes ? Math.round((100 * s.firstServesIn) / s.firstServes) : 0);
