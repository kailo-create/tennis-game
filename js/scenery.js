// 場館：球場地面、線、網子、看台、觀眾、球童、線審、主審、計分大螢幕、環境反射
// 全部用程式產生，不用外部素材
import * as THREE from '../vendor/three.module.js';
import { COURT, TOWEL } from './config.js';
import { netHeightAt } from './physics.js';
import { pointText } from './score.js';

const L = COURT.halfLength, D = COURT.doublesHalfWidth, S = COURT.singlesHalfWidth, SV = COURT.serviceLine;
// 場內地面（擋板以內）的範圍
const FLOOR = { x: 10.8, z: 18.5 };
// 看台：兩側從 x = 12 開始、遠端從 z = -21 開始，每排往後 0.85 m、往上 0.42 m
export const STANDS = { side: 12, end: 21, rows: 11, depth: 0.85, rise: 0.42, base: 0.9, halfLen: 23, seat: 0.62 };

const rowPos = (r) => ({ out: r * STANDS.depth, y: STANDS.base + r * STANDS.rise });

// 固定亂數（每次開都一樣的場館）
function seeded(seed) {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
}

// 很多小幾何合成一個（同一種材質、同一個 InstancedMesh 用）
function merge(parts) {
  const pos = [], nor = [];
  for (const [geo, m] of parts) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.applyMatrix4(m);
    pos.push(...g.attributes.position.array);
    nor.push(...g.attributes.normal.array);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return out;
}
const M = (x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => new THREE.Matrix4().compose(
  new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));

