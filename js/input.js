import { gestureToShot, keysToAim, PAD, padSector, padShot, stickToShot, WHEEL, wheelPick, wheelShot } from './stick.js';
import { buildLookup, loadKeys } from './keys.js';

// 把鍵盤、觸控、滑鼠、手把都轉成同一組動作：
// move = {x, y}（x 正 = 右，y 正 = 往前／打深）：移動、發球瞄準
// shots = 這段時間的擊球，每個是 { type, aim }；type = 'auto' 代表交給系統選，aim = null 代表用預設
// actions = 這段時間按下的其他動作：dive（撲救）、challenge、pause
// preview = 正在畫面上滑的時候，放開會打出的 { type, aim, power, serveAim }（畫面用來顯示瞄準點）
// power = 強力球：手機往上快甩、鍵盤按住強力鍵、手把按住 LT
// 手機／滑鼠：沒有搖桿，直接在畫面上滑（手勢見 stick.js gestureToShot），手指的軌跡畫在 trail 這張 canvas 上

// 鍵盤按鍵可以自訂（keys.js）；預設 I J K L 照擊球搖桿的上左下右排列，空白鍵 = 中心自動球
const SHOT_ACTIONS = ['lob', 'flat', 'slice', 'topspin', 'drop', 'auto'];
const OTHER_ACTIONS = ['dive', 'challenge', 'pause'];
const MOVE_DIRS = { up: [0, 1], down: [0, -1], left: [-1, 0], right: [1, 0] };
// 手把：Y X A B 照位置對應上左下右，RT = 自動球；右搖桿 = 擊球搖桿
const PAD_SHOTS = { 3: 'lob', 2: 'flat', 0: 'slice', 1: 'topspin', 7: 'auto' };
// RB 撲救、LB Challenge、Start 暫停
const PAD_ACTIONS = { 5: 'dive', 4: 'challenge', 9: 'pause' };
const PAD_FLICK = 0.85; // 右搖桿推超過這個比例算一次擊球
const PAD_POWER = 6; // LT：按住 = 強力球

