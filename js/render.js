import * as THREE from '../vendor/three.module.js';
import { BALL, CAMERA, COURT, DIVE, PLAYER, SERVE } from './config.js';
import { netHeightAt } from './physics.js';
import { facing, inReach, reachHeight, relBall, tossIdeal } from './game.js';
import { cloneMatch, pointWon } from './score.js';
import { serveAimPoint, shotAimPoint } from './shots.js';
import { VENUES, swingStyle } from './roster.js';
import { QUALITY, pixelRatioFor } from './quality.js';
import { ARM_LEN, SHOULDER, SWEET, buildPlayer, legDrop } from './figure.js';
import { createVenue } from './scenery.js';
import { createPost } from './post.js';
import { buildAthlete, buildBystander, buildPro, loadAthletes, loadProAthletes, updateAthlete } from './athlete.js';
import { STR } from './strings.js';

const COLORS = {
  surround: 0x23477a,
  court: 0x3a6db3,
  line: 0xf4f6f8,
  net: 0x1a1d22,
  ball: 0xdff24a,
  stands: 0x3b4658,
  landing: 0xffb020,
};

// 網球貼圖：毛絨的黃綠色＋白色彎曲接縫
function ballTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#d4ec3c';
  ctx.fillRect(0, 0, 256, 128);
  for (let i = 0; i < 4000; i++) {
    ctx.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,200' : '120,140,20'},0.25)`;
    ctx.fillRect(Math.random() * 256, Math.random() * 128, 1.5, 1.5);
  }
  ctx.strokeStyle = '#f2f6dc';
  ctx.lineWidth = 5;
  ctx.beginPath();
  for (let u = 0; u <= 256; u += 2) {
    const v = 64 + 34 * Math.sin((u / 256) * Math.PI * 4);
    if (u === 0) ctx.moveTo(u, v); else ctx.lineTo(u, v);
  }
  ctx.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// 從肩膀指向某個點（球員自己的座標：x 右、y 上、-z 前）的手臂角度
// bodyYaw = 整個人轉了多少（右肩跟著轉，手臂要從轉過的肩膀算方向）
function aimArm(rel, bodyYaw = 0) {
  const dx = rel.lateral - SHOULDER.x * Math.cos(bodyYaw), dy = rel.height - SHOULDER.y, dz = -rel.front + SHOULDER.x * Math.sin(bodyYaw);
  const yaw = Math.atan2(-dz, dx);
  const pitch = Math.atan2(dy, Math.hypot(dx, dz));
  const dist = Math.hypot(dx, dy, dz);
  return { yaw, pitch, dist, dir: { x: dx, z: dz } };
}

const smooth = (t) => t * t * (3 - 2 * t);
const lerp = (a, b, t) => a + (b - a) * t;

// 一般揮拍：準備（拉拍）→ 碰球（對準球）→ 收拍
// 上旋由下往上、切球由上往下、挑高球往上收
const SWING_SHAPE = {
  flat: { pitchIn: 0.05, pitchOut: 0.25 },
  topspin: { pitchIn: -0.35, pitchOut: 0.95 },
  slice: { pitchIn: 0.55, pitchOut: -0.35 },
  lob: { pitchIn: -0.45, pitchOut: 1.25 },
  // 高壓殺球：由上往下砸
  smash: { pitchIn: 0.9, pitchOut: -1.3, sweep: 0.7 },
  // 吊網小球：拍子小小地往下切、幾乎不收拍（sweep = 揮拍幅度）
  drop: { pitchIn: 0.4, pitchOut: -0.15, sweep: 0.4 },
};

// 寫實人物：球在身體後面（打太晚）或太前面時，整個人轉過去對著球，不要手往後伸
const IDEAL_ANGLE = { fh: Math.atan2(PLAYER.idealFront, 0.7), bh: Math.atan2(PLAYER.idealFront, -0.7) };
function swingBodyYaw(target, forehand) {
  let d = Math.atan2(target.front, target.lateral) - (forehand ? IDEAL_ANGLE.fh : IDEAL_ANGLE.bh);
  d = Math.atan2(Math.sin(d), Math.cos(d));
  return Math.max(-1.3, Math.min(1.3, d * 0.75));
}

// style：球員的揮拍風格（roster.js swingStyle：引拍、收拍幅度）
function rallySwingPose(swing, athlete = false, style = null) {
  const target = swing.contact || swing.guess || { front: PLAYER.idealFront, lateral: swing.forehand ? 0.7 : -0.7, height: 0.95 };
  const bodyYaw = athlete ? swingBodyYaw(target, swing.forehand) : 0;
  const c = aimArm(target, bodyYaw);
  // 擊球點很高（game.js 會變成殺球）：用殺球的動作，不管按的是哪種球
  const smashing = target.height > PLAYER.smashFrom;
  const shape = SWING_SHAPE[smashing ? 'smash' : swing.type] || SWING_SHAPE.flat;
  const fh = swing.forehand;
  const sweep = shape.sweep ?? 1;
  const yawBack = c.yaw + (fh ? -2.1 : 1.9) * sweep * (style?.backswing ?? 1);
  const yawEnd = c.yaw + (fh ? 2.0 : -1.8) * sweep * (style?.finish ?? 1);
  const tc = swing.contactT ?? PLAYER.swingLead;
  let yaw, pitch;
  if (swing.t < tc) {
    const k = smooth(Math.min(1, swing.t / tc)) ** 1.4; // 越接近碰球越快
    yaw = lerp(yawBack, c.yaw, k);
    pitch = lerp(c.pitch + shape.pitchIn, c.pitch, k);
  } else {
    const k = smooth(Math.min(1, (swing.t - tc) / Math.max(0.05, PLAYER.swingDuration - tc)));
    yaw = lerp(c.yaw, yawEnd, k);
    pitch = lerp(c.pitch, c.pitch + shape.pitchOut, k);
  }
  // 碰球前後身體往球的方向伸，讓拍面真的碰到球
  const w = Math.exp(-(((swing.t - tc) / 0.14) ** 2));
  const reach = Math.max(-0.15, Math.min(0.9, c.dist - SWEET)) * w;
  const len = Math.hypot(c.dir.x, c.dir.z) || 1;
  const crouch = Math.max(0, 0.75 - target.height) * 0.55 * w;
  // 手肘：引拍時彎、碰球時打直、收拍時往後繞過肩膀
  const before = swing.t < tc;
  const kb = smooth(Math.min(1, swing.t / tc)), ka = smooth(Math.min(1, Math.max(0, swing.t - tc) / Math.max(0.05, PLAYER.swingDuration - tc)));
  const elbow = before ? 0.75 * (1 - kb) : 1.7 * ka;
  const fold = before ? [0, 1, 0.3] : [0, 0.6, 0.8];
  // 正拍：左手引拍時指向來球，收拍時收到胸前；雙手反拍：左手跟著一起握拍
  const left = fh
    ? (before ? { leftYaw: lerp(c.yaw + 0.9, c.yaw + 0.5, kb), leftPitch: -0.15, leftElbow: 0.3 } : { leftYaw: lerp(c.yaw + 0.5, 1.9, ka), leftPitch: lerp(-0.15, -0.7, ka), leftElbow: lerp(0.3, 1.3, ka) })
    : { leftYaw: yaw + 0.12, leftPitch: pitch, leftElbow: elbow * 0.9 };
  return {
    yaw, pitch, elbow, fold, bodyYaw,
    hit: athlete ? { lateral: target.lateral, height: target.height, front: target.front, w: Math.exp(-(((swing.t - tc) / 0.06) ** 2)) } : null,
    torsoYaw: (yaw - c.yaw) * 0.35 + (fh ? 0.15 : -0.15),
    // 殺球：跳起來搆高球（最多 0.35 m）
    lean: { x: (c.dir.x / len) * reach, z: (c.dir.z / len) * reach, y: smashing ? Math.min(0.35, (target.height - 2.2) * 0.6) * w : -crouch },
    ...left,
  };
}

// 發球：側身站 → 拋球時架拍（Trophy）→ 揮拍時球拍先掉到背後再往上打 → 收拍到左邊
// Trophy：上臂往側後方平舉、手肘彎、球拍朝上（elbow、fold 只有寫實人物用得到）
const TROPHY_BENT = { yaw: -0.9, pitch: 0.2, elbow: 1.5 };
const SERVE_SIDE = -0.9; // 發球時上半身側轉
// 寫實人物：側轉大部分由整個人（腳）轉，上半身只再多扭一點；揮拍時轉回正面
const SERVE_BODY = -0.7;

