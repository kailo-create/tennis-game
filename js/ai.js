import { AI, AI_CHALLENGE_DELAY, DT, GRAVITY, PLAYER, SERVE } from './config.js';
import { firstBounce } from './physics.js';
import { inSinglesCourt, other, sideOf } from './rules.js';
import { facing, standFor } from './game.js';
import { DIFFICULTY, WEAKNESS_FACTOR, hitsWeakness } from './roster.js';

const idle = () => ({ move: { x: 0, z: 0 }, aim: { x: 0, y: 0 }, shot: null, challenge: false });

export function createAI(side, rand = Math.random, difficulty = 'normal') {
  return { side, rand, diff: DIFFICULTY[difficulty], seenHits: -1, react: 0, plan: null, swingAt: null, pick: null, waitServe: 0, serve: null };
}

function gauss(rand) {
  const u = Math.max(rand(), 1e-9), v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function makePlan(ai, g, me) {
  const samples = g.prediction;
  if (!samples) return null;
  const fb = firstBounce(samples);
  // 看得出會出界或沒過網的球不接
  if (!fb || sideOf(fb.z) !== ai.side || !inSinglesCourt(fb.x, fb.z)) return { leave: true };

  let best = null, fallback = null;
  for (const s of samples) {
    // 一般在落地後打；人在網前時也可以在落地前截擊（但接發球不能截擊）
    const nearNet = Math.abs(me.pos.z) < AI.volleyZone;
    // 網前的高球可以跳起來殺（Smash），所以截擊的高度上限比較高
    const volley = s.bounces === 0 && nearNet && !g.rally.serve && s.y >= 0.4 && s.y <= PLAYER.smashMax - 0.1;
    if (!volley && (s.bounces !== 1 || s.y < 0.3 || s.y > 2.3)) continue;
    if (sideOf(s.z) !== ai.side) continue;
    const avail = s.t - g.time;
    // 正拍反拍挑比較好跑到的；來得及的話優先繞到正拍
    let stand = null, dist = Infinity, cost = Infinity;
    for (const lat of [0.7, -0.7]) {
      const st = standFor(ai.side, s, lat, me.hand || 1);
      const d = Math.hypot(st.x - me.pos.x, st.z - me.pos.z);
      const c = d + (lat < 0 ? ai.diff.backhandPenalty : 0);
      if (c < cost) { cost = c; dist = d; stand = st; }
    }
    // 跑不到的位置（太後面）不考慮
    if (Math.abs(stand.z) > PLAYER.maxZ - 0.3) continue;
    const need = dist / (PLAYER.maxSpeed * me.stats.speed) + 0.15;
    // 網前遇到搆得到的高球：優先跳起來殺（Smash），不要等它落地（2026-11-30）
    const smash = volley && s.y >= PLAYER.smashFrom;
    // 接發球站前（returnBack < 0）：搶早打，不退回去等球
    const early = g.rally.serve && (me.returnBack || 0) < 0 ? 1.2 : 0.15;
    const score = (smash ? -1 : Math.abs(s.y - 0.95)) + early * avail;
    if (avail >= need) {
      if (!best || score < best.score) best = { stand, t: s.t, score, ball: s };
    } else if (!fallback || need - avail < fallback.gap) {
      fallback = { stand, t: s.t, gap: need - avail, ball: s };
    }
  }
  const pick = best || fallback;
  if (!pick) return { leave: true };
  // ball：預計擊球那一刻球的位置（畫時機提示用）
  return { stand: pick.stand, t: pick.t, ball: { x: pick.ball.x, y: pick.ball.y, z: pick.ball.z } };
}

function chooseShot(ai, g, me) {
  const r = ai.rand();
  const opp = g.players[other(ai.side)];
  const oppAtNet = Math.abs(opp.pos.z) < 5;
  const low = g.ball.p.y < 0.5;
  let shot = 'topspin';
  // 高難度（職業以上）偶爾突然放小球：對手站在底線後面、自己又站在場內的時候（2026-11-30）
  const oppDeep = Math.abs(opp.pos.z) > 12;
  const inside = Math.abs(me.pos.z) < 11.5;
  if (ai.diff.dropShot && oppDeep && inside && ai.rand() < ai.diff.dropShot) return { shot: 'drop', aim: { x: (ai.rand() - 0.5) * 1.2, y: 0 } };
  if (oppAtNet && r < 0.35) shot = 'lob';
  else if (low && r < 0.6) shot = 'slice';
  else if (r < 0.25) shot = 'flat';
  else if (r < 0.4) shot = 'slice';
  // 往對手比較遠的那一邊打；有時打回對手站的那一邊（反方向、讓對手腳步亂掉）、有時打深的中間求穩，不要每拍都一樣（2026-12-01）
  const oppRight = (opp.pos.x - me.pos.x) * facing(ai.side).right;
  const away = oppRight > 0 ? -1 : 1;
  const tactic = ai.rand();
  const side = tactic < 0.18 ? -away : away;
  const middle = tactic >= 0.18 && tactic < 0.33;
  // 越難的電腦越敢打邊角、打深
  const aimX = middle ? gauss(ai.rand) * 0.2
    : Math.max(-1, Math.min(1, ai.diff.aimRisk * (side * (0.45 + 0.55 * ai.rand()) + gauss(ai.rand) * 0.2)));
  const aimY = middle ? 0.6 + 0.3 * ai.rand() : ai.rand() < 0.12 ? -0.5 : ai.diff.aimRisk * (0.2 + 0.8 * ai.rand());
  return { shot, aim: { x: aimX, y: aimY } };
}

// 一發多半用 Power，二發多半用 Spin 求穩（回傳的是擊球鍵：flat = Power、topspin = Spin）
function chooseServe(ai, g) {
  const first = g.serveNumber === 1;
  const shot = ai.rand() < (first ? 0.65 : 0.15) ? 'flat' : 'topspin';
  // 一發瞄得比較貼線（外角、中線或正身），二發保守瞄中間
  const side = [-1, 1, 0][Math.floor(ai.rand() * 3)];
  const aim = first
    ? { x: side * (0.6 + 0.4 * ai.rand()) * ai.diff.aimRisk, y: (0.5 + 0.5 * ai.rand()) * ai.diff.aimRisk }
    : { x: side * 0.4 * ai.rand(), y: -0.2 + 0.4 * ai.rand() };
  return { shot, aim };
}

function serveControl(ai, g, c) {
  if (g.phase === 'serve') {
    // 球員還在走回定位：等站好再開始算（站好後先拍球，再發）
    if (g.walking) { ai.waitServe = 0; return c; }
    ai.waitServe += DT;
    if (ai.waitServe >= AI.serveDelay) {
      ai.waitServe = 0;
      ai.serve = chooseServe(ai, g);
      // 這一次擊球時機的誤差
      ai.serve.pressAt = SERVE.tossVy / GRAVITY + SERVE.idealAfterApex - SERVE.lead + gauss(ai.rand) * ai.diff.serveTimingNoise;
      c.shot = ai.serve.shot;
      c.pace = ai.diff.servePace ?? 1; // 發球力道照難度（2026-12-01 球速加快後，低難度不要發 250 km/h）
    }
  } else if (g.phase === 'toss' && ai.serve) {
    c.aim = ai.serve.aim;
    if (g.tossTime >= ai.serve.pressAt) {
      c.shot = ai.serve.shot;
      c.pace = ai.diff.servePace ?? 1; // 發球力道照難度（2026-12-01 球速加快後，低難度不要發 250 km/h）
      ai.serve.pressAt = Infinity;
    }
  }
  return c;
}

// 判決對自己不利時要不要 Challenge：看起來判錯的多半會挑戰，判對但很貼線的偶爾會試
function challengeControl(ai, g, c) {
  const p = g.pending;
  if (!p || !p.canChallenge || p.against !== ai.side || p.aiDecided) return c;
  if (g.phaseTime < AI_CHALLENGE_DELAY) return c;
  p.aiDecided = true;
  const wrong = p.call.actualIn !== p.call.calledIn;
  c.challenge = ai.rand() < (wrong ? 0.75 : 0.1);
  return c;
}

function moveToward(me, target) {
  const dx = target.x - me.pos.x, dz = target.z - me.pos.z;
  const d = Math.hypot(dx, dz);
  // 快到的時候放慢，避免衝過頭
  const k = d < 0.05 ? 0 : Math.min(1, d / 0.6) / d;
  return { x: dx * k, z: dz * k };
}

// 來回中的跑位：回傳要跑去哪、這一刻要不要揮拍
// incoming = 球正往自己這邊來而且決定要接
function updatePlan(ai, g, me, reaction = ai.diff.reaction) {
  // 對手剛打過來：等反應時間再決定怎麼跑
  if (g.rally.hits !== ai.seenHits) {
    ai.seenHits = g.rally.hits;
    ai.plan = null;
    ai.swingAt = null;
    ai.pick = null;
    // 接發球：看得到對方拋球、揮拍，反應比來回中快（不然外角重砲幾乎都是 Ace）
    ai.react = g.rally.lastHitter === ai.side ? 0 : reaction * (g.rally.serve ? AI.returnReact : 1);
  }
  // 決定上網的話，回位點改在網前；否則回到底線中間
  const home = ai.approach
    ? { x: g.ball.p.x * 0.4, z: -facing(ai.side).front * AI.netZ }
    : { x: 0, z: -facing(ai.side).front * AI.recoverZ };
  if (g.rally.lastHitter === ai.side) return { target: home, incoming: false };
  if (ai.react > 0) {
    ai.react -= DT;
    return { target: null, incoming: true };
  }
  if (!ai.plan) {
    ai.plan = makePlan(ai, g, me);
    if (ai.plan && !ai.plan.leave) {
      // 打到自己弱點的球，時機比較不準
      const forehand = (ai.plan.ball.x - ai.plan.stand.x) * facing(ai.side).right * (me.hand || 1) >= 0;
      const weak = hitsWeakness(me.entry?.weakness, { forehand, height: ai.plan.ball.y });
      ai.swingAt = ai.plan.t - PLAYER.swingLead + gauss(ai.rand) * ai.diff.timingNoise * (weak ? WEAKNESS_FACTOR : 1);
      ai.pick = chooseShot(ai, g, me);
    }
  }
  if (ai.plan && !ai.plan.leave) {
    let shotNow = false;
    if (ai.swingAt !== null && g.time >= ai.swingAt) {
      shotNow = true;
      ai.swingAt = null;
    }
    return { target: ai.plan.stand, incoming: true, shotNow };
  }
  return { target: { x: me.pos.x * 0.5, z: home.z }, incoming: false };
}

// 玩家的移動輔助：球打過來時自動跑到擊球位置（方向鍵只用來瞄準），
// 其他時候照玩家的方向走，沒按方向就慢慢回中間
// 玩家的自動跑位不學電腦「繞去打正拍」：繞多跑的那段常常來不及，右手正拍一直揮空（2026-11-30 使用者回報正拍很難打）
// 哪邊近打哪邊，只稍微偏好正拍
export function createMoveAssist(side) {
  const a = createAI(side);
  a.diff = { ...a.diff, backhandPenalty: 0.15 };
  return a;
}

export function assistMove(assist, g, inputMove) {
  const me = g.players[assist.side];
  const hasInput = Math.hypot(inputMove.x, inputMove.z) > 0.1;
  if (g.phase !== 'rally') {
    assist.seenHits = -1;
    assist.plan = null;
    return inputMove;
  }
  const plan = updatePlan(assist, g, me, AI.assistReaction);
  if (plan.incoming) return plan.target ? moveToward(me, plan.target) : { x: 0, z: 0 };
  if (hasInput) return inputMove;
  return plan.target ? moveToward(me, plan.target) : { x: 0, z: 0 };
}

// 玩家點一下（自動球）：用跟電腦一樣的判斷，自動選球路和落點
const autoPicker = createAI('near', Math.random, 'normal');
export function autoShot(g, side) {
  autoPicker.side = side;
  return chooseShot(autoPicker, g, g.players[side]);
}

export function aiControl(ai, g) {
  const me = g.players[ai.side];
  const c = idle();

  if (g.phase === 'pointOver') return challengeControl(ai, g, c);

  if (g.phase === 'serve' || g.phase === 'toss') {
    ai.seenHits = -1;
    ai.approach = false;
    ai.plan = null;
    if (g.server === ai.side) return serveControl(ai, g, c);
    ai.waitServe = 0;
    c.aim = { x: 0, y: 0 };
    return c;
  }

  if (g.phase !== 'rally') return c;

  const plan = updatePlan(ai, g, me);
  if (plan.shotNow) {
    c.shot = ai.pick.shot;
    c.pace = ai.diff.pace ?? 1;
    // 打完這拍要不要上網：站得越前面（接到短球）越可能，挑高球就不上
    if (!ai.approach && ai.pick.shot !== 'lob') {
      const inside = Math.abs(me.pos.z) < AI.recoverZ - 3;
      // 2026-12-01 使用者：對手太常上網、套路都一樣——主要在接到短球（站進場內）時才上網，底線很少直接衝
      ai.approach = ai.rand() < ai.diff.netRush * (inside ? 1.5 : 0.15);
    }
  }
  if (ai.pick) c.aim = ai.pick.aim;
  if (plan.target) c.move = moveToward(me, plan.target);
  return c;
}
