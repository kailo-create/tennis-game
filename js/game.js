import {
  CHALLENGE_WINDOW, CHALLENGES, CHANGEOVER, DIVE, SERVE_CLOCK, TOWEL, DT, GRAVITY, HAWKEYE_TIME, LINE_JUDGE,
  PLAYER, POINT_OVER_DELAY, POWER_SHOT, PRACTICE, RETURN_SHOT, SERVE, SERVE_KEY, SERVES, SHOTS, SURFACES,
} from './config.js';
import { createBall, firstBounce, predict, stepBall } from './physics.js';
import { planShot, planServe, gradeTiming, solveAtSpeed, solveShot } from './shots.js';
import { createRally, lineMargin, nearestEdge, onBounce, onHit, onNet, other, serviceBox } from './rules.js';
import { createMatch, pointWon, serveInfo } from './score.js';
import { ROSTER, playerStats } from './roster.js';

const PREDICT_TIME = 4;

// 每個方向換算：front = 球員面向網子的方向，right = 球員的右手邊
export const facing = (side) => (side === 'near' ? { front: -1, right: 1 } : { front: 1, right: -1 });

function createPlayer(side, entry) {
  return {
    side, entry, stats: playerStats(entry),
    // 慣用手：1 = 右手、-1 = 左手（2026-11-30）。relBall 的 lateral 照慣用手算：正 = 正拍那一邊
    hand: entry?.lefty ? -1 : 1,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, swing: null, dive: null, aim: { x: 0, y: 0 },
  };
}

export function createGame({
  surface = 'hard', format = 'set6', firstServer = 'near', rand = Math.random,
  nearPlayer = ROSTER[0], farPlayer = ROSTER[1],
  // 練習模式：{ kind: 'rally', feed: 'mixed' 或球種, placement: 'random' | 'forehand' | 'backhand' | 'wide' }
  //          或 { kind: 'serve' }；不填就是一般比賽
  practice = null,
  // 發球計時器（25 秒，config.js SERVE_CLOCK）；教學關掉
  serveClock = true,
} = {}) {
  const g = {
    time: 0,
    clockOn: serveClock && !practice,
    serveClock: null, // 這一發還剩幾秒；null = 不計時（第二發、練習）
    violations: { near: 0, far: 0 }, // 超時次數（這場比賽）
    rand,
    surface: SURFACES[surface],
    ball: createBall(),
    players: { near: createPlayer('near', nearPlayer), far: createPlayer('far', farPlayer) },
    match: createMatch(format, firstServer),
    serveNumber: 1,
    server: firstServer,
    court: 'deuce',
    rally: null,
    phase: 'serve',
    phaseTime: 0,
    tossTime: 0,
    prediction: null,
    pending: null,
    hawkeye: null,
    lastShot: null,
    events: [],
    practice: practice ? { ...practice, court: 'deuce', lastHumanHit: null } : null,
  };
  startPoint(g);
  return g;
}

// 線審：貼線的球偶爾會判錯
function makeJudge(g) {
  return (x, z, area) => {
    const margin = lineMargin(x, z, area);
    const actualIn = margin >= 0;
    const close = Math.abs(margin) < LINE_JUDGE.closeMargin;
    const calledIn = close && g.rand() < LINE_JUDGE.errorRate ? !actualIn : actualIn;
    return { actualIn, calledIn, margin, edge: nearestEdge(x, z, area) };
  };
}

function startPoint(g) {
  if (g.practice?.kind === 'rally') {
    startFeed(g);
    return;
  }
  const info = g.practice?.kind === 'serve' ? { server: 'near', court: g.practice.court } : serveInfo(g.match);
  const { server, court } = info;
  g.server = server;
  g.court = court;
  const receiver = other(server);
  const courtSign = court === 'deuce' ? 1 : -1;
  // 兩分之間球員走回發球／接發球的位置（2026-11-30：以前直接瞬移過去）；第一分、練習、太遠（換邊）直接站好
  const walk = !!g.pointsStarted && !g.practice;
  const lastHits = g.rally?.hits ?? 0; // 上一分打了幾拍（擦汗用）
  g.pointsStarted = true;
  g.walking = false;
  g.readyAt = 0;
  for (const side of ['near', 'far']) {
    const p = g.players[side];
    const f = facing(side);
    const isServer = side === server;
    // 接發球的人可以站前／站後（p.returnBack，main.js 照玩家選的設定）
    const to = { x: f.right * courtSign * (isServer ? SERVE.serverX : SERVE.receiverX), z: -f.front * (isServer ? SERVE.serverZ : SERVE.receiverZ + (p.returnBack || 0)) };
    const far = Math.hypot(to.x - p.pos.x, to.z - p.pos.z);
    if (walk && far > 0.05 && far < WALK.maxDist) { p.walkTo = to; g.walking = true; }
    else { p.walkTo = null; p.pos.x = to.x; p.pos.z = to.z; }
    // 長來回之後，先去底線後角落的毛巾架擦汗（像職業選手），再走回定位
    p.towel = null;
    if (walk && g.serveNumber === 1 && lastHits >= TOWEL.minHits && g.rand() < TOWEL.chance) {
      const back = -f.front; // 自己底線那一側的 z 符號
      p.towel = { stop: { x: f.right * TOWEL.box.x, z: back * TOWEL.box.z }, to, wiped: 0 };
      p.walkTo = p.towel.stop;
      g.walking = true;
    }
    p.vel.x = p.vel.z = 0;
    p.swing = null;
    p.dive = null;
  }
  g.ball = createBall();
  g.rally = createRally({ server, serveBox: serviceBox(receiver, court), judge: makeJudge(g) });
  g.prediction = null;
  g.pending = null;
  g.hawkeye = null;
  g.lastShot = null;
  setPhase(g, 'serve');
  holdBall(g);
  // 發球計時：只有第一發前（第二發要馬上發，不另外給時間）
  g.serveClock = g.clockOn && g.serveNumber === 1 ? SERVE_CLOCK.seconds : null;
  g.events.push({ type: 'serveReady', server, court, serveNumber: g.serveNumber });
}