function servePose(p, g, athlete = false) {
  const pose = servePoseRaw(p, g);
  if (!athlete) return pose;
  const k = p.swing ? Math.min(1, p.swing.t / (p.swing.contactT ?? SERVE.lead)) : 0;
  const bodyYaw = p.swing && p.swing.t > (p.swing.contactT ?? SERVE.lead)
    ? 0.3 * smooth(Math.min(1, (p.swing.t - (p.swing.contactT ?? SERVE.lead)) / 0.3))
    : lerp(SERVE_BODY, 0, smooth(k));
  pose.bodyYaw = bodyYaw;
  pose.torsoYaw -= bodyYaw;
  // 碰球那一刻：拍面中心對準球
  if (p.swing) {
    const s = p.swing, tc = s.contactT ?? SERVE.lead;
    const target = s.contact || s.guess;
    if (target) pose.hit = { lateral: target.lateral, height: target.height, front: target.front, w: Math.exp(-(((s.t - tc) / 0.05) ** 2)) };
  }
  return pose;
}

// 發球前拍球（2026-11-30 使用者：跟職業選手一樣，發球前用手拍球三下）：只改畫面，物理不變
// 站好 0.5 秒後開始，左手往下拍、球落地彈回手上，一下 0.55 秒、拍三下；之後拿著球準備拋
// 回傳 { pos: 畫面上球的位置, k: 這一下進行到哪（0～1）, i: 第幾下 } 或 null
const BOUNCE = { start: 0.5, each: 0.55, count: 3, front: 0.32, side: -0.08 };
export function serveBounce(p, g) {
  if (g.phase !== 'serve' || p.swing || p.side !== g.server || g.practice?.kind === 'rally' || g.walking) return null;
  // 從走到定位、站好那一刻開始算
  const t = g.phaseTime - (g.readyAt || 0) - BOUNCE.start;
  if (t < 0 || t >= BOUNCE.each * BOUNCE.count) return null;
  const i = Math.floor(t / BOUNCE.each), k = (t - i * BOUNCE.each) / BOUNCE.each;
  const f = facing(p.side), hand = g.ball.p;
  // 球落在身體前面一點；落地那一刻最尖（真的彈起來），在手上那段比較圓
  const ground = BALL.radius;
  const drop = Math.abs(2 * k - 1) ** 1.25;
  const out = 1 - drop; // 0 = 在手上、1 = 在地上
  return {
    i, k,
    pos: {
      x: hand.x + f.right * (p.hand || 1) * BOUNCE.side * out,
      y: ground + (hand.y - ground) * drop,
      z: hand.z + f.front * BOUNCE.front * out,
    },
  };
}

function servePoseRaw(p, g) {
  if (g.phase === 'serve' && !p.swing) {
    const bounce = serveBounce(p, g);
    const pose = {
      yaw: -0.2, pitch: -0.9, torsoYaw: SERVE_SIDE, lean: { x: 0, z: 0, y: 0 }, leftYaw: 1.4, leftPitch: -0.6, elbow: 0.2, fold: [0, 1, -0.5],
      leftHit: { ...relBall(p, g.ball.p), w: 1 }, // 左手拿著球
    };
    if (bounce) {
      // 拍球：手往下推、球在手附近時跟著球；身體微微前傾、膝蓋跟著節奏彎
      const push = Math.sin(Math.PI * bounce.k);
      const hand = relBall(p, g.ball.p);
      const near = Math.max(0, 1 - Math.abs(2 * bounce.k - 1) * 2.2); // 球離手很遠時手不追
      const ballRel = relBall(p, bounce.pos);
      pose.leftHit = {
        front: lerp(hand.front + 0.1 * push, ballRel.front, 1 - near),
        lateral: hand.lateral,
        height: Math.max(hand.height - 0.28, lerp(hand.height - 0.18 * push, ballRel.height, 1 - near)),
        w: 1,
      };
      pose.lean = { x: 0, z: 0, y: -0.06 - 0.04 * push };
      pose.torsoYaw = SERVE_SIDE * 0.6;
    }
    return pose;
  }
  if (!p.swing) {
    // 拋球中：左手往上送球（球離手前手跟著球），右手慢慢架到 Trophy 位置，膝蓋往下蹲
    const k = smooth(Math.min(1, g.tossTime / 0.45));
    return {
      yaw: lerp(-0.2, TROPHY_BENT.yaw, k), pitch: lerp(-0.9, TROPHY_BENT.pitch, k), elbow: lerp(0.2, TROPHY_BENT.elbow, k), fold: [0, 1, 0],
      torsoYaw: SERVE_SIDE, lean: { x: 0, z: 0, y: -0.14 * k },
      leftYaw: 1.4, leftPitch: lerp(-0.6, 1.35, Math.min(1, g.tossTime / 0.25)),
      leftHit: { ...relBall(p, g.ball.p), w: Math.max(0, 1 - g.tossTime / 0.18) },
    };
  }
  const s = p.swing;
  const target = s.contact || s.guess || { front: 0.35, lateral: 0.25, height: 2.8 };
  const c = aimArm(target);
  const tc = s.contactT ?? SERVE.lead;
  let yaw, pitch, torsoYaw, elbow, fold, jump = 0;
  if (s.t < tc) {
    const k = s.t / tc;
    if (k < 0.45) {
      // 球拍掉到背後：手肘抬高、前臂往後倒
      const m = smooth(k / 0.45);
      yaw = TROPHY_BENT.yaw;
      pitch = lerp(TROPHY_BENT.pitch, 0.55, m);
      elbow = lerp(TROPHY_BENT.elbow, 2.3, m);
      fold = [0, 1 - m, m];
    } else {
      // 往上揮向球，手臂伸直
      const m = smooth((k - 0.45) / 0.55);
      yaw = lerp(TROPHY_BENT.yaw, c.yaw, m);
      pitch = lerp(0.55, c.pitch, m);
      elbow = lerp(2.3, 0, Math.min(1, m * 1.15));
      fold = [0, 0, 1];
    }
    torsoYaw = lerp(SERVE_SIDE, 0, smooth(k));
    jump = 0.38 * smooth(k) ** 2; // 往上跳，碰球時最高
  } else {
    const k = smooth(Math.min(1, (s.t - tc) / Math.max(0.05, PLAYER.swingDuration - tc)));
    yaw = lerp(c.yaw, c.yaw + 1.6, k);
    pitch = lerp(c.pitch, -0.9, k);
    elbow = 0.6 * k;
    fold = [0, 0.5, 0.8];
    torsoYaw = lerp(0, 0.45, k);
    jump = 0.38 * (1 - k);
  }
  return {
    yaw, pitch, elbow, fold, torsoYaw, lean: { x: 0, z: 0, y: jump },
    leftYaw: 1.5, leftPitch: lerp(1.35, -0.6, Math.min(1, s.t / 0.3)), leftElbow: lerp(0, 1.2, Math.min(1, s.t / 0.4)),
  };
}

// 寫實人物沒在揮拍時：球往自己這邊飛來，過網後就先轉肩、把球拍往後拉（引拍），
// 揮拍時接著往前揮，看起來是一個連續的動作
const lerpPose = (a, b, k) => {
  const out = { ...b };
  for (const key of ['yaw', 'pitch', 'elbow', 'leftYaw', 'leftPitch', 'leftElbow', 'torsoYaw', 'bodyYaw', 'wrist']) out[key] = lerp(a[key] ?? 0, b[key] ?? 0, k);
  out.fold = (a.fold || [0, 1, 0]).map((v, i) => lerp(v, (b.fold || [0, 1, 0])[i], k));
  out.lean = { x: 0, z: 0, y: 0 };
  out.hit = null;
  return out;
};
function preparePose(p, g) {
  const ready = { ...READY, ...READY.athlete };
  if (g.phase !== 'rally' || !g.prediction || !g.rally || g.rally.lastHitter === p.side) return ready;
  const q = g.prediction.find((pt) => relBall(p, pt).front <= PLAYER.idealFront);
  if (!q) return ready;
  const left = q.t - g.time;
  // 早準備的球員（style.prep 大）早一點開始引拍
  const style = swingStyle(p.entry);
  const prep = smooth(Math.max(0, Math.min(1, (0.9 * style.prep - left) / 0.55)));
  if (prep <= 0) return ready;
  const rel = relBall(p, q);
  const back = rallySwingPose({ t: 0, contactT: PLAYER.swingLead, forehand: rel.lateral >= 0, guess: rel, type: 'topspin' }, true, style);
  // prep：Mixamo 球員的下半身跟著轉身、蓄力（athlete.js 揮擊動作）
  return { ...lerpPose(ready, back, prep * 0.85), prep: { k: prep, forehand: rel.lateral >= 0 } };
}

