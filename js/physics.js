import { BALL, COURT, DT, GRAVITY } from './config.js';

export function netHeightAt(x) {
  const t = Math.min(Math.abs(x) / COURT.netPostX, 1);
  return COURT.netCenterHeight + (COURT.netPostHeight - COURT.netCenterHeight) * t;
}

export function createBall() {
  return {
    p: { x: 0, y: 1, z: 0 },
    v: { x: 0, y: 0, z: 0 },
    magnus: 0,
    sideAcc: 0,
    bounceMod: { e: 0, f: 0 },
    spinLife: 1,
    rolling: false,
  };
}

export function cloneBall(b) {
  return {
    p: { ...b.p },
    v: { ...b.v },
    magnus: b.magnus,
    sideAcc: b.sideAcc,
    bounceMod: { ...b.bounceMod },
    spinLife: b.spinLife,
    rolling: b.rolling,
  };
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// 前進一個時間步，碰到網子或落地時把事件放進 events
export function stepBall(ball, surface, events, dt = DT) {
  const { p, v } = ball;
  const speed = Math.hypot(v.x, v.y, v.z);
  const k = BALL.dragK * speed;

  v.x += ((ball.rolling ? 0 : ball.sideAcc * ball.spinLife) - k * v.x) * dt;
  v.z -= k * v.z * dt;
  if (!ball.rolling) v.y += (-GRAVITY + ball.magnus * ball.spinLife - k * v.y) * dt;

  const px = p.x, py = p.y, pz = p.z;
  p.x += v.x * dt;
  p.y += v.y * dt;
  p.z += v.z * dt;

  // 網子：球從一邊穿到另一邊時，檢查穿過那一刻的高度
  if (pz !== 0 && (pz > 0) !== (p.z > 0)) {
    const t = pz / (pz - p.z);
    const cx = px + (p.x - px) * t;
    const cy = py + (p.y - py) * t;
    if (Math.abs(cx) <= COURT.netPostX && cy - BALL.radius < netHeightAt(cx)) {
      p.z = Math.sign(pz) * BALL.radius * 2;
      v.z = -v.z * 0.08;
      v.x *= 0.3;
      v.y = Math.min(v.y, 0) * 0.3;
      events?.push({ type: 'net', x: cx, y: cy });
    }
  }

  if (ball.rolling) {
    p.y = BALL.radius;
    const roll = Math.max(0, 1 - 1.5 * dt);
    v.x *= roll;
    v.z *= roll;
    return;
  }

  if (p.y < BALL.radius && v.y < 0) {
    // 球在這一步中間碰到地面：用內插算出真正的接觸點，判界內外才準
    const t = py > BALL.radius ? (py - BALL.radius) / (py - p.y) : 0;
    const hitX = px + (p.x - px) * t;
    const hitZ = pz + (p.z - pz) * t;
    p.y = BALL.radius;
    const e = clamp(surface.restitution + ball.bounceMod.e * ball.spinLife, 0.3, 0.95);
    const f = clamp(surface.friction + ball.bounceMod.f * ball.spinLife, 0.3, 0.95);
    const impact = -v.y;
    v.y = impact * e;
    v.x *= f;
    v.z *= f;
    ball.spinLife *= 0.5;
    if (v.y < 0.5) {
      v.y = 0;
      ball.rolling = true;
    }
    events?.push({ type: 'bounce', x: hitX, z: hitZ, impact });
  }
}

// 預測球接下來的軌跡（不會改到原本的球）
// 回傳每一步的位置、速度、目前為止落地幾次
export function predict(ball, surface, duration, startTime = 0) {
  const b = cloneBall(ball);
  const samples = [];
  const events = [];
  let bounces = 0;
  let netHit = false;
  const steps = Math.ceil(duration / DT);
  for (let i = 1; i <= steps; i++) {
    events.length = 0;
    stepBall(b, surface, events);
    for (const e of events) {
      if (e.type === 'bounce') bounces++;
      if (e.type === 'net') netHit = true;
    }
    samples.push({
      t: startTime + i * DT,
      x: b.p.x, y: b.p.y, z: b.p.z,
      vx: b.v.x, vy: b.v.y, vz: b.v.z,
      bounces,
      netHit,
    });
    if (bounces >= 2) break;
  }
  return samples;
}

// 預測裡第一次落地的位置
export function firstBounce(samples) {
  for (let i = 0; i < samples.length; i++) {
    if (samples[i].bounces >= 1) return samples[i];
  }
  return null;
}