// ---------- 練習：發球機餵球 ----------
// 遠端站一個餵球的人，等一下就把球打過來；玩家打回去落在界內就算好球
function startFeed(g) {
  g.server = 'far';
  for (const side of ['near', 'far']) {
    const p = g.players[side];
    p.pos.x = 0;
    p.pos.z = -facing(side).front * PLAYER.baselineZ;
    p.vel.x = p.vel.z = 0;
    p.swing = null;
    p.dive = null;
  }
  g.ball = createBall();
  g.rally = createRally({ server: 'far', serveBox: null, judge: makeJudge(g), firstIsServe: false });
  g.prediction = null;
  g.pending = null;
  g.hawkeye = null;
  g.lastShot = null;
  g.practice.lastHumanHit = null;
  setPhase(g, 'feed');
  holdFeedBall(g);
}

function holdFeedBall(g) {
  const p = g.players.far;
  const f = facing('far');
  g.ball.p = { x: p.pos.x + f.right * PRACTICE.feedLateral, y: PRACTICE.feedHeight, z: p.pos.z + f.front * PLAYER.idealFront };
  g.ball.v = { x: 0, y: 0, z: 0 };
}

const FEED_TYPES = ['topspin', 'topspin', 'slice', 'flat', 'lob'];

function feedBall(g) {
  const pr = g.practice;
  const type = pr.feed && pr.feed !== 'mixed' ? pr.feed : FEED_TYPES[Math.floor(g.rand() * FEED_TYPES.length)];
  // 餵球的落點（從餵球的人看）：正拍 = 玩家的右邊，反拍 = 玩家的左邊
  const r = g.rand();
  const toPlayerRight = { forehand: 0.55, backhand: -0.55, wide: r < 0.5 ? 0.95 : -0.95 }[pr.placement] ?? (r * 2 - 1) * 0.7;
  const aim = { x: -toPlayerRight, y: 0.2 + 0.5 * g.rand() };
  const feeder = g.players.far;
  const plan = planShot({ side: 'far', type, aim, tval: 0, forehand: true, control: 1.6, rand: g.rand });
  feeder.swing = { type, t: 0, done: true, serve: false, forehand: true, contactT: PLAYER.swingLead, contact: { front: PLAYER.idealFront, lateral: PRACTICE.feedLateral, height: PRACTICE.feedHeight } };
  setPhase(g, 'rally');
  launch(g, feeder, { type, plan, maxSpeed: SHOTS[type].maxSpeed * 0.85, tval: 0, forehand: true, serve: false });
  g.events.push({ type: 'feed', shot: type });
}

function setPhase(g, phase) {
  g.phase = phase;
  g.phaseTime = 0;
}

function handPos(g) {
  const p = g.players[g.server];
  const f = facing(g.server);
  // 拋球在擊球那隻手的前方（左手球員在左邊）
  return { x: p.pos.x + f.right * (p.hand || 1) * 0.25, y: SERVE.tossHeight, z: p.pos.z + f.front * 0.35 };
}