export function createInput({ surface, trail, labels, actionButtons, shotPad = null, moveStick = null, wheelLabels = {}, useWheel = () => false }) {
  const held = new Set();
  const shots = [];
  const actions = [];
  const padPrev = {};
  // 網址加 ?touch：在電腦上當成手機（開發測試手機版用）
  const touchLike = matchMedia('(pointer: coarse)').matches || new URLSearchParams(location.search).has('touch');
  let device = touchLike ? 'touch' : 'keyboard';
  let preview = null;
  let lookup = buildLookup(loadKeys());
  // 設定按鍵時：下一個按下的鍵交給這個函式，不當成遊戲操作
  let capture = null;

  const pointerDevice = (e) => (e.pointerType === 'mouse' && !touchLike ? 'mouse' : 'touch');

  const keyPower = () => [...held].some((code) => lookup[code] === 'power');

  function keyMove() {
    const m = { x: 0, y: 0 };
    for (const code of held) {
      const k = MOVE_DIRS[lookup[code]];
      if (k) { m.x += k[0]; m.y += k[1]; }
    }
    return m;
  }

  addEventListener('keydown', (e) => {
    if (capture) {
      e.preventDefault();
      const cb = capture;
      capture = null;
      cb(e.code);
      return;
    }
    const action = lookup[e.code];
    if (action) e.preventDefault();
    held.add(e.code);
    device = 'keyboard';
    if (e.repeat || !action) return;
    if (SHOT_ACTIONS.includes(action)) {
      shots.push({ type: action, aim: action === 'auto' ? null : keysToAim(keyMove()), power: action !== 'auto' && keyPower() });
    }
    if (OTHER_ACTIONS.includes(action)) actions.push(action);
  });
  addEventListener('keyup', (e) => held.delete(e.code));
  addEventListener('blur', () => held.clear());

  // 手機／滑鼠手勢：按下 → 滑 → 放開。滑的時候先算出會打什麼（preview），放開那一刻擊球
  let gesture = null; // { id, pts }
  let fade = null; // 剛放開的軌跡，淡出用 { pts, label, t }
  const at = (e) => {
    const r = surface.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top, t: performance.now() };
  };
  const labelOf = (s) => (!s ? '' : s.action ? labels[s.action] : s.power ? labels.power : labels[s.type]);
  surface.addEventListener('pointerdown', (e) => {
    // 按鈕、選單、教學框上面的點擊不算手勢
    if (e.target.closest('button, .overlay, #coach, #practice-hud')) return;
    // 上一個手勢沒收到「放開」（iPhone 手指滑出螢幕邊、被系統手勢搶走時會這樣）：丟掉，不然之後每次滑都沒反應
    if (gesture && gesture.id !== e.pointerId) gesture = null;
    if (gesture) return;
    e.preventDefault();
    device = pointerDevice(e);
    // 來回球用球種輪盤（發球照舊用滑的）：按下的地方就是輪盤中心
    gesture = { id: e.pointerId, pts: [at(e)], wheel: useWheel() };
    fade = null;
    try { surface.setPointerCapture(e.pointerId); } catch { /* 有些環境不支援，照樣可以用 */ }
  });
  surface.addEventListener('pointermove', (e) => {
    if (!gesture || e.pointerId !== gesture.id) return;
    gesture.pts.push(at(e));
    const s = shotOf(gesture);
    preview = s && s.type && s.type !== 'auto' ? s : null;
  });
  const pickOf = (g) => {
    const a = g.pts[0], b = g.pts[g.pts.length - 1];
    return wheelPick(b.x - a.x, b.y - a.y);
  };
  const shotOf = (g) => (g.wheel ? wheelShot(pickOf(g), g.pts[0].x, surface.clientWidth) : gestureToShot(g.pts, surface.clientHeight));
  const end = (e, cancel) => {
    if (!gesture || e.pointerId !== gesture.id) return;
    if (!cancel) gesture.pts.push(at(e));
    // 被系統打斷（滑到螢幕邊、系統手勢）：已經滑出去的部分照樣算擊球；只有幾乎沒動（點一下被取消）才不算
    const moved = gesture.pts.length > 2;
    const s = cancel && !moved ? null : shotOf(gesture);
    if (s?.action) actions.push(s.action);
    // swipe：滑的快慢（發球球速用）
    else if (s) shots.push({ type: s.type, aim: s.aim, power: s.power, pace: s.pace, serveAim: s.serveAim, gesture: true, swipe: s.swipe ?? 0 });
    fade = { pts: gesture.pts, label: labelOf(s), t: performance.now(), wheel: gesture.wheel, pick: gesture.wheel ? pickOf(gesture) : null };
    gesture = null;
    preview = null;
  };
  surface.addEventListener('pointerup', (e) => end(e, false));
  surface.addEventListener('pointercancel', (e) => end(e, true));
  surface.addEventListener('lostpointercapture', (e) => end(e, true));

  // 左下角的移動搖桿（2026-11-30 照使用者的參考圖加）：推的時候自己跑（自動跑位暫停）；左右快速推到底 = 撲救
  const stickMove = { x: 0, y: 0 };
  if (moveStick) {
    const knob = moveStick.querySelector('.knob');
    let held = null; // { id, cx, cy, t }
    const STICK_DIVE = { push: 0.92, within: 90 }; // 按下 90 ms 內左右甩到底 = 撲救（以前 180 ms，一般推著跑也常被當成撲救）
    // 只有搖桿本身能控制跑動（2026-11-30 使用者：其他地方都是控制球路的）；
    // 按下的地方就是中心，不會一按到邊緣就推到底、被當成撲救；手指滑 STICK_R px 就是全速
    const STICK_R = 40;
    const update = (e) => {
      const R = STICK_R;
      let dx = (e.clientX - held.cx) / R, dy = (e.clientY - held.cy) / R;
      const len = Math.hypot(dx, dy);
      if (len > 1) { dx /= len; dy /= len; }
      stickMove.x = Math.abs(dx) < 0.12 ? 0 : dx;
      stickMove.y = Math.abs(dy) < 0.12 ? 0 : -dy;
      const kr = moveStick.clientWidth / 2;
      if (knob) knob.style.transform = `translate(${dx * kr * 0.55}px, ${dy * kr * 0.55}px)`;
      if (!held.dived && Math.abs(dx) > STICK_DIVE.push && performance.now() - held.t < STICK_DIVE.within) {
        held.dived = true;
        actions.push('dive');
      }
    };
    const down = (e) => {
      e.preventDefault();
      e.stopPropagation();
      // 換了一隻手指（iPhone 有時沒送放開）：直接換新的
      device = pointerDevice(e);
      held = { id: e.pointerId, cx: e.clientX, cy: e.clientY, t: performance.now() };
      moveStick.classList.add('on');
      update(e);
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* 不支援就算了 */ }
    };
    const move = (e) => { if (held && e.pointerId === held.id) update(e); };
    const release = (e) => {
      if (!held || e.pointerId !== held.id) return;
      held = null;
      stickMove.x = stickMove.y = 0;
      if (knob) knob.style.transform = '';
      moveStick.classList.remove('on');
    };
    moveStick.addEventListener('pointerdown', down);
    moveStick.addEventListener('pointermove', move);
    moveStick.addEventListener('pointerup', release);
    moveStick.addEventListener('pointercancel', release);
    moveStick.addEventListener('lostpointercapture', release);
  }

  // 常駐球種盤（右下角的大圓盤，每一格 = 球種＋方向，stick.js PAD）：按下、可以滑到別格，放開那一刻擊球
  if (shotPad) {
    let held = null; // { id, sec }
    const secAt = (e) => {
      const r = shotPad.getBoundingClientRect();
      return padSector(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2), r.width / 2);
    };
    const mark = (sec) => {
      for (const el of shotPad.querySelectorAll('[data-sec]')) el.classList.toggle('on', !!sec && el.dataset.sec === sec.id);
    };
    shotPad.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      device = pointerDevice(e);
      held = { id: e.pointerId, sec: secAt(e) };
      mark(held.sec);
      preview = padShot(held.sec);
      try { shotPad.setPointerCapture(e.pointerId); } catch { /* 不支援就算了 */ }
    });
    shotPad.addEventListener('pointermove', (e) => {
      if (!held || e.pointerId !== held.id) return;
      held.sec = secAt(e);
      mark(held.sec);
      preview = padShot(held.sec);
    });
    const release = (e, cancel) => {
      if (!held || e.pointerId !== held.id) return;
      if (!cancel) held.sec = secAt(e);
      shots.push(padShot(held.sec));
      held = null;
      mark(null);
      preview = null;
    };
    shotPad.addEventListener('pointerup', (e) => release(e, false));
    shotPad.addEventListener('pointercancel', (e) => release(e, true));
    shotPad.addEventListener('lostpointercapture', (e) => release(e, true));
  }

  // 球種輪盤：手指按下的地方周圍一圈寫著字的球種，選到的那格變亮
  const RING = 64;
  function drawWheel(g, w, h) {
    const p0 = g.pts[0], p = g.pts[g.pts.length - 1];
    // 輪盤中心不要跑出畫面（字會被切掉）；判斷還是用手指實際移動的距離
    const cx = Math.max(RING + 30, Math.min(w - RING - 30, p0.x));
    const cy = Math.max(RING + 30, Math.min(h - RING - 30, p0.y));
    ctx.globalAlpha = g.a;
    ctx.fillStyle = 'rgba(10, 18, 30, 0.45)';
    ctx.beginPath(); ctx.arc(cx, cy, RING + 30, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(cx, cy, WHEEL.pick, 0, Math.PI * 2); ctx.stroke();
    // 手指的位置（先畫，字疊在上面才不會被蓋住）
    ctx.fillStyle = 'rgba(223, 242, 74, 0.6)';
    ctx.beginPath(); ctx.arc(cx + (p.x - p0.x), cy + (p.y - p0.y), 6, 0, Math.PI * 2); ctx.fill();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const sec of WHEEL.sectors) {
      const a = (sec.angle * Math.PI) / 180;
      const x = cx + Math.cos(a) * RING, y = cy - Math.sin(a) * RING;
      const on = g.pick === sec.id;
      ctx.fillStyle = on ? 'rgba(223, 242, 74, 0.95)' : 'rgba(255,255,255,0.14)';
      ctx.beginPath(); ctx.arc(x, y, on ? 27 : 24, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = on ? '#10151c' : '#fff';
      ctx.font = `800 ${on ? 15 : 14}px -apple-system, "PingFang TC", sans-serif`;
      ctx.fillText(wheelLabels[sec.id] || sec.id, x, y);
    }
    // 中間：沒選 = 自動
    ctx.fillStyle = g.pick ? 'rgba(255,255,255,0.5)' : '#fff';
    ctx.font = '700 12px -apple-system, "PingFang TC", sans-serif';
    ctx.fillText(wheelLabels.auto || 'auto', cx, cy);
    ctx.globalAlpha = 1;
  }

  // 軌跡：滑的時候畫一條亮線，放開後 0.4 秒淡出；線的尾端寫出認出來的球路
  const ctx = trail.getContext('2d');
  function drawTrail() {
    const dpr = Math.min(2, devicePixelRatio || 1);
    const w = surface.clientWidth, h = surface.clientHeight;
    if (trail.width !== Math.round(w * dpr) || trail.height !== Math.round(h * dpr)) {
      trail.width = Math.round(w * dpr);
      trail.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const live = gesture && (gesture.wheel
      ? { pts: gesture.pts, wheel: true, pick: pickOf(gesture), a: 1 }
      : { pts: gesture.pts, label: labelOf(gestureToShot(gesture.pts, h)), a: 1 });
    const old = fade && { ...fade, a: 1 - (performance.now() - fade.t) / (fade.wheel ? 250 : 400) };
    if (old && old.a <= 0) fade = null;
    const g = live || (old && old.a > 0 ? old : null);
    if (g?.wheel) { drawWheel(g, w, h); return; }
    if (!g || g.pts.length < 2) return;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.strokeStyle = `rgba(223, 242, 74, ${0.75 * g.a})`;
    ctx.lineWidth = 6;
    ctx.beginPath();
    g.pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.stroke();
    if (g.label) {
      const p = g.pts[g.pts.length - 1];
      ctx.font = '800 16px -apple-system, "PingFang TC", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = `rgba(255, 255, 255, ${g.a})`;
      ctx.shadowColor = 'rgba(0,0,0,0.6)';
      ctx.shadowBlur = 6;
      ctx.fillText(g.label, p.x, Math.max(20, p.y - 28));
      ctx.shadowBlur = 0;
    }
  }

  for (const btn of actionButtons) {
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      actions.push(btn.dataset.action);
      if (btn.dataset.action === 'dive') device = pointerDevice(e);
    });
  }

  function readPad(move) {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const pad of pads) {
      if (!pad) continue;
      let x = pad.axes[0] || 0, y = -(pad.axes[1] || 0);
      if (Math.hypot(x, y) < 0.2) x = y = 0;
      if (pad.buttons[14]?.pressed) x = -1;
      if (pad.buttons[15]?.pressed) x = 1;
      if (pad.buttons[12]?.pressed) y = 1;
      if (pad.buttons[13]?.pressed) y = -1;
      if (x || y) { move.x += x; move.y += y; device = 'pad'; }
      const leftAim = keysToAim({ x, y });

      // 右搖桿：推出去的那一刻擊球，角度決定球種和左右，深淺看左搖桿上下
      const rx = pad.axes[2] || 0, ry = -(pad.axes[3] || 0);
      const out = Math.hypot(rx, ry) > PAD_FLICK;
      const key = `${pad.index}:rs`;
      const padPower = !!pad.buttons[PAD_POWER]?.pressed;
      if (out && !padPrev[key]) {
        const shot = stickToShot(rx, ry);
        shots.push({ type: shot.type, aim: { x: shot.aim.x, y: leftAim.y }, power: padPower });
        device = 'pad';
      }
      padPrev[key] = out;

      for (const [i, type] of Object.entries(PAD_SHOTS)) {
        const k = `${pad.index}:${i}`;
        const pressed = !!pad.buttons[i]?.pressed;
        if (pressed && !padPrev[k]) {
          shots.push({ type, aim: type === 'auto' ? null : leftAim, power: type !== 'auto' && padPower });
          device = 'pad';
        }
        padPrev[k] = pressed;
      }
      for (const [i, action] of Object.entries(PAD_ACTIONS)) {
        const k = `${pad.index}:a${i}`;
        const pressed = !!pad.buttons[i]?.pressed;
        if (pressed && !padPrev[k]) actions.push(action);
        padPrev[k] = pressed;
      }
    }
  }

  return {
    get device() { return device; },
    // 按鍵設定改了之後呼叫，馬上生效
    setKeys(map) { lookup = buildLookup(map); held.clear(); },
    // 等下一個按鍵（設定按鍵畫面用）；cancel 取消等待
    captureKey(cb) { capture = cb; },
    cancelCapture() { capture = null; },
    get preview() { return preview; },
    read() {
      drawTrail();
      const move = { x: 0, y: 0 };
      const km = keyMove();
      move.x += km.x;
      move.y += km.y;
      readPad(move);
      const len = Math.hypot(move.x, move.y);
      if (len > 1) { move.x /= len; move.y /= len; }
      // stick：手機左下搖桿（只管跑位，不管瞄準）
      return { move, stick: { ...stickMove }, shots: shots.splice(0), actions: actions.splice(0) };
    },
  };
}

