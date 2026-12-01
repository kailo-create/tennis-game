// 寫實球員：Quaternius 的人體模型（CC0，assets/players/）＋動作（待機、走、慢跑、衝刺、蹲）
// 腳和身體用動作檔；揮拍、發球的手臂和轉身用程式直接轉骨頭（素材沒有網球動作）
// 衣服用 shader 依身體部位上色（模型本身只穿內衣）
import * as THREE from '../vendor/three.module.js';
import { GLTFLoader } from '../vendor/addons/loaders/GLTFLoader.js';
import { clone } from '../vendor/addons/utils/SkeletonUtils.js';
import { mergeGeometries } from '../vendor/addons/utils/BufferGeometryUtils.js';
import { RACKET, SHOULDER, buildGear, buildRacket } from './figure.js';

const DIR = 'assets/players/';
const HAIR = { short: 'hair_simpleparted', ponytail: 'hair_long', bun: 'hair_buns', buzz: 'hair_buzzed' };
// 淺膚色貼圖的平均顏色：球員膚色 ÷ 這個顏色 = 染色倍率
const SKIN_REF = new THREE.Color(0xe2b89c);

export async function loadAthletes() {
  const loader = new GLTFLoader();
  const load = (f) => loader.loadAsync(DIR + f);
  const [male, female, anims, ...hairs] = await Promise.all([
    load('male.gltf'), load('female.gltf'), load('anims.glb'),
    ...Object.values(HAIR).map((h) => load(`${h}.gltf`)),
  ]);
  const hair = {};
  Object.keys(HAIR).forEach((k, i) => { hair[k] = hairs[i].scene; });
  const clips = Object.fromEntries(anims.animations.map((c) => [c.name, c]));
  return { male: male.scene, female: female.scene, hair, clips };
}

// 球員本人：Mixamo 的人物＋真人動作（2026-11-30 使用者要更寫實、動作不僵硬）
// 跟 loadAthletes（場邊的人用）分開、同時下載，球員先好就先換上（2026-11-30 使用者：打開要等很久）
export function loadProAthletes() {
  return loadPro(new GLTFLoader());
}

// ---------- Mixamo 球員（assets/players/mixamo/，tools/fbx/convert.html 轉出來的）----------
// 男生 Remy、女生 Sophie；動作 anims.json：Hips 的位置存成「腰高的倍數」、speed = 原本跑多快（腰高／秒）
const PRO_DIR = DIR + 'mixamo/';
// Sophie 的上衣下緣：Hips 高度的倍數（模型座標，腳底 = 0）
const PRO_WAIST = 1.08;
async function loadPro(loader) {
  const [m, f, json, tennisJson] = await Promise.all([
    loader.loadAsync(PRO_DIR + 'remy.glb'), loader.loadAsync(PRO_DIR + 'sophie.glb'),
    fetch(PRO_DIR + 'anims.json').then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }),
    // 真人網球動作（tennis.json，Tennis-MoCap CC BY-SA 3.0，tools/mocap/convert.html 轉的）：讀不到就照舊用棒球揮棒
    fetch(PRO_DIR + 'tennis.json').then((r) => (r.ok ? r.json() : [])).catch(() => []),
  ]);
  const clips = {}, speeds = {}, tennis = {};
  for (const j of json) { clips[j.name] = THREE.AnimationClip.parse(j); speeds[j.name] = j.speed || 0; }
  // 每個網球動作：擊球、引拍最深在第幾秒
  for (const j of tennisJson) { clips[j.name] = THREE.AnimationClip.parse(j); tennis[j.name] = { contact: j.contact, coil: j.coil, duration: j.duration }; }
  return { male: m.scene, female: f.scene, clips, speeds, tennis };
}