// 走回定位：距離越遠走越快（最多約 2 秒走到），走到就停；兩個人都到了才可以發球（g.readyAt = 站好的時間）
const WALK = { maxDist: 16, min: 1.3, max: 3.2, time: 1.8 };
function walkToPlaces(g) {
  let done = true;
  for (const side of ['near', 'far']) {
    const p = g.players[side];
    if (!p.walkTo) { p.vel.x = p.vel.z = 0; continue; }
    const dx = p.walkTo.x - p.pos.x, dz = p.walkTo.z - p.pos.z, d = Math.hypot(dx, dz);
    if (d < 0.04) {
      p.pos.x = p.walkTo.x; p.pos.z = p.walkTo.z; p.vel.x = p.vel.z = 0;
      // 到了毛巾架：擦一下汗，再往定位走
      if (p.towel && p.walkTo === p.towel.stop) {
        p.towel.wiped += DT;
        done = false;
        if (p.towel.wiped >= TOWEL.wipe) { p.walkTo = p.towel.to; p.walkSpeed = 0; }
        continue;
      }
      p.walkTo = null;
      p.towel = null;
      continue;
    }
    done = false;
    if (!p.walkSpeed) p.walkSpeed = Math.max(WALK.min, Math.min(WALK.max, d / WALK.time));
    // 快到的時候慢下來
    const v = Math.min(p.walkSpeed, d * 3);
    p.vel.x = (dx / d) * v;
    p.vel.z = (dz / d) * v;
    p.pos.x += p.vel.x * DT;
    p.pos.z += p.vel.z * DT;
  }
  if (done) {
    g.walking = false;
    g.readyAt = g.phaseTime;
    for (const side of ['near', 'far']) g.players[side].walkSpeed = 0;
  }
}
// 玩家急著發球：直接站到定位
function snapToPlaces(g) {
  for (const side of ['near', 'far']) {
    const p = g.players[side];
    if (p.towel) { p.walkTo = p.towel.to; p.towel = null; }
    if (p.walkTo) { p.pos.x = p.walkTo.x; p.pos.z = p.walkTo.z; p.walkTo = null; }
    p.vel.x = p.vel.z = 0;
    p.walkSpeed = 0;
  }
  g.walking = false;
  g.readyAt = g.phaseTime;
}

function holdBall(g) {
  const h = handPos(g);
  g.ball.p.x = h.x;
  g.ball.p.y = h.y - 0.45;
  g.ball.p.z = h.z;
  g.ball.v.x = g.ball.v.y = g.ball.v.z = 0;
}

// 球相對於球員的位置：front 正 = 在球員前面，lateral 正 = 在球員的正拍那一邊（右手球員的右邊、左手球員的左邊）
export function relBall(player, ballPos) {
  const f = facing(player.side);
  return {
    front: (ballPos.z - player.pos.z) * f.front,
    lateral: (ballPos.x - player.pos.x) * f.right * (player.hand || 1),
    height: ballPos.y,
  };
}

// reach：球員的擊球範圍倍率；maxHeight：打得到的最高點（網前可以高壓殺球，比較高）
export function inReach(rel, reach = 1, maxHeight = PLAYER.heightMax) {
  // 球在身體前面：限制在手臂＋球拍搆得到的半圓內；球已經過身（太晚）：只看左右，讓太晚變成壞球而不是揮空
  return rel.front >= PLAYER.frontMin && rel.front <= PLAYER.frontMax * reach
    && Math.abs(rel.lateral) <= PLAYER.lateralMax * reach
    && Math.hypot(Math.max(0, rel.front), rel.lateral) <= PLAYER.reachMax * reach
    && rel.height >= PLAYER.heightMin && rel.height <= maxHeight;
}

// 這個球員現在打得到多高：在網前可以跳起來殺球
export const reachHeight = (player) => (Math.abs(player.pos.z) < PLAYER.smashZone ? PLAYER.smashMax : PLAYER.heightMax);

// 想讓球停在自己前方 idealFront、側邊 lateral 的位置，要站哪
// lateral 照慣用手算（正 = 正拍），hand = 1 右手、-1 左手
export function standFor(side, ballPos, lateral, hand = 1) {
  const f = facing(side);
  return { x: ballPos.x - f.right * hand * lateral, z: ballPos.z - f.front * PLAYER.idealFront };
}

function canHitNow(g, player) {
  if (g.phase !== 'rally' || g.rally.result) return false;
  if (g.rally.lastHitter === player.side) return false;
  // 球要往這個球員的方向飛
  if (g.ball.v.z * facing(player.side).front > 0.5) return false;
  return inReach(relBall(player, g.ball.p), player.stats.reach, reachHeight(player));
}

function solveCapped(P, target, plan, maxSpeed) {
  // 高壓殺球：先試著用接近上限的球速往下砸
  if (plan.smash) {
    const sv = solveAtSpeed(P, target, maxSpeed * 0.92, plan.magnus);
    if (sv) return sv;
  }
  let v = solveShot(P, target, plan.clearance, plan.magnus);
  // 太快就提高過網高度，用比較高的弧線打到同一個落點
  for (let i = 1; i <= 8 && Math.hypot(v.x, v.y, v.z) > maxSpeed; i++) {
    v = solveShot(P, target, plan.clearance + 0.35 * i, plan.magnus);
  }
  return v;
}

