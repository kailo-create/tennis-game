// 球員模型（全部用程式產生，不用外部素材）
// 身高約 1.85 m。持拍手是一整支（肩到手 0.6 m），手肘只做固定的小彎度，揮拍時整支手臂對準球
// 球拍照真實尺寸：全長 0.685 m、拍面約 0.33 × 0.26 m、拍框粗約 2 cm
import * as THREE from '../vendor/three.module.js';

export const SHOULDER = { x: 0.22, y: 1.42 };
export const ARM_LEN = 0.6;
export const RACKET = { handle: 0.27, throat: 0.11, headLen: 0.33, headWid: 0.26 };
// 拍面甜蜜點離肩膀多遠：揮拍時讓這個點對準球
export const SWEET = ARM_LEN + RACKET.handle + RACKET.throat + RACKET.headLen * 0.45 - 0.08;
// 腿：大腿、小腿長度（髖關節高 0.92）
export const LEG = { hip: 0.92, thigh: 0.44, shin: 0.42 };

const mats = new Map();
// 同樣顏色和粗糙度的材質共用，換球員時不會一直建新的
function mat(color, roughness = 0.75, extra = {}) {
  const key = `${color}|${roughness}|${JSON.stringify(extra)}`;
  if (!mats.has(key)) mats.set(key, new THREE.MeshStandardMaterial({ color, roughness, ...extra }));
  return mats.get(key);
}

const shadowed = (m) => { m.castShadow = true; m.receiveShadow = true; return m; };

// 沿著 x 軸的圓柱（手臂用）：從 x0 到 x1，兩端半徑 r0、r1
function limbX(x0, x1, r0, r1, material) {
  const g = new THREE.CylinderGeometry(r1, r0, x1 - x0, 12, 1);
  g.rotateZ(-Math.PI / 2);
  g.translate((x0 + x1) / 2, 0, 0);
  return shadowed(new THREE.Mesh(g, material));
}

// 沿著 -y 的圓柱（腿用）：從 y0 往下到 y1
function limbY(y0, y1, r0, r1, material) {
  const g = new THREE.CylinderGeometry(r0, r1, y0 - y1, 12, 1);
  g.translate(0, (y0 + y1) / 2, 0);
  return shadowed(new THREE.Mesh(g, material));
}

const ball = (r, material, sx = 1, sy = 1, sz = 1) => {
  const m = shadowed(new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), material));
  m.scale.set(sx, sy, sz);
  return m;
};

// 拍線：細格子，透明的地方看得到後面
let stringTex = null;
function stringTexture() {
  if (stringTex) return stringTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  ctx.strokeStyle = 'rgba(245,245,235,0.95)';
  ctx.lineWidth = 1.6;
  for (let i = 4; i < 128; i += 8) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 128); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(128, i); ctx.stroke();
  }
  stringTex = new THREE.CanvasTexture(c);
  stringTex.colorSpace = THREE.SRGBColorSpace;
  stringTex.anisotropy = 4;
  return stringTex;
}

export function buildRacket(frameColor = 0x2a2d33) {
  const r = new THREE.Group();
  const frameMat = mat(frameColor, 0.3, { metalness: 0.2 });
  // 握把：手握在尾端往上一點；尾端有一圈底蓋
  const grip = limbX(-0.05, RACKET.handle - 0.05, 0.015, 0.017, mat(0x1d1f24, 0.9));
  const butt = limbX(-0.06, -0.045, 0.019, 0.019, frameMat);
  r.add(grip, butt);
  // 拍喉：V 字形兩根
  for (const s of [-1, 1]) {
    const bar = shadowed(new THREE.Mesh(new THREE.BoxGeometry(RACKET.throat + 0.05, 0.016, 0.022), frameMat));
    bar.position.set(RACKET.handle - 0.05 + RACKET.throat / 2, s * 0.034, 0);
    bar.rotation.z = s * 0.42;
    r.add(bar);
  }
  // 拍框：橢圓，拍面跟手臂在同一個垂直面上
  const cx = RACKET.handle - 0.05 + RACKET.throat + RACKET.headLen / 2;
  const frame = shadowed(new THREE.Mesh(new THREE.TorusGeometry(RACKET.headWid / 2, 0.011, 8, 48), frameMat));
  frame.scale.set(RACKET.headLen / RACKET.headWid, 1, 1.3);
  frame.position.x = cx;
  r.add(frame);
  const strings = new THREE.Mesh(
    new THREE.CircleGeometry(RACKET.headWid / 2 - 0.006, 32),
    new THREE.MeshStandardMaterial({ map: stringTexture(), transparent: true, alphaTest: 0.2, side: THREE.DoubleSide, roughness: 0.6 }),
  );
  strings.scale.set(RACKET.headLen / RACKET.headWid, 1, 1);
  strings.position.x = cx;
  r.add(strings);
  return r;
}

