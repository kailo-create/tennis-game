import { BALL, DT, GRAVITY, PERFECT_TIMING, SERVE, SERVES, SHOT_ERROR, SHOTS, TIMING_SHIFT } from './config.js';
import { netHeightAt } from './physics.js';

// 只模擬飛行（不算網子和彈跳），算出落地距離和過網高度
function flight(P, ux, uz, speed, theta, magnus) {
  const ch = Math.cos(theta), sh = Math.sin(theta);
  let x = P.x, y = P.y, z = P.z;
  let vx = ux * speed * ch, vz = uz * speed * ch, vy = speed * sh;
  let clearance = -10;
  for (let i = 0; i < 2400; i++) {
    const s = Math.hypot(vx, vy, vz);
    const k = BALL.dragK * s;
    vx -= k * vx * DT;
    vz -= k * vz * DT;
    vy += (-GRAVITY + magnus - k * vy) * DT;
    const pz = z, px = x, py = y;
    x += vx * DT;
    y += vy * DT;
    z += vz * DT;
    if (pz !== 0 && (pz > 0) !== (z > 0)) {
      const t = pz / (pz - z);
      const cx = px + (x - px) * t;
      const cy = py + (y - py) * t;
      clearance = cy - BALL.radius - netHeightAt(cx);
    }
    if (y <= BALL.radius && vy < 0) break;
  }
  return { dist: Math.hypot(x - P.x, z - P.z), clearance };
}

// 在 [lo, hi] 之間找 f(x) = 0（f 遞增）。Illinois 法：用前兩點連線估下一點，比二分法快很多，又保證不會跑出範圍
// f(lo) 和 f(hi) 同號時（目標做不到）回傳比較接近的那一端
function findRoot(f, lo, hi, tol, maxIter = 30) {
  let flo = f(lo), fhi = f(hi);
  if (flo >= 0) return lo;
  if (fhi <= 0) return hi;
  let side = 0;
  for (let i = 0; i < maxIter; i++) {
    const x = (lo * fhi - hi * flo) / (fhi - flo);
    const fx = f(x);
    if (Math.abs(fx) < tol) return x;
    if (fx < 0) {
      lo = x; flo = fx;
      if (side === -1) fhi /= 2;
      side = -1;
    } else {
      hi = x; fhi = fx;
      if (side === 1) flo /= 2;
      side = 1;
    }
  }
  return (lo + hi) / 2;
}

// 給定擊球點、目標落點、想要的過網高度，反推出擊球速度
// 外層找仰角（讓過網高度剛好），內層找球速（讓落點距離剛好）
export function solveShot(P, T, clearance, magnus) {
  const dx = T.x - P.x, dz = T.z - P.z;
  const D = Math.hypot(dx, dz);
  const ux = dx / D, uz = dz / D;

  const speedFor = (theta) => findRoot((sp) => flight(P, ux, uz, sp, theta, magnus).dist - D, 2, 75, 0.01);
  const theta = findRoot((th) => flight(P, ux, uz, speedFor(th), th, magnus).clearance - clearance, -0.35, 1.25, 0.005);
  const speed = speedFor(theta);
  return {
    x: ux * speed * Math.cos(theta),
    y: speed * Math.sin(theta),
    z: uz * speed * Math.cos(theta),
  };
}

// 固定球速，反推仰角讓球落在 T（高壓殺球用：從高處往下砸，球速要快）
// 做不到（例如會掛網）就回傳 null，讓呼叫的人改用一般算法
export function solveAtSpeed(P, T, speed, magnus) {
  const dx = T.x - P.x, dz = T.z - P.z;
  const D = Math.hypot(dx, dz);
  const ux = dx / D, uz = dz / D;
  // 往下打的角度越大，落點越近：在 -0.8 ~ 0.3 弧度之間找讓落點剛好的角度
  const theta = findRoot((th) => flight(P, ux, uz, speed, th, magnus).dist - D, -0.8, 0.3, 0.02);
  const f = flight(P, ux, uz, speed, theta, magnus);
  if (Math.abs(f.dist - D) > 0.3 || f.clearance < 0.05) return null;
  return { x: ux * speed * Math.cos(theta), y: speed * Math.sin(theta), z: uz * speed * Math.cos(theta) };
}

export function gradeTiming(tval) {
  if (Math.abs(tval) < PERFECT_TIMING) return 'perfect';
  return tval > 0 ? 'early' : 'late';
}