function launch(g, player, { type, plan, maxSpeed, tval, forehand, serve }) {
  // 球還沒在自己這邊落地就打 = 截擊
  const volley = !serve && g.rally.hits > 0 && g.rally.bounces === 0;
  const sideAcc = plan.sideAcc || 0;
  let aimAt = { ...plan.target };
  let v = solveCapped(g.ball.p, aimAt, plan, maxSpeed);
  // 有側旋的球會轉彎：先試飛看偏多少，把瞄準點往反方向修正，讓球彎回目標
  for (let i = 0; sideAcc && i < 2; i++) {
    const test = { ...g.ball, p: { ...g.ball.p }, v, magnus: plan.magnus, sideAcc, spinLife: 1, rolling: false, bounceMod: plan.bounce };
    const fb = firstBounce(predict(test, g.surface, 3));
    if (!fb) break;
    aimAt = { x: aimAt.x - (fb.x - plan.target.x), z: aimAt.z - (fb.z - plan.target.z) };
    v = solveCapped(g.ball.p, aimAt, plan, maxSpeed);
  }
  g.ball.v = v;
  g.ball.sideAcc = sideAcc;
  g.ball.magnus = plan.magnus;
  g.ball.bounceMod = { ...plan.bounce };
  g.ball.spinLife = 1;
  g.ball.rolling = false;
  onHit(g.rally, player.side);
  g.prediction = predict(g.ball, g.surface, PREDICT_TIME, g.time);
  const speed = Math.hypot(v.x, v.y, v.z);
  g.lastShot = { side: player.side, type, target: plan.target, speed, serve };
  // 場館大螢幕顯示發球球速用
  if (serve) g.lastServe = { side: player.side, kmh: Math.round(speed * 3.6), time: g.time };
  g.events.push({
    type: 'hit', side: player.side, shot: type, timing: gradeTiming(tval), forehand, speed, serve, volley,
    x: g.ball.p.x, y: g.ball.p.y, z: g.ball.p.z,
  });
  if (g.practice && player.side === 'near') g.practice.lastHumanHit = g.events[g.events.length - 1];
  if (player.swing) {
    player.swing.contact = relBall(player, g.ball.p);
    player.swing.contactT = player.swing.t;
    player.swing.forehand = forehand;
  }
}

function hitBall(g, player, type, tval, { extraStretch = 0, speedFactor = 1, aim = player.aim, power: powerShot = false, ret = null } = {}) {
  // 網前的高球自動變成高壓殺球
  if (g.ball.p.y > PLAYER.smashFrom) type = 'smash';
  powerShot = powerShot && type !== 'smash';
  // 強力球：時機誤差的影響放大
  if (powerShot) {
    tval = Math.max(-1, Math.min(1, tval * POWER_SHOT.timing));
    speedFactor *= POWER_SHOT.speed;
  }
  if (ret) {
    tval = Math.max(-1, Math.min(1, tval * ret.timing));
    speedFactor *= ret.speed;
  }
  const rel = relBall(player, g.ball.p);
  const forehand = rel.lateral >= 0;
  const stretch = Math.max(0, Math.abs(rel.lateral) - 1.2) * 1.5 + extraStretch;
  const { power, control } = player.stats;
  const plan = planShot({ side: player.side, type, aim, tval, forehand, stretch, control, rand: g.rand });
  // 力量大的球員球比較平、比較快
  plan.clearance /= power;
  if (powerShot) plan.clearance *= POWER_SHOT.clearance;
  if (ret) plan.clearance *= ret.clearance;
  plan.smash = type === 'smash';
  launch(g, player, { type, plan, maxSpeed: SHOTS[type].maxSpeed * speedFactor * power, tval, forehand, serve: false });
  // 被拉開或撲救時打的球：之後失誤算「受迫」，不算非受迫性失誤
  g.events[g.events.length - 1].stretched = stretch > 0.3;
  g.events[g.events.length - 1].power = powerShot;
}

// 撲救：找接下來 0.8 秒內最有機會撲到的攔截點，沒有就照玩家按的方向
function startDive(g, player, move) {
  if (g.phase !== 'rally' || player.dive || g.rally.result) return;
  let dir = null;
  if (g.prediction && g.rally.lastHitter !== player.side) {
    let best = -Infinity;
    for (const s of g.prediction) {
      const dt = s.t - g.time;
      if (dt < 0.05 || dt > 0.8) continue;
      if (s.bounces > 1 || s.y > DIVE.heightMax) continue;
      const dist = Math.hypot(s.x - player.pos.x, s.z - player.pos.z);
      const travel = DIVE.speed * 0.75 * Math.min(dt, DIVE.duration);
      const slack = travel + DIVE.lateralMax * 0.8 - dist;
      if (slack > best) { best = slack; dir = { x: s.x - player.pos.x, z: s.z - player.pos.z }; }
    }
  }
  if (!dir || Math.hypot(dir.x, dir.z) < 0.2) dir = { x: move.x, z: move.z };
  const len = Math.hypot(dir.x, dir.z);
  if (len < 0.1) return;
  player.dive = { t: 0, dir: { x: dir.x / len, z: dir.z / len }, hit: false };
  player.swing = null;
  g.events.push({ type: 'dive', side: player.side });
}