// 手臂：沿著 x 軸，肩膀在原點。短袖、上臂、手肘、前臂、護腕、手
function buildArm(look, withRacket) {
  const arm = new THREE.Group();
  arm.rotation.order = 'YXZ';
  const skin = mat(look.skin, 0.55);
  const shirt = mat(look.shirt, 0.85);
  arm.add(limbX(0, 0.17, 0.06, 0.055, shirt)); // 袖子
  arm.add(limbX(0.12, 0.29, 0.045, 0.038, skin)); // 上臂
  const elbow = ball(0.037, skin);
  elbow.position.x = 0.29;
  arm.add(elbow);
  arm.add(limbX(0.29, 0.52, 0.037, 0.028, skin)); // 前臂
  if (withRacket) arm.add(limbX(0.47, 0.53, 0.033, 0.033, mat(look.wrist ?? 0xf4f4f4, 0.9))); // 護腕
  const hand = ball(0.036, skin, 1.35, 0.95, 0.75);
  hand.position.x = 0.565;
  arm.add(hand);
  if (withRacket) {
    const racket = buildRacket(look.racket ?? 0x2a2d33);
    racket.position.x = ARM_LEN;
    arm.add(racket);
    arm.userData.racket = racket;
  }
  return arm;
}

// 一條腿：hip（髖）→ knee（膝）；腳掌朝 -z（球員的前方）
function buildLeg(look, skirt) {
  const skin = mat(look.skin, 0.55);
  const hip = new THREE.Group();
  if (!skirt) hip.add(limbY(0.04, -0.2, 0.1, 0.09, mat(look.shorts, 0.85))); // 短褲褲管
  hip.add(limbY(0, -LEG.thigh, 0.078, 0.056, skin));
  const knee = new THREE.Group();
  knee.position.y = -LEG.thigh;
  hip.add(knee);
  const kneeCap = ball(0.055, skin);
  knee.add(kneeCap);
  knee.add(limbY(0, -LEG.shin + 0.1, 0.056, 0.038, skin)); // 小腿（腿肚粗、腳踝細）
  knee.add(limbY(-LEG.shin + 0.16, -LEG.shin + 0.04, 0.04, 0.036, mat(0xf6f6f2, 0.95))); // 襪子
  // 球鞋：鞋身＋白色鞋底
  const shoe = new THREE.Group();
  shoe.position.set(0, -LEG.shin + 0.02, -0.05);
  const upper = ball(0.06, mat(look.shoe ?? 0xf2f2f2, 0.6), 0.95, 0.6, 2.05);
  upper.position.y = 0.015;
  const sole = shadowed(new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.025, 0.27), mat(0xeeeeee, 0.8)));
  sole.position.y = -0.02;
  shoe.add(upper, sole);
  knee.add(shoe);
  return { hip, knee };
}

// 軀幹的外形（由下往上：腰 → 胸 → 肩 → 領口），轉一圈再壓扁成前後薄
function torsoGeometry() {
  const pts = [
    [0.0, -0.06], [0.155, -0.05], [0.15, 0.06], [0.165, 0.18], [0.19, 0.3],
    [0.2, 0.38], [0.18, 0.44], [0.12, 0.49], [0.06, 0.52], [0.0, 0.52],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const g = new THREE.LatheGeometry(pts, 24);
  g.scale(1, 1, 0.66);
  return g;
}

function buildHead(look) {
  const head = new THREE.Group();
  const skin = mat(look.skin, 0.5);
  const hairMat = mat(look.hair, 0.95);
  head.add(ball(0.1, skin, 0.9, 1.1, 1)); // 頭
  const jaw = ball(0.072, skin, 1, 0.85, 0.95);
  jaw.position.set(0, -0.045, -0.01);
  head.add(jaw);
  for (const sx of [-1, 1]) {
    const ear = ball(0.025, skin, 0.5, 1, 0.8);
    ear.position.set(sx * 0.09, -0.005, 0.005);
    head.add(ear);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.011, 8, 6), mat(0x1a1a1a, 0.4));
    eye.position.set(sx * 0.035, 0.01, -0.088);
    head.add(eye);
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.008, 0.01), hairMat);
    brow.position.set(sx * 0.036, 0.034, -0.092);
    head.add(brow);
  }
  const nose = ball(0.018, skin, 0.8, 1.2, 1.2);
  nose.position.set(0, -0.015, -0.1);
  head.add(nose);
  // 頭髮：蓋住頭頂和後腦
  const hair = shadowed(new THREE.Mesh(new THREE.SphereGeometry(0.106, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), hairMat));
  hair.scale.set(0.92, 1.12, 1.04);
  hair.position.set(0, 0.008, 0.008);
  hair.rotation.x = 0.35;
  head.add(hair);
  if (look.hairStyle === 'ponytail') {
    const tie = ball(0.026, hairMat);
    tie.position.set(0, 0.03, 0.1);
    const tail = shadowed(new THREE.Mesh(new THREE.CapsuleGeometry(0.03, 0.17, 4, 8), hairMat));
    tail.position.set(0, -0.06, 0.13);
    tail.rotation.x = 0.35;
    head.add(tie, tail);
    head.userData.ponytail = tail;
  } else if (look.hairStyle === 'bun') {
    const bun = ball(0.05, hairMat);
    bun.position.set(0, 0.07, 0.08);
    head.add(bun);
  }
  const gear = buildGear(look);
  if (gear) head.add(gear);
  return head;
}