// 衣服：用綁定姿勢（T-pose）的位置判斷是哪個部位
function dressMaterial(src, look, rig, female) {
  const m = src.clone();
  const lin = (hex) => new THREE.Color(hex);
  const tint = new THREE.Color(look.skin);
  const u = {
    uSkinTint: { value: new THREE.Vector3(tint.r / SKIN_REF.r, tint.g / SKIN_REF.g, tint.b / SKIN_REF.b) },
    uShirt: { value: lin(look.shirt) },
    uShorts: { value: lin(look.shorts) },
    // 球鞋：白色帶一點上衣的顏色
    uShoe: { value: look.shoe ? lin(look.shoe) : lin(0xf4f4f4).lerp(lin(look.shirt), 0.3) },
    uWrist: { value: lin(look.wrist ?? 0xf4f4f4) },
    // longPants：長褲（裁判）；noWrist：沒有護腕
    uRig: { value: new THREE.Vector4(rig.waist, rig.neck, rig.armpit, look.longPants ? rig.ankle + 0.1 : rig.shortsBottom) },
    uRig2: { value: new THREE.Vector4(rig.chest, female && !look.longPants ? rig.chest : rig.sleeve, rig.ankle, look.noWrist ? -10 : rig.wrist) },
    uRig3: { value: new THREE.Vector4(rig.torsoZ, rig.shoulder, rig.legX, 0) },
  };
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRest;')
      // 布料：上衣、短褲的法線換成「繞著身體／手臂／腿的圓筒」方向，再往外撐一點，
      // 肌肉線條就不會透出來（看起來像衣服，不像畫在身上）
      .replace('#include <common>', `#include <common>
uniform vec4 uRig, uRig2, uRig3;`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
float clothW = 0.0;
vec3 clothN = vec3(0.0, 0.0, 1.0);
{
  vec3 rp = position;
  float ax = abs(rp.x), tz = uRig3.x;
  if (rp.y > uRig.x && rp.y < uRig.y - 0.02 && ax < uRig2.x) {
    float a = uRig2.x, b = uRig2.x * 0.62;
    clothN = vec3(rp.x / (a * a), 0.0, (rp.z - tz) / (b * b)); clothW = 0.7;
  } else if (rp.y > uRig.z && ax >= uRig2.x && ax < uRig2.y) {
    clothN = vec3(0.0, rp.y - uRig3.y, rp.z - tz); clothW = 0.7;
  } else if (rp.y > uRig.w && rp.y <= uRig.x) {
    clothN = vec3(rp.x - sign(rp.x) * uRig3.z, 0.0, rp.z - tz); clothW = 0.5;
  }
  if (clothW > 0.0) { clothN = normalize(clothN); objectNormal = normalize(mix(objectNormal, clothN, clothW)); }
}`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;\ntransformed += clothN * 0.009 * step(0.01, clothW);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vRest;
uniform vec3 uSkinTint, uShirt, uShorts, uShoe, uWrist;
uniform vec4 uRig, uRig2;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
float cloth = 0.0;
vec3 clothCol = vec3(0.0);
{
  vec3 r = vRest;
  float ax = abs(r.x);
  float waist = uRig.x, neck = uRig.y, armpit = uRig.z, shortsBottom = uRig.w;
  float chest = uRig2.x, sleeve = uRig2.y, ankle = uRig2.z, wrist = uRig2.w;
  // 領口：脖子那一圈留皮膚，其他到肩膀上緣都是上衣
  bool neckHole = r.y > neck - 0.05 && ax < 0.075 + (r.y - neck + 0.05) * 0.4 && r.z > -0.02;
  bool neckSkin = r.y > neck && ax < 0.08;
  if (!neckHole && !neckSkin && ((r.y > waist && r.y < neck + 0.08 && ax < chest) || (r.y > armpit && r.y < neck + 0.08 && ax < sleeve))) { cloth = 1.0; clothCol = uShirt; }
  else if (r.y > shortsBottom && r.y <= waist + 0.01) { cloth = 1.0; clothCol = uShorts; }
  else if (r.y < ankle - 0.015) { cloth = 1.0; clothCol = r.y < 0.03 ? vec3(0.25) : uShoe; }
  else if (r.y < ankle + 0.12) { cloth = 1.0; clothCol = vec3(0.92); }
  else if (r.x < -wrist + 0.01 && r.x > -wrist - 0.06 && r.y > armpit - 0.15) { cloth = 1.0; clothCol = uWrist; }
}
diffuseColor.rgb = mix(diffuseColor.rgb * uSkinTint, clothCol, cloth);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.85, cloth);')
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nvec3 geoNormal = normal;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(mix(normal, geoNormal, cloth * 0.75));');
  };
  m.customProgramCacheKey = () => 'tennis-dress';
  return m;
}

const tmpV = new THREE.Vector3();
// 綁定姿勢時各部位的高度（模型座標），衣服的範圍照這個算
function measure(scene) {
  scene.updateMatrixWorld(true);
  const y = (n) => scene.getObjectByName(n).getWorldPosition(tmpV).y;
  const x = (n) => Math.abs(scene.getObjectByName(n).getWorldPosition(tmpV).x);
  const pelvis = y('pelvis'), knee = y('calf_r'), shoulder = y('upperarm_r');
  return {
    waist: pelvis + 0.09,
    neck: y('neck_01'),
    armpit: shoulder - 0.08,
    shortsBottom: knee + 0.14,
    chest: x('upperarm_r') + 0.02,
    sleeve: x('upperarm_r') + 0.11,
    ankle: y('foot_r') + 0.02,
    wrist: x('hand_r') - 0.02,
    shoulder,
    torsoZ: scene.getObjectByName('spine_03').getWorldPosition(tmpV).z,
    legX: x('thigh_r'),
  };
}

// 球鞋鞋面：側面輪廓（後跟高、鞋頭低而圓）往左右擠出、邊緣倒圓角。鞋頭朝 +z
function sneakerGeometry(len) {
  const h = len / 2;
  const p = new THREE.Shape();
  p.moveTo(-h, 0.02);
  p.lineTo(-h, 0.065);
  p.quadraticCurveTo(-h + 0.005, 0.092, -h + 0.035, 0.09); // 後跟領口
  p.lineTo(-h + 0.085, 0.08);
  p.quadraticCurveTo(h * 0.05, 0.088, h * 0.45, 0.068); // 鞋帶
  p.quadraticCurveTo(h + 0.012, 0.062, h, 0.022); // 圓鞋頭
  p.lineTo(-h, 0.02);
  const g = new THREE.ExtrudeGeometry(p, { depth: 0.058, bevelEnabled: true, bevelThickness: 0.018, bevelSize: 0.014, bevelSegments: 4, curveSegments: 8 });
  g.translate(0, 0, -0.029);
  g.scale(1, 1.2, 1); // 鞋面高一點，包到腳踝
  g.rotateY(-Math.PI / 2); // 輪廓的 x（前後）轉到 z
  return g;
}

// 球員：root（位置）→ body（傾斜、撲救、上下）→ turn（跑步時朝跑的方向）→ model
// lefty：左手持拍（Mixamo 載不到時的備用人物也要是左手，2026-11-30 使用者回報左手球員還是用右手）
export function buildAthlete(assets, look, gender, lefty = false) {
  const female = gender === 'f';
  const src = female ? assets.female : assets.male;
  const model = clone(src);
  const rig = measure(src);
  const scale = (look.height || 1) * (SHOULDER.y / rig.shoulder);
  model.scale.setScalar(scale);
  model.rotation.y = Math.PI; // 模型面向 +z，球員面向 -z
  const root = new THREE.Group();
  const body = new THREE.Group();
  const turn = new THREE.Group();
  root.add(body);
  body.add(turn);
  turn.add(model);

  const bone = (n) => model.getObjectByName(n);
  // 骨頭在模型裡的縮放（有些匯出的骨架是公分），掛東西上去時要除回來
  const boneScale = (b) => {
    const ws = new THREE.Vector3();
    b.getWorldScale(ws);
    return ws.x / scale;
  };
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.receiveShadow = true;
    o.frustumCulled = false;
    const name = o.material.name || '';
    if (name.startsWith('MI_Superhero')) o.material = dressMaterial(o.material, look, rig, female);
    else if (name.startsWith('MI_Hair')) { o.material = o.material.clone(); o.material.map = null; o.material.color.set(look.hair); }
  });

  // 頭髮：照綁定姿勢的位置掛到頭的骨頭上
  const head = bone('Head');
  model.updateMatrixWorld(true);
  const hairSrc = assets.hair[look.hairStyle] || assets.hair.short;
  const hair = hairSrc.clone(true);
  hair.traverse((o) => {
    if (!o.isMesh) return;
    o.material = o.material.clone();
    o.material.map = null;
    o.material.color.set(look.hair);
    o.material.side = THREE.DoubleSide;
    o.castShadow = true;
  });
  model.add(hair);
  hair.updateMatrixWorld(true);
  head.attach(hair);
  // 帽子、遮陽帽、頭帶（跟程式畫的球員共用）
  const gear = buildGear(look);
  if (gear) {
    const hs = boneScale(head);
    gear.position.set(0, 0.11 / hs, 0.012 / hs);
    gear.scale.setScalar(1 / hs);
    gear.rotation.y = Math.PI;
    head.add(gear);
  }
  // 寬鬆的短褲（男生）：兩條褲管掛在大腿骨頭上，跟著腿動
  if (!female && !look.longPants) {
    const shortsMat = new THREE.MeshStandardMaterial({ color: look.shorts, roughness: 0.85, side: THREE.DoubleSide });
    for (const side of ['l', 'r']) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.115, 0.3, 16, 1, true), shortsMat);
      leg.castShadow = true;
      const thigh = bone(`thigh_${side}`);
      thigh.add(leg);
      // 骨頭的 +y 沿著大腿往下
      leg.position.y = 0.13 / boneScale(thigh);
      leg.scale.setScalar(1 / boneScale(thigh));
    }
    const waistband = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.19, 0.16, 20, 1, true), shortsMat);
    waistband.scale.z = 0.8;
    waistband.castShadow = true;
    const pelvis = bone('pelvis');
    const pw = pelvis.getWorldPosition(new THREE.Vector3());
    waistband.position.copy(model.worldToLocal(new THREE.Vector3(pw.x, pw.y + 0.03 * scale, pw.z)));
    model.add(waistband);
    waistband.updateMatrixWorld(true);
    pelvis.attach(waistband);
  }
  // 女生：腰上加一件短裙
  if (female && !look.longPants && !look.noSkirt) {
    const skirt = new THREE.Mesh(
      new THREE.CylinderGeometry(0.17, 0.25, 0.25, 22, 1, true),
      new THREE.MeshStandardMaterial({ color: look.shorts, roughness: 0.85, side: THREE.DoubleSide }),
    );
    skirt.scale.z = 0.8;
    skirt.castShadow = true;
    const pelvis = bone('pelvis');
    const pw = pelvis.getWorldPosition(new THREE.Vector3());
    skirt.position.copy(model.worldToLocal(new THREE.Vector3(pw.x, pw.y - 0.06 * scale, pw.z)));
    model.add(skirt);
    skirt.updateMatrixWorld(true);
    pelvis.attach(skirt);
  }

  // 球鞋：素材的腳是光腳的形狀，套一雙鞋（鞋面＋鞋底）掛在腳的骨頭上
  root.updateMatrixWorld(true);
  // 鞋面、鞋底、紋路合成一個網格（用頂點顏色分顏色），一隻鞋只要畫一次
  const shoeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 });
  const upperColor = new THREE.Color(look.shoe ?? new THREE.Color(0xf4f4f4).lerp(new THREE.Color(look.shirt), 0.3));
  const painted = (g, color) => {
    g = g.index ? g.toNonIndexed() : g;
    g.deleteAttribute('uv');
    const n = g.attributes.position.count, c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) color.toArray(c, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    return g;
  };
  for (const side of ['l', 'r']) {
    const foot = bone(`foot_${side}`), ball = bone(`ball_${side}`);
    const a = foot.getWorldPosition(new THREE.Vector3()), b = ball.getWorldPosition(new THREE.Vector3());
    const dir = new THREE.Vector3(b.x - a.x, 0, b.z - a.z).normalize();
    const heel = a.clone().addScaledVector(dir, -0.06), toe = b.clone().addScaledVector(dir, 0.085);
    const len = Math.hypot(toe.x - heel.x, toe.z - heel.z);
    const geo = mergeGeometries([
      painted(sneakerGeometry(len), upperColor),
      painted(new THREE.BoxGeometry(0.098, 0.02, len * 0.97).translate(0, 0.014, 0), new THREE.Color(0xe9e6df)),
      painted(new THREE.BoxGeometry(0.09, 0.006, len * 0.93).translate(0, 0.003, 0), new THREE.Color(0x3a3c40)),
    ]);
    const shoe = new THREE.Mesh(geo, shoeMat);
    shoe.castShadow = true;
    shoe.receiveShadow = true;
    shoe.position.set((heel.x + toe.x) / 2, 0, (heel.z + toe.z) / 2);
    shoe.rotation.y = Math.atan2(dir.x, dir.z);
    root.add(shoe);
    shoe.updateMatrixWorld(true);
    foot.attach(shoe);
  }

  // 球拍：每一格照手臂方向擺（跟物理計算一致），不跟骨頭的扭轉
  const racket = buildRacket(look.racket ?? 0x2a2d33);
  root.add(racket);

  const mixer = new THREE.AnimationMixer(model);
  const act = {};
  for (const name of ['Idle_Loop', 'Crouch_Idle_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop']) {
    const a = mixer.clipAction(assets.clips[name]);
    a.play();
    a.setEffectiveWeight(0);
    act[name] = a;
  }
  // 每個人的動作起點錯開，不會同步
  mixer.setTime(Math.random() * 3);

  return {
    athlete: true, lefty, root, body, turn, model, racket, mixer, act,
    // armR = 拿拍的手
    bones: {
      spine: [bone('spine_01'), bone('spine_02'), bone('spine_03')],
      armR: lefty ? [bone('upperarm_l'), bone('lowerarm_l'), bone('hand_l')] : [bone('upperarm_r'), bone('lowerarm_r'), bone('hand_r')],
      armL: lefty ? [bone('upperarm_r'), bone('lowerarm_r'), bone('hand_r')] : [bone('upperarm_l'), bone('lowerarm_l'), bone('hand_l')],
    },
    // 腳步鎖地用：大腿、小腿、腳、腳掌的骨頭，綁定姿勢時腳掌離地多高
    legs: ['l', 'r'].map((sd) => {
      const ball = bone(`ball_${sd}`);
      root.updateMatrixWorld(true);
      return { thigh: bone(`thigh_${sd}`), calf: bone(`calf_${sd}`), foot: bone(`foot_${sd}`), ball, rest: ball.getWorldPosition(new THREE.Vector3()).y, lock: null, anchor: null, w: 0 };
    }),
    leanY: 0, tilt: 0, turnYaw: 0, wrist: 0,
  };
}

// 衣服、頭髮、皮膚重新上色：貼圖先變成灰階（保留皺褶、陰影），再乘上球員自己的顏色
// split：同一個網格上下兩件（Sophie 上衣和短褲是同一個網格）→ 綁定姿勢高度 split.y 以下用 split.color
function tintMaterial(src, color, ref, split) {
  const m = src.clone();
  const u = { uTint: { value: new THREE.Color(color) }, uRef: { value: ref }, uSplitY: { value: split ? split.y : -1e9 }, uTint2: { value: new THREE.Color(split ? split.color : color) } };
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vRestY;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRestY = position.y;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vRestY;\nuniform vec3 uTint, uTint2; uniform float uRef, uSplitY;')
      .replace('#include <map_fragment>', `#include <map_fragment>
{
  float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
  vec3 tint = vRestY < uSplitY ? uTint2 : uTint;
  diffuseColor.rgb = tint * clamp(lum / uRef, 0.0, 1.7);
}`);
  };
  m.customProgramCacheKey = () => `tennis-tint-${split ? 1 : 0}`;
  return m;
}
// 皮膚：貼圖照原樣，整體乘一個倍率換膚色
function skinMaterial(src, tint) {
  const m = src.clone();
  m.color = new THREE.Color(tint.r, tint.g, tint.b);
  return m;
}
// 貼圖的平均顏色（縮成 16×16 再平均）：換顏色時用來算倍率
function averageColor(tex) {
  try {
    const img = tex?.image;
    if (!img) return null;
    const c = document.createElement('canvas');
    c.width = c.height = 16;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0, 16, 16);
    const d = g.getImageData(0, 0, 16, 16).data;
    let r = 0, gg = 0, b = 0, n = 0;
    for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 128) continue; r += d[i]; gg += d[i + 1]; b += d[i + 2]; n++; }
    if (!n) return null;
    // 貼圖是 sRGB，換成線性再比
    return new THREE.Color().setRGB(r / n / 255, gg / n / 255, b / n / 255, THREE.SRGBColorSpace);
  } catch { return null; }
}
const lumOf = (c) => 0.299 * c.r + 0.587 * c.g + 0.114 * c.b;
const avgCache = new WeakMap();
const avgOf = (tex) => { if (!tex) return null; if (!avgCache.has(tex)) avgCache.set(tex, averageColor(tex)); return avgCache.get(tex); };

// Mixamo 骨頭名字（GLTFLoader 會把冒號拿掉）
const MX = (n) => `mixamorig${n}`;
// 每個人物的動作只要轉換一次（Hips 的高度乘回這個人物的腰高）
const proClipCache = new WeakMap();
function proClips(pro, src) {
  if (proClipCache.has(src)) return proClipCache.get(src);
  const hy = src.getObjectByName(MX('Hips')).position.y;
  const hipsRest = src.getObjectByName(MX('Hips')).position;
  const out = {};
  for (const [name, clip] of Object.entries(pro.clips)) {
    const c = clip.clone();
    for (const t of c.tracks) if (t.name.endsWith('Hips.position')) {
      for (let k = 0; k < t.values.length; k += 3) { t.values[k] = hipsRest.x; t.values[k + 1] *= hy; t.values[k + 2] = hipsRest.z; }
    }
    out[name] = c;
  }
  proClipCache.set(src, out);
  return out;
}

// Mixamo 球員：介面跟 buildAthlete 一樣（render.js 不用分）
// lefty：左手持拍——球拍那隻手換成左手（armR／grip.R 指的是「拿拍的手」），姿勢由 render.js 左右鏡像
export function buildPro(assets, look, gender, lefty = false) {
  const pro = assets.pro;
  const female = gender === 'f';
  const src = female ? pro.female : pro.male;
  const model = clone(src);
  src.updateMatrixWorld(true);
  const bone = (n) => model.getObjectByName(MX(n));
  const shoulderY = src.getObjectByName(MX('RightArm')).getWorldPosition(new THREE.Vector3()).y;
  const scale = (look.height || 1) * (SHOULDER.y / shoulderY);
  model.scale.setScalar(scale);
  model.rotation.y = Math.PI; // 模型面向 +z，球員面向 -z
  const root = new THREE.Group(), body = new THREE.Group(), turn = new THREE.Group();
  root.add(body);
  body.add(turn);
  turn.add(model);
  model.updateMatrixWorld(true);

  // 上色：上衣、褲子照球員配色，頭髮照髮色，皮膚照膚色
  const skin = new THREE.Color(look.skin);
  const hipsW = model.getObjectByName(MX('Hips')).getWorldPosition(new THREE.Vector3());
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.receiveShadow = true;
    o.frustumCulled = false;
    const n = o.name.toLowerCase();
    const mat = o.material;
    const avg = avgOf(mat.map);
    const ref = avg ? Math.max(0.03, lumOf(avg)) : 0.3;
    if (/tops/.test(n)) o.material = tintMaterial(mat, look.shirt, ref);
    else if (/bottoms/.test(n)) o.material = tintMaterial(mat, look.shorts, ref);
    else if (/cloth/.test(n)) {
      // 上衣和短褲同一個網格：腰（Hips 往上一點）以下是短褲
      const local = o.worldToLocal(hipsW.clone());
      o.material = tintMaterial(mat, look.shirt, ref, { y: local.y * PRO_WAIST, color: look.shorts });
    } else if (/hair/.test(n) && !/lash/.test(n)) o.material = tintMaterial(mat, look.hair, ref);
    else if (/body/.test(n) && avg) {
      const t = new THREE.Color(skin.r / Math.max(0.02, avg.r), skin.g / Math.max(0.02, avg.g), skin.b / Math.max(0.02, avg.b));
      // 倍率不要太誇張（臉、嘴唇的顏色會跑掉）
      t.r = Math.min(1.6, t.r); t.g = Math.min(1.6, t.g); t.b = Math.min(1.6, t.b);
      o.material = skinMaterial(mat, t);
    }
  });

  // 帽子、遮陽帽、頭帶：掛在頭的骨頭上
  const head = bone('Head');
  const gear = buildGear(look);
  if (gear) {
    const ws = new THREE.Vector3();
    head.getWorldScale(ws);
    const hs = ws.x / scale;
    const top = bone('HeadTop_End');
    const topLocal = top ? top.position.clone() : new THREE.Vector3(0, 0.2 / hs, 0);
    // 頭頂往下約 9 cm（帽子戴在頭上，不是浮在頭頂）
    gear.position.copy(topLocal).multiplyScalar(1 - 0.09 / Math.max(0.05, topLocal.length() * hs));
    gear.scale.setScalar(1 / hs);
    gear.rotation.y = Math.PI;
    head.add(gear);
  }

  const racket = buildRacket(look.racket ?? 0x2a2d33);
  root.add(racket);

  const armRestPro = {
    r: armRest(model, [bone('RightArm'), bone('RightForeArm'), bone('RightHand')]),
    l: armRest(model, [bone('LeftArm'), bone('LeftForeArm'), bone('LeftHand')]),
  };
  const grip = {
    R: handRest(model, bone('RightHand'), fingersOf(bone, 'Right')),
    L: handRest(model, bone('LeftHand'), fingersOf(bone, 'Left')),
  };
  const clips = proClips(pro, src);
  const mixer = new THREE.AnimationMixer(model);
  const act = {};
  // 揮擊：棒球揮棒（沒鏡像）的轉身方向跟右手正拍一樣（先轉向右邊、再轉回來面對球網），鏡像的那個當反拍
  const names = { swingFH: 'backhand', swingBH: 'forehand' };
  for (const name of ['ready', 'jog', 'jogBack', 'sprint', 'diveL', 'diveR', 'victory', 'upset', 'swingFH', 'swingBH', ...Object.keys(pro.tennis || {})]) {
    const a = mixer.clipAction(clips[names[name] || name]);
    // 撲救、慶祝、網球動作只播一次、停在最後一格（網球動作送拍播到底時，以前會繞回開頭，身體一格跳回引拍）
    if (['diveL', 'diveR', 'victory', 'upset'].includes(name) || pro.tennis?.[name]) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
    a.play();
    a.setEffectiveWeight(0);
    act[name] = a;
  }
  // 原本的跑速（m/s）= 腰高的倍數 × 這個人的腰高
  const hipsM = hipsW.y;
  const hipsHeight = hipsM; // 坐下時身體要往下放多少
  const runSpeed = { jog: pro.speeds.jog * hipsM, jogBack: pro.speeds.jogBack * hipsM, sprint: pro.speeds.sprint * hipsM };
  mixer.setTime(Math.random() * 3);

  root.updateMatrixWorld(true);
  return {
    athlete: true, pro: true, lefty, hipsHeight, root, body, turn, model, racket, mixer, act, runSpeed, tennis: pro.tennis || {},
    armRest: lefty ? { r: armRestPro.l, l: armRestPro.r } : armRestPro,
    grip: lefty ? { R: grip.L, L: grip.R } : grip,
    // armR = 拿拍的手、armL = 另一隻手
    bones: {
      spine: [bone('Spine'), bone('Spine1'), bone('Spine2')],
      armR: lefty ? [bone('LeftArm'), bone('LeftForeArm'), bone('LeftHand')] : [bone('RightArm'), bone('RightForeArm'), bone('RightHand')],
      armL: lefty ? [bone('RightArm'), bone('RightForeArm'), bone('RightHand')] : [bone('LeftArm'), bone('LeftForeArm'), bone('LeftHand')],
    },
    legs: ['Left', 'Right'].map((S) => {
      const ball = bone(`${S}ToeBase`);
      return { thigh: bone(`${S}UpLeg`), calf: bone(`${S}Leg`), foot: bone(`${S}Foot`), ball, rest: ball.getWorldPosition(new THREE.Vector3()).y, lock: null, anchor: null, w: 0 };
    }),
    leanY: 0, tilt: 0, turnYaw: 0, wrist: 0,
  };
}

// 場邊的人（主審、線審、球童）：同一套寫實人物，不拿球拍
// pose：stand 站著、kneel 蹲著（網柱旁的球童）、sit 坐著（主審、側邊線審）
// seat = 坐的時候屁股離 root 多高；update(dt, look)：look = 頭往左右轉幾度
export function buildBystander(assets, look, gender, pose, seat = 0.48) {
  const v = buildAthlete(assets, { noWrist: true, ...look }, gender);
  v.root.remove(v.racket);
  const clip = pose === 'kneel' ? 'Crouch_Idle_Loop' : 'Idle_Loop';
  v.act[clip].setEffectiveWeight(1);
  const bone = (n) => v.model.getObjectByName(n);
  const neck = bone('neck_01'), head = bone('Head');
  const legs = ['l', 'r'].map((sd) => [bone(`thigh_${sd}`), bone(`calf_${sd}`), bone(`foot_${sd}`)]);
  if (pose === 'sit') {
    v.root.updateMatrixWorld(true);
    const pelvisY = v.root.worldToLocal(bone('pelvis').getWorldPosition(new THREE.Vector3())).y;
    v.body.position.y = seat - pelvisY;
  }
  const q = new THREE.Quaternion(), d = new THREE.Vector3();
  const dirW = (x, y, z) => d.set(x, y, z).normalize().applyQuaternion(q);
  // 動作切換（球童去撿球）：idle 原本的姿勢、run 慢跑、crouch 蹲下撿球；權重慢慢換過去
  let motion = 'idle';
  const w = { Idle_Loop: clip === 'Idle_Loop' ? 1 : 0, Crouch_Idle_Loop: clip === 'Crouch_Idle_Loop' ? 1 : 0, Jog_Fwd_Loop: 0 };
  return {
    root: v.root,
    setMotion(m, speed = 0) {
      motion = m;
      v.act.Jog_Fwd_Loop.setEffectiveTimeScale(Math.max(0.6, speed / RUN_CLIP.jog));
    },
    update(dt, lookYaw) {
      const want = motion === 'run' ? 'Jog_Fwd_Loop' : motion === 'crouch' ? 'Crouch_Idle_Loop' : clip;
      for (const k of Object.keys(w)) {
        w[k] += ((k === want ? 1 : 0) - w[k]) * Math.min(1, dt * 8);
        v.act[k].setEffectiveWeight(w[k]);
      }
      v.mixer.update(dt);
      v.root.updateMatrixWorld(true);
      v.root.getWorldQuaternion(q);
      if (pose === 'sit') {
        // 大腿往前、小腿往下、腳掌往前；手放在大腿上
        for (const [i, [thigh, calf, foot]] of legs.entries()) {
          const sx = i === 0 ? -1 : 1;
          pointBone(thigh, dirW(sx * 0.12, -0.08, -1));
          pointBone(calf, dirW(sx * 0.05, -1, -0.12));
          pointBone(foot, dirW(0, -0.35, -1));
        }
        for (const [sd, sx] of [['l', -1], ['r', 1]]) {
          pointBone(bone(`upperarm_${sd}`), dirW(sx * 0.15, -1, -0.45));
          const fore = dirW(sx * 0.08, -0.3, -1);
          pointBone(bone(`lowerarm_${sd}`), fore);
          pointBone(bone(`hand_${sd}`), fore);
        }
      }
      // 頭跟著球轉（脖子、頭各轉一半）
      twistBone(neck, lookYaw * 0.4);
      twistBone(head, lookYaw * 0.6);
    },
  };
}

const RUN_CLIP = { jog: 4.0, sprint: 6.0 };

// 腳步鎖地：腳掌碰到地面時記下位置，之後腳就固定在那裡（大腿、小腿用兩節 IK 去搆），抬腳才放開。
// 跑步動作檔的腳著地時會前後滑，身體往前探（搆球）時腳也會被拖著走，鎖住就不會
// 腳被拉太遠（身體已經跑開）就放開，下一步再重新鎖
const PLANT = { contact: 0.06, release: 0.3, blend: 0.03 };
const vHip = new THREE.Vector3(), vK = new THREE.Vector3(), vA = new THREE.Vector3(), vT = new THREE.Vector3(), vB = new THREE.Vector3();
const vD1 = new THREE.Vector3(), vD2 = new THREE.Vector3(), vPole = new THREE.Vector3(), qFoot = new THREE.Quaternion();
// 把骨頭在世界座標轉一下，讓 from 方向變成 to 方向
function rotateWorld(bone, from, to) {
  qb.setFromUnitVectors(from, to);
  bone.getWorldQuaternion(qa);
  qa.premultiply(qb);
  bone.parent.getWorldQuaternion(qc);
  bone.quaternion.copy(qc.invert().multiply(qa));
  bone.updateMatrixWorld(true);
}
function plantFeet(v, dt, grounded) {
  for (const leg of v.legs) {
    leg.ball.getWorldPosition(vB);
    leg.foot.getWorldPosition(vA);
    const down = grounded && vB.y < leg.rest + PLANT.contact;
    // 被拉太遠放開後，要等這隻腳抬起來才重新鎖（不然腳會一格跳到新位置）
    if (!down) leg.wait = false;
    if (down && !leg.lock && !leg.wait) leg.lock = vA.clone();
    if (!down) leg.lock = null;
    else if (leg.lock && Math.hypot(vA.x - leg.lock.x, vA.z - leg.lock.z) > PLANT.release) { leg.lock = null; leg.wait = true; }
    if (leg.lock) leg.anchor = leg.lock;
    // 放開時慢慢淡出（anchor = 最後鎖住的位置），不會一格跳回去
    leg.w = Math.max(0, Math.min(1, leg.w + (leg.lock ? dt : -dt) / PLANT.blend));
    if (leg.w <= 0 || !leg.anchor) continue;
    // 目標：腳踝停在鎖住的位置（高度照動作檔）
    vT.set(lerp(vA.x, leg.anchor.x, leg.w), vA.y, lerp(vA.z, leg.anchor.z, leg.w));
    leg.thigh.getWorldPosition(vHip);
    leg.calf.getWorldPosition(vK);
    leg.foot.getWorldQuaternion(qFoot);
    const l1 = vHip.distanceTo(vK), l2 = vK.distanceTo(vA);
    vD1.subVectors(vT, vHip);
    const d = Math.min(l1 + l2 - 1e-3, Math.max(Math.abs(l1 - l2) + 1e-3, vD1.length()));
    vD1.normalize();
    // 膝蓋往動作檔原本彎的方向彎
    vPole.subVectors(vK, vHip);
    vPole.addScaledVector(vD1, -vPole.dot(vD1));
    if (vPole.lengthSq() < 1e-8) continue;
    vPole.normalize();
    const a = Math.acos(Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))));
    const knee = vD2.copy(vD1).multiplyScalar(Math.cos(a) * l1).addScaledVector(vPole, Math.sin(a) * l1).add(vHip);
    rotateWorld(leg.thigh, vK.sub(vHip).normalize(), knee.clone().sub(vHip).normalize());
    leg.calf.getWorldPosition(vK);
    leg.foot.getWorldPosition(vA);
    rotateWorld(leg.calf, vA.sub(vK).normalize(), vT.sub(vK).normalize());
    // 腳掌維持動作檔原本的方向
    leg.foot.parent.getWorldQuaternion(qc);
    leg.foot.quaternion.copy(qc.invert().multiply(qFoot));
    leg.foot.updateMatrixWorld(true);
  }
}
const qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), qc = new THREE.Quaternion();
const vAxis = new THREE.Vector3(), vUp = new THREE.Vector3(0, 1, 0);

// ---------- 手臂關節限制（2026-11-30 使用者：不要做出人類做不出來的動作）----------
// 以前上臂、前臂、手各自轉向，手肘可能往反方向折、前臂整個扭過去。改成：
// 上臂從綁定姿勢（T-pose）開始轉，手肘只能往「身體前面」那一邊彎（像門的鉸鏈），
// 上臂繞自己的軸最多轉 ±95 度、手肘最多彎 150 度；手照前臂方向，不另外轉
const ARM_LIMIT = { twist: 1.65, elbow: 2.6 };
// 綁定姿勢時記下：三節骨頭原本的旋轉、手肘往哪邊彎（上臂自己的座標）
function armRest(model, chain) {
  model.updateMatrixWorld(true);
  const front = new THREE.Vector3(0, 0, 1).applyQuaternion(model.getWorldQuaternion(new THREE.Quaternion()));
  const q = chain[0].getWorldQuaternion(new THREE.Quaternion()).invert();
  const bend = front.applyQuaternion(q);
  bend.y = 0;
  bend.normalize();
  return { q: chain.map((b) => b.quaternion.clone()), bend };
}
const qTw = new THREE.Quaternion(), vFl = new THREE.Vector3(), vPerp = new THREE.Vector3(), vBend = new THREE.Vector3(), vY = new THREE.Vector3(0, 1, 0);
// upperW、foreW：上臂、前臂想要的世界方向。回傳實際的前臂方向（世界）
function aimArm(chain, rest, upperW, foreW, out) {
  const [u, f, h] = chain;
  u.quaternion.copy(rest.q[0]);
  u.updateMatrixWorld(true);
  pointBone(u, upperW);
  // 前臂方向換到上臂自己的座標：跟骨頭軸的夾角 = 手肘彎幾度，垂直的部分 = 往哪邊彎
  u.getWorldQuaternion(qa);
  vFl.copy(foreW).applyQuaternion(qa.invert());
  const cos = Math.max(-1, Math.min(1, vFl.y));
  let bendA = Math.min(ARM_LIMIT.elbow, Math.acos(cos));
  vPerp.set(vFl.x, 0, vFl.z);
  if (vPerp.lengthSq() > 1e-6 && bendA > 0.05) {
    vPerp.normalize();
    // 上臂繞自己的軸轉，讓手肘彎的方向對到前臂（超過限制就只轉到限制，前臂跟著少彎到那邊）
    let tw = Math.atan2(rest.bend.x * vPerp.z - rest.bend.z * vPerp.x, rest.bend.x * vPerp.x + rest.bend.z * vPerp.z);
    tw = -tw;
    const lim = Math.max(-ARM_LIMIT.twist, Math.min(ARM_LIMIT.twist, tw));
    if (Math.abs(lim - tw) > 1e-3) bendA *= Math.max(0, Math.cos(tw - lim)); // 轉不過去：少彎一點，不要反折
    u.quaternion.multiply(qTw.setFromAxisAngle(vY, lim));
    u.updateMatrixWorld(true);
  } else bendA = 0;
  // 前臂：從綁定姿勢（跟上臂一直線）沿著鉸鏈彎 bendA
  f.quaternion.copy(rest.q[1]);
  f.updateMatrixWorld(true);
  u.getWorldQuaternion(qa);
  vBend.copy(rest.bend).multiplyScalar(Math.sin(bendA)).addScaledVector(vY, Math.cos(bendA)).applyQuaternion(qa);
  pointBone(f, vBend);
  // 手：照前臂方向（綁定姿勢的相對角度）
  h.quaternion.copy(rest.q[2]);
  h.updateMatrixWorld(true);
  return out.copy(vBend);
}

// 讓骨頭（沿著自己的 +y）指向世界座標的方向 dir
function pointBone(b, dir) {
  b.getWorldQuaternion(qa);
  vAxis.set(0, 1, 0).applyQuaternion(qa);
  qb.setFromUnitVectors(vAxis, dir);
  qa.premultiply(qb);
  b.parent.getWorldQuaternion(qc);
  b.quaternion.copy(qc.invert().multiply(qa));
  b.updateMatrixWorld(true);
}

// 骨頭繞世界的垂直軸轉 angle
// 動作檔的姿勢存一份（2026-12-02 使用者：待機時人會自己亂抖）：
// three 的 AnimationMixer 算出來的值跟上一格一樣時不會寫回骨頭（PropertyMixer 會比較），
// 動作停在同一格（發球前站著、引拍停住）時，程式加的扭腰、腳步 IK 就一格一格疊上去，疊到動作值有一點變化才整個跳回來 → 亂抖。
// 所以播動作前先把骨頭還原成上一格動作的結果，播完再存一份（還沒疊程式的調整）
function restoreClipPose(v) {
  if (!v.clipBones) {
    v.clipBones = [];
    v.model.traverse((o) => { if (o.isBone) v.clipBones.push(o); });
    v.clipPose = new Float64Array(v.clipBones.length * 4);
    saveClipPose(v);
    return;
  }
  const q = v.clipPose;
  v.clipBones.forEach((b, i) => b.quaternion.set(q[i * 4], q[i * 4 + 1], q[i * 4 + 2], q[i * 4 + 3]));
}
function saveClipPose(v) {
  const q = v.clipPose;
  v.clipBones.forEach((b, i) => { q[i * 4] = b.quaternion.x; q[i * 4 + 1] = b.quaternion.y; q[i * 4 + 2] = b.quaternion.z; q[i * 4 + 3] = b.quaternion.w; });
}

function twistBone(b, angle) {
  b.getWorldQuaternion(qa);
  qb.setFromAxisAngle(vUp, angle);
  qa.premultiply(qb);
  b.parent.getWorldQuaternion(qc);
  b.quaternion.copy(qc.invert().multiply(qa));
  b.updateMatrixWorld(true);
}

// 碰球前後：用兩節手臂的 IK 讓拍面中心剛好落在球上（球太近就彎手肘，太遠就打直伸過去）
// hit = { lateral, height, front, w }：球在球員座標的位置、w = 這一格要修正多少（0 ~ 1）
const SWEET_IN_RACKET = 0.04 + RACKET.handle - 0.05 + RACKET.throat + RACKET.headLen / 2;
const vS = new THREE.Vector3(), vE = new THREE.Vector3(), vH = new THREE.Vector3(), vD = new THREE.Vector3(), vN = new THREE.Vector3();
// extra = 手腕之後還有多長（球拍到拍面中心；空手拿球就是手掌）
function reachRacket(v, chain, hit, upper, fore, extra) {
  v.root.updateMatrixWorld(true);
  chain[0].getWorldPosition(vS); chain[1].getWorldPosition(vE); chain[2].getWorldPosition(vH);
  const lu = vS.distanceTo(vE), lf = vE.distanceTo(vH) + extra;
  v.root.worldToLocal(vS);
  vD.set(hit.lateral, hit.height, -hit.front).sub(vS);
  const d = Math.max(Math.abs(lu - lf) + 0.01, Math.min(lu + lf - 0.001, vD.length()));
  vD.normalize();
  // 手肘往下、往身體後面彎（跟真的揮拍一樣）
  vN.set(0, -1, 0.35);
  vN.addScaledVector(vD, -vD.dot(vN)).normalize();
  const a = Math.acos(Math.max(-1, Math.min(1, (lu * lu + d * d - lf * lf) / (2 * lu * d))));
  const up = vTmp.copy(vD).multiplyScalar(Math.cos(a)).addScaledVector(vN, Math.sin(a));
  const fo = vE.copy(vD).multiplyScalar(d).addScaledVector(up, -lu).normalize();
  upper.lerp(up, hit.w).normalize();
  fore.lerp(fo, hit.w).normalize();
}

const DEFAULT_FOLD = [0, 1, 0];
const vFoldT = new THREE.Vector3(), vFoldR = new THREE.Vector3();
// 前臂方向：上臂方向 dir 往 fold 那一邊彎 angle
function bendDir(dir, fold, angle, out) {
  if (angle < 1e-3) return out.copy(dir);
  const n = vTmp.copy(fold).addScaledVector(dir, -fold.dot(dir));
  if (n.lengthSq() < 1e-6) n.set(0, 1, 0).addScaledVector(dir, -dir.y);
  n.normalize();
  return out.copy(dir).multiplyScalar(Math.cos(angle)).addScaledVector(n, Math.sin(angle));
}
const vTmp = new THREE.Vector3();

// 球員自己座標的手臂方向（跟 figure.js 的手臂一樣：yaw 繞垂直軸、pitch 往上）
const armDir = (yaw, pitch, out) => out.set(Math.cos(pitch) * Math.cos(yaw), Math.sin(pitch), -Math.cos(pitch) * Math.sin(yaw));

const vDir = new THREE.Vector3(), vElbow = new THREE.Vector3(), qRoot = new THREE.Quaternion(), vSide = new THREE.Vector3();
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// 每一格：pose = render.js 算好的姿勢（手臂 yaw/pitch、轉身、傾斜、手腕）
// k = 往姿勢靠近的比例；moving = { speed, turn, dir }：跑多快、往哪個方向、是不是倒退
export function updateAthlete(v, p, pose, k, { speed, turn, dir, swinging, dt, hop = 0, react = null, bodyClip = null, bodyRelative = false, sit = false }) {
  // 下半身：待機（微蹲的準備姿勢）↔ 慢跑 ↔ 衝刺
  const run = smoothstep(0.3, 1.4, speed);
  const sprint = smoothstep(4.2, 5.8, speed);
  // 準備時蹲低一點，揮拍時站直（肩膀高度跟物理一致）；打低球時用蹲的，不是整個人往地下沉
  const low = Math.min(0.35, Math.max(0, -v.leanY) * 1.6);
  const ready = Math.min(1, (swinging ? 0.15 : 0.4) + low);
  restoreClipPose(v);
  if (v.pro) proLocomotion(v, { run, sprint, speed, dir, dt, react, bodyClip });
  else {
  v.act.Idle_Loop.setEffectiveWeight((1 - run) * (1 - ready));
  v.act.Crouch_Idle_Loop.setEffectiveWeight((1 - run) * ready);
  v.act.Jog_Fwd_Loop.setEffectiveWeight(run * (1 - sprint));
  v.act.Sprint_Loop.setEffectiveWeight(run * sprint);
  // 動作檔原本的速度（腳踩在地上時往後移多快；腳掌從腳跟滾到腳尖，著地時快慢不一，取平均）：
  // 慢跑約 4 m/s、衝刺約 6 m/s（實測，用 ?debug 停住畫面量腳的移動）。照實際跑速播快慢，腳才不會在地上滑
  const ts = dir * Math.max(0.5, Math.min(1.6, speed / RUN_CLIP.jog));
  v.act.Jog_Fwd_Loop.setEffectiveTimeScale(ts);
  v.act.Sprint_Loop.setEffectiveTimeScale(dir * Math.max(0.6, Math.min(1.4, speed / RUN_CLIP.sprint)));
  v.mixer.update(dt);
  }
  saveClipPose(v);
  // 分與分之間的慶祝／懊惱：全身照動作檔，手臂不另外轉
  if (v.pro && v.reactW > 0.5) return;

  // 身體：揮拍時往球伸、低球蹲低、發球跳起
  v.body.position.x = lerp(v.body.position.x, pose.lean.x, k);
  v.body.position.z = lerp(v.body.position.z, pose.lean.z, k);
  v.leanY = lerp(v.leanY, pose.lean.y, k);
  v.body.position.y = Math.max(0, v.leanY) + hop; // 發球跳起來、對手擊球時的小跳步
  // 換邊休息坐在椅子上：身體往下放到屁股在椅面上（v.sitK 慢慢變過去）
  v.sitK = lerp(v.sitK || 0, sit ? 1 : 0, Math.min(1, dt * 5));
  if (v.sitK > 0.01 && v.hipsHeight) v.body.position.y -= v.sitK * Math.max(0, v.hipsHeight - SIT.seat - 0.06);
  v.tilt = lerp(v.tilt, swinging ? 0 : -0.06 * run, Math.min(1, dt * 8));
  v.body.rotation.x = v.tilt;

  // 跑步時整個人轉向跑的方向，上半身再轉回來面對球網
  // 轉身速度有上限（每秒約 8 弧度）：自動跑位突然換方向時，以前一格就轉二、三十度（2026-12-01 使用者：不流暢）
  const turnStep = lerp(v.turnYaw, -turn, Math.min(1, dt * 10)) - v.turnYaw;
  v.turnYaw += Math.max(-dt * 8, Math.min(dt * 8, turnStep));
  // bodyYaw：揮拍時整個人轉向球（很快轉過去，碰球時已經轉好）
  // 速度 14：揮拍 0.12 秒後約轉好 8 成（以前 25，一格轉十幾度，看起來一下子扭過去）
  const byStep = lerp(v.bodyYaw || 0, pose.bodyYaw || 0, 1 - Math.exp(-dt * 14)) - (v.bodyYaw || 0);
  v.bodyYaw = (v.bodyYaw || 0) + Math.max(-dt * 9, Math.min(dt * 9, byStep));
  v.turn.rotation.y = v.turnYaw + v.bodyYaw;
  v.root.updateMatrixWorld(true);
  if (v.plant !== false && v.sitK < 0.05) plantFeet(v, dt, v.body.position.y < 0.02);
  if (v.sitK > 0.01) sitLegs(v, v.sitK);
  const b = v.bones;
  // 上半身轉回來面對球網，但腰最多扭 1.1（約 63 度），再多身體會扭得不自然
  // 揮擊動作檔已經轉了腰，程式再加的扭轉要少一點，不然轉過頭
  // bodyRelative（走回定位、轉身背對球網）：上半身和手臂跟著身體，不轉回來面對球網
  const torsoT = bodyRelative ? 0 : Math.max(-1.1, Math.min(1.1, pose.torsoYaw - v.turnYaw)) * (1 - 0.75 * (v.bodyW || 0));
  // 腰的扭轉慢慢轉過去（揮拍一開始姿勢會換，以前這一格直接跳到新的角度）
  v.torso = lerp(v.torso ?? torsoT, torsoT, 1 - Math.exp(-dt * 12));
  const torso = v.torso;
  const yawAdd = bodyRelative ? v.turnYaw : 0;
  for (const s of b.spine) twistBone(s, torso / 3);

  // 手臂：照姿勢的方向轉骨頭（root 的旋轉 = 遠端球員轉 180 度）
  v.root.getWorldQuaternion(qRoot);
  v.armYaw = lerp(v.armYaw ?? pose.yaw, pose.yaw, k);
  v.armPitch = lerp(v.armPitch ?? pose.pitch, pose.pitch, k);
  v.leftYaw = lerp(v.leftYaw ?? pose.leftYaw, pose.leftYaw, k);
  v.leftPitch = lerp(v.leftPitch ?? pose.leftPitch, pose.leftPitch, k);
  v.wrist = lerp(v.wrist, pose.wrist || 0, k);
  // 手肘：elbow = 彎幾度（0 = 打直，碰球那一刻一定打直，球拍位置才跟物理一致）
  // fold = 前臂往哪個方向彎（球員自己的座標）：引拍時往上、收拍時往後繞過肩膀
  v.elbow = lerp(v.elbow ?? 0, pose.elbow || 0, k);
  v.leftElbow = lerp(v.leftElbow ?? 0, pose.leftElbow || 0, k);
  vFoldT.fromArray(pose.fold || DEFAULT_FOLD);
  v.fold = (v.fold || vFoldT.clone()).lerp(vFoldT, k);
  const fore = new THREE.Vector3();
  for (const [chain, yaw, pitch, elbow] of [[b.armR, v.armYaw, v.armPitch, v.elbow], [b.armL, v.leftYaw, v.leftPitch, v.leftElbow]]) {
    armDir(yaw + yawAdd, pitch, vDir);
    bendDir(vDir, yawAdd ? vFoldR.copy(v.fold).applyAxisAngle(vUp, yawAdd) : v.fold, elbow, fore);
    if (chain === b.armR && pose.hit?.w > 0.01) reachRacket(v, chain, pose.hit, vDir, fore, SWEET_IN_RACKET);
    if (chain === b.armL && pose.leftHit?.w > 0.01) reachRacket(v, chain, pose.leftHit, vDir, fore, 0.06);
    const upper = vElbow.copy(vDir).applyQuaternion(qRoot);
    // 打直時上臂也稍微往下垂一點，看起來比較自然
    if (elbow < 0.2 && !((chain === b.armR ? pose.hit : pose.leftHit)?.w > 0.01)) upper.addScaledVector(vUp, -0.15 * (1 - elbow / 0.2)).normalize();
    const foreW = vSide.copy(fore).applyQuaternion(qRoot);
    const rest = chain === b.armR ? v.armRest?.r : v.armRest?.l;
    if (rest) {
      // 有關節限制：前臂照實際彎得到的方向（球拍跟著手，不會跟手分開）
      aimArm(chain, rest, upper, foreW, foreW);
      if (chain === b.armR) v.foreLocal = (v.foreLocal || new THREE.Vector3()).copy(foreW).applyQuaternion(qa.copy(qRoot).invert());
    } else {
      pointBone(chain[0], upper);
      pointBone(chain[1], foreW);
      pointBone(chain[2], foreW);
      if (chain === b.armR) v.foreLocal = (v.foreLocal || new THREE.Vector3()).copy(fore);
    }
  }

  // 球拍：握把從手掌開始，方向 = 前臂方向再加上手腕角度
  const hand = b.armR[2];
  hand.getWorldPosition(vElbow);
  v.root.worldToLocal(vElbow);
  const f = v.foreLocal;
  vElbow.addScaledVector(f, 0.04);
  v.racket.position.copy(vElbow);
  v.racket.rotation.set(0, 0, 0);
  v.racket.rotation.order = 'YXZ';
  v.racket.rotation.y = Math.atan2(-f.z, f.x);
  v.racket.rotation.z = Math.asin(Math.max(-1, Math.min(1, f.y))) + v.wrist;
  if (v.grip) gripRacket(v);
  // 坐著時球拍放下（不拿在手上）
  v.racket.visible = v.sitK < 0.5;
}

// ---------- 握拍（2026-11-30 使用者：球拍拿的感覺有點怪——以前手指半張開、拍柄從手下面穿過去）----------
// 球拍的方向照舊（跟物理一致），改成讓手去握它：手掌貼著拍面方向、拍柄斜斜穿過手掌（從手掌根部到虎口，
// 跟拍柄差約 40 度，像真的握手式握法），手指彎起來包住拍柄；球拍改從拳頭中間伸出去
const GRIP = { angle: 0.7, palm: 0.068, depth: 0.026 };
// 手指每一節彎幾度：[第一節, 第二節, 第三節]；左手（扶拍喉、拿球）輕輕彎
const CURL = { R: [1.25, 1.45, 0.9], thumbR: [0.35, 0.45, 0.35], L: [0.45, 0.6, 0.4], thumbL: [0.15, 0.25, 0.2] };
const qG = new THREE.Quaternion(), mG = new THREE.Matrix4(), mL = new THREE.Matrix4();
const vR = new THREE.Vector3(), vN2 = new THREE.Vector3(), vQ = new THREE.Vector3(), vYd = new THREE.Vector3(), vTd = new THREE.Vector3(), vPd = new THREE.Vector3(), vW = new THREE.Vector3();
// 綁定姿勢（T-pose，手心朝下、拇指朝前）記下手和每節手指的軸：fingers（指尖方向 = 骨頭 +y）、palm（手心）、thumb（拇指那一側）
function handRest(model, hand, fingerBones) {
  model.updateMatrixWorld(true);
  const front = new THREE.Vector3(0, 0, 1).applyQuaternion(model.getWorldQuaternion(new THREE.Quaternion()));
  const down = new THREE.Vector3(0, -1, 0);
  const local = (b, w) => w.clone().applyQuaternion(b.getWorldQuaternion(new THREE.Quaternion()).invert());
  const y = new THREE.Vector3(0, 1, 0);
  const palm = local(hand, down); palm.addScaledVector(y, -palm.dot(y)).normalize();
  const thumb = new THREE.Vector3().crossVectors(palm, y).normalize();
  if (thumb.dot(local(hand, front)) < 0) thumb.negate();
  return {
    q: hand.quaternion.clone(), palm, thumb,
    fingers: fingerBones.map(({ b, thumb: isThumb, seg }) => {
      const p = local(b, down); p.addScaledVector(y, -p.dot(y)).normalize();
      // 往手心彎：繞 y × palm 轉
      return { b, q: b.quaternion.clone(), axis: new THREE.Vector3().crossVectors(y, p).normalize(), isThumb, seg };
    }),
  };
}
function fingersOf(bone, side) {
  const out = [];
  for (const name of ['Index', 'Middle', 'Ring', 'Pinky', 'Thumb']) for (let seg = 1; seg <= 3; seg++) {
    const b = bone(`${side}Hand${name}${seg}`);
    if (b) out.push({ b, thumb: name === 'Thumb', seg: seg - 1 });
  }
  return out;
}
function curlFingers(rest, curl, thumbCurl) {
  for (const f of rest.fingers) {
    f.b.quaternion.copy(f.q).multiply(qG.setFromAxisAngle(f.axis, (f.isThumb ? thumbCurl : curl)[f.seg]));
  }
}
function gripRacket(v) {
  const g = v.grip.R, hand = v.bones.armR[2];
  v.root.updateMatrixWorld(true);
  v.root.getWorldQuaternion(qRoot);
  // 球拍的長軸（+x）、拍面法線（+z），換到世界座標
  v.racket.updateMatrixWorld(true);
  v.racket.getWorldQuaternion(qa);
  vR.set(1, 0, 0).applyQuaternion(qa);
  vN2.set(0, 0, 1).applyQuaternion(qa);
  // 手心對著拍面、手指方向跟拍柄差 GRIP.angle（往小指那邊），拇指在拍頭那一側
  vPd.copy(vN2);
  vQ.crossVectors(vPd, vR);
  const h = Math.sign(new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), g.palm).dot(g.thumb)) || 1;
  // thumb = h × (fingers × palm)：要讓拇指那一側朝拍頭，手指往另一邊轉
  vYd.copy(vR).multiplyScalar(Math.cos(GRIP.angle)).addScaledVector(vQ, -h * Math.sin(GRIP.angle));
  vTd.crossVectors(vYd, vPd).multiplyScalar(h);
  if (vTd.dot(vR) < 0) { vYd.copy(vR).multiplyScalar(Math.cos(GRIP.angle)).addScaledVector(vQ, h * Math.sin(GRIP.angle)); vTd.crossVectors(vYd, vPd).multiplyScalar(h); }
  // 手的旋轉：把（手指, 手心, 拇指）的本地軸對到想要的世界方向
  mL.makeBasis(new THREE.Vector3(0, 1, 0), g.palm, g.thumb);
  mG.makeBasis(vYd, vPd, vTd.normalize());
  qa.setFromRotationMatrix(mG.multiply(mL.invert()));
  hand.parent.getWorldQuaternion(qc);
  hand.quaternion.copy(qc.invert().multiply(qa));
  hand.updateMatrixWorld(true);
  curlFingers(v.grip.R, CURL.R, CURL.thumbR);
  curlFingers(v.grip.L, CURL.L, CURL.thumbL);
  // 球拍從拳頭中間伸出去：手腕 → 手掌中間 → 往手心那一側一點（拍柄的中心）
  hand.getWorldPosition(vW);
  vW.addScaledVector(vYd, GRIP.palm).addScaledVector(vPd, GRIP.depth);
  v.root.worldToLocal(vW);
  v.racket.position.copy(vW);
}

// Mixamo 球員的下半身：預備姿勢（守門員的預備動作，膝蓋彎、重心低）↔ 慢跑／倒退跑 ↔ 衝刺
// react = 'victory' | 'upset' | null：分與分之間贏球慶祝、輸球懊惱（全身播一次）
function proLocomotion(v, { run, sprint, speed, dir, dt, react, bodyClip }) {
  const a = v.act;
  const back = dir < 0 ? 1 : 0;
  const want = {
    ready: 1 - run,
    jog: run * (1 - sprint) * (1 - back),
    jogBack: run * back,
    sprint: run * sprint * (1 - back),
  };
  // 慶祝／懊惱：開始時從頭播，權重慢慢換過去
  if (react !== v.react) {
    v.react = react;
    if (react) a[react].reset().play();
  }
  v.reactW = lerp(v.reactW || 0, react ? 1 : 0, Math.min(1, dt * 6));
  // 揮擊動作：揮拍、引拍時照 render.js 給的時間停在那一格；揮完照原速播下去、0.25 秒淡出
  // 換動作（引拍時以為正拍、揮拍變反拍；跑過網前那條線變截擊）時，舊的 0.15 秒淡出，不會一格換過去
  if (v.bodyPrev) {
    v.bodyPrev.w = Math.max(0, v.bodyPrev.w - dt / 0.15);
    if (v.bodyPrev.w <= 0) { a[v.bodyPrev.name].setEffectiveWeight(0); v.bodyPrev = null; }
  }
  if (bodyClip) {
    if (v.bodyName && v.bodyName !== bodyClip.name) {
      // 正在播的變成「淡出中」；原本淡出中的那個直接停掉（切回它的話，從比重 0 重新淡入）
      if (v.bodyPrev) a[v.bodyPrev.name].setEffectiveWeight(0);
      a[v.bodyName].paused = true;
      v.bodyPrev = { name: v.bodyName, w: v.bodyW || 0 };
      v.bodyW = 0;
    }
    v.bodyName = bodyClip.name;
    const b = a[bodyClip.name];
    b.paused = true;
    b.time = bodyClip.time;
    // 邊跑邊引拍／揮拍時，下半身照跑步動作（2026-12-01 使用者：網前人會直接滑過去接）：
    // 揮擊動作檔的腳是站定的，人在移動時整套套上去，看起來就是腳不動、整個人在地上滑
    const moving = smoothstep(0.8, 2.4, speed);
    v.bodyW = lerp(v.bodyW || 0, bodyClip.w * (1 - 0.85 * moving), Math.min(1, dt * 9));
  } else if (v.bodyName) {
    a[v.bodyName].paused = false;
    v.bodyW = Math.max(0, (v.bodyW || 0) - dt / 0.25);
    if (v.bodyW <= 0) { a[v.bodyName].setEffectiveWeight(0); v.bodyName = null; }
  }
  if (v.bodyPrev && v.bodyPrev.name === v.bodyName) v.bodyPrev = null;
  const pw = v.bodyPrev ? Math.min(v.bodyPrev.w, 1 - (v.bodyName ? v.bodyW : 0)) : 0;
  const bw = (v.bodyName ? v.bodyW : 0) + pw;
  if (v.bodyName) a[v.bodyName].setEffectiveWeight((bw - pw) * (1 - v.reactW));
  if (v.bodyPrev) a[v.bodyPrev.name].setEffectiveWeight(pw * (1 - v.reactW));
  for (const k of Object.keys(want)) a[k].setEffectiveWeight(want[k] * (1 - v.reactW) * (1 - bw));
  for (const k of ['victory', 'upset']) a[k].setEffectiveWeight(k === v.react ? v.reactW : 0);
  // 照實際跑速調播放速度，腳才不會在地上滑
  a.jog.setEffectiveTimeScale(Math.max(0.6, Math.min(1.8, speed / Math.max(0.5, v.runSpeed.jog))));
  a.jogBack.setEffectiveTimeScale(Math.max(0.6, Math.min(1.8, speed / Math.max(0.5, v.runSpeed.jogBack))));
  a.sprint.setEffectiveTimeScale(Math.max(0.7, Math.min(1.5, speed / Math.max(0.5, v.runSpeed.sprint))));
  v.mixer.update(dt);
}

// ---------- 換邊休息：坐在椅子上 ----------
const SIT = { seat: 0.48 };
const vF = new THREE.Vector3(), vT2 = new THREE.Vector3(), vS2 = new THREE.Vector3(), vDown = new THREE.Vector3(0, -1, 0);
// 大腿往前（稍微往下）、小腿往下、腳掌往前；兩腳稍微張開。k = 坐下的程度（跟動作檔原本的腳混）
function sitLegs(v, k) {
  v.turn.updateMatrixWorld(true);
  v.turn.getWorldQuaternion(qa);
  vF.set(0, 0, -1).applyQuaternion(qa); // 身體面向（模型面向 -z）
  vS2.set(1, 0, 0).applyQuaternion(qa); // 身體右手邊
  for (const [i, leg] of v.legs.entries()) {
    const sx = i === 0 ? -1 : 1; // legs[0] 是左腳
    const blend = (b, dir) => {
      b.getWorldQuaternion(qb);
      vT2.set(0, 1, 0).applyQuaternion(qb);
      vT2.lerp(dir, k).normalize();
      pointBone(b, vT2.clone());
    };
    blend(leg.thigh, vT.copy(vF).addScaledVector(vDown, 0.18).addScaledVector(vS2, sx * 0.12).normalize());
    blend(leg.calf, vT.copy(vDown).addScaledVector(vF, 0.12).addScaledVector(vS2, sx * 0.04).normalize());
    blend(leg.foot, vT.copy(vF).addScaledVector(vDown, 0.5).normalize());
  }
}