// ---------- 地面貼圖 ----------
// 一張不重複的大貼圖蓋住擋板以內的地面：球場顏色、場外顏色、磨損、草地條紋、紅土刷痕
function floorTexture(v, maxAniso) {
  const W = 1024, H = 1792;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  const px = (x) => ((x + FLOOR.x) / (2 * FLOOR.x)) * W;
  const pz = (z) => ((z + FLOOR.z) / (2 * FLOOR.z)) * H;
  const hex = (col) => `#${col.getHexString()}`;
  const court = new THREE.Color(v.court), surround = new THREE.Color(v.surround);
  const rand = seeded(11);

  ctx.fillStyle = hex(surround);
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = hex(court);
  ctx.fillRect(px(-D), pz(-L), px(D) - px(-D), pz(L) - pz(-L));

  if (v.surface === 'grass') {
    // 割草條紋：跟底線平行，一深一淺
    for (let z = -FLOOR.z, i = 0; z < FLOOR.z; z += 1.2, i++) {
      if (i % 2) continue;
      ctx.fillStyle = 'rgba(0,0,0,0.13)';
      ctx.fillRect(0, pz(z), W, pz(z + 1.2) - pz(z));
    }
    // 底線附近被踩到露出泥土（中間最嚴重），發球區中間也有一點
    for (const sz of [-1, 1]) {
      for (let i = 0; i < 260; i++) {
        const x = (rand() - 0.5) * 2 * (1 + rand() * 3.2);
        const z = sz * (L + (rand() - 0.35) * 2.6);
        const r = 6 + rand() * 22;
        const g = ctx.createRadialGradient(px(x), pz(z), 0, px(x), pz(z), r);
        g.addColorStop(0, `rgba(150,128,82,${0.25 + rand() * 0.3})`);
        g.addColorStop(1, 'rgba(150,128,82,0)');
        ctx.fillStyle = g;
        ctx.fillRect(px(x) - r, pz(z) - r, 2 * r, 2 * r);
      }
    }
  } else if (v.surface === 'clay') {
    // 拖網刷過的弧形痕跡
    ctx.lineWidth = 2;
    for (let i = 0; i < 90; i++) {
      ctx.strokeStyle = `rgba(${rand() < 0.5 ? '90,30,10' : '255,200,160'},0.05)`;
      ctx.beginPath();
      const cx = px((rand() - 0.5) * 18), cz = pz((rand() - 0.5) * 34), r = 60 + rand() * 200;
      ctx.arc(cx, cz, r, rand() * 6, rand() * 6 + 1.5);
      ctx.stroke();
    }
    // 底線附近滑步的痕跡
    for (const sz of [-1, 1]) {
      for (let i = 0; i < 70; i++) {
        const x = (rand() - 0.5) * 9, z = sz * (L + (rand() - 0.4) * 3);
        ctx.strokeStyle = `rgba(110,40,15,${0.08 + rand() * 0.1})`;
        ctx.lineWidth = 3 + rand() * 4;
        ctx.beginPath();
        ctx.moveTo(px(x), pz(z));
        ctx.lineTo(px(x + (rand() - 0.5) * 1.6), pz(z + (rand() - 0.5) * 0.4));
        ctx.stroke();
      }
    }
  } else {
    // 硬地：整片有很淡的大塊色差（壓克力塗層不會完全均勻）
    for (let i = 0; i < 60; i++) {
      const x = px((rand() - 0.5) * 2 * FLOOR.x), z = pz((rand() - 0.5) * 2 * FLOOR.z), r = 80 + rand() * 220;
      const g = ctx.createRadialGradient(x, z, 0, x, z, r);
      const a = 0.025 + rand() * 0.03;
      g.addColorStop(0, rand() < 0.5 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - r, z - r, 2 * r, 2 * r);
    }
    // 底線中間、發球線中間（T 點）常被踩，磨得比較亮（也比較反光，見 rough）
    for (const sz of [-1, 1]) {
      for (const [x, z, rx, rz, a] of [[0, sz * (L - 0.6), 4.2, 1.6, 0.11], [0, sz * (L + 1.2), 3, 1.4, 0.07], [0, sz * COURT.serviceLine, 1.6, 1, 0.05]]) {
        ctx.save();
        ctx.translate(px(x), pz(z));
        ctx.scale(px(rx) - px(0), pz(rz) - pz(0));
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
        g.addColorStop(0, `rgba(255,255,255,${a})`);
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.fillRect(-1, -1, 2, 2);
        ctx.restore();
      }
      // 鞋底滑步留下的黑色膠痕（底線附近）
      for (let i = 0; i < 55; i++) {
        const x = (rand() - 0.5) * 10, z = sz * (L + (rand() - 0.3) * 2.8);
        ctx.strokeStyle = `rgba(20,20,25,${0.05 + rand() * 0.08})`;
        ctx.lineWidth = 1.5 + rand() * 2.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(px(x), pz(z));
        ctx.quadraticCurveTo(px(x + (rand() - 0.5) * 0.6), pz(z + (rand() - 0.5) * 0.3), px(x + (rand() - 0.5) * 1.2), pz(z + (rand() - 0.5) * 0.5));
        ctx.stroke();
      }
      // 球印：底線附近、發球區深處一點一點淡淡的黃綠色
      for (let i = 0; i < 40; i++) {
        const deep = rand() < 0.6;
        const x = (rand() - 0.5) * (deep ? 9 : 7.5), z = sz * (deep ? L - rand() * 3 : COURT.serviceLine - rand() * 2);
        const r = 1.2 + rand() * 1.3;
        ctx.fillStyle = `rgba(200,215,120,${0.03 + rand() * 0.05})`;
        ctx.beginPath();
        ctx.ellipse(px(x), pz(z), r, r * 1.8, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // 每個像素加一點顆粒
  const img = ctx.getImageData(0, 0, W, H);
  const d = img.data;
  const amt = v.surface === 'clay' ? 26 : v.surface === 'grass' ? 22 : 10;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rand() - 0.5) * amt;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

// 硬地的粗糙度：被踩磨的地方（底線中間、T 點）比較亮滑、反光比較強（貼圖值 × material.roughness）
function hardRoughness() {
  const W = 256, H = 448;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  const px = (x) => ((x + FLOOR.x) / (2 * FLOOR.x)) * W;
  const pz = (z) => ((z + FLOOR.z) / (2 * FLOOR.z)) * H;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, W, H);
  for (const sz of [-1, 1]) {
    for (const [z, rx, rz, a] of [[sz * (L - 0.6), 4.5, 1.8, 0.35], [sz * SV, 1.8, 1.1, 0.2]]) {
      ctx.save();
      ctx.translate(px(0), pz(z));
      ctx.scale(px(rx) - px(0), pz(rz) - pz(0));
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      g.addColorStop(0, `rgba(0,0,0,${a})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(-1, -1, 2, 2);
      ctx.restore();
    }
  }
  return new THREE.CanvasTexture(c);
}

// 細部的重複貼圖（凹凸用）：近看地面不會是一片平的
function detailBump(surface) {
  const N = 256;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(N, N);
  const rand = seeded(surface.length * 97 + 5);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 128 + (rand() - 0.5) * (surface === 'grass' ? 200 : surface === 'clay' ? 140 : 60);
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(40, 70);
  return tex;
}

// 場邊擋板上的字：場館名稱（虛構），沒有廣告
function boardTexture(text, color) {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 64;
  const ctx = c.getContext('2d');
  ctx.fillStyle = `#${new THREE.Color(color).getHexString()}`;
  ctx.fillRect(0, 0, 1024, 64);
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.font = '600 34px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 34);
  ctx.fillText(text, 768, 34);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// 包廂外牆：深色牆面，中間一排玻璃窗（一張貼圖 = 4 m 寬）
// 牆從地面蓋到屋簷（約 8.7 m），看得到的只有最上排觀眾以上那一段
function facadeTexture() {
  // 一格 = 4 m 寬、整面牆高（約 8.7 m）。混凝土＋包廂玻璃帶（窗框、裡面的人影和燈）＋頂端金屬飾板
  const c = document.createElement('canvas');
  c.width = 512; c.height = 1024;
  const ctx = c.getContext('2d');
  const H = 1024, W = 512, py = (m) => H * (1 - m / 8.7);
  const rnd = seeded(31);
  // 混凝土：淺灰、有一點斑駁和水平施工縫
  ctx.fillStyle = '#d4d3cf';
  ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 900; i++) {
    const g = 190 + Math.floor(rnd() * 40);
    ctx.fillStyle = `rgba(${g},${g},${g - 4},0.25)`;
    ctx.fillRect(rnd() * W, rnd() * H, 2 + rnd() * 18, 1 + rnd() * 6);
  }
  ctx.fillStyle = 'rgba(90,90,90,0.35)';
  for (const m of [2.2, 4.4, 6.0]) ctx.fillRect(0, py(m), W, 3);
  // 柱子（每格兩根）
  for (const x of [0, W / 2]) {
    ctx.fillStyle = 'rgba(150,150,148,0.6)';
    ctx.fillRect(x, py(7.9), 14, py(0) - py(7.9));
  }
  // 包廂玻璃帶 6.3 ~ 7.6 m
  const y0 = py(7.6), y1 = py(6.3);
  const glass = ctx.createLinearGradient(0, y0, 0, y1);
  glass.addColorStop(0, '#5d7286');
  glass.addColorStop(0.45, '#2c3947');
  glass.addColorStop(1, '#1b232c');
  ctx.fillStyle = glass;
  ctx.fillRect(0, y0, W, y1 - y0);
  // 包廂裡面：暖色燈、幾個人影
  for (let i = 0; i < 6; i++) {
    const x = rnd() * W;
    ctx.fillStyle = 'rgba(255,214,160,0.18)';
    ctx.fillRect(x, y0 + 8, 40 + rnd() * 50, y1 - y0 - 16);
  }
  for (let i = 0; i < 7; i++) {
    const x = rnd() * W, h = (y1 - y0) * (0.35 + rnd() * 0.15);
    ctx.fillStyle = 'rgba(15,18,22,0.55)';
    ctx.fillRect(x, y1 - h, 9, h);
    ctx.beginPath(); ctx.arc(x + 4.5, y1 - h - 5, 5, 0, Math.PI * 2); ctx.fill();
  }
  // 天空反射（斜的亮帶）
  ctx.fillStyle = 'rgba(220,235,250,0.10)';
  for (let x = -100; x < W; x += 170) {
    ctx.beginPath(); ctx.moveTo(x, y0); ctx.lineTo(x + 60, y0); ctx.lineTo(x + 20, y1); ctx.lineTo(x - 40, y1); ctx.fill();
  }
  // 窗框
  ctx.fillStyle = '#7d858d';
  for (let x = 0; x < W; x += W / 8) ctx.fillRect(x, y0, 4, y1 - y0);
  ctx.fillRect(0, y0, W, 5); ctx.fillRect(0, y1 - 5, W, 6);
  // 欄杆（玻璃帶前面）
  ctx.fillStyle = 'rgba(60,64,70,0.9)';
  ctx.fillRect(0, py(6.55), W, 3);
  // 頂端金屬飾板
  const top = ctx.createLinearGradient(0, py(8.7), 0, py(7.9));
  top.addColorStop(0, '#9aa1a8');
  top.addColorStop(1, '#6d747b');
  ctx.fillStyle = top;
  ctx.fillRect(0, 0, W, py(7.9));
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

// ---------- 網子 ----------
function buildNet(scene, lineMat) {
  const segs = 48;
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= segs; i++) {
    const x = -COURT.netPostX + (2 * COURT.netPostX * i) / segs;
    pos.push(x, 0.03, 0, x, netHeightAt(x) - 0.03, 0);
    uv.push(i / segs, 0, i / segs, 1);
    if (i < segs) {
      const a = i * 2;
      idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const netGeo = new THREE.BufferGeometry();
  netGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  netGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  netGeo.setIndex(idx);
  netGeo.computeVertexNormals();

  // 網目約 4.5 cm
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  ctx.strokeStyle = 'rgba(18,20,24,1)';
  ctx.lineWidth = 2.2;
  for (let i = 0; i <= 64; i += 32) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 64); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(64, i); ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set((2 * COURT.netPostX) / 0.045, COURT.netCenterHeight / 0.045);
  tex.anisotropy = 4;
  const net = new THREE.Mesh(netGeo, new THREE.MeshStandardMaterial({
    map: tex, transparent: true, opacity: 0.92, side: THREE.DoubleSide, roughness: 0.9, depthWrite: false,
  }));
  net.castShadow = true;
  scene.add(net);

  // 網子中間往下拉的白色固定帶
  const strap = new THREE.Mesh(new THREE.BoxGeometry(0.05, COURT.netCenterHeight, 0.02), lineMat);
  strap.position.set(0, COURT.netCenterHeight / 2, 0);
  strap.castShadow = true;
  scene.add(strap);

  // 網子上緣白帶（照網子的高度彎）、下緣的繩子
  const tapePos = [], tapeIdx = [];
  for (let i = 0; i <= segs; i++) {
    const x = -COURT.netPostX + (2 * COURT.netPostX * i) / segs;
    const y = netHeightAt(x);
    for (const zz of [-0.012, 0.012]) tapePos.push(x, y + 0.005, zz, x, y - 0.065, zz);
    if (i < segs) {
      const a = i * 4;
      tapeIdx.push(a, a + 4, a + 1, a + 1, a + 4, a + 5, a + 2, a + 3, a + 6, a + 3, a + 7, a + 6, a, a + 2, a + 4, a + 2, a + 6, a + 4);
    }
  }
  const tapeGeo = new THREE.BufferGeometry();
  tapeGeo.setAttribute('position', new THREE.Float32BufferAttribute(tapePos, 3));
  tapeGeo.setIndex(tapeIdx);
  tapeGeo.computeVertexNormals();
  const tape = new THREE.Mesh(tapeGeo, new THREE.MeshStandardMaterial({ color: 0xf4f6f8, roughness: 0.6, side: THREE.DoubleSide }));
  tape.castShadow = true;
  scene.add(tape);
  const bottom = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 2 * COURT.netPostX), new THREE.MeshStandardMaterial({ color: 0x15171a }));
  bottom.rotation.z = Math.PI / 2;
  bottom.position.y = 0.03;
  scene.add(bottom);

  // 網柱（方形、有轉把）和單打支撐桿
  const postMat = new THREE.MeshStandardMaterial({ color: 0x1f3a2a, roughness: 0.35, metalness: 0.4 });
  for (const sx of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, COURT.netPostHeight + 0.04, 0.08), postMat);
    post.position.set(sx * (COURT.netPostX + 0.04), (COURT.netPostHeight + 0.04) / 2, 0);
    post.castShadow = true;
    const crank = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.14), postMat);
    crank.position.set(sx * (COURT.netPostX + 0.04), 0.85, 0.09);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.02, 0.1), postMat);
    cap.position.set(sx * (COURT.netPostX + 0.04), COURT.netPostHeight + 0.05, 0);
    scene.add(post, crank, cap);
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, COURT.netPostHeight), new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.5 }));
    stick.position.set(sx * (S + 0.914), COURT.netPostHeight / 2, 0);
    stick.castShadow = true;
    scene.add(stick);
  }
}