// 左手球員：照右手算好的姿勢左右鏡像（手臂方向 x 反過來 = yaw 變成 π − yaw；轉身、傾斜、擊球點的左右也反過來）
function mirrorPose(p) {
  const m = { ...p, torsoYaw: -(p.torsoYaw || 0) };
  if (p.yaw !== undefined) m.yaw = Math.PI - p.yaw;
  if (p.leftYaw !== undefined) m.leftYaw = Math.PI - p.leftYaw;
  if (p.bodyYaw) m.bodyYaw = -p.bodyYaw;
  if (p.lean) m.lean = { ...p.lean, x: -p.lean.x };
  if (p.fold) m.fold = [-p.fold[0], p.fold[1], p.fold[2]];
  if (p.hit) m.hit = { ...p.hit, lateral: -p.hit.lateral };
  if (p.leftHit) m.leftHit = { ...p.leftHit, lateral: -p.leftHit.lateral };
  return m;
}

// 準備姿勢：球拍握在身體前面、拍頭朝上，左手扶著拍喉（wrist = 手腕把球拍往上翹）
const READY = {
  yaw: 1.85, pitch: -0.85, torsoYaw: 0, lean: { x: 0, z: 0, y: 0 }, leftYaw: 1.15, leftPitch: -0.7, wrist: 1.25,
  // 寫實人物：上臂往下、手肘彎、前臂往前（程式畫的球員不看這幾個）
  athlete: { yaw: 1.75, pitch: -1.15, elbow: 1.0, fold: [0, 0.3, -1], leftYaw: 1.3, leftPitch: -1.15, leftElbow: 1.0, wrist: 0.75 },
};

