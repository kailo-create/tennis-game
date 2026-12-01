// 擊球搖桿：把滑動的方向和距離換成球種和落點
// x 正 = 往右，y 正 = 往上，長度 0 ~ 1
//
//            Lob
//        ↖   ↑   ↗
//  Flat ←    ●    → Topspin
//        ↙   ↓   ↘
//           Slice
//
// - 往哪個方向滑決定球種（每個方向管 90 度）
// - 在那個方向裡偏左／偏右決定打左邊或右邊：
//   上下兩區照畫面的左右；左右兩區偏上 = 打左邊、偏下 = 打右邊
// - 滑得遠打深、滑得近打短
// - 幾乎沒滑（點中心）= 自動選球路和落點

export const STICK = {
  deadzone: 0.3,
  shortAim: -0.6, // 滑最短時的深淺（負 = 打短）
  deepAim: 1, // 滑到底時的深淺
};

const SECTORS = [
  { type: 'topspin', center: 0, sign: -1 },
  { type: 'lob', center: 90, sign: -1 },
  { type: 'flat', center: 180, sign: 1 },
  { type: 'slice', center: 270, sign: 1 },
];

export function stickToShot(x, y) {
  const d = Math.min(1, Math.hypot(x, y));
  if (d < STICK.deadzone) return { type: 'auto', aim: null };
  let angle = (Math.atan2(y, x) * 180) / Math.PI;
  if (angle < -45) angle += 360;
  const sector = SECTORS.find((s) => angle >= s.center - 45 && angle < s.center + 45) || SECTORS[0];
  const offset = (angle - sector.center) / 45; // -1 ~ 1
  const depthK = (d - STICK.deadzone) / (1 - STICK.deadzone);
  return {
    type: sector.type,
    aim: {
      x: Math.max(-1, Math.min(1, sector.sign * offset)),
      y: STICK.shortAim + (STICK.deepAim - STICK.shortAim) * depthK,
    },
  };
}

// 鍵盤／手把：球種用按鍵，落點用方向鍵（左右偏、上深下短）
export function keysToAim(move) {
  return {
    x: Math.max(-1, Math.min(1, move.x)),
    y: move.y > 0.3 ? STICK.deepAim : move.y < -0.3 ? STICK.shortAim : 0,
  };
}

// ---------- 手機手勢（2026-11-28 取代觸控搖桿；2026-11-30 使用者選「上抽下切」，要能自己選重抽、切球、吊網）----------
// 跟真的揮拍一樣：往上滑 = 抽球（Topspin）、往上快甩 = 重抽（強力 Topspin）、往上長甩 = 高球（Lob）
// 往下滑 = 切球（Slice）、往下輕切一下（很短）= 吊網小球（Drop Shot）、點一下 = 全自動
// 網前的高球不管怎麼滑都會變成殺球（game.js）；撲救自動（球太遠時滑了就飛撲，main.js）
// 滑的角度 = 左右方向、長短 = 深淺；橫著滑也算抽球（打到那一邊）
// pts：[{ x, y, t }]（螢幕座標，y 往下為正，t 毫秒）；h = 畫面高度（px）
export const GESTURE = {
  tap: 14, // 移動不到這麼多 px、而且很快放開 = 點一下
  tapTime: 350,
  flick: 1.7, // 放開前 90 毫秒內的速度（px/ms）超過這個 = 重抽
  sideAngle: 0.6, // 偏這麼多弧度（約 34 度）= 打到最邊邊
  depthSpan: 0.28, // 滑這麼長（畫面高度的比例）= 最深
  drop: 0.12, // 往下切不到畫面高度的這個比例 = 吊網小球
  lob: 0.5, // 往上滑超過畫面高度的這個比例 = 高球
};

export function gestureToShot(pts, h) {
  if (!pts.length) return null;
  const p0 = pts[0], p1 = pts[pts.length - 1];
  const dx = p1.x - p0.x, dy = p1.y - p0.y; // dy > 0 = 往下
  const len = Math.hypot(dx, dy);
  if (len < GESTURE.tap) return p1.t - p0.t < GESTURE.tapTime ? { type: 'auto', aim: null, power: false } : null;
  // 往下：垂直的成分比橫的多一半以上才算往下（不然當橫著滑）
  const down = dy > 10 && dy > Math.abs(dx) * 0.5;
  const vert = Math.max(10, Math.abs(dy));
  // 左右：角度（往下切時，手往右下切 = 打右邊）
  const side = Math.max(-1, Math.min(1, Math.atan2(dx, vert) / GESTURE.sideAngle));
  const depthK = Math.max(0, Math.min(1, (len - 30) / (GESTURE.depthSpan * h)));
  const aim = { x: side, y: STICK.shortAim + (STICK.deepAim - STICK.shortAim) * depthK };
  const serveAim = { x: side, y: -1 + 2 * depthK };
  // 放開前一小段的速度（甩得快 = 重抽）；swipe = 0～1 的快慢（發球球速用）
  let k = pts.length - 1;
  while (k > 0 && p1.t - pts[k - 1].t < 90) k--;
  const q = pts[k];
  const speed = Math.hypot(p1.x - q.x, p1.y - q.y) / Math.max(16, p1.t - q.t);
  const swipe = swipeOf(speed);
  if (down) {
    if (len < GESTURE.drop * h) return { type: 'drop', power: false, pace: 1, swipe, aim: { x: side, y: 0 }, serveAim: { x: side, y: -1 } };
    return { type: 'slice', power: false, pace: 1, swipe, aim, serveAim };
  }
  if (-dy > GESTURE.lob * h) return { type: 'lob', power: false, pace: 1, swipe, aim: { x: side, y: 0.6 }, serveAim: { x: side, y: 1 } };
  const power = speed > GESTURE.flick;
  // 力道：滑得越快打越重（慢慢推 = 軟一點、好控制）
  const pace = power ? 1 : Math.max(0.86, Math.min(1.06, 0.86 + (0.2 * (speed - 0.3)) / 1.3));
  return { type: 'topspin', power, pace, swipe, aim, serveAim };
}