// ---------- 人（觀眾以外）：主審、線審、球童 ----------
// pose：stand 站、sit 坐、kneel 單膝跪；colors：上衣、褲子、皮膚、帽子
function buildPerson({ pose = 'stand', shirt, pants, skin, cap = null, scale = 1 }) {
  const root = new THREE.Group();
  // body = 人（寫實人物載入後藏起來換掉）；椅子之類的另外掛在 root 上
  const body = new THREE.Group();
  root.add(body);
  const m = (c, r = 0.8) => new THREE.MeshStandardMaterial({ color: c, roughness: r });
  const shirtM = m(shirt), pantsM = m(pants), skinM = m(skin, 0.55), shoeM = m(0x202226, 0.5);
  const add = (geo, mat, x, y, z, rx = 0, rz = 0) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, 0, rz);
    mesh.castShadow = true;
    body.add(mesh);
    return mesh;
  };
  const sit = pose === 'sit', kneel = pose === 'kneel';
  const hip = sit ? 0.48 : kneel ? 0.48 : 0.9;
  for (const sx of [-1, 1]) {
    if (sit) {
      add(new THREE.CapsuleGeometry(0.065, 0.36, 3, 8), pantsM, sx * 0.1, hip, -0.2, Math.PI / 2); // 大腿往前
      add(new THREE.CapsuleGeometry(0.055, 0.36, 3, 8), pantsM, sx * 0.1, hip / 2, -0.42);
      add(new THREE.BoxGeometry(0.1, 0.06, 0.24), shoeM, sx * 0.1, 0.03, -0.48);
    } else if (kneel && sx > 0) {
      add(new THREE.CapsuleGeometry(0.065, 0.3, 3, 8), pantsM, sx * 0.1, hip - 0.2, 0.05, 0.25);
      add(new THREE.CapsuleGeometry(0.055, 0.32, 3, 8), pantsM, sx * 0.1, 0.07, 0.25, Math.PI / 2);
    } else if (kneel) {
      add(new THREE.CapsuleGeometry(0.065, 0.24, 3, 8), pantsM, sx * 0.1, hip - 0.05, -0.15, Math.PI / 2.4);
      add(new THREE.CapsuleGeometry(0.055, 0.32, 3, 8), pantsM, sx * 0.1, 0.22, -0.3);
      add(new THREE.BoxGeometry(0.1, 0.06, 0.24), shoeM, sx * 0.1, 0.03, -0.34);
    } else {
      add(new THREE.CapsuleGeometry(0.07, 0.74, 3, 8), pantsM, sx * 0.1, hip / 2 + 0.03, 0);
      add(new THREE.BoxGeometry(0.1, 0.06, 0.24), shoeM, sx * 0.1, 0.03, -0.04);
    }
  }
  const lean = kneel ? 0.3 : sit ? 0.05 : 0;
  const torso = add(new THREE.CapsuleGeometry(0.17, 0.36, 4, 10), shirtM, 0, hip + 0.3, -lean * 0.3, -lean);
  torso.scale.z = 0.7;
  for (const sx of [-1, 1]) {
    // 手放在大腿上（坐、跪）或垂在身體兩側（站）
    if (sit || kneel) add(new THREE.CapsuleGeometry(0.045, 0.4, 3, 8), shirtM, sx * 0.2, hip + 0.2, -0.15, 0.9);
    else add(new THREE.CapsuleGeometry(0.045, 0.5, 3, 8), shirtM, sx * 0.22, hip + 0.22, 0, 0, sx * 0.06);
  }
  const head = new THREE.Group();
  head.position.set(0, hip + 0.68, -lean * 0.5);
  const face = new THREE.Mesh(new THREE.SphereGeometry(0.1, 14, 10), skinM);
  face.scale.set(0.9, 1.1, 1);
  face.castShadow = true;
  head.add(face);
  if (cap !== null) {
    const crown = new THREE.Mesh(new THREE.SphereGeometry(0.104, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), m(cap));
    crown.position.y = 0.02;
    const peak = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.012, 0.1), m(cap));
    peak.position.set(0, 0.03, -0.12);
    head.add(crown, peak);
  }
  body.add(head);
  root.scale.setScalar(scale);
  return { root, head, body, spec: { pose, shirt, pants, skin, cap } };
}

// ---------- 觀眾 ----------
// 觀眾衣服：真的看台大多是白、黑、深藍、卡其這些素色，鮮豔的只佔少數（[顏色, 比重]）
const SHIRTS = [
  [0xf2f2ee, 8], [0xe6dfd0, 4], [0x23252b, 5], [0x2b3a55, 5], [0x7a8796, 3], [0x5f7fa6, 3], [0x9fb8d0, 3],
  [0xc9b28f, 3], [0x6b6b4a, 2], [0x8f2f2a, 2], [0xc9503f, 1], [0xe0b43c, 1], [0x3d7a55, 1], [0xd98aa0, 1], [0x6a4e8c, 1],
];
const PANTS = [[0x2a3140, 4], [0x23262d, 4], [0x4a5568, 2], [0xc9b896, 3], [0x31456b, 3], [0xe8e4da, 2]];
const SKINS = [[0xf3d2b8, 3], [0xe8bf9a, 3], [0xd6a07a, 3], [0xc68e62, 2], [0x8d5a3c, 2], [0x5c3a26, 1]];
// 頭髮（後面幾個是帽子：白、深藍、米色，約兩成的人戴帽子）
const HAIRS = [[0x15100d, 5], [0x3b2417, 4], [0x6b4a2b, 3], [0xc9a66b, 2], [0x9a9a9a, 2], [0x2a1c12, 3], [0xf0f0ea, 2], [0x24314d, 2], [0xd8cdb2, 1]];
// 照比重挑一個顏色
function pickWeighted(list, r) {
  let total = 0;
  for (const [, w] of list) total += w;
  let x = r * total;
  for (const [c, w] of list) { if ((x -= w) < 0) return c; }
  return list[list.length - 1][0];
}