function divingReach(rel) {
  return rel.front >= DIVE.frontMin && rel.front <= DIVE.frontMax
    && Math.abs(rel.lateral) <= DIVE.lateralMax
    && Math.hypot(rel.front, rel.lateral) <= DIVE.reachMax
    && rel.height >= PLAYER.heightMin && rel.height <= DIVE.heightMax;
}

function updateDive(g, player) {
  const d = player.dive;
  if (!d) return;
  d.t += DT;
  if (d.t < DIVE.duration) {
    const v = DIVE.speed * (1 - 0.5 * (d.t / DIVE.duration));
    player.vel.x = d.dir.x * v;
    player.vel.z = d.dir.z * v;
    clampPos(player);
    if (!d.hit && g.phase === 'rally' && !g.rally.result && g.rally.lastHitter !== player.side
      && g.ball.v.z * facing(player.side).front <= 0.5 && divingReach(relBall(player, g.ball.p))) {
      d.hit = true;
      const tval = (g.rand() - 0.5) * 0.8;
      hitBall(g, player, 'slice', tval, { extraStretch: DIVE.stretch, speedFactor: DIVE.speedFactor });
    }
  } else {
    player.vel.x = player.vel.z = 0;
    if (d.t >= DIVE.duration + DIVE.recover) player.dive = null;
  }
}

function hitServe(g, player, key, tval, pace = 1) {
  const type = SERVE_KEY[key];
  // 發得越重越容易偏（重砲發球失誤率高、輕發比較穩）
  const risk = pace > 1 ? 1 + (pace - 1) * 4 : 1 - (1 - pace) * 1.5;
  const plan = planServe({
    side: player.side, type, aim: player.aim, tval: tval * risk, box: g.rally.serveBox, control: player.stats.control / Math.max(1, risk), rand: g.rand,
  });
  // 重發球過網低（快、容易掛網），輕發球弧線高（慢、穩）；不然球速被弧線卡住，力道差不多
  plan.clearance *= 1 + (1 - pace) * 2.5;
  launch(g, player, { type, plan, maxSpeed: SERVES[type].maxSpeed * player.stats.serve * pace, tval, forehand: true, serve: true });
}

// 接發球回球的打法：站前（returnBack < 0）搶攻、站後穩接、標準 = null
const returnShot = (back = 0) => (back < 0 ? RETURN_SHOT.front : back > 0 ? RETURN_SHOT.back : null);

// 拋球後幾秒擊球最好
export const tossIdeal = () => SERVE.tossVy / GRAVITY + SERVE.idealAfterApex;

// aim：這一拍的落點（擊球搖桿、按鍵當下決定）；沒給就用球員當下的瞄準
// power：強力球（只有 Flat、Topspin、Slice 可以）
// pace：球速倍數（手機滑得越快打越重，0.86 ~ 1.06；電腦、鍵盤 = 1）
function startSwing(g, player, type, aim = null, power = false, pace = 1) {
  if (player.swing || player.dive || g.phase === 'changeover') return;
  const isServer = player.side === g.server;

  if (g.phase === 'serve') {
    if (!isServer) return;
    if (g.walking) snapToPlaces(g);
    // 拋球了：計時器停（拋了沒打、球接住重拋也不再計時）
    g.serveClock = null;
    // 第一次按：拋球
    setPhase(g, 'toss');
    g.tossTime = 0;
    const h = handPos(g);
    g.ball.p = { ...h };
    g.ball.v = { x: 0, y: SERVE.tossVy, z: 0 };
    g.ball.magnus = 0;
    g.ball.sideAcc = 0;
    g.events.push({ type: 'toss', side: player.side });
    return;
  }

  if (g.phase === 'toss') {
    if (!isServer) return;
    // 第二次按：揮拍發球，預估碰球時球在哪，給動畫用
    const t = g.tossTime + SERVE.lead;
    const h = handPos(g);
    const guessPos = { x: h.x, y: h.y + SERVE.tossVy * t - 0.5 * GRAVITY * t * t, z: h.z };
    // pace：發球力道（手機按住越久越快，0.82～1.08；電腦、鍵盤 = 1）
    player.swing = { type, t: 0, done: false, serve: true, forehand: true, guess: relBall(player, guessPos), pace };
    return;
  }

  if (g.phase !== 'rally') return;
  const swing = { type, aim, power: power && POWER_SHOT.types.includes(type), pace, t: 0, done: false, serve: false, forehand: true, guess: null, stand: null, assisted: 0 };
  // 預估碰球那一刻球會在哪：決定正拍反拍、自動微調站位、動畫對準
  if (g.prediction && g.rally.lastHitter !== player.side) {
    const s = g.prediction.find((p) => p.t >= g.time + PLAYER.swingLead);
    if (s) {
      const rel = relBall(player, s);
      swing.guess = rel;
      swing.forehand = rel.lateral >= 0;
      if (inReach({ ...rel, front: Math.min(rel.front, PLAYER.frontMax), lateral: rel.lateral * 0.8 }, player.stats.reach, reachHeight(player))) {
        swing.stand = standFor(player.side, s, swing.forehand ? 0.7 : -0.7, player.hand);
      }
    }
  }
  player.swing = swing;
}

