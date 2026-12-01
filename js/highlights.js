// 慢動作重播要挑「精彩」的球，不是每個 Ace／Winner 都播
// 精彩 = 關鍵分（Break Point、Set Point、Match Point）、長來回後的 Winner、很快的 Ace
// 一般的精彩球之間至少隔幾分，避免一直重播
export const HIGHLIGHT = {
  longRally: 7, // 幾拍以上（含發球）的 Winner 算長來回
  fastAce: 195, // km/h 以上的 Ace
  gap: 5, // 一般精彩球之間至少隔幾分
};

export function createHighlights() {
  return { sinceLast: Infinity };
}

// e：rallyEnd 事件；serveSpeed：這一分發球的球速 km/h；pressure：pressurePoint() 的結果（沒有就是 null）
export function shouldReplay(h, e, { serveSpeed = 0, pressure = null } = {}) {
  if (e.kind !== 'point' && e.kind !== undefined) return false;
  if (e.resolution === 'secondServe') return false;
  h.sinceLast++;
  const great = e.reason === 'ace' || e.reason === 'winner';
  if (!great) return false;
  const big = !!pressure;
  const special = big
    || (e.reason === 'winner' && (e.hits || 0) >= HIGHLIGHT.longRally)
    || (e.reason === 'ace' && serveSpeed >= HIGHLIGHT.fastAce);
  if (!special) return false;
  if (!big && h.sinceLast < HIGHLIGHT.gap) return false;
  h.sinceLast = 0;
  return true;
}