function buildCrowd(scene) {
  const seats = [];
  const { rows, side, end, halfLen, seat: gap } = STANDS;
  for (let r = 0; r < rows; r++) {
    const { out, y } = rowPos(r);
    for (const sx of [-1, 1]) {
      // 兩側看台延伸到底線看台那一排（角落也坐人）
      for (let z = -(end + out) + 0.2, i = 0; z <= halfLen - 0.4; z += gap, i++) {
        if (i % 14 === 13) continue; // 走道
        seats.push({ x: sx * (side + out + 0.35), y, z, face: sx * Math.PI / 2 });
      }
    }
    const half = side + out - 0.6;
    for (let x = -half, i = 0; x <= half; x += gap, i++) {
      if (i % 14 === 13) continue;
      seats.push({ x, y, z: -(end + out + 0.35), face: Math.PI });
    }
  }
  const rand = seeded(7);
  // 打亂順序：畫質調低時只畫前面一部分，觀眾變少但還是平均分布
  for (let i = seats.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [seats[i], seats[j]] = [seats[j], seats[i]];
  }
  const people = seats.filter(() => rand() < 0.9);

  // 坐著的人：上半身（上衣顏色）、下半身（褲子顏色）、頭（膚色＋頭髮）
  // 面向 -z 做模型，放的時候再轉向球場
  // 圓柱（膠囊）從 a 接到 b：手臂、腿用
  const limb = (r, a, b) => {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
    const len = A.distanceTo(B);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
    const mid = A.clone().add(B).multiplyScalar(0.5);
    // 五角柱、兩端不封口（觀眾有 2000 人，面數要省；從看台的距離看不出是五角）
    return [new THREE.CylinderGeometry(r, r, len + r, 5, 1, true), new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1))];
  };
  // 上半身：有腰、胸、肩膀的形狀（轉一圈的輪廓，前後壓扁）＋脖子；手臂垂下、手肘彎、手放在大腿上
  const torso = new THREE.LatheGeometry([
    [0.0, 0.0], [0.13, 0.0], [0.15, 0.1], [0.155, 0.28], [0.18, 0.44], [0.175, 0.53], [0.12, 0.6], [0.05, 0.63], [0.0, 0.63],
  ].map(([r, y]) => new THREE.Vector2(r, y)), 7);
  const upperGeo = merge([
    [torso, M(0, 0, 0, 0, 0, 0, 1, 1, 0.66)],
    [new THREE.CylinderGeometry(0.045, 0.05, 0.12, 5, 1, true), M(0, 0.66, 0)],
    limb(0.048, [-0.19, 0.5, 0], [-0.21, 0.2, -0.06]),
    limb(0.048, [0.19, 0.5, 0], [0.21, 0.2, -0.06]),
    limb(0.042, [-0.21, 0.2, -0.06], [-0.12, -0.02, -0.33]),
    limb(0.042, [0.21, 0.2, -0.06], [0.12, -0.02, -0.33]),
  ]);
  const lowerGeo = merge([
    limb(0.075, [-0.1, 0.05, 0.02], [-0.1, 0.03, -0.4]),
    limb(0.075, [0.1, 0.05, 0.02], [0.1, 0.03, -0.4]),
    limb(0.055, [-0.1, 0.01, -0.42], [-0.1, -0.38, -0.46]),
    limb(0.055, [0.1, 0.01, -0.42], [0.1, -0.38, -0.46]),
  ]);
  const headGeo = new THREE.SphereGeometry(0.095, 10, 8);
  headGeo.scale(0.88, 1.1, 0.98);
  const hairGeo = new THREE.SphereGeometry(0.105, 8, 4, 0, Math.PI * 2, 0, Math.PI * 0.55);
  hairGeo.rotateX(0.4);
  const n = people.length;
  // 平常每個人身體都會輕輕晃一下（各自的節奏），在 GPU 算，不用每格更新 2000 個人的位置
  // 上半身、頭、頭髮一起晃（同一個人的 instance 編號一樣）；腿不動
  // 觀眾的動作全部在 GPU 算（instance 編號決定每個人的節奏），CPU 每格只更新幾個 uniform：
  // 平常輕輕晃、偶爾往前傾；得分時站起來歡呼；頭轉向球（兩個不同快慢的球位置混合，每個人轉頭快慢不同）
  // 原本每格在 CPU 重算 2000 人的位置再上傳，歡呼時實測掉到 20 fps 左右
  const U = {
    uSway: { value: 0 }, uCheer: { value: 0 },
    uBallA: { value: new THREE.Vector3() }, uBallB: { value: new THREE.Vector3() },
  };
  const crowdAmbient = { value: 0.22 };
  // 材質用 Lambert（不算金屬、反射）：觀眾佔畫面很大一塊，PBR 實測多花約 5 fps；
  // Lambert 吃不到環境反射光，背光那一側會太暗，所以自己補一點固定的環境光（uAmb）
  // kind：'lower' 腿（不動）、'upper' 上半身、'head' 頭和頭髮（會轉向球）；yOff：網格原點比上半身原點高多少
  // face：頭的網格畫上淡淡的五官（眼窩、眉毛、鼻子下的陰影、嘴唇），用頭自己的座標（臉朝 -z）
  const crowdMat = (kind, yOff = 0, face = false) => {
    const m = new THREE.MeshLambertMaterial();
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uAmb = crowdAmbient;
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
uniform float uAmb;
${face ? 'varying vec3 vHeadP;' : ''}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
${face ? `{
  vec3 h = vHeadP / 0.095;
  float front = smoothstep(0.55, 0.85, -h.z);
  float eyes = (1.0 - smoothstep(0.0, 0.16, length(vec2(abs(h.x) - 0.33, (h.y - 0.12) * 1.4)))) * front;
  float brow = (1.0 - smoothstep(0.0, 0.07, abs(h.y - 0.3 + h.x * h.x * 0.3))) * step(abs(h.x), 0.55) * front;
  float nose = (1.0 - smoothstep(0.0, 0.1, length(vec2(h.x * 1.6, h.y + 0.12)))) * front;
  float lips = (1.0 - smoothstep(0.0, 0.06, abs(h.y + 0.36))) * step(abs(h.x), 0.28) * front;
  diffuseColor.rgb *= 1.0 - 0.45 * eyes - 0.35 * brow - 0.2 * nose;
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.85, 0.55, 0.55), lips * 0.7);
}` : ''}`)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * uAmb;');
      if (face) {
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vHeadP;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHeadP = position;');
      }
      if (kind === 'lower') return;
      Object.assign(sh.uniforms, U);
      const head = kind === 'head';
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
uniform float uSway, uCheer;
uniform vec3 uBallA, uBallB;
float crowdHash(float n) { return fract(sin(n) * 43758.5453); }`)
        .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