// 畫常駐球種盤（SVG）：外圈 8 格扇形＋中間小圓，字寫在每格中間
export function buildShotPad(el, labels) {
  const R = 100, r0 = PAD.inner * R;
  const pt = (rad, deg) => [R + rad * Math.cos((deg * Math.PI) / 180), R - rad * Math.sin((deg * Math.PI) / 180)];
  const f = (n) => n.toFixed(1);
  const slices = PAD.sectors.map((s) => {
    const [a0, a1] = [s.angle - 22.5, s.angle + 22.5];
    const p = [pt(R - 1, a0), pt(R - 1, a1), pt(r0, a1), pt(r0, a0)];
    const d = `M${f(p[0][0])},${f(p[0][1])} A${R - 1},${R - 1} 0 0 0 ${f(p[1][0])},${f(p[1][1])} L${f(p[2][0])},${f(p[2][1])} A${r0},${r0} 0 0 1 ${f(p[3][0])},${f(p[3][1])} Z`;
    const [tx, ty] = pt((R + r0) / 2 + 2, s.angle);
    const kind = s.power ? 'heavy' : s.type;
    // 方向箭頭（2026-12-02 使用者：同名的格子看不出打哪邊）：左半邊 ◀ 在前、右半邊 ▶ 在後
    const label = s.x < 0 ? `<tspan class="dir">◀</tspan>${labels[kind]}` : s.x > 0 ? `${labels[kind]}<tspan class="dir">▶</tspan>` : labels[kind];
    return `<g data-sec="${s.id}" class="k-${kind}"><path d="${d}"/><text x="${f(tx)}" y="${f(ty)}">${label}</text></g>`;
  }).join('');
  const c = `<g data-sec="center" class="k-topspin"><circle cx="${R}" cy="${R}" r="${r0 - 2}"/><text x="${R}" y="${R}">${labels.topspin}</text></g>`;
  el.innerHTML = `<svg viewBox="0 0 ${2 * R} ${2 * R}" aria-hidden="true">${slices}${c}</svg>`;
}
