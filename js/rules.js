import { BALL, COURT } from './config.js';

export const other = (side) => (side === 'near' ? 'far' : 'near');
export const sideOf = (z) => (z >= 0 ? 'near' : 'far');

// 落點區域：x 介於 x0..x1，|z| ≤ zMax（另一端是網子，不用判）
export const SINGLES_AREA = { x0: -COURT.singlesHalfWidth, x1: COURT.singlesHalfWidth, zMax: COURT.halfLength };

// 發球區：court = 'deuce' 或 'ad'，receiver = 接發球的人
// deuce 區在接發球者的右手邊；近端球員的右手邊是 +x，遠端是 -x
export function serviceBox(receiver, court) {
  const receiverRight = receiver === 'near' ? 1 : -1;
  const sign = court === 'deuce' ? receiverRight : -receiverRight;
  const W = COURT.singlesHalfWidth;
  // 中線屬於兩邊的發球區，所以邊界在中線的另一側外緣
  const c = COURT.lineWidth / 2;
  return { x0: sign > 0 ? -c : -W, x1: sign > 0 ? W : c, zMax: COURT.serviceLine };
}

// 球離區域邊線多遠：正 = 在界內，負 = 在界外（球碰到線就算界內）
export function lineMargin(x, z, area) {
  const r = BALL.radius;
  return Math.min(x - (area.x0 - r), area.x1 + r - x, area.zMax + r - Math.abs(z));
}

// 離球最近的是哪一條邊界：axis = 'x'（邊線、中線）或 'z'（底線、發球線），value = 邊界座標
export function nearestEdge(x, z, area) {
  const zSign = z >= 0 ? 1 : -1;
  const cands = [
    { axis: 'x', value: area.x0, d: Math.abs(x - area.x0) },
    { axis: 'x', value: area.x1, d: Math.abs(x - area.x1) },
    { axis: 'z', value: zSign * area.zMax, d: Math.abs(Math.abs(z) - area.zMax) },
  ];
  return cands.reduce((a, b) => (b.d < a.d ? b : a));
}

export function inSinglesCourt(x, z) {
  return lineMargin(x, z, SINGLES_AREA) >= 0;
}

// 一分球的判定，只看擊球、碰網、落地三種事件
// judge(x, z, area) 回傳 { actualIn, calledIn, margin }：線審的判決可能跟實際不同
// 結果 result：
//   { kind: 'point', winner, reason, call }  reason: out / net / short / winner / ace / serveVolley
//   { kind: 'fault', reason, call }          reason: out / net
//   { kind: 'let' }
// call = 決定這一分的那次判決（可以拿來 Challenge），沒有就是 null
// firstIsServe = false：練習模式由發球機餵球，第一拍不算發球
export function createRally({ server, serveBox, judge, firstIsServe = true }) {
  return {
    server, serveBox, judge, firstIsServe,
    lastHitter: null, bounces: 0, netTouched: false, hits: 0,
    serve: false, lastCall: null, result: null,
  };
}

export function onHit(r, side) {
  if (r.result) return;
  // 發球一定要等落地才能回擊
  if (r.serve && side !== r.server && r.bounces === 0) {
    r.result = { kind: 'point', winner: r.server, reason: 'serveVolley', call: null };
    return;
  }
  r.serve = r.firstIsServe && r.hits === 0;
  r.lastHitter = side;
  r.bounces = 0;
  r.netTouched = false;
  r.lastCall = null;
  r.hits++;
}

export function onNet(r) {
  if (r.result) return;
  r.netTouched = true;
}

export function onBounce(r, x, z) {
  if (r.result || !r.lastHitter) return;
  const hitter = r.lastHitter;
  if (r.bounces === 0) {
    if (sideOf(z) === hitter) {
      const reason = r.netTouched ? 'net' : 'short';
      r.result = r.serve
        ? { kind: 'fault', reason: 'net', call: null }
        : { kind: 'point', winner: other(hitter), reason, call: null };
      return;
    }
    const area = r.serve ? r.serveBox : SINGLES_AREA;
    const call = { ...r.judge(x, z, area), x, z, hitter, serve: r.serve };
    r.lastCall = call;
    if (call.calledIn) {
      if (r.serve && r.netTouched) r.result = { kind: 'let' };
      else r.bounces = 1;
    } else if (r.serve) {
      r.result = { kind: 'fault', reason: 'out', call };
    } else {
      r.result = { kind: 'point', winner: other(hitter), reason: 'out', call };
    }
  } else {
    r.result = r.serve
      ? { kind: 'point', winner: hitter, reason: 'ace', call: r.lastCall }
      : { kind: 'point', winner: hitter, reason: 'winner', call: r.lastCall };
  }
}