// 配件：帽子、遮陽帽、頭帶（頭的中心為原點、臉朝 -z）；沒有配件回傳 null
export function buildGear(look) {
  if (!['cap', 'visor', 'headband'].includes(look.gear)) return null;
  const g = new THREE.Group();
  const gearMat = mat(look.gearColor ?? 0xf4f4f4, 0.8);
  if (look.gear === 'cap' || look.gear === 'visor') {
    const brim = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.008, 20, 1, false, -Math.PI / 2, Math.PI), gearMat));
    brim.scale.set(1.15, 1, 1.05);
    brim.position.set(0, 0.045, -0.08);
    brim.rotation.y = Math.PI;
    g.add(brim);
    if (look.gear === 'cap') {
      const crown = shadowed(new THREE.Mesh(new THREE.SphereGeometry(0.108, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), gearMat));
      crown.scale.set(0.95, 0.9, 1.05);
      crown.position.y = 0.03;
      g.add(crown);
    } else {
      const band = shadowed(new THREE.Mesh(new THREE.TorusGeometry(0.096, 0.013, 6, 24), gearMat));
      band.rotation.x = Math.PI / 2;
      band.scale.set(0.95, 1.05, 1);
      band.position.y = 0.045;
      g.add(band);
    }
  } else if (look.gear === 'headband') {
    const band = shadowed(new THREE.Mesh(new THREE.TorusGeometry(0.097, 0.016, 6, 24), gearMat));
    band.rotation.x = Math.PI / 2 - 0.25;
    band.scale.set(0.95, 1.05, 1);
    band.position.y = 0.05;
    g.add(band);
  }
  return g;
}

// look：roster.js 裡每位球員的外觀；gender = 'f' 穿裙子
// 回傳的節點：root（位置）、body（整個人，撲救時傾倒）、hips（下半身，跑步時轉向跑的方向）、
// torsoGroup（上半身，揮拍轉身）、arm / leftArm（從肩膀出去的手臂，x 軸 = 手臂方向）、legs
export function buildPlayer(look, gender = 'm') {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const skirt = gender === 'f';

  const hips = new THREE.Group();
  hips.position.y = LEG.hip;
  body.add(hips);
  // 腰部：短褲或裙子
  const bottom = skirt
    ? shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.25, 0.26, 20, 1, true), mat(look.shorts, 0.85, { side: THREE.DoubleSide })))
    : shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.19, 0.2, 18), mat(look.shorts, 0.85)));
  bottom.scale.z = 0.75;
  bottom.position.y = skirt ? -0.04 : 0.02;
  hips.add(bottom);
  const legs = [];
  for (const sx of [-1, 1]) {
    const leg = buildLeg(look, skirt);
    leg.hip.position.x = sx * 0.095;
    hips.add(leg.hip);
    legs.push(leg);
  }

  // 上半身另外一組，揮拍和發球時會轉身
  const torsoGroup = new THREE.Group();
  torsoGroup.position.y = 1.0;
  body.add(torsoGroup);
  const shirt = mat(look.shirt, 0.85);
  const torso = shadowed(new THREE.Mesh(torsoGeometry(), shirt));
  torsoGroup.add(torso);
  // 領口：比衣服深一點的一圈
  const collar = shadowed(new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.014, 6, 18), mat(new THREE.Color(look.shirt).multiplyScalar(0.7).getHex(), 0.85)));
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 0.5;
  torsoGroup.add(collar);
  for (const sx of [-1, 1]) {
    const shoulder = ball(0.07, shirt, 1, 0.9, 0.9);
    shoulder.position.set(sx * (SHOULDER.x - 0.02), SHOULDER.y - 1.0, 0);
    torsoGroup.add(shoulder);
  }
  const neck = limbY(0.6, 0.48, 0.05, 0.055, mat(look.skin, 0.55));
  torsoGroup.add(neck);
  const head = buildHead(look);
  head.position.y = 0.7;
  torsoGroup.add(head);

  const arm = buildArm(look, true);
  arm.position.set(SHOULDER.x, SHOULDER.y - 1.0, 0);
  torsoGroup.add(arm);
  const leftArm = buildArm(look, false);
  leftArm.position.set(-SHOULDER.x, SHOULDER.y - 1.0, 0);
  torsoGroup.add(leftArm);

  root.scale.setScalar(look.height || 1);
  return { root, body, hips, torsoGroup, head, arm, leftArm, legs, phase: 0 };
}

// 兩條腿的角度 → 身體要往下多少，腳才會踩在地上（取比較低的那隻腳）
export function legDrop(legs) {
  let drop = Infinity;
  for (const { hip, knee } of legs) {
    const a = hip.rotation.x, b = a + knee.rotation.x;
    const h = LEG.thigh * Math.cos(a) + LEG.shin * Math.cos(b);
    drop = Math.min(drop, LEG.thigh + LEG.shin - h);
  }
  return drop;
}