// ---------- 球種輪盤（2026-11-30 使用者還是打不出想要的球種、分不清怎麼滑，選了「按住跳出球種輪盤」）----------
// 手指按住畫面 → 手指旁邊跳出一圈寫著字的球種 → 滑向想要的那個 → 放開擊球；沒滑就放開 = 全自動
// 角度（螢幕上方 = 90 度）：高球在正上方、重抽左上、抽球左下、切球右下、吊網右上
// 按在畫面左邊打左邊、右邊打右邊（按的位置越靠邊，打得越靠邊）
export const WHEEL = {
  pick: 26, // 手指滑出這麼多 px 才算選了（不然算點一下 = 自動）
  sectors: [
    { id: 'lob', angle: 90 },
    { id: 'heavy', angle: 162 },
    { id: 'topspin', angle: 234 },
    { id: 'slice', angle: 306 },
    { id: 'drop', angle: 18 },
  ],
};

// 手指從按下的地方移動了 (dx, dy)（螢幕座標，dy 往下為正）→ 選到哪一格；沒滑夠遠 = null
export function wheelPick(dx, dy) {
  if (Math.hypot(dx, dy) < WHEEL.pick) return null;
  const a = ((Math.atan2(-dy, dx) * 180) / Math.PI + 360) % 360;
  let best = null, bd = Infinity;
  for (const s of WHEEL.sectors) {
    const d = Math.abs(((a - s.angle + 540) % 360) - 180);
    if (d < bd) { bd = d; best = s.id; }
  }
  return best;
}

// 選到的格子 → 擊球：startX / width = 按的位置在畫面的左右比例
export function wheelShot(pick, startX, width) {
  const side = Math.max(-1, Math.min(1, (startX / Math.max(1, width)) * 2.4 - 1.2));
  if (!pick) return { type: 'auto', aim: null, power: false, wheel: true };
  const base = { aim: { x: side, y: 0.5 }, power: false, pace: 1, wheel: true, serveAim: { x: side, y: 0.2 } };
  if (pick === 'heavy') return { ...base, type: 'topspin', power: true };
  if (pick === 'drop') return { ...base, type: 'drop', aim: { x: side, y: 0 } };
  if (pick === 'lob') return { ...base, type: 'lob', aim: { x: side, y: 0.6 } };
  return { ...base, type: pick };
}

// ---------- 常駐球種盤（2026-11-30 使用者給了參考圖：右下角一個大圓盤，每一格 = 球種＋方向）----------
// 中間小圓 = 抽球打中間；外圈 8 格（螢幕上方 = 90 度）：上高球、左上／右上重抽、左／右抽球、左下／右下切球、下吊網
// 格子在左邊打左邊、右邊打右邊。手指在盤上按下、可以滑到別格，放開那一刻用手指所在的格子擊球
export const PAD = {
  inner: 0.36, // 中間小圓的半徑（佔整個盤的比例）
  sectors: [
    { id: 'topspinR', angle: 0, type: 'topspin', x: 1 },
    { id: 'heavyR', angle: 45, type: 'topspin', x: 1, power: true },
    { id: 'lob', angle: 90, type: 'lob', x: 0 },
    { id: 'heavyL', angle: 135, type: 'topspin', x: -1, power: true },
    { id: 'topspinL', angle: 180, type: 'topspin', x: -1 },
    { id: 'sliceL', angle: 225, type: 'slice', x: -1 },
    { id: 'drop', angle: 270, type: 'drop', x: 0 },
    { id: 'sliceR', angle: 315, type: 'slice', x: 1 },
  ],
  center: { id: 'center', type: 'topspin', x: 0 },
};

// 手指離盤中心 (dx, dy)（dy 往下為正）、盤半徑 r → 哪一格
export function padSector(dx, dy, r) {
  if (Math.hypot(dx, dy) < PAD.inner * r) return PAD.center;
  const a = ((Math.atan2(-dy, dx) * 180) / Math.PI + 360) % 360;
  return PAD.sectors[Math.round(a / 45) % 8];
}

// 格子 → 擊球（左右打到 0.75，不要太邊出界）
export function padShot(sec) {
  const y = sec.type === 'drop' ? 0 : sec.type === 'lob' ? 0.6 : 0.55;
  return { type: sec.type, power: !!sec.power, pace: 1, aim: { x: sec.x * 0.75, y }, gesture: true, pad: sec.id };
}

// ---------- 發球球速：滑得越快發越快（2026-11-30 使用者：要能控制球速；按住蓄力太難用，改成照滑的快慢）----------
// 滑的速度（px/ms）→ 0～1；0.3 以下 = 最慢、1.9 以上 = 最快
export const swipeOf = (speed) => Math.max(0, Math.min(1, (speed - 0.3) / 1.6));
// 發球的球速倍數 0.82～1.08（太輕穩、太重容易失誤，game.js hitServe）
export const servePace = (k) => 0.82 + 0.26 * k;
// 發球：照滑的快慢連續變化——慢 = Spin（穩、會轉彎），中等以上 = Power，越快越重
export const SERVE_SWIPE = { power: 0.4 };
export function serveFromSwipe(k) {
  const p = SERVE_SWIPE.power;
  if (k < p) return { shot: 'slice', pace: 0.82 + 0.2 * (k / p) };
  return { shot: 'flat', pace: 0.86 + 0.22 * ((k - p) / (1 - p)) };
}