// ---------- 畫面 ----------
export function createRenderer(container) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  container.appendChild(renderer.domElement);
  const post = createPost(renderer);
  

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x8fb4d9);
  scene.fog = new THREE.Fog(0x8fb4d9, 45, 90);

  // 天空：由上往下的漸層（頭頂深、地平線亮），不受霧影響
  const skyUniforms = { top: { value: new THREE.Color(0x4f86c6) }, horizon: { value: new THREE.Color(0xc9ddf0) }, clouds: { value: 1 } };
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(160, 32, 16),
    new THREE.ShaderMaterial({
      uniforms: skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: 'varying vec3 vPos; void main() { vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      // 白天加上程式產生的雲（fbm 雜訊），越靠近地平線越淡
      fragmentShader: `
        uniform vec3 top; uniform vec3 horizon; uniform float clouds; varying vec3 vPos;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
        }
        float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; } return v; }
        void main() {
          vec3 d = normalize(vPos);
          float h = clamp(d.y, 0.0, 1.0);
          vec3 c = mix(horizon, top, pow(h, 0.6));
          vec2 uv = d.xz / (d.y + 0.12) * 0.9;
          float n = fbm(uv + vec2(3.7, 1.3));
          float cl = smoothstep(0.5, 0.78, n) * clouds * smoothstep(0.03, 0.25, d.y);
          vec3 cloud = mix(vec3(0.78, 0.82, 0.88), vec3(1.0), smoothstep(0.5, 0.9, n));
          // 顏色是照螢幕上看到的樣子調的：先換回線性，再跟其他東西一樣做色調映射（有沒有後製都一致）
          gl_FragColor = vec4(pow(mix(c, cloud, cl * 0.85), vec3(2.2)) * 1.3, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  scene.add(sky);

  const hemi = new THREE.HemisphereLight(0xdfe9ff, 0x3a4a5a, 0.9);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff3e0, 2.4);
  // 太陽偏低一點：影子拉長，立體感比較好
  sun.position.set(-24, 36, 12);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  // 陰影範圍包含看台和屋簷：屋簷的影子會落在觀眾身上
  sc.left = -34; sc.right = 34; sc.top = 36; sc.bottom = -26; sc.near = 5; sc.far = 120;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  scene.add(sun);
  if (new URLSearchParams(location.search).has('debug')) Object.assign(globalThis, { __post: post, __sun: sun, __renderer: renderer, __scene: scene });

  // 畫質：解析度和陰影（QUALITY 在 quality.js）
  let tier = 'high';
  let realPeople = true;
  function setQuality(t) {
    const q = QUALITY[t];
    if (!q) return;
    tier = t;
    renderer.setPixelRatio(pixelRatioFor(t, container.clientWidth, container.clientHeight, devicePixelRatio));
    sun.castShadow = q.shadows;
    // 影子範圍：一般包含看台（屋簷影子落在觀眾身上）；shadowNear 只包球場，小張的影子圖也夠清楚
    Object.assign(sc, q.shadowNear ? { left: -13, right: 13, top: 20, bottom: -16 } : { left: -34, right: 34, top: 36, bottom: -26 });
    sc.updateProjectionMatrix();
    post.enabled = q.post;
    realPeople = q.people !== false;
    showPeople();
    venue.crowd.setFraction(q.crowd);
    if (sun.shadow.mapSize.x !== q.shadowSize) {
      sun.shadow.mapSize.set(q.shadowSize, q.shadowSize);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    }
    resize();
  }

  const venue = createVenue(scene, renderer);
  if (new URLSearchParams(location.search).has('debug')) Object.assign(globalThis, { __venue: venue, __setQuality: (t) => setQuality(t), __applyVenue: (id, night) => applyVenue(id, night) });

  // 夜賽：四角燈架的位置（腳下四道淡影子照這個方向）。燈光本身用兩盞平行光代替：
  // 四盞 SpotLight 每個像素都要多算四次，實測夜賽掉約 7 fps；平行光＋天空光照起來差不多均勻
  const floodlights = [[-14, -20], [14, -20], [-14, 20], [14, 20]].map(([x, z]) => new THREE.Vector3(x, 18, z));
  const nightFill = new THREE.DirectionalLight(0xf4f0ff, 0.9);
  nightFill.position.set(20, 22, -14);
  scene.add(nightFill); // 白天亮度設 0（不切 visible：燈的數量一變，所有 shader 都要重新編譯）

  // night：這場是不是夜賽（每座場館都可以選白天或夜晚）
  const NIGHT_SKY = 0x0d1424;
  let isNight = false;
  function applyVenue(id, night = VENUES[id].night, boardName = null) {
    const v = VENUES[id];
    const sky = night ? (v.night ? v.sky : NIGHT_SKY) : (v.night ? VENUES.summer.sky : v.sky);
    scene.background = new THREE.Color(sky);
    scene.fog = new THREE.Fog(sky, 60, 140);
    // 天空漸層：白天頭頂比場館設定的顏色深一點、地平線亮一點；夜賽整片深色
    const base = new THREE.Color(sky);
    skyUniforms.top.value.copy(base).multiplyScalar(night ? 0.7 : 0.62);
    skyUniforms.clouds.value = night ? 0 : 1;
    skyUniforms.horizon.value.copy(base).lerp(new THREE.Color(night ? 0x1c2638 : 0xffffff), night ? 0.3 : 0.45);
    venue.apply(v, { top: skyUniforms.top.value.clone(), horizon: skyUniforms.horizon.value.clone(), night, name: boardName || STR.venues[id]?.en || STR.venues[id]?.name || '' });
    hemi.intensity = night ? 0.55 : 0.25;
    sun.intensity = night ? 1.6 : 3.4;
    sun.color.set(night ? 0xeef0ff : 0xfff0dc);
    nightFill.intensity = night ? 0.9 : 0;
    isNight = night;
    renderer.toneMappingExposure = night ? 1.05 : 1.08;
    post.grade({ night });
  }

  const flatMat = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false });
  const onGround = (mesh, y = 0.01) => { mesh.rotation.x = -Math.PI / 2; mesh.position.y = y; scene.add(mesh); return mesh; };

  // 腳下的接觸陰影：一團柔和的暗影讓人「站在地上」；夜賽再加四道往外散的淡影子（四角燈架各一道）
  // 燈架的 SpotLight 不投真的陰影（太吃效能），用這個代替
  const softTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d');
    const gr = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(0,0,0,1)');
    gr.addColorStop(0.5, 'rgba(0,0,0,0.45)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gr;
    ctx.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  })();
  const shadowMat = (opacity) => new THREE.MeshBasicMaterial({ map: softTex, transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const footShadow = () => {
    const contact = onGround(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), shadowMat(0.45)), 0.012);
    const spokes = floodlights.map(() => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), shadowMat(0.16));
      m.rotation.order = 'YXZ';
      return onGround(m, 0.011);
    });
    return {
      update(view, p) {
        if (!view) return;
        // 跳起來（發球）時影子變淡變小
        const lift = view.body?.position.y || 0;
        const k = Math.max(0.3, 1 - lift * 1.5);
        contact.position.set(p.pos.x, 0.012, p.pos.z);
        contact.scale.set(0.9 * k + 0.2, 0.9 * k + 0.2, 1);
        contact.material.opacity = (isNight ? 0.65 : 0.4) * k;
        spokes.forEach((m, i) => {
          m.visible = isNight;
          if (!isNight) return;
          const L = floodlights[i];
          const dx = p.pos.x - L.x, dz = p.pos.z - L.z;
          m.position.set(p.pos.x, 0.011, p.pos.z);
          m.rotation.set(-Math.PI / 2, Math.atan2(-dx, -dz), 0);
          m.scale.set(0.45, 1.6, 1);
          m.material.opacity = 0.24 * k;
        });
      },
    };
  };
  const footShadows = { near: footShadow(), far: footShadow() };


  const ball = new THREE.Mesh(
    new THREE.SphereGeometry(BALL.radius, 16, 12),
    new THREE.MeshStandardMaterial({ map: ballTexture(), roughness: 0.85, emissive: 0x2a3600 }),
  );
  ball.castShadow = true;
  scene.add(ball);
  // 快球的拖影：像轉播畫面的動態模糊，從幾格前的位置拉一條越來越淡的半透明光條到球
  const TRAIL = 2; // 拖多長（幾格前的位置；2 格約等於轉播攝影機快門的模糊長度）
  const streak = (() => {
    const c = document.createElement('canvas');
    c.width = 4; c.height = 64;
    const ctx = c.getContext('2d');
    // 貼圖上方 = 光條尾巴（淡）、下方 = 球那一端（亮）
    const gr = ctx.createLinearGradient(0, 0, 0, 64);
    gr.addColorStop(0, '#000');
    gr.addColorStop(1, '#fff');
    ctx.fillStyle = gr;
    ctx.fillRect(0, 0, 4, 64);
    const geo = new THREE.CylinderGeometry(0.35, 1, 1, 12, 1, true).translate(0, 0.5, 0);
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: COLORS.ball, alphaMap: new THREE.CanvasTexture(c), transparent: true, opacity: 0.55, depthWrite: false }));
    m.visible = false;
    scene.add(m);
    return m;
  })();
  const vTo = new THREE.Vector3(), vY = new THREE.Vector3(0, 1, 0);
  const trailPos = [];

  // 加一個比較明顯的影子，方便判斷球的高度
  const blob = onGround(new THREE.Mesh(new THREE.CircleGeometry(0.07, 16), flatMat(0x000000, 0.45)), 0.008);
  const landing = onGround(new THREE.Mesh(new THREE.RingGeometry(0.16, 0.22, 32), flatMat(COLORS.landing, 0.85)));
  // 落點光圈（2026-12-02）：你打的球落地時地上擴散一圈；離邊線／底線 0.6 m 內（犀利）變橘色、圈大一點
  const SHARP_MARGIN = 0.6;
  const hitRings = [0, 1, 2].map(() => {
    const m = onGround(new THREE.Mesh(new THREE.RingGeometry(0.72, 1, 48), flatMat(0xdff24a, 0)), 0.018);
    m.visible = false;
    m.userData.t = 1;
    return m;
  });
  let ringSlot = 0, ringFrom = null, ringBounced = true;
  const spawnHitRing = (x, z, serve) => {
    // 發球看發球區的四條線（邊線、中線、發球線），來回看邊線和底線
    const edge = serve
      ? Math.min(COURT.singlesHalfWidth - Math.abs(x), Math.abs(x), COURT.serviceLine - Math.abs(z))
      : Math.min(COURT.singlesHalfWidth - Math.abs(x), COURT.halfLength - Math.abs(z));
    const inside = edge >= 0 && Math.abs(x) <= COURT.singlesHalfWidth && Math.abs(z) <= COURT.halfLength;
    const sharp = inside && edge < SHARP_MARGIN;
    const m = hitRings[ringSlot++ % hitRings.length];
    m.position.x = x; m.position.z = z;
    m.material.color.setHex(!inside ? 0xffffff : sharp ? 0xff8a3d : 0xdff24a);
    m.userData = { t: 0, size: sharp ? 2.1 : 1.4 };
    m.visible = true;
  };
  const reachRing = onGround(new THREE.Mesh(new THREE.RingGeometry(PLAYER.reachMax - 0.05, PLAYER.reachMax, 48), flatMat(0xffffff, 0.12)), 0.012);

  // 發球瞄準：發球區打亮＋瞄準點
  const boxFill = onGround(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), flatMat(0xdff24a, 0.2)), 0.006);
  const aimGroup = new THREE.Group();
  aimGroup.add(new THREE.Mesh(new THREE.RingGeometry(0.34, 0.46, 40), flatMat(0xffffff, 0.95)));
  aimGroup.add(new THREE.Mesh(new THREE.CircleGeometry(0.12, 24), flatMat(0xffffff, 0.95)));
  for (const r of [0, Math.PI / 2]) {
    const bar = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.06), flatMat(0xffffff, 0.9));
    bar.rotation.z = r;
    aimGroup.add(bar);
  }
  onGround(aimGroup, 0.014);
  // 落點上方的光柱，遠處也看得到
  const aimPillar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.06, 0.06, 1.6, 12, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.45, depthWrite: false }),
  );
  scene.add(aimPillar);

  // 滑擊球搖桿時的瞄準點
  const shotAimMark = new THREE.Group();
  shotAimMark.add(new THREE.Mesh(new THREE.RingGeometry(0.38, 0.52, 40), flatMat(0xdff24a, 0.95)));
  shotAimMark.add(new THREE.Mesh(new THREE.CircleGeometry(0.12, 24), flatMat(0xdff24a, 0.95)));
  onGround(shotAimMark, 0.015);
  const shotAimPillar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.06, 0.06, 1.6, 12, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xdff24a, transparent: true, opacity: 0.5, depthWrite: false }),
  );
  scene.add(shotAimPillar);

  // 來回球的時機提示：中間的小圈是目標，外圈越縮越小，縮到重疊變綠時放開最好
  const cueTarget = onGround(new THREE.Mesh(new THREE.RingGeometry(0.3, 0.36, 40), flatMat(0xffffff, 0.85)), 0.016);
  const cueRing = onGround(new THREE.Mesh(new THREE.RingGeometry(0.92, 1, 48), flatMat(0xffffff, 0.9)), 0.017);
  const CUE_SHOW = 0.8; // 提前幾秒開始顯示
  const CUE_SPEED = 3.2; // 每早一秒外圈大多少公尺

  // 擊球瞬間的閃光
  const flash = new THREE.Mesh(new THREE.RingGeometry(0.04, 0.09, 24), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
  scene.add(flash);
  let flashT = 1, flashGrow = 18, flashLife = 0.15;
  // 擊球手感（2026-12-02 UI 盤點）：你擊球時鏡頭輕震，球越快越明顯；Perfect 震多一點、閃光變黃綠色變大
  let shake = 0;
  const shakeOff = new THREE.Vector3();
  const calmMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Hawk-Eye：球印＋標示
  const mark = onGround(new THREE.Mesh(new THREE.CircleGeometry(1, 32), flatMat(0x7a5a2a, 0.75)), 0.009);
  // 球印大小跟判定一致：球的邊緣碰到線才算界內，所以球印半徑 = 球半徑
  mark.scale.set(BALL.radius, BALL.radius, 1);
  const markBall = new THREE.Mesh(new THREE.SphereGeometry(BALL.radius, 20, 14), new THREE.MeshStandardMaterial({ color: COLORS.ball, roughness: 0.5 }));
  scene.add(markBall);

  const players = {};
  // 寫實人物素材載入完成前（或載入失敗）先用程式畫的球員
  let athleteAssets = null;
  let lastEntries = null;
  // ready：人物素材載入完（或失敗）；自動畫質等這個之後才開始量，不然載入時的卡頓會被當成太慢
  // 球員（Mixamo）和場邊的人（Quaternius）同時下載；球員一好就先換上，場邊的人好了再換
  const playersReady = loadProAthletes().then((pro) => {
    athleteAssets = { ...(athleteAssets || {}), pro };
    if (lastEntries) setPlayers(...lastEntries);
  }).catch((err) => console.warn('Mixamo 人物載入失敗，球員改用原本的人物', err));
  const ready = Promise.all([loadAthletes(), playersReady]).then(([a]) => {
    const hadPro = !!athleteAssets?.pro;
    athleteAssets = { ...a, pro: athleteAssets?.pro || null };
    if (lastEntries && !hadPro) setPlayers(...lastEntries);
    dressPeople(a);
    return warmUp();
  }).catch((err) => console.warn('人物素材載入失敗，改用程式畫的球員', err));
  // 主審、線審、球童換成寫實人物（男女、髮型、膚色輪流）
  function dressPeople(a) {
    const HAIRS = [0x1c1a18, 0x3b2417, 0x6b4a2b, 0x2a1c12, 0x9a9a9a];
    venue.people.forEach((p, i) => {
      const gender = i % 3 === 1 ? 'f' : 'm';
      const sp = p.spec;
      const look = {
        height: 1, skin: sp.skin, hair: HAIRS[i % HAIRS.length], hairStyle: gender === 'f' ? (i % 2 ? 'bun' : 'ponytail') : (i % 2 ? 'buzz' : 'short'),
        shirt: sp.shirt, shorts: sp.pants, shoe: p.kind === 'kid' ? 0xf2f2f2 : 0x22252b,
        longPants: p.kind !== 'kid', noSkirt: true,
        ...(sp.cap !== null ? { gear: 'cap', gearColor: sp.cap } : {}),
      };
      const real = buildBystander(a, look, gender, sp.pose, p.kind === 'umpire' ? 0.42 : 0.5);
      // 不投影子：12 個人的影子要多畫一次蒙皮，太吃效能（場邊的人在畫面上很小）
      real.root.traverse((o) => { if (o.isMesh) o.castShadow = false; });
      p.root.add(real.root);
      p.real = real;
    });
    showPeople();
  }
  // 先編譯好所有 shader（各級畫質會用到的都編：寫實人物和簡單人偶都暫時打開），不然換畫質時會卡一下
  async function warmUp() {
    for (const p of venue.people) { if (p.real) p.real.root.visible = true; p.body.visible = true; }
    try { await post.compile(scene, camera); } catch { /* 不支援非同步編譯的瀏覽器就算了，邊玩邊編 */ }
    showPeople();
  }
  // 低畫質：場邊的人用程式畫的簡單人偶（寫實人物藏起來、也不更新動作）
  function showPeople() {
    for (const p of venue.people) {
      if (!p.real) continue;
      p.real.root.visible = realPeople;
      p.body.visible = !realPeople;
    }
  }
  // 球員：Mixamo 人物（有載入的話）→ Quaternius 寫實人物 → 程式畫的人偶
  const makePlayer = (entry) => (athleteAssets?.pro ? buildPro(athleteAssets, entry.look, entry.gender, !!entry.lefty)
    : athleteAssets ? buildAthlete(athleteAssets, entry.look, entry.gender, !!entry.lefty) : figurePlayer(entry));
  // 程式畫的人偶（素材載入前）：左手球員整個左右翻過來（沒有骨架，直接鏡像就好）
  function figurePlayer(entry) {
    const v = buildPlayer(entry.look, entry.gender);
    if (entry.lefty) {
      v.body.scale.x = -1;
      v.mirror = true;
      v.body.traverse((o) => { if (o.isMesh && o.material) { o.material = o.material.clone(); o.material.side = THREE.DoubleSide; } });
    }
    return v;
  }

  function setPlayers(nearEntry, farEntry) {
    lastEntries = [nearEntry, farEntry];
    for (const side of ['near', 'far']) if (players[side]) scene.remove(players[side].root);
    players.near = makePlayer(nearEntry);
    players.far = makePlayer(farEntry);
    players.far.root.rotation.y = Math.PI;
    if (globalThis.__tennis) globalThis.__tennis.players = players; // 開發用（?debug）
    scene.add(players.near.root, players.far.root);
  }
  // 換一場比賽：場館和兩邊球員
  let current = '';
  // boardName：擋板上的字（世界巡迴賽寫這一站的名字；沒給就寫場館名）
  function setMatch(g, venueId, night = VENUES[venueId].night, boardName = null) {
    const key = `${venueId}|${night}|${boardName}|${g.players.near.entry.id}|${g.players.far.entry.id}`;
    if (key === current) return;
    current = key;
    applyVenue(venueId, night, boardName);
    setPlayers(g.players.near.entry, g.players.far.entry);
  }

  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 200);
  let portrait = false;

  let baseFov = 50, replayShot = null;
  let lastBall = null, lastBallV = null; // 最後畫的球的位置、速度（球童撿球用）
  let lastBounceKey = null; // 發球前拍球：這一下出過聲音了沒
  const hooks = {}; // main.js 設定：onServeBounce(x, z) 拍球落地時出聲音
  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    // 轉方向、改視窗大小時，解析度倍數也照新的大小重算
    renderer.setPixelRatio(pixelRatioFor(tier, w, h, devicePixelRatio));
    renderer.setSize(w, h, false);
    post.setSize(w, h, renderer.getPixelRatio());
    const aspect = w / h;
    // 跟 CSS 的 orientation 判斷一致（正方形算直拿）
    portrait = matchMedia('(orientation: portrait)').matches;
    camera.aspect = aspect;
    // 直拿時要讓左右至少看得到雙打邊線外一點，上下看得到兩邊底線後的球員
    const fitWidth = (2 * Math.atan(Math.tan((17 * Math.PI) / 180) / aspect) * 180) / Math.PI;
    camera.fov = portrait ? Math.min(78, Math.max(CAMERA.portrait.minFov, fitWidth)) : CAMERA.landscape.fov;
    baseFov = camera.fov;
    // 直拿滿版時，下方有提示、時機條，把畫面往上推一點
    // 比較寬扁的手機（iPhone SE 之類）要多推一點，自己的底線才會在畫面約 68% 的地方、不被下面的球種盤蓋到
    const shift = CAMERA.portrait.shiftUp + Math.min(0.06, Math.max(0, aspect - 0.46) * 0.45);
    if (portrait) camera.setViewOffset(w, h, 0, h * shift, w, h);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize);
  resize();

  const camPos = new THREE.Vector3(0, CAMERA.landscape.height, CAMERA.landscape.back);
  const camLook = new THREE.Vector3(0, CAMERA.landscape.lookY, CAMERA.landscape.lookZ);
  const curLook = camLook.clone();

  function applyPose(view, pose, k) {
    // k：往目標姿勢靠近的比例，讓動作切換不會跳
    const a = view.arm.rotation, l = view.leftArm.rotation, t = view.torsoGroup.rotation;
    t.y = lerp(t.y, pose.torsoYaw, k);
    a.y = lerp(a.y, pose.yaw - t.y, k);
    a.z = lerp(a.z, pose.pitch, k);
    l.y = lerp(l.y, pose.leftYaw - t.y, k);
    l.z = lerp(l.z, pose.leftPitch, k);
    // 左手的人偶整個鏡像了，往旁邊伸的方向要反過來才是真的方向
    view.body.position.x = lerp(view.body.position.x, pose.lean.x * (view.mirror ? -1 : 1), k);
    view.body.position.z = lerp(view.body.position.z, pose.lean.z, k);
    view.leanY = lerp(view.leanY || 0, pose.lean.y, k);
    // 手腕：揮拍、發球時打直（拍面才對得準球），準備姿勢時往上翹
    const racket = view.arm.userData.racket;
    racket.rotation.z = lerp(racket.rotation.z, pose.wrist || 0, k);
  }

  // Mixamo 球員揮拍時的下半身和腰：用真人的揮擊動作（棒球揮棒＝正拍的轉身、鏡像＝反拍）
  // 動作檔碰球那一格約 1.47 秒；引拍時停在 0.85～1.12 秒（轉身蓄力），揮拍時照揮拍的時間對到碰球那一格
  const SWING_CLIP = { contact: 1.47, coil: 1.12, prepFrom: 0.85, follow: 0.55, w: 0.85 };
  // lefty：左手的正拍是右手正拍的鏡像 = 鏡像的揮棒動作，反拍反過來
  // 真人網球動作（tennis.json）：腳、腰、身體照真人的正拍／反拍／截擊／殺球／發球；手臂、球拍照舊程式控制（跟物理一致）
  // 左手球員用鏡像的版本（名字後面加 L）；網前（離網 7 m 內）用截擊
  // serveFrom：拋球前站的那一格（擊球前幾秒）；serveSwing：開始揮拍時播到擊球前幾秒（之後 0.16 秒揮到擊球）
  const TENNIS = { prepBefore: 0.95, follow: 1.1, serveFrom: 1.55, serveSwing: 0.3 };
  function tennisClipOf(view, p, g, pose, serving) {
    const T = view.tennis;
    const L = view.lefty ? 'L' : '';
    const pick = (fh, overhead) => {
      const base = overhead ? 'tSmash' : Math.abs(p.pos.z) < 7 ? (fh ? 'tVolFH' : 'tVolBH') : fh ? 'tFH' : 'tBH';
      return T[base + L] ? base + L : null;
    };
    const s = p.swing;
    // 揮拍一開始記下動作播到哪（引拍做到一半、或提早按發球），從那裡接著播到擊球，不會一格跳過去（2026-12-01 使用者：出手不流暢）
    const out = (() => {
      if (serving && T['tServe' + L] && !g.walking) {
        const name = 'tServe' + L, M = T[name];
        const tc = s?.contactT ?? SERVE.lead;
        let time;
        if (s?.serve) {
          if (s !== view.clipSwing) { view.clipSwing = s; view.clipFrom = view.clipLast?.name === name ? view.clipLast.time : M.coil; }
          time = s.t < tc ? lerp(Math.min(view.clipFrom, M.contact), M.contact, s.t / tc) : M.contact + (s.t - tc);
        } else if (g.phase === 'toss') {
          // 拋球到開始揮拍（遊戲約 0.4 秒）對到真人的 拋球前 → 擊球前 0.3 秒（約 1.25 秒），接得上拋球前、也接得上揮拍
          const k = Math.min(1, (g.tossTime ?? 0) / Math.max(0.1, tossIdeal() - SERVE.lead));
          time = lerp(M.contact - TENNIS.serveFrom, M.contact - TENNIS.serveSwing, k);
        } else time = M.contact - TENNIS.serveFrom; // 拋球前：站好的預備姿勢
        return { name, time: Math.max(0, Math.min(M.duration, time)), w: 1 };
      }
      if (s && !s.serve) {
        const name = pick(s.forehand, s.contact && s.contact.height > PLAYER.smashFrom);
        if (!name) return null;
        const M = T[name], tc = s.contactT ?? PLAYER.swingLead;
        if (s !== view.clipSwing) { view.clipSwing = s; view.clipFrom = view.clipLast?.name === name ? Math.min(view.clipLast.time, M.coil) : M.coil; }
        const time = s.t < tc ? lerp(view.clipFrom, M.contact, s.t / tc) : M.contact + (s.t - tc) * TENNIS.follow * swingStyle(p.entry).follow;
        return { name, time: Math.min(M.duration, time), w: s.type === 'drop' ? 0.5 : 1 };
      }
      if (pose.prep) {
        const name = pick(pose.prep.forehand, false);
        if (!name) return null;
        const M = T[name];
        return { name, time: lerp(Math.max(0, M.contact - TENNIS.prepBefore * swingStyle(p.entry).prep), M.coil, pose.prep.k), w: pose.prep.k };
      }
      return null;
    })();
    view.clipLast = out;
    return out;
  }
  function bodyClipOf(p, pose, lefty = false) {
    const clipFor = (fh) => ((fh !== lefty) ? 'swingFH' : 'swingBH');
    const s = p.swing;
    if (s && !s.serve) {
      if (s.contact && s.contact.height > PLAYER.smashFrom) return null; // 殺球用程式的動作（往上跳）
      const tc = s.contactT ?? PLAYER.swingLead, C = SWING_CLIP;
      const time = s.t < tc ? lerp(C.coil, C.contact, s.t / tc) : C.contact + ((s.t - tc) * C.follow) / Math.max(0.05, PLAYER.swingDuration - tc);
      // 小球只輕輕轉一點
      return { name: clipFor(s.forehand), time, w: s.type === 'drop' ? C.w * 0.5 : C.w };
    }
    if (pose.prep) {
      const C = SWING_CLIP;
      return { name: clipFor(pose.prep.forehand), time: lerp(C.prepFrom, C.coil, pose.prep.k), w: C.w * pose.prep.k };
    }
    return null;
  }

  // 分與分之間的慶祝／懊惱：只在關鍵的分（2026-11-30 使用者：不需要每球都慶祝）
  // 慶祝：破發、拿下一盤、贏得比賽，或 10 拍以上的制勝球；懊惱：因為自己失誤被破發、丟掉一盤或比賽
  // 每一分只算一次（記在 g.pending 上）
  function reactionOf(p, g) {
    if (g.phase !== 'pointOver' || g.practice || g.phaseTime < 0.35) return null;
    const pend = g.pending, res = pend?.resolution;
    if (res?.type !== 'point') return null;
    if (pend.big === undefined) {
      const ev = pointWon(cloneMatch(g.match), res.winner);
      pend.big = ev.some((e) => e.type === 'set' || e.type === 'match' || (e.type === 'game' && e.broke));
    }
    const hits = g.rally?.hits ?? 0;
    if (res.winner === p.side) return pend.big || (hits >= 10 && res.reason === 'winner') ? 'victory' : null;
    return pend.big && ['out', 'net'].includes(res.reason) ? 'upset' : null;
  }

  function updatePlayer(view, p, g, dt) {
    view.root.position.set(p.pos.x, 0, p.pos.z);
    view.body.rotation.set(0, 0, 0);

    if (p.dive) {
      // 撲救：整個人往撲的方向倒下，手臂伸直
      const f = p.side === 'near' ? { front: -1, right: 1 } : { front: 1, right: -1 };
      const localX = p.dive.dir.x * f.right, localFront = p.dive.dir.z * f.front;
      const fall = smooth(Math.min(1, p.dive.t / 0.25));
      const rise = p.dive.t > DIVE.duration + DIVE.recover - 0.35 ? smooth((p.dive.t - (DIVE.duration + DIVE.recover - 0.35)) / 0.35) : 0;
      const tilt = fall * (1 - rise);
      view.body.rotation.z = -localX * 1.25 * tilt;
      view.body.rotation.x = -localFront * 1.0 * tilt;
      const aim = aimArm({ front: localFront * 1.5, lateral: localX * 1.8, height: 0.6 });
      const divePose = { yaw: aim.yaw, pitch: 0.2, torsoYaw: 0, lean: { x: 0, z: 0, y: 0 }, leftYaw: aim.yaw, leftPitch: 0.3 };
      if (view.pro) {
        // Mixamo 球員：真人的守門員撲救動作（起跳約 0.95 秒、落地約 1.45 秒、起身到 3.1 秒）
        // 對到遊戲的撲救時間：飛出去 0.4 秒 → 落地，起身 0.8 秒（照動作檔快一倍）
        view.body.rotation.set(0, 0, 0); // 倒下由動作檔做，不要再整個人傾斜
        const t = p.dive.t, fly = DIVE.duration;
        const time = t < fly ? lerp(0.95, 1.45, t / fly) : lerp(1.45, 3.1, Math.min(1, (t - fly) / DIVE.recover));
        updateAthlete(view, p, divePose, 0.5, { speed: 0, turn: 0, dir: 1, swinging: true, dt, bodyClip: { name: localX < 0 ? 'diveL' : 'diveR', time, w: 1 } });
        return;
      }
      if (view.athlete) {
        updateAthlete(view, p, divePose, 0.5, { speed: 0, turn: 0, dir: 1, swinging: true, dt });
      } else {
        for (const leg of view.legs) { leg.hip.rotation.x = 0.1; leg.knee.rotation.x = -0.3 * tilt; }
        applyPose(view, divePose, 0.5);
      }
      view.body.rotation.z = -localX * 1.25 * tilt;
      view.body.rotation.x = -localFront * 1.0 * tilt;
      view.body.position.y = -0.25 * tilt;
      return;
    }

    const speed = Math.hypot(p.vel.x, p.vel.z);
    const stride = Math.min(1, speed / 3.5);
    // 跑的方向換成球員自己的座標（近端不轉、遠端轉 180 度）：lx 往右、lf 往前
    const sgn = p.side === 'near' ? 1 : -1;
    const lx = p.vel.x * sgn, lf = -p.vel.z * sgn;
    let ang = Math.atan2(lx, lf);
    let dir = 1;
    // 兩分之間走回定位：整個人轉身朝走的方向（不是面向球網倒退走）
    // 走回定位、換邊時走去椅子：整個人轉身朝走的方向
    const walkingBack = (g.phase === 'serve' || g.phase === 'changeover') && !!p.walkTo && speed > 0.4;
    // 換邊休息：坐在椅子上，面向球場（椅子在 x = -9.6，面向 +x）
    const sitting = g.phase === 'changeover' && p.sitting;
    // 擦汗：站在毛巾架前、背對球場，一手拿毛巾擦臉
    const wiping = g.phase === 'serve' && p.towel && p.towel.wiped > 0;
    // 往後退：腳朝前、倒退著跑
    if (!walkingBack && Math.abs(ang) > Math.PI / 2 + 0.2) { ang -= Math.sign(ang) * Math.PI; dir = -1; }
    // 側向跑也讓腳朝跑的方向（最多約 83 度），腳步才不會斜斜地滑；上半身再轉回來（athlete.js 限制扭轉角度）
    const turn = wiping ? Math.PI * 0.85
      : sitting ? (p.side === 'near' ? Math.PI / 2 : -Math.PI / 2)
      : walkingBack ? ang * Math.min(1, speed / 1.2)
      : speed > 0.4 ? Math.max(-1.45, Math.min(1.45, ang)) * Math.min(1, speed / 2) : 0;
    if (view.athlete) {
      const serving = p.side === g.server && (g.phase === 'serve' || g.phase === 'toss' || p.swing?.serve);
      // 走回定位時用預備姿勢拿著球拍（手臂跟著身體轉，athlete.js bodyRelative）
      // 坐著：雙手放在大腿上
      // 擦汗：上臂往前、手肘往上彎，手（拿毛巾）碰到臉；拿拍的手垂著
      const handed = wiping ? { ...READY, ...READY.athlete, pitch: -1.3, elbow: 0.25, wrist: 0.2, leftYaw: 1.3, leftPitch: -0.1, leftElbow: 2.35, fold: [0, 1, 0.2] }
        : sitting ? { ...READY, ...READY.athlete, pitch: -1.25, leftPitch: -1.25, elbow: 0.9, leftElbow: 0.9, wrist: 0 }
        : walkingBack ? { ...READY, ...READY.athlete } : serving ? servePose(p, g, true) : p.swing ? rallySwingPose(p.swing, true, swingStyle(p.entry)) : preparePose(p, g);
      // 姿勢都是照慣用手算的（正 = 正拍那一邊）；左手球員左右鏡像（athlete.js 拿拍的手換成左手）
      // 有真人發球動作時，側身由動作本身做（腳、腰都轉好了），程式不要再整個人側轉，不然轉兩次、腰扭得很怪
      if (serving && view.pro && view.tennis?.tServe && handed.bodyYaw) { handed.torsoYaw += handed.bodyYaw; handed.bodyYaw = 0; }
      const pose = view.lefty ? mirrorPose(handed) : handed;
      // 小跳步（split step）：對手擊球那一刻輕輕跳一下，準備往球的方向起跑
      const oppHits = g.phase === 'rally' && g.rally?.lastHitter && g.rally.lastHitter !== p.side ? g.rally.hits : -1;
      if (view.seenHits !== undefined && oppHits > view.seenHits) view.split = 0;
      view.seenHits = oppHits;
      let hop = 0;
      if (view.split !== undefined && view.split < 0.3) {
        hop = 0.07 * Math.sin((Math.PI * view.split) / 0.3);
        view.split += dt;
      }
      // 揮拍剛開始的 0.06 秒內很快銜接到揮拍姿勢（不會一格跳過去），碰球前一定完全照揮拍姿勢
      const k = p.swing ? Math.min(1, 0.3 + p.swing.t / 0.06) : Math.min(1, dt * 10);
      updateAthlete(view, p, pose, k, { speed, turn, dir, swinging: !!p.swing || serving, dt, hop, react: reactionOf(p, g), bodyClip: view.pro ? (view.tennis?.tFH ? tennisClipOf(view, p, g, handed, serving) : bodyClipOf(p, handed, view.lefty)) : null, bodyRelative: walkingBack || sitting || wiping, sit: sitting });
      return;
    }
    view.hips.rotation.y = lerp(view.hips.rotation.y, -turn, Math.min(1, dt * 10));
    if (speed > 0.3) view.phase += dt * (2.5 + speed * 2.0) * dir;

    const serving = p.side === g.server && (g.phase === 'serve' || g.phase === 'toss' || p.swing?.serve);
    let pose;
    if (serving) pose = servePose(p, g);
    else if (p.swing) pose = rallySwingPose(p.swing);
    // 沒拿拍的手跟著跑步前後擺
    else pose = { ...READY, leftPitch: READY.leftPitch + Math.sin(view.phase) * 0.5 * stride };
    applyPose(view, pose, p.swing ? 1 : Math.min(1, dt * 10));

    // 腿：準備姿勢膝蓋彎、兩腳打開；跑步時前後擺，往前收腿時膝蓋彎比較多；低球時蹲低
    const crouch = Math.min(0.7, Math.max(0, -view.leanY) * 4);
    const still = 1 - stride;
    // 揮拍時腳站直一點：肩膀高度要跟物理計算一致，球拍才會剛好碰到球
    view.bend = lerp(view.bend ?? 0.5, p.swing || serving ? 0.2 : 0.5, Math.min(1, dt * 12));
    view.legs.forEach((leg, i) => {
      const ph = view.phase + i * Math.PI;
      leg.hip.rotation.x = (view.bend * still + crouch * 0.6) + Math.sin(ph) * 0.7 * stride + 0.12 * stride;
      leg.knee.rotation.x = -((view.bend * 2 * still + crouch * 1.2) + stride * (0.3 + 1.0 * Math.max(0, Math.cos(ph))));
      leg.hip.rotation.z = (i === 0 ? -1 : 1) * 0.12 * still;
    });
    // 身體高度跟著腳：最低的那隻腳踩在地上；發球跳起來時往上
    view.body.position.y = -legDrop(view.legs) * Math.cos(0.12 * still) + Math.max(0, view.leanY);
    // 準備和跑步時上半身微微前傾（揮拍時打直，球拍才對得準）
    view.tilt = lerp(view.tilt || 0, p.swing || serving ? 0 : -(0.1 + 0.12 * stride), Math.min(1, dt * 8));
    view.body.rotation.x = view.tilt;
  }

  function showServeAim(g, aim) {
    const humanServing = g.server === 'near' && (g.phase === 'serve' || g.phase === 'toss');
    const showBox = (g.phase === 'serve' || g.phase === 'toss') && g.rally;
    boxFill.visible = !!showBox;
    aimGroup.visible = humanServing;
    aimPillar.visible = humanServing;
    if (!showBox) return;
    const box = g.rally.serveBox;
    const zSign = g.server === 'near' ? -1 : 1;
    boxFill.scale.set(box.x1 - box.x0, box.zMax, 1);
    boxFill.position.set((box.x0 + box.x1) / 2, 0.006, zSign * box.zMax / 2);
    if (humanServing) {
      const pt = serveAimPoint('near', aim, box);
      aimGroup.position.set(pt.x, 0.014, pt.z);
      aimGroup.scale.setScalar(1 + 0.08 * Math.sin(performance.now() / 150));
      aimPillar.position.set(pt.x, 0.8, pt.z);
    }
  }

  let lastT = performance.now();
  return {
    hooks,
    ready,
    playersReady,
    setMatch,
    setQuality,
    get quality() { return tier; },
    onEvents(events) {
      for (const e of events) {
        if (e.type === 'bounce') {
          venue.bounce(e.x, e.z);
          if (!ringBounced && ringFrom) spawnHitRing(e.x, e.z, ringFrom.serve);
          ringBounced = true;
        }
        if (e.type === 'point') venue.crowd.cheer(e.reason === 'ace' || e.reason === 'winner' ? 2.2 : 1.4);
        // 一分（或一發失誤）一結束，球童馬上去撿球
        if (e.type === 'rallyEnd' && lastBall && e.resolution !== 'replayServe') {
          venue.fetchBall(lastBall, lastBallV, e.reason === 'net' || e.kind === 'net');
        }
        if (e.type === 'game') venue.crowd.cheer(2);
        if (e.type === 'set' || e.type === 'match') venue.crowd.cheer(3.5);
        if (e.type === 'hit') {
          // 只標你（近端）打的球第一次落地
          ringFrom = e.side === 'near' ? { serve: !!e.serve } : null;
          ringBounced = false;
          flash.position.set(e.x, e.y, e.z);
          flashT = 0;
          const perfect = e.side === 'near' && e.timing === 'perfect' && !e.serve;
          flash.material.color.setHex(perfect ? 0xdff24a : 0xffffff);
          flashGrow = perfect ? 34 : 18;
          flashLife = perfect ? 0.28 : 0.15;
          if (e.side === 'near' && !calmMotion) shake = Math.max(shake, 0.02 + Math.min(1, e.speed / 70) * 0.05 + (perfect ? 0.04 : 0));
        }
      }
    },
    render(g, { aim = { x: 0, y: 0 }, shotPreview = null, timingCue = null, landingRing = true, reachRing: showReach = true, replay = false, replayK = 0, replayHero = 'near' } = {}) {
      const now = performance.now();
      const dt = Math.min(0.05, (now - lastT) / 1000);
      lastT = now;
      venue.update(dt, now / 1000, g);
      for (const m of hitRings) {
        if (!m.visible) continue;
        const u = m.userData;
        u.t += dt / 1.1;
        if (u.t >= 1) { m.visible = false; continue; }
        const k = 1 - (1 - u.t) ** 3;
        m.scale.setScalar(0.3 + u.size * k);
        m.material.opacity = 0.9 * (1 - u.t);
      }

      // 發球前拍球：畫面上的球照拍球的位置畫；落地那一下出聲音（view.onServeBounce）
      const bounce = g.phase === 'serve' && !replay ? serveBounce(g.players[g.server], g) : null;
      const b = bounce ? bounce.pos : g.ball.p;
      ball.position.set(b.x, b.y, b.z);
      if (bounce) {
        const key = `${g.server}|${bounce.i}`;
        if (bounce.k >= 0.5 && lastBounceKey !== key) { lastBounceKey = key; hooks.onServeBounce?.(b.x, b.z); }
      } else if (g.phase !== 'serve') lastBounceKey = null;
      if (!replay) { lastBall = { x: b.x, z: b.z }; lastBallV = { x: g.ball.v.x, z: g.ball.v.z }; }
      // 殘影：球速夠快、而且在來回中才顯示
      trailPos.unshift({ x: b.x, y: b.y, z: b.z });
      trailPos.length = Math.min(trailPos.length, TRAIL + 1);
      const v = g.ball.v ? Math.hypot(g.ball.v.x, g.ball.v.y, g.ball.v.z) : 0;
      const tail = trailPos[trailPos.length - 1];
      streak.visible = (g.phase === 'rally' || replay) && v > 16 && trailPos.length > TRAIL;
      if (streak.visible) {
        // 光條從球的中心往回拉（球的那一端最亮、最粗）
        vTo.set(tail.x, tail.y, tail.z).sub(ball.position);
        const len = vTo.length();
        streak.visible = len > 0.05;
        streak.position.copy(ball.position);
        streak.quaternion.setFromUnitVectors(vY, vTo.normalize());
        const r = BALL.radius * ball.scale.x * 0.9;
        streak.scale.set(r, len, r);
        streak.material.opacity = Math.min(0.6, (v - 16) / 20 + 0.25);
      }
      // 空中畫大一點方便看；越接近地面越接近真實大小，落地時看到的跟判定一致
      ball.scale.setScalar(1 + Math.min(1, Math.max(0, (b.y - 0.05) / 0.6)));
      blob.position.set(b.x, 0.008, b.z);
      blob.material.opacity = Math.max(0.1, 0.5 - b.y * 0.08);
      blob.scale.setScalar(1 + b.y * 0.15);

      updatePlayer(players.near, g.players.near, g, dt);
      updatePlayer(players.far, g.players.far, g, dt);
      for (const side of ['near', 'far']) footShadows[side].update(players[side], g.players[side]);

      flashT += dt;
      flash.material.opacity = Math.max(0, 0.9 * (1 - flashT / flashLife));
      flash.scale.setScalar(1 + flashT * flashGrow);
      flash.lookAt(camera.position);

      showServeAim(g, aim);
      if (replay) { aimGroup.visible = aimPillar.visible = boxFill.visible = false; }

      const cueOn = !!timingCue && timingCue.remaining < CUE_SHOW && timingCue.remaining > -timingCue.perfect * 2;
      cueTarget.visible = cueRing.visible = cueOn;
      if (cueOn) {
        const { x, z, remaining, perfect } = timingCue;
        cueTarget.position.set(x, 0.016, z);
        cueRing.position.set(x, 0.017, z);
        const r = 0.36 + Math.max(0, remaining) * CUE_SPEED;
        cueRing.scale.setScalar(r);
        const now = Math.abs(remaining) <= perfect;
        const color = now ? 0x7be38a : remaining < 0 ? 0xff8a6b : 0xffffff;
        cueRing.material.color.set(color);
        cueTarget.material.color.set(now ? 0x7be38a : 0xffffff);
      }
      shotAimMark.visible = shotAimPillar.visible = !!shotPreview;
      if (shotPreview) {
        const pt = shotAimPoint('near', shotPreview.type, shotPreview.aim);
        shotAimMark.position.set(pt.x, 0.015, pt.z);
        shotAimPillar.position.set(pt.x, 0.8, pt.z);
      }

      // 對手打過來時顯示預測落點
      const me = g.players.near;
      landing.visible = false;
      reachRing.visible = showReach;
      reachRing.position.set(me.pos.x, 0.012, me.pos.z);
      reachRing.material.opacity = 0.1;
      if (g.prediction && g.phase === 'rally' && g.rally.lastHitter === 'far' && !g.rally.result) {
        const fb = g.prediction.find((s) => s.bounces >= 1);
        if (fb && g.rally.bounces === 0 && landingRing) {
          landing.visible = true;
          landing.position.set(fb.x, 0.01, fb.z);
          landing.scale.setScalar(1 + 0.15 * Math.sin(now / 120));
        }
        // 球快要進到擊球範圍時，腳下圈圈變亮
        for (const s of g.prediction) {
          if (s.t < g.time) continue;
          if (s.t > g.time + 0.4) break;
          if (inReach(relBall(me, s), me.stats.reach, reachHeight(me))) { reachRing.material.opacity = 0.55; break; }
        }
      }

      // Hawk-Eye：鏡頭飛到落點旁邊低角度看球印
      const hawk = !replay && g.phase === 'hawkeye' && g.hawkeye;
      mark.visible = markBall.visible = !!hawk;
      // 走回定位時還沒拿到球（站好才出現在手上）
      ball.visible = !hawk && !(g.phase === 'serve' && g.walking) && g.phase !== 'changeover';
      let follow = 1 - Math.exp(-dt * 4);
      let fov = baseFov;
      if (replay) {
        // 重播像轉播一樣切兩個鏡頭：
        // 前半：長鏡頭拉近拍打最後一拍的球員；後半：場邊低角度跟著球
        const shot = replayK < 0.55 ? 'hero' : 'side';
        if (shot === 'hero') {
          // 近端底線後面沒有蓋看台，鏡頭不能從遠端往近端拍。近端球員：從他身後高處拉近拍（背景是球場和遠端看台）；遠端球員：從近端這邊拍過去
          const hero = g.players[replayHero] || me;
          camPos.set(hero.pos.x * 0.5, hero.pos.z >= 0 ? 4.2 : 5.2, hero.pos.z >= 0 ? hero.pos.z + 9 : 21);
          camLook.set(hero.pos.x, 1.1, hero.pos.z);
          fov = hero.pos.z >= 0 ? 24 : 13;
        } else {
          const zc = Math.max(-7, Math.min(7, b.z * 0.55));
          // 鏡頭在場邊擋板（x = 10.8）和看台（x = 12 起）之間，不會卡進觀眾裡
          camPos.set(11.3, 2.2, zc);
          camLook.set(0, 0.8, b.z * 0.75);
          fov = 34;
        }
        // 切鏡頭那一格直接跳過去，其他時候平順跟著
        follow = shot !== replayShot ? 1 : 1 - Math.exp(-dt * (shot === 'hero' ? 5 : 2.5));
        replayShot = shot;
      } else if (hawk) {
        const { x, z, edge } = hawk.call;
        mark.position.set(x, 0.009, z);
        markBall.position.set(x, BALL.radius, z);
        const k = smooth(Math.min(1, g.phaseTime / 0.8));
        // 鏡頭沿著最近的那條線看過去，球跟線的間距最清楚
        if (edge && edge.axis === 'x') {
          const back = z >= 0 ? 1 : -1;
          camPos.set(edge.value, lerp(3, 0.35, k), z + back * lerp(4, 0.9, k));
          camLook.set(edge.value, 0, z);
        } else {
          const ez = edge ? edge.value : z;
          const out = Math.sign(ez || 1);
          camPos.set(x + lerp(4, 0.9, k), lerp(3, 0.35, k), ez + out * 0.02);
          camLook.set(x, 0, ez);
        }
        follow = 1 - Math.exp(-dt * 6);
      } else {
        // 鏡頭在玩家背後，左右稍微跟著玩家
        const px = me.pos.x;
        const cam = portrait ? CAMERA.portrait : CAMERA.landscape;
        // 直拿畫面很窄：鏡頭幾乎完全跟著球員左右移、而且正對著看（看的點也一起移），
        // 不然球員往右跑去打正拍時，球和擊球點會跑出畫面右邊（2026-11-30 使用者回報右手正拍很難打）
        const fol = portrait ? 0.85 : 0.3;
        const lookFol = portrait ? 0.85 : 0.15;
        // 退到底線後面接球時，鏡頭跟著往後，球員才不會跑出畫面
        // 直拿鏡頭比較近：整個畫面跟著平移（看的點也一起往後），不然球員退深一點就掉出畫面下緣（2026-11-29 使用者回報）
        const deep = Math.max(0, me.pos.z - PLAYER.baselineZ);
        const back = deep * (portrait ? 1.05 : 0.9);
        camPos.set(px * fol, cam.height + (portrait ? deep * 0.25 : 0), cam.back + back);
        camLook.set(px * lookFol, cam.lookY, cam.lookZ + back * (portrait ? 0.95 : 0.5));
      }
      // 開發用（?debug）：window.__cam = { pos: [x, y, z], look: [x, y, z] } 可以把鏡頭放到任何地方檢查模型
      const dbg = globalThis.__cam;
      if (dbg) { camPos.set(...dbg.pos); camLook.set(...dbg.look); follow = 1; }
      if (!replay) replayShot = null;
      if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
      camera.position.lerp(camPos, follow);
      curLook.lerp(camLook, follow);
      camera.lookAt(curLook);
      // 擊球震動：只這一格偏一下，畫完放回去（不影響鏡頭跟隨）
      const shaking = shake > 0.002 && !replay;
      if (shaking) {
        shakeOff.set((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake, 0);
        camera.position.add(shakeOff);
      }
      shake *= Math.exp(-dt * 16);

      post.render(scene, camera);
      if (shaking) camera.position.sub(shakeOff);
    },
    resize,
  };
}