function updateSwing(g, player) {
  const s = player.swing;
  if (!s) return;
  s.t += DT;

  if (s.serve) {
    if (!s.done && s.t >= SERVE.lead) {
      s.done = true;
      if (g.phase === 'toss' && g.ball.p.y >= SERVE.minHitHeight) {
        const tval = Math.max(-1, Math.min(1, (tossIdeal() - g.tossTime) / SERVE.window));
        setPhase(g, 'rally');
        hitServe(g, player, s.type, tval, s.pace ?? 1);
      } else if (g.phase === 'toss') {
        // 揮空：發球失誤
        g.events.push({ type: 'whiff', side: player.side });
        g.rally.result = { kind: 'fault', reason: 'miss', call: null };
        setPhase(g, 'rally');
      }
    }
  } else if (!s.done) {
    // 揮拍前段：往理想位置微調，讓球拍剛好碰到球
    if (s.stand && s.t < PLAYER.swingLead && s.assisted < PLAYER.assistMax) {
      const dx = s.stand.x - player.pos.x, dz = s.stand.z - player.pos.z;
      const d = Math.hypot(dx, dz);
      const step = Math.min(d, PLAYER.assistSpeed * DT, PLAYER.assistMax - s.assisted);
      if (d > 1e-6) {
        player.pos.x += (dx / d) * step;
        player.pos.z += (dz / d) * step;
        s.assisted += step;
      }
    }
    if (s.t >= PLAYER.swingLead) {
      if (canHitNow(g, player)) {
        const rel = relBall(player, g.ball.p);
        // 球離理想擊球點多遠 ÷ 球靠近的速度 = 早或晚了幾秒
        const approach = Math.max(3, -g.ball.v.z * facing(player.side).front);
        const early = (rel.front - PLAYER.idealFront) / approach;
        const tval = Math.max(-1, Math.min(1, early / PLAYER.timingWindow));
        s.done = true;
        // 接發球：站前 = 借對方發球的力量搶攻、站後 = 穩穩回（RETURN_SHOT）
        const ret = g.rally.hits === 1 ? returnShot(player.returnBack) : null;
        hitBall(g, player, s.type, tval, { aim: s.aim || player.aim, power: s.power, speedFactor: s.pace ?? 1, ret });
      } else if (s.t >= PLAYER.swingLead + PLAYER.contactWindow) {
        s.done = true;
        g.events.push({ type: 'whiff', side: player.side });
      }
    }
  }
  if (s.t >= PLAYER.swingDuration) player.swing = null;
}

function clampPos(player) {
  player.pos.x += player.vel.x * DT;
  player.pos.z += player.vel.z * DT;
  player.pos.x = Math.max(-PLAYER.maxX, Math.min(PLAYER.maxX, player.pos.x));
  const back = -facing(player.side).front; // 往自己底線方向的 z 符號
  const zAbs = Math.max(PLAYER.netLimit, Math.min(PLAYER.maxZ, player.pos.z * back));
  player.pos.z = zAbs * back;
}

function movePlayer(g, player, move) {
  if (player.dive) return;
  // 發球的人在發球前不能移動
  const locked = player.side === g.server && (g.phase === 'serve' || g.phase === 'toss');
  const max = locked ? 0 : PLAYER.maxSpeed * player.stats.speed * (player.swing ? PLAYER.swingSpeedFactor : 1);
  const len = Math.hypot(move.x, move.z);
  const mx = len > 1 ? move.x / len : move.x;
  const mz = len > 1 ? move.z / len : move.z;
  const tx = mx * max, tz = mz * max;
  const dv = PLAYER.accel * DT;
  player.vel.x += Math.max(-dv, Math.min(dv, tx - player.vel.x));
  player.vel.z += Math.max(-dv, Math.min(dv, tz - player.vel.z));
  if (locked) player.vel.x = player.vel.z = 0;
  clampPos(player);
}