function gauss(rand) {
  const u = Math.max(rand(), 1e-9), v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

// side：擊球的人在哪一邊。aim 用擊球者自己的角度：x 正 = 往他的右邊，y 正 = 打深
// tval：時機，正 = 太早，負 = 太晚
// forehand：正拍（球在擊球者右邊）
// 來回球的瞄準點（沒有誤差）：aim.x 正 = 往擊球者右邊，aim.y 正 = 打深、負 = 打短
export function shotAimPoint(side, type, aim) {
  const sp = SHOTS[type];
  const toward = side === 'near' ? -1 : 1; // 對面場地的 z 方向
  const right = side === 'near' ? 1 : -1; // 擊球者右手邊的 x 方向
  const depth = aim.y >= 0 ? sp.depth + aim.y * 1.0 : sp.depth + aim.y * 3.2;
  // 打短的時候可以拉更大的角度（短斜線，落點貼近邊線、很刁鑽）；打深最多到離邊線約 1.2 m
  const wide = 2.9 + 0.8 * Math.min(1, Math.max(0, -aim.y / 0.6));
  return { x: right * aim.x * wide, z: toward * depth };
}

export function planShot({ side, type, aim, tval, forehand, stretch = 0, control = 1, rand = Math.random }) {
  const sp = SHOTS[type];
  const right = side === 'near' ? 1 : -1;
  const aimPt = shotAimPoint(side, type, aim);
  // 太早會拉成斜線、太晚會推成直線；正拍反拍方向相反
  const timingShift = (forehand ? -1 : 1) * tval * TIMING_SHIFT;

  // 時機誤差主要讓球變長或掛網，左右方向只受一點影響（方向盡量照玩家瞄的）
  const t = Math.abs(tval) ** 1.5;
  const sideErr = (sp.scatter * (0.6 + 0.6 * t + stretch)) / control;
  const depthErr = (sp.scatter * (1 + SHOT_ERROR.depth * t + stretch) * 1.3) / control;
  const tx = aimPt.x + right * timingShift + gauss(rand) * sideErr;
  const tz = aimPt.z + Math.sign(aimPt.z) * gauss(rand) * depthErr;

  // 時機不好時，過網高度可能不夠而掛網
  const bad = Math.max(0, Math.abs(tval) - SHOT_ERROR.netFrom);
  const clearance = sp.clearance + gauss(rand) * 0.08 - bad * SHOT_ERROR.net * rand();

  return { target: { x: tx, z: tz }, clearance, magnus: sp.magnus, bounce: sp.bounce };
}

// 發球瞄準點（沒有誤差）：box = 對角的發球區
// aim.x：-1 ~ 1，正 = 往發球者右邊；aim.y：-1 ~ 1，正 = 發深、負 = 發短
export function serveAimPoint(side, aim, box) {
  const toward = side === 'near' ? -1 : 1;
  const right = side === 'near' ? 1 : -1;
  const cx = (box.x0 + box.x1) / 2, hw = (box.x1 - box.x0) / 2;
  const depth = aim.y >= 0
    ? SERVE.boxDepth + aim.y * (SERVE.aimDeep - SERVE.boxDepth)
    : SERVE.boxDepth + aim.y * (SERVE.boxDepth - SERVE.aimShort);
  return { x: cx + right * aim.x * (hw - SERVE.aimSideMargin), z: toward * depth };
}

// 發球落點 = 瞄準點 + 誤差；誤差大小主要看時機（tval：0 = 完美，±1 = 最差）
export function planServe({ side, type, aim, tval, box, control = 1, rand = Math.random }) {
  const sp = SERVES[type];
  const right = side === 'near' ? 1 : -1;
  const aimPt = serveAimPoint(side, aim, box);
  const err = (sp.scatter + sp.timingScatter * Math.abs(tval) ** 1.3) / control;
  // 太早打會偏右、太晚偏左（從發球者看）
  const tx = aimPt.x + right * tval * 0.5 + gauss(rand) * err * 0.7;
  const tz = aimPt.z + Math.sign(aimPt.z) * gauss(rand) * err;
  const bad = Math.max(0, Math.abs(tval) - 0.5);
  const clearance = sp.clearance + gauss(rand) * 0.04 - bad * 1.0 * rand();
  return {
    target: { x: tx, z: tz }, clearance, magnus: sp.magnus, bounce: sp.bounce,
    sideAcc: -right * sp.sideAcc,
  };
}