float cid = float(gl_InstanceID);
float cyaw = 0.0;
${head ? `{
  // 頭轉向球：把球的位置換到這個人自己的座標（instance 只有轉 y 軸），最多轉 70 度
  vec3 ipos = instanceMatrix[3].xyz;
  mat3 R = mat3(normalize(instanceMatrix[0].xyz), normalize(instanceMatrix[1].xyz), normalize(instanceMatrix[2].xyz));
  vec3 ld = transpose(R) * (mix(uBallA, uBallB, crowdHash(cid * 3.17)) - ipos);
  cyaw = clamp(atan(-ld.x, -ld.z), -1.2, 1.2);
  float cs = cos(cyaw), sn = sin(cyaw);
  objectNormal = vec3(cs * objectNormal.x + sn * objectNormal.z, objectNormal.y, -sn * objectNormal.x + cs * objectNormal.z);
}` : ''}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
{
  ${head ? 'float cs = cos(cyaw), sn = sin(cyaw); transformed = vec3(cs * transformed.x + sn * transformed.z, transformed.y, -sn * transformed.x + cs * transformed.z);' : ''}
  float ph = crowdHash(cid * 12.9898) * 6.2831;
  float f = 0.35 + crowdHash(cid * 78.233) * 0.5;
  // 偶爾往前傾、靠回去（慢），加上一點左右晃（快一點）
  float lean = smoothstep(0.65, 1.0, sin(uSway * f * 0.5 + ph) * 0.5 + 0.5) * 0.05;
  float hgt = 0.4 + position.y + ${yOff.toFixed(2)};
  transformed.z -= lean * hgt;
  transformed.x += sin(uSway * f * 1.7 + ph * 1.3) * 0.012 * hgt;
  // 歡呼：站起來、上下跳
  float jump = 0.6 + crowdHash(cid * 4.71) * 0.6;
  transformed.y += uCheer * 0.25 * jump * (0.6 + 0.4 * sin(uSway * 9.0 + ph));
}`);
    };
    m.customProgramCacheKey = () => `crowd-${kind}-${yOff}-${face}`;
    return m;
  };
  const mk = (geo, kind, yOff = 0, face = false) => {
    const im = new THREE.InstancedMesh(geo, crowdMat(kind, yOff, face), n);
    im.receiveShadow = true;
    scene.add(im);
    return im;
  };
  const upper = mk(upperGeo, 'upper'), lower = mk(lowerGeo, 'lower'), heads = mk(headGeo, 'head', 0.78, true), hair = mk(hairGeo, 'head', 0.78);
  const color = new THREE.Color();
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  people.forEach((p, i) => {
    // 每個人身材、顏色深淺都差一點，才不會像一排一樣的玩偶
    const k = 0.9 + rand() * 0.2;
    const shade = () => 0.85 + rand() * 0.25;
    upper.setColorAt(i, color.set(pickWeighted(SHIRTS, rand())).multiplyScalar(shade()));
    lower.setColorAt(i, color.set(pickWeighted(PANTS, rand())).multiplyScalar(shade()));
    heads.setColorAt(i, color.set(pickWeighted(SKINS, rand())).multiplyScalar(0.92 + rand() * 0.12));
    hair.setColorAt(i, color.set(pickWeighted(HAIRS, rand())).multiplyScalar(shade()));
    // 位置只設一次（動作都在 shader 裡）
    q.setFromEuler(e.set(0, p.face, 0));
    sc.set(k, k, k);
    const base = p.y + 0.3, hy = base + 0.78 * k;
    lower.setMatrixAt(i, m.compose(v.set(p.x, p.y + 0.25, p.z), q, sc));
    upper.setMatrixAt(i, m.compose(v.set(p.x, base, p.z), q, sc));
    heads.setMatrixAt(i, m.compose(v.set(p.x, hy, p.z), q, sc));
    hair.setMatrixAt(i, m.compose(v.set(p.x, hy + 0.01, p.z), q, sc));
  });

  let cheer = 0;
  return {
    cheer(seconds = 1.6) { cheer = Math.max(cheer, seconds); },
    setAmbient(val) { crowdAmbient.value = val; },
    // fraction：畫幾成的觀眾（畫質）
    setFraction(f) {
      for (const im of [upper, lower, heads, hair]) im.count = Math.round(n * f);
    },
    update(dt, t, ball) {
      U.uSway.value = t;
      cheer = Math.max(0, cheer - dt);
      U.uCheer.value = Math.min(1, cheer);
      if (ball) {
        U.uBallA.value.lerp(ball, Math.min(1, dt * 5));
        U.uBallB.value.lerp(ball, Math.min(1, dt * 1.5));
      }
    },
  };
}

// ---------- 看台 ----------
function buildStands(scene, mats) {
  const { rows, side, end, halfLen, depth, rise } = STANDS;
  const stepGeo = new THREE.BoxGeometry(1, 1, 1);
  const add = (mat, w, h, d, x, y, z) => {
    const b = new THREE.Mesh(stepGeo, mat);
    b.scale.set(w, h, d);
    b.position.set(x, y, z);
    b.receiveShadow = true;
    scene.add(b);
    return b;
  };
  for (let r = 0; r < rows; r++) {
    const { out, y } = rowPos(r);
    // 每一排的水泥階梯；兩側看台往遠端延伸到底線看台同一排，角落接成一個轉角（不會露出空階梯）
    const far = end + out + depth, sideLen = halfLen + far;
    for (const sx of [-1, 1]) add(mats.concrete, depth, y, sideLen, sx * (side + out + depth / 2), y / 2, (halfLen - far) / 2);
    add(mats.concrete, 2 * (side + out), y, depth, 0, y / 2, -(end + out + depth / 2));
  }
  // 座椅：一排一長條（靠背＋椅面），用場館的顏色
  const seatGeo = merge([
    [new THREE.BoxGeometry(1, 0.06, 0.42), M(0, 0.42, 0)],
    [new THREE.BoxGeometry(1, 0.42, 0.05), M(0, 0.62, 0.22)],
  ]);
  for (let r = 0; r < rows; r++) {
    const { out, y } = rowPos(r);
    const far = end + out;
    for (const sx of [-1, 1]) {
      const s = new THREE.Mesh(seatGeo, mats.seat);
      s.scale.set(halfLen + far, 1, 1);
      s.rotation.y = sx * Math.PI / 2;
      s.position.set(sx * (side + out + 0.45), y - 0.1, (halfLen - far) / 2);
      scene.add(s);
    }
    const s = new THREE.Mesh(seatGeo, mats.seat);
    s.scale.set(2 * (side + out), 1, 1);
    s.position.set(0, y - 0.1, -(end + out + 0.45));
    scene.add(s);
  }
  // 看台最前面的牆（場館主色）
  for (const sx of [-1, 1]) add(mats.wall, 0.25, STANDS.base, 2 * halfLen, sx * (side - 0.12), STANDS.base / 2, 0);
  add(mats.wall, 2 * side, STANDS.base, 0.25, 0, STANDS.base / 2, -(end - 0.12));

  // 最上排後面的牆和屋簷：屋簷底下一排燈（夜賽亮）
  // 後牆是包廂：一排玻璃窗（夜賽時窗戶亮）
  const top = rowPos(rows);
  const roofY = top.y + 3.2;
  // 兩側的後牆、屋簷：近端多伸出 0 m、遠端接到底線看台的後牆
  const sideFar = end + top.out + 0.6;
  const sideLen = halfLen + sideFar, sideZ = (halfLen - sideFar) / 2, endLen = 2 * (side + top.out) + 1.2;
  const facade = (len) => {
    const m = mats.facade.clone();
    m.map = mats.facade.map.clone();
    m.map.repeat.set(Math.round(len / 4), 1);
    m.map.needsUpdate = true;
    mats.facades.push(m);
    return m;
  };
  const shade = (b) => { b.castShadow = true; return b; };
  for (const sx of [-1, 1]) {
    shade(add(facade(sideLen), 0.6, roofY, sideLen, sx * (side + top.out + 0.3), roofY / 2, sideZ));
    shade(add(mats.roof, 6, 0.35, sideLen, sx * (side + top.out - 2.6), roofY, sideZ));
    add(mats.lamp, 0.4, 0.06, 2 * halfLen, sx * (side + top.out - 5.2), roofY - 0.2, -3);
  }
  // 屋簷底下的鋼樑：每 4 m 一根，從後牆伸出去（影子會一條一條落在觀眾身上）
  const beams = [];
  for (const sx of [-1, 1]) {
    for (let z = -sideFar + 2; z <= halfLen - 2; z += 4) beams.push({ x: sx * (side + top.out - 2.6), z, ry: Math.PI / 2 });
  }
  for (let x = -(side + top.out) + 2; x <= side + top.out - 2; x += 4) beams.push({ x, z: -(end + top.out - 2.6), ry: 0 });
  const beamGeo = new THREE.BoxGeometry(0.22, 0.55, 6);
  const beamMesh = new THREE.InstancedMesh(beamGeo, mats.steel, beams.length);
  const bm = new THREE.Matrix4(), bq = new THREE.Quaternion();
  beams.forEach((b, i) => {
    bq.setFromAxisAngle(new THREE.Vector3(0, 1, 0), b.ry);
    bm.compose(new THREE.Vector3(b.x, roofY - 0.45, b.z), bq, new THREE.Vector3(1, 1, 1));
    beamMesh.setMatrixAt(i, bm);
  });
  beamMesh.castShadow = true;
  beamMesh.receiveShadow = true;
  scene.add(beamMesh);
  shade(add(facade(endLen), endLen, roofY, 0.6, 0, roofY / 2, -(end + top.out + 0.3)));
  shade(add(mats.roof, endLen, 0.35, 6, 0, roofY, -(end + top.out - 2.6)));
  add(mats.lamp, endLen - 10, 0.06, 0.4, 0, roofY - 0.2, -(end + top.out - 5.2));
  return { roofY, top };
}

// ---------- 計分大螢幕 ----------
// 毛巾架（2026-11-30）：四個底線後角落各一個（深色小架子＋掛著的白毛巾），球員長來回後會走過來擦汗
function buildTowelBoxes(scene) {
  const frame = new THREE.MeshStandardMaterial({ color: 0x23272e, roughness: 0.5, metalness: 0.3 });
  const towel = new THREE.MeshStandardMaterial({ color: 0xf3f3ef, roughness: 0.95 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const g = new THREE.Group();
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.62, 0.3), frame);
    box.position.y = 0.31;
    box.castShadow = true;
    const cloth = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.34, 0.02), towel);
    cloth.position.set(0, 0.5, -0.16 * sz); // 掛在面向球場那一面
    const fold = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.03, 0.34), towel);
    fold.position.y = 0.635;
    g.add(box, cloth, fold);
    g.position.set(sx * (TOWEL.box.x + 0.25), 0, sz * (TOWEL.box.z + 0.45));
    scene.add(g);
  }
}

// 發球計時器（場邊實體倒數牌，2026-11-30）：兩端底線後面的擋板上各一塊，面向球場；只在計時中亮
function buildServeClocks(scene) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const face = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
  const caseMat = new THREE.MeshStandardMaterial({ color: 0x111418, roughness: 0.5, metalness: 0.3 });
  for (const end of [1, -1]) {
    const g = new THREE.Group();
    const box = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.72, 0.16), caseMat);
    box.castShadow = true;
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(1.12, 0.56), face);
    screen.position.z = 0.081;
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.5, 0.08), caseMat);
    leg.position.y = -0.6;
    g.add(box, screen, leg);
    // 在擋板前面、靠右手邊的角落（從那一端的發球員看過來在左前方），面向球場
    g.position.set(-end * 4.6, 1.2, end * (FLOOR.z - 0.35));
    g.rotation.y = end > 0 ? Math.PI : 0;
    scene.add(g);
  }
  let last = null;
  const draw = (v) => {
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#050608';
    ctx.fillRect(0, 0, 256, 128);
    if (v !== null) {
      ctx.font = '700 104px "SF Mono", Menlo, Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = v <= 5 ? '#ff4a3a' : '#ffb62e';
      ctx.fillText(String(v), 128, 68);
    }
    tex.needsUpdate = true;
  };
  draw(null);
  return {
    update(g) {
      const v = g.phase === 'serve' && g.serveClock !== null && g.serveClock !== undefined ? Math.max(0, Math.ceil(g.serveClock)) : null;
      if (v === last) return;
      last = v;
      draw(v);
    },
  };
}

function buildScoreboard(scene, top, roofY) {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 320;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  // 大螢幕（2026-11-30 放大：原本在畫面上太小）
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(11.5, 3.6), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
  screen.position.set(0, roofY + 2.1, -(STANDS.end + top.out - 2.8));
  const frame = new THREE.Mesh(new THREE.BoxGeometry(12, 4.1, 0.3), new THREE.MeshStandardMaterial({ color: 0x15181d, roughness: 0.5 }));
  frame.position.set(0, roofY + 2.1, -(STANDS.end + top.out - 2.6));
  scene.add(frame, screen);
  let last = '';
  return {
    update(g) {
      const m = g.match;
      const rows = ['far', 'near'].map((side) => ({
        name: g.players[side].entry.name,
        country: g.players[side].entry.country || '',
        sets: m.setHistory.map((s) => s[side]),
        games: m.games[side],
        pts: g.practice ? '' : pointText(m, side),
        serve: g.server === side,
      }));
      // 發球後 2.5 秒：整個螢幕閃發球球速（跟真的球場大螢幕一樣）
      const sv = g.lastServe && g.time - g.lastServe.time < 2.5 && !g.practice ? g.lastServe : null;
      // 挑戰中：大螢幕播 Hawk-Eye 判決
      const hawk = g.phase === 'hawkeye' && g.hawkeye ? g.hawkeye.call.actualIn : null;
      const key = JSON.stringify(rows) + (sv ? `|${sv.kmh}|${sv.time}` : '') + (hawk !== null ? `|hawk${hawk}` : '');
      if (key === last) return;
      last = key;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#0b1220';
      ctx.fillRect(0, 0, 1024, 320);
      if (hawk !== null) {
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#9fb3c8';
        ctx.font = 'italic 800 48px system-ui, sans-serif';
        ctx.fillText('HAWK-EYE', 512, 80);
        ctx.fillStyle = hawk ? '#6fe39a' : '#ff6a4a';
        ctx.font = 'italic 900 160px system-ui, sans-serif';
        ctx.fillText(hawk ? 'IN' : 'OUT', 512, 215);
        tex.needsUpdate = true;
        return;
      }
      if (sv) {
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#9fb3c8';
        ctx.font = '700 44px system-ui, sans-serif';
        ctx.fillText(`SERVE SPEED · ${g.players[sv.side].entry.name.toUpperCase()}`, 512, 80);
        ctx.fillStyle = '#dff24a';
        ctx.font = 'italic 900 150px system-ui, sans-serif';
        ctx.fillText(`${sv.kmh}`, 470, 210);
        ctx.font = 'italic 800 56px system-ui, sans-serif';
        ctx.fillStyle = '#ffffff';
        ctx.fillText('KM/H', 760, 230);
        tex.needsUpdate = true;
        return;
      }
      ctx.font = '700 64px system-ui, sans-serif';
      ctx.textBaseline = 'middle';
      rows.forEach((r, i) => {
        const y = 90 + i * 140;
        ctx.fillStyle = r.serve ? '#dff24a' : 'rgba(0,0,0,0)';
        ctx.beginPath(); ctx.arc(46, y, 12, 0, Math.PI * 2); ctx.fill();
        // 國籍代碼（灰）＋名字
        ctx.textAlign = 'left';
        ctx.fillStyle = '#9fb3c8';
        ctx.font = '700 40px system-ui, sans-serif';
        ctx.fillText(r.country, 80, y + 2);
        ctx.fillStyle = '#ffffff';
        ctx.font = '700 64px system-ui, sans-serif';
        ctx.fillText(r.name, r.country ? 180 : 80, y);
        ctx.textAlign = 'center';
        const cols = [...r.sets, r.games];
        cols.forEach((v, j) => {
          ctx.fillStyle = j === cols.length - 1 ? '#ffffff' : '#9fb3c8';
          ctx.fillText(String(v), 620 + j * 80, y);
        });
        ctx.fillStyle = '#ffd24a';
        ctx.fillText(r.pts, 940, y);
      });
      tex.needsUpdate = true;
    },
  };
}

// ---------- 主審椅、球員休息區 ----------
function buildCourtside(scene) {
  const metal = new THREE.MeshStandardMaterial({ color: 0x2c3138, roughness: 0.35, metalness: 0.6 });
  const chair = new THREE.Group();
  for (const [lx, lz] of [[-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3], [0.3, 0.3]]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.9, 0.05), metal);
    leg.position.set(lx, 0.95, lz);
    leg.castShadow = true;
    chair.add(leg);
  }
  for (const y of [0.6, 1.2]) {
    const rung = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.03, 0.03), metal);
    rung.position.set(0, y, -0.3);
    chair.add(rung);
  }
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.5, 0.9), new THREE.MeshStandardMaterial({ color: 0x1e2a3a, roughness: 0.6 }));
  box.position.y = 2.1;
  box.castShadow = true;
  chair.add(box);
  const umpire = buildPerson({ pose: 'sit', shirt: 0x24324a, pants: 0x8d8f94, skin: 0xd4a07a });
  umpire.root.position.set(0, 2.0, 0.15);
  umpire.root.rotation.y = -Math.PI / 2;
  chair.add(umpire.root);
  chair.position.set(-(COURT.netPostX + 1.0), 0, 0);
  chair.rotation.y = 0;
  scene.add(chair);

  // 球員休息區：網子旁兩張椅子，中間放毛巾和水
  const benchMat = new THREE.MeshStandardMaterial({ color: 0x3a3f48, roughness: 0.6 });
  for (const sz of [-1, 1]) {
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.08, 0.6), benchMat);
    seat.position.set(-9.6, 0.48, sz * 1.6);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.6, 0.6), benchMat);
    back.position.set(-9.92, 0.8, sz * 1.6);
    const towel = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.04, 0.3), new THREE.MeshStandardMaterial({ color: 0xf4f4f4, roughness: 1 }));
    towel.position.set(-9.6, 0.54, sz * 1.6);
    for (const m of [seat, back]) m.castShadow = true;
    scene.add(seat, back, towel);
    for (let i = 0; i < 2; i++) {
      const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.22, 10), new THREE.MeshStandardMaterial({ color: 0x8fd0ff, roughness: 0.1, transparent: true, opacity: 0.8 }));
      bottle.position.set(-9.3 + i * 0.1, 0.11, sz * 1.6 + 0.4);
      scene.add(bottle);
    }
  }

  // 面向某一點的角度（模型面向 -z）
  const faceTo = (x, z, tx, tz) => Math.atan2(-(tx - x), -(tz - z));
  // 主審的 root 在椅子裡；轉頭用的位置是椅子的位置
  const people = [{ ...umpire, kind: 'umpire', at: new THREE.Vector3(chair.position.x, 0, 0), yaw: -Math.PI / 2 }];
  const place = (p, x, z, yaw) => {
    p.root.position.set(x, 0, z);
    p.root.rotation.y = yaw;
    scene.add(p.root);
    people.push({ ...p, at: p.root.position, yaw });
  };
  // 線審：遠端底線後的角落站著、兩側坐著
  const official = (pose, x, z, tx, tz) => {
    const p = buildPerson({ pose, shirt: 0x1c2a44, pants: 0xd9d4c7, skin: [0xe8bf9a, 0xc68e62, 0x8d5a3c][people.length % 3], cap: 0x1c2a44 });
    if (pose === 'sit') {
      const c = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.06, 0.45), benchMat);
      c.position.set(0, 0.44, 0.05);
      p.root.add(c);
    }
    p.kind = 'judge';
    place(p, x, z, faceTo(x, z, tx, tz));
  };
  official('stand', -D - 1.6, -L - 4.4, 0, -L);
  official('stand', D + 1.6, -L - 4.4, 0, -L);
  official('sit', 9.9, -SV, 0, -SV);
  official('sit', 9.9, SV + 2, 0, SV + 2);
  official('sit', -9.9, -SV - 2, 0, -SV - 2);

  // 球童：網柱旁 2 位跪著、四個角落各 1 位站著
  const kids = [
    ['kneel', COURT.netPostX + 0.9, 0.8], ['kneel', COURT.netPostX + 0.9, -0.8],
    ['stand', -8.4, 17.9], ['stand', 8.4, 17.9], ['stand', -8.4, -17.9], ['stand', 8.4, -17.9],
  ];
  for (const [pose, x, z] of kids) {
    const k = buildPerson({ pose, shirt: 0x2f6f8f, pants: 0x1d2530, skin: [0xe0b48f, 0xc68e62, 0x8d5a3b, 0xf0c9a5][people.length % 4], cap: 0xf2f2f2, scale: 0.82 });
    k.kind = 'kid';
    place(k, x, z, faceTo(x, z, 0, z * 0.4));
  }
  return { people };
}

// ---------- 環境反射 ----------
// 用一個簡單的場景（天空漸層＋場館燈）產生反射用的環境圖，讓球拍、網柱、硬地有自然的反光
function environmentMap(renderer, top, horizon, ground, night) {
  const env = new THREE.Scene();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: { top: { value: top }, horizon: { value: horizon }, ground: { value: ground } },
    vertexShader: 'varying vec3 vPos; void main() { vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform vec3 top; uniform vec3 horizon; uniform vec3 ground; varying vec3 vPos; void main() { float h = normalize(vPos).y; vec3 c = h > 0.0 ? mix(horizon, top, pow(h, 0.6)) : mix(horizon, ground, min(1.0, -h * 4.0)); gl_FragColor = vec4(c, 1.0); }',
  }));
  env.add(sky);
  // 燈：白天是太陽方向的一塊亮區；夜晚是四周屋簷的燈
  const lampMat = new THREE.MeshBasicMaterial({ color: night ? 0xffffff : 0xfff6e0 });
  if (night) {
    for (let a = 0; a < 8; a++) {
      const l = new THREE.Mesh(new THREE.PlaneGeometry(10, 1.2), lampMat);
      const ang = (a / 8) * Math.PI * 2;
      l.position.set(Math.cos(ang) * 30, 18, Math.sin(ang) * 30);
      l.lookAt(0, 0, 0);
      env.add(l);
    }
  } else {
    const sun = new THREE.Mesh(new THREE.SphereGeometry(4, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfff2d0).multiplyScalar(6) }));
    sun.position.set(-20, 38, 15);
    env.add(sun);
  }
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(env, 0.02);
  pm.dispose();
  return rt;
}

// ---------- 整個場館 ----------
export function createVenue(scene, renderer) {
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  // 擋板外（看台底下）的地面
  const groundMat = new THREE.MeshStandardMaterial({ color: 0x2a2f36, roughness: 0.95 });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(90, 110), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.002;
  ground.receiveShadow = true;
  scene.add(ground);

  // 擋板以內的地面：一張大貼圖
  const floorMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(2 * FLOOR.x, 2 * FLOOR.z), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  // 場館外圍一大片地面（球場外面、近端擋板後面）：手機直拿時鏡頭往後退，畫面下緣才不會露出空的黑色
  const apronMat = new THREE.MeshLambertMaterial({ color: 0x1d2a3a });
  const apron = new THREE.Mesh(new THREE.PlaneGeometry(160, 160), apronMat);
  apron.rotation.x = -Math.PI / 2;
  apron.position.y = -0.02;
  scene.add(apron);

  // 線畫在界內：線的外緣就是判定用的邊界（跟 rules.js 一致）
  const lineMat = new THREE.MeshStandardMaterial({ color: 0xf4f6f8, roughness: 0.55 });
  // 紅土：白線上沾一塊一塊的紅土（地上的線才有；用世界座標的雜訊，每條線都不一樣）
  const dust = { value: 0 };
  lineMat.onBeforeCompile = (sh) => {
    sh.uniforms.uDust = dust;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorldL;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWorldL = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vWorldL;
uniform float uDust;
float hashL(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 15731.7); }
float noiseL(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hashL(i), hashL(i + vec2(1.0, 0.0)), f.x), mix(hashL(i + vec2(0.0, 1.0)), hashL(i + vec2(1.0, 1.0)), f.x), f.y);
}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
if (uDust > 0.0 && vWorldL.y < 0.05) {
  float n = noiseL(vWorldL.xz * 3.0) * 0.6 + noiseL(vWorldL.xz * 11.0) * 0.4;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.30, 0.17), uDust * smoothstep(0.35, 0.85, n));
}`);
  };
  const lines = new THREE.Group();
  const rect = (x0, x1, z0, z1) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 0.004, z1 - z0), lineMat);
    mesh.position.set((x0 + x1) / 2, 0.003, (z0 + z1) / 2);
    mesh.receiveShadow = true;
    lines.add(mesh);
  };
  const w = COURT.lineWidth, bw = COURT.baselineWidth, cw = w / 2;
  for (const sz of [-1, 1]) {
    const [b0, b1] = sz > 0 ? [L - bw, L] : [-L, -L + bw];
    rect(-D, D, b0, b1); // 底線
    const [s0, s1] = sz > 0 ? [SV - w, SV] : [-SV, -SV + w];
    rect(-S, S, s0, s1); // 發球線
    const [m0, m1] = sz > 0 ? [L - bw - 0.1, L - bw] : [-L + bw, -L + bw + 0.1];
    rect(-cw, cw, m0, m1); // 底線中點標記
  }
  for (const sx of [-1, 1]) {
    for (const edge of [S, D]) {
      const [x0, x1] = sx > 0 ? [edge - w, edge] : [-edge, -edge + w];
      rect(x0, x1, -L, L); // 單打、雙打邊線
    }
  }
  rect(-cw, cw, -SV, SV); // 中線
  scene.add(lines);

  buildNet(scene, lineMat);

  // 場邊擋板：底線後面和兩側，上面只寫場館名稱
  const boardMats = [];
  const boards = [
    [0, -FLOOR.z, 2 * FLOOR.x, 0.12, 0], [0, FLOOR.z, 2 * FLOOR.x, 0.12, Math.PI],
    [-FLOOR.x, 0, 2 * FLOOR.z, 0.12, Math.PI / 2], [FLOOR.x, 0, 2 * FLOOR.z, 0.12, -Math.PI / 2],
  ];
  for (const [x, z, len, d, ry] of boards) {
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.6 });
    const b = new THREE.Mesh(new THREE.BoxGeometry(len, 0.9, d), [null, null, null, null, mat, mat].map((m) => m || new THREE.MeshStandardMaterial({ color: 0x1b2533 })));
    b.position.set(x, 0.45, z);
    b.rotation.y = ry;
    b.receiveShadow = true;
    scene.add(b);
    boardMats.push({ mat, len });
  }

  const mats = {
    concrete: new THREE.MeshStandardMaterial({ color: 0x6b6f76, roughness: 0.95 }),
    facade: new THREE.MeshStandardMaterial({ color: 0x3a414c, roughness: 0.5, metalness: 0.2, map: facadeTexture(), emissive: 0x000000 }),
    facades: [],
    seat: new THREE.MeshStandardMaterial({ color: 0x3b4658, roughness: 0.6 }),
    wall: new THREE.MeshStandardMaterial({ color: 0x23477a, roughness: 0.7 }),
    roof: new THREE.MeshStandardMaterial({ color: 0x8d939b, roughness: 0.6, metalness: 0.3 }),
    steel: new THREE.MeshStandardMaterial({ color: 0xb7bcc2, roughness: 0.45, metalness: 0.6 }),
    lamp: new THREE.MeshStandardMaterial({ color: 0x555555, emissive: 0x000000 }),
  };
  const { roofY, top } = buildStands(scene, mats);
  const crowd = buildCrowd(scene);
  const board = buildScoreboard(scene, top, roofY);
  const serveClocks = buildServeClocks(scene);
  buildTowelBoxes(scene);
  const side = buildCourtside(scene);

  // 紅土上的球印：落地的地方留下一個印子（最多 40 個，舊的消失）
  const MARKS = 40;
  const markMesh = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 16), new THREE.MeshBasicMaterial({ color: 0x6a2a12, transparent: true, opacity: 0.35, depthWrite: false }), MARKS);
  markMesh.count = 0;
  scene.add(markMesh);
  let markNext = 0;
  let clay = false;

  let envRT = null;
  let frameNo = 0;
  // 球童撿球：go 跑過去 → pick 蹲下 → back 跑回去 → 轉回原本的方向
  // 一分一結束就出發（2026-11-30 使用者：球童出場時機很怪——以前等下一分開始才跑，會在發球時跑過場上）
  // 下一分開始了還沒回到原位：馬上衝回去（還沒撿到就不撿了）
  const FETCH_SPEED = 5.5, HURRY_SPEED = 8;
  function runFetch(p, dt, live) {
    const f = p.fetch, pos = p.root.position;
    if (live && f.phase !== 'back') { f.phase = 'back'; f.target = p.home; f.hurry = true; }
    const speed = f.hurry ? HURRY_SPEED : FETCH_SPEED;
    if (f.phase === 'pick') {
      f.t += dt;
      if (f.t > 0.7) { f.phase = 'back'; f.target = p.home; }
      return;
    }
    const dx = f.target.x - pos.x, dz = f.target.z - pos.z, dist = Math.hypot(dx, dz);
    if (dist < 0.15) {
      if (f.phase === 'go') { f.phase = 'pick'; f.t = 0; p.real.setMotion('crouch'); return; }
      p.fetch = null;
      p.root.rotation.y = p.yaw;
      p.real.setMotion('idle');
      return;
    }
    const step = Math.min(dist, speed * dt);
    pos.x += (dx / dist) * step;
    pos.z += (dz / dist) * step;
    // 跑的時候面向跑的方向（模型面向 -z）
    const face = Math.atan2(-dx, -dz);
    let r = face - p.root.rotation.y;
    r = Math.atan2(Math.sin(r), Math.cos(r));
    p.root.rotation.y += r * Math.min(1, dt * 10);
    p.real.setMotion('run', speed);
  }
  return {
    floorMat, lineMat, crowd,
    people: side.people, // 主審、線審、球童（render.js 會換成寫實人物：p.real）
    apply(v, { top: skyTop, horizon, night, name }) {
      if (floorMat.map) floorMat.map.dispose();
      floorMat.map = floorTexture(v, maxAniso);
      if (floorMat.bumpMap) floorMat.bumpMap.dispose();
      floorMat.bumpMap = detailBump(v.surface);
      floorMat.bumpScale = v.surface === 'grass' ? 1.2 : v.surface === 'clay' ? 0.8 : 0.3;
      const hard = v.surface === 'hard' || v.surface === 'hardFast';
      floorMat.roughness = hard ? 0.62 : v.surface === 'clay' ? 0.95 : 0.88;
      floorMat.roughnessMap?.dispose();
      floorMat.roughnessMap = hard ? hardRoughness() : null;
      floorMat.needsUpdate = true;
      lineMat.color.set(v.line);
      dust.value = v.surface === 'clay' ? 0.8 : 0;
      lineMat.roughness = v.surface === 'grass' ? 0.9 : 0.55;
      mats.seat.color.set(v.stands).lerp(new THREE.Color(v.surround), 0.35);
      mats.wall.color.set(v.surround).multiplyScalar(0.85);
      apronMat.color.set(v.surround).multiplyScalar(0.6);
      mats.lamp.emissive.set(night ? 0xfff4e0 : 0x000000);
      mats.lamp.emissiveIntensity = night ? 3 : 0;
      // 包廂外牆：用看台顏色調暗；夜賽時窗戶透出暖光
      for (const f of mats.facades) {
        f.color.set(0xffffff).lerp(new THREE.Color(v.stands), 0.18);
        f.emissive.set(night ? 0x3a3020 : 0x000000);
        f.emissiveMap = night ? f.map : null;
        f.needsUpdate = true;
      }
      for (const b of boardMats) {
        b.mat.map?.dispose();
        b.mat.map = boardTexture(name, new THREE.Color(v.surround).multiplyScalar(0.55).getHex());
        b.mat.map.repeat.set(Math.round(b.len / 10), 1);
        b.mat.map.wrapS = THREE.RepeatWrapping;
        b.mat.needsUpdate = true;
      }
      clay = v.surface === 'clay';
      markMesh.count = 0;
      markNext = 0;
      envRT?.dispose();
      envRT = environmentMap(renderer, skyTop, horizon, new THREE.Color(v.surround).multiplyScalar(0.5), night);
      scene.environment = envRT.texture;
      // 白天環境光低一點：太陽照到和照不到的地方（背光的看台）對比才明顯，像晴天
      scene.environmentIntensity = night ? 0.5 : 0.4;
      crowd.setAmbient(night ? 0.2 : 0.22);
    },
    // 球落地：紅土留下球印
    bounce(x, z) {
      if (!clay) return;
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(x, 0.0035, z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0)),
        new THREE.Vector3(0.045, 0.075, 1),
      );
      markMesh.setMatrixAt(markNext % MARKS, m);
      markNext++;
      markMesh.count = Math.min(MARKS, markNext);
      markMesh.instanceMatrix.needsUpdate = true;
    },
    clearMarks() { markMesh.count = 0; markNext = 0; },
    // 一分結束：球童去撿球，蹲一下再跑回原位（只有畫面，不影響比賽）
    // 掛網的球：網柱旁跪著的球童沿著網子跑過去；其他的球：沿著球滾的方向滾到場外，給最近的角落球童撿
    // 球員還在場內打球的範圍（雙打線內）球童不進去；太遠（超過 9 m）不撿，等之後再收（真的比賽也是這樣）
    fetchBall(b, v = { x: 0, z: 0 }, net = false) {
      const IN = { x: COURT.doublesHalfWidth, z: COURT.halfLength };
      let target;
      if (net) target = new THREE.Vector3(Math.max(-IN.x, Math.min(IN.x, b.x)), 0, b.z >= 0 ? 0.45 : -0.45);
      else {
        const p = { x: b.x, z: b.z };
        const sp = Math.hypot(v.x, v.z);
        // 還在場內：順著滾的方向推到場外（沒在滾就推到最近的底線後面）
        if (Math.abs(p.x) < IN.x + 0.8 && Math.abs(p.z) < IN.z + 0.8) {
          if (sp > 0.5) {
            const ux = v.x / sp, uz = v.z / sp;
            const tx = ux ? ((Math.sign(ux) * (IN.x + 1.2)) - p.x) / ux : Infinity;
            const tz = uz ? ((Math.sign(uz) * (IN.z + 2.5)) - p.z) / uz : Infinity;
            const t = Math.max(0, Math.min(tx, tz));
            p.x += ux * t; p.z += uz * t;
          } else p.z = Math.sign(p.z || 1) * (IN.z + 2.5);
        }
        target = new THREE.Vector3(Math.max(-FLOOR.x + 0.5, Math.min(FLOOR.x - 0.5, p.x)), 0, Math.max(-FLOOR.z + 0.5, Math.min(FLOOR.z - 0.5, p.z)));
      }
      let best = null, bd = Infinity;
      for (const p of side.people) {
        if (p.kind !== 'kid' || !p.real?.setMotion || !p.real.root.visible || p.fetch) continue;
        // 掛網找網柱的球童、其他找角落的球童
        if ((p.spec.pose === 'kneel') !== net) continue;
        const d = (p.home || p.root.position).distanceTo(target);
        if (d < bd) { bd = d; best = p; }
      }
      if (!best || bd < 0.8 || bd > 9) return;
      best.home = best.home || best.root.position.clone();
      best.fetch = { phase: 'go', target, t: 0 };
    },
    update(dt, t, g) {
      const b = g.ball.p;
      crowd.update(dt, t, b);
      board.update(g);
      serveClocks.update(g);
      // 主審、線審、球童的頭跟著球轉（最多轉 70 度）
      frameNo++;
      // 下一分開始（拋球、來回中）時球童要已經離開
      const live = g.phase === 'toss' || g.phase === 'rally';
      for (const k of side.people) if (k.fetch) runFetch(k, dt, live);
      for (const [i, p] of side.people.entries()) {
        const want = Math.atan2(-(b.x - p.at.x), -(b.z - p.at.z)) - p.yaw;
        const rel = Math.atan2(Math.sin(want), Math.cos(want));
        p.head.rotation.y += (Math.max(-1.2, Math.min(1.2, rel)) - p.head.rotation.y) * Math.min(1, dt * 6);
        // 寫實人物的動作每兩格更新一次（一半的人這格、一半下一格），省效能
        if (p.real?.root.visible && (frameNo + i) % 2 === 0) p.real.update(dt * 2, p.head.rotation.y);
      }
    },
  };
}