// 一分打完：先決定結果，等 Challenge 時間過了才算進比分
function finishRally(g) {
  const r = g.rally.result;
  if (g.practice) {
    finishPractice(g, r);
    return;
  }
  const receiver = other(g.server);
  let resolution;
  if (r.kind === 'let') resolution = { type: 'replayServe' };
  else if (r.kind === 'fault') {
    resolution = g.serveNumber === 1
      ? { type: 'secondServe' }
      : { type: 'point', winner: receiver, reason: 'doubleFault' };
  } else resolution = { type: 'point', winner: r.winner, reason: r.reason };

  const call = r.call || null;
  const against = call ? (call.calledIn ? other(call.hitter) : call.hitter) : null;
  const canChallenge = !!call && Math.abs(call.margin) < CHALLENGES.maxMargin && g.match.challenges[against] > 0;
  g.pending = { result: r, resolution, call, against, canChallenge, aiDecided: false };
  setPhase(g, 'pointOver');
  g.events.push({
    type: 'rallyEnd', kind: r.kind, reason: r.reason, winner: resolution.winner,
    resolution: resolution.type, serveNumber: g.serveNumber, call, against, canChallenge, hits: g.rally.hits,
  });
}

// 練習：不計分，記這一球好不好，然後換下一球
function finishPractice(g, r) {
  const pr = g.practice;
  let good;
  if (pr.kind === 'serve') good = r.kind === 'point' && r.winner === 'near';
  else good = r.kind === 'point' && r.winner === 'near' && g.rally.hits >= 2;
  const call = r.call || g.rally.lastCall;
  g.pending = { result: r, resolution: { type: 'practiceNext' }, call: null, against: null, canChallenge: false };
  setPhase(g, 'pointOver');
  g.events.push({
    type: 'practiceResult', kind: pr.kind, good, reason: r.reason, resultKind: r.kind,
    hit: pr.lastHumanHit, x: call?.x, z: call?.z,
  });
}

export function challenge(g, side) {
  const p = g.pending;
  if (g.phase !== 'pointOver' || !p || !p.canChallenge || p.against !== side) return false;
  const call = p.call;
  const overturned = call.actualIn !== call.calledIn;
  if (!overturned) g.match.challenges[side]--;
  g.hawkeye = { side, call, overturned };
  setPhase(g, 'hawkeye');
  g.events.push({ type: 'challenge', side, overturned, actualIn: call.actualIn, margin: call.margin, x: call.x, z: call.z });
  return true;
}

// Challenge 成功：改判
function overturnedResolution(g, call) {
  if (!call.calledIn) {
    // 被判出界其實是界內：重打
    return call.serve ? { type: 'replayServe' } : { type: 'replayPoint' };
  }
  // 被判界內其實出界
  if (call.serve) {
    return g.serveNumber === 1
      ? { type: 'secondServe' }
      : { type: 'point', winner: other(g.server), reason: 'doubleFault' };
  }
  return { type: 'point', winner: other(call.hitter), reason: 'out' };
}

// ---------- 換邊休息 ----------
function startChangeover(g) {
  setPhase(g, 'changeover');
  for (const side of ['near', 'far']) {
    const p = g.players[side];
    // 自己這半場那一張椅子（近端 z > 0、遠端 z < 0）
    const zs = side === 'near' ? 1 : -1;
    p.walkTo = { x: CHANGEOVER.bench.x, z: zs * CHANGEOVER.bench.z };
    p.walkSpeed = 0;
    p.sitting = false;
    p.swing = null;
    p.dive = null;
  }
  g.ball.p = { x: 0, y: -5, z: 0 }; // 球收起來
  g.ball.v = { x: 0, y: 0, z: 0 };
  g.events.push({ type: 'changeover' });
}
function stepChangeover(g, skip) {
  for (const side of ['near', 'far']) {
    const p = g.players[side];
    if (!p.walkTo) continue;
    const dx = p.walkTo.x - p.pos.x, dz = p.walkTo.z - p.pos.z, d = Math.hypot(dx, dz);
    if (d < 0.05) { p.pos.x = p.walkTo.x; p.pos.z = p.walkTo.z; p.vel.x = p.vel.z = 0; p.walkTo = null; p.sitting = true; continue; }
    if (!p.walkSpeed) p.walkSpeed = Math.max(1.6, Math.min(3.4, d / 2.2));
    const v = Math.min(p.walkSpeed, d * 3);
    p.vel.x = (dx / d) * v; p.vel.z = (dz / d) * v;
    p.pos.x += p.vel.x * DT; p.pos.z += p.vel.z * DT;
  }
  if (g.phaseTime >= CHANGEOVER.duration || (skip && g.phaseTime >= CHANGEOVER.minSkip)) {
    for (const side of ['near', 'far']) {
      const p = g.players[side];
      p.sitting = false; p.walkTo = null; p.walkSpeed = 0; p.vel.x = p.vel.z = 0;
    }
    g.events.push({ type: 'changeoverEnd' });
    startPoint(g); // 從椅子走回去準備下一分
  }
}

// 發球超時：這場比賽第一次警告（照樣發第一發，不再計時）；之後每次失去一發
function serveClockViolation(g) {
  const side = g.server;
  g.serveClock = null;
  g.violations[side]++;
  if (g.violations[side] === 1) {
    g.events.push({ type: 'timeViolation', side, penalty: 'warning' });
    return;
  }
  g.events.push({ type: 'timeViolation', side, penalty: 'fault' });
  // 第一發超時 = 失去第一發（變第二發）；第二發（目前不計時，保留這條路）= 雙發失誤
  if (g.serveNumber === 1) applyResolution(g, { type: 'secondServe' });
  else applyResolution(g, { type: 'point', winner: other(side), reason: 'doubleFault' });
}

function applyResolution(g, res) {
  if (res.type === 'practiceNext') {
    if (g.practice.kind === 'serve') g.practice.court = g.practice.court === 'deuce' ? 'ad' : 'deuce';
    g.serveNumber = 1;
    startPoint(g);
    return;
  }
  if (res.type === 'point') {
    g.serveNumber = 1;
    const ev = pointWon(g.match, res.winner);
    g.events.push({ type: 'point', winner: res.winner, reason: res.reason });
    for (const e of ev) g.events.push(e);
    if (g.match.winner) {
      setPhase(g, 'matchOver');
      return;
    }
    // 奇數局換邊：搶七中、每盤第一局之後不休息（真的規則），其他時候走到椅子坐下
    const m = g.match;
    if (!g.practice && ev.some((e) => e.type === 'changeEnds') && !m.tiebreak && m.games.near + m.games.far !== 1) {
      startChangeover(g);
      return;
    }
  } else if (res.type === 'secondServe') {
    g.serveNumber = 2;
  } else if (res.type === 'replayPoint') {
    g.serveNumber = 1;
  }
  startPoint(g);
}

// controls[side] = { move: {x, z}（世界座標，長度 ≤ 1）, aim: {x, y}（擊球者角度）, shot: 球路或 null,
//                   shotAim: 這一拍的落點（可省略）, dive: bool, challenge: bool }
export function stepGame(g, controls) {
  if (g.phase === 'matchOver') return;
  g.time += DT;
  g.phaseTime += DT;

  for (const side of ['near', 'far']) {
    const player = g.players[side];
    const c = controls[side];
    player.aim = c.aim;
    if (c.shot) startSwing(g, player, c.shot, c.shotAim || null, !!c.power, c.pace ?? 1);
    if (c.dive) startDive(g, player, c.move);
    if (c.challenge) challenge(g, side);
    // 走回定位、換邊休息中：照走路的方向，不聽操作
    if (!(g.phase === 'serve' && player.walkTo) && g.phase !== 'changeover') movePlayer(g, player, c.move);
    updateDive(g, player);
  }

  if (g.phase === 'changeover') {
    // 玩家按擊球鍵（手機點一下）= 跳過休息
    stepChangeover(g, !!(controls.near.shot || controls.far.shot));
  } else if (g.phase === 'feed') {
    holdFeedBall(g);
    if (g.phaseTime >= PRACTICE.feedDelay) feedBall(g);
  } else if (g.phase === 'serve') {
    if (g.walking) walkToPlaces(g);
    holdBall(g);
    if (g.serveClock !== null) {
      g.serveClock -= DT;
      if (g.serveClock <= 0) serveClockViolation(g);
    }
  } else if (g.phase === 'toss') {
    g.tossTime += DT;
    g.ball.v.y -= GRAVITY * DT;
    g.ball.p.y += g.ball.v.y * DT;
    // 沒揮拍，球掉下來就接住重拋
    const swinging = g.players[g.server].swing?.serve;
    if (!swinging && g.ball.v.y < 0 && g.ball.p.y < SERVE.regrabHeight) {
      setPhase(g, 'serve');
      holdBall(g);
    }
  } else {
    const ev = [];
    stepBall(g.ball, g.surface, ev);
    for (const e of ev) {
      if (e.type === 'net') {
        onNet(g.rally);
        g.prediction = predict(g.ball, g.surface, PREDICT_TIME, g.time);
      }
      if (e.type === 'bounce') onBounce(g.rally, e.x, e.z);
      g.events.push(e);
    }
    // 球已經貼地滾動，等同第二次落地
    if (g.ball.rolling && g.rally.bounces === 1) onBounce(g.rally, g.ball.p.x, g.ball.p.z);
  }

  for (const side of ['near', 'far']) updateSwing(g, g.players[side]);

  if (g.phase === 'rally' && g.rally.result) {
    finishRally(g);
  } else if (g.phase === 'pointOver') {
    const humanCanChallenge = g.pending.canChallenge;
    const wait = g.practice ? PRACTICE.nextDelay : humanCanChallenge ? CHALLENGE_WINDOW : POINT_OVER_DELAY;
    if (g.phaseTime >= wait) applyResolution(g, g.pending.resolution);
  } else if (g.phase === 'hawkeye' && g.phaseTime >= HAWKEYE_TIME) {
    const res = g.hawkeye.overturned ? overturnedResolution(g, g.hawkeye.call) : g.pending.resolution;
    g.events.push({ type: 'hawkeyeDone', overturned: g.hawkeye.overturned });
    applyResolution(g, res);
  }
}

