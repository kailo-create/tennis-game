import { GRAVITY, PERFECT_TIMING, SERVE } from './config.js';
import { tossIdeal } from './game.js';
import { STR } from './strings.js';
import { deuceState, pointText, pressurePoint } from './score.js';

const name = (side) => (side === 'near' ? STR.you : STR.cpu);

// 發球時機條：橫軸是「拋球後幾秒按第二下」
// 拋起到掉回手上的時間、球掉到打不到的時間
const timeAtHeight = (h) => (SERVE.tossVy + Math.sqrt(SERVE.tossVy ** 2 - 2 * GRAVITY * (h - SERVE.tossHeight))) / GRAVITY;
const METER_SPAN = timeAtHeight(SERVE.regrabHeight);
const PRESS_IDEAL = tossIdeal() - SERVE.lead;
const PRESS_HALF = PERFECT_TIMING * SERVE.window;
const PRESS_TOO_LATE = timeAtHeight(SERVE.minHitHeight) - SERVE.lead;

function setupMeter(meter) {
  const pct = (t) => `${(100 * t) / METER_SPAN}%`;
  const zone = meter.querySelector('.zone');
  zone.style.left = pct(PRESS_IDEAL - PRESS_HALF);
  zone.style.width = pct(2 * PRESS_HALF);
  const late = meter.querySelector('.late');
  late.style.left = pct(PRESS_TOO_LATE);
  late.style.right = '0';
  meter.querySelector('.caption').textContent = STR.serveMeter;
}

// 發球說明顯示幾次（自己發球）；電腦發球的「對方發球」只顯示第一次
const PROMPT_SERVES = 3;

export function createHud(el) {
  let servesSeen = 0, cpuServeSeen = false, lastPhase = null, speedTimer = 0;
  let messageTimer = 0, timingTimer = 0, bannerTimer = 0;
  setupMeter(el.serveMeter);
  const marker = el.serveMeter.querySelector('.marker');

  function show(node, text, cls = '', sub = '') {
    node.textContent = text;
    node.className = `${node.id} show ${cls}`.trim();
    // 第二行小字（得分字卡寫是誰得分，2026-12-02 UI 盤點）
    if (sub) node.dataset.sub = sub; else delete node.dataset.sub;
  }
  const message = (text, cls, time = 1.6, sub = '') => { show(el.message, text, cls, sub); messageTimer = time; };
  const banner = (text, cls = '', time = 1.8, sub = '') => { show(el.banner, text, cls, sub); bannerTimer = time; };

  function rallyEndText(e) {
    if (e.kind === 'let') return { text: STR.let, cls: '' };
    if (e.kind === 'fault') {
      return { text: e.serveNumber === 2 ? STR.reasons.doubleFault : STR.fault, cls: e.serveNumber === 2 ? 'big' : '' };
    }
    const youWon = e.winner === 'near';
    return { text: STR.reasons[e.reason] || e.reason, cls: youWon ? 'good' : 'bad', sub: youWon ? STR.pointYou : STR.pointCpu };
  }

  function bump(node, text) {
    if (node.textContent === text) return;
    node.textContent = text;
    node.classList.remove('bump');
    void node.offsetWidth;
    node.classList.add('bump');
  }

  function renderScoreboard(m, g) {
    for (const side of ['near', 'far']) {
      const row = el.rows[side];
      row.serve.classList.toggle('on', g.server === side);
      const sets = m.setHistory.map((s) => s[side]);
      row.sets.innerHTML = sets.map((n) => `<span>${n}</span>`).join('');
      // 分數變了跳一下（2026-12-02 UI 盤點）
      bump(row.games, String(m.games[side]));
      bump(row.points, pointText(m, side));
    }
    // 一局定勝負不需要顯示局數
    el.scoreboard.classList.toggle('one-game', m.formatId === 'oneGame');
  }

  function statusLabel(g) {
    const m = g.match;
    if (g.phase !== 'serve' && g.phase !== 'toss') return '';
    const parts = [];
    const pp = pressurePoint(m);
    if (pp) parts.push(STR.pressure[pp.type]);
    if (m.tiebreak) parts.push(STR.tiebreak);
    const ds = deuceState(m);
    if (ds === 'deuce') parts.push(STR.deuce);
    else if (ds) parts.push(`${STR.advantage} ${name(ds.advantage)}`);
    if (g.serveNumber === 2) parts.push(STR.secondServe);
    return parts.join('　');
  }

  return {
    consume(events) {
      for (const e of events) {
        if (e.type === 'hit' && e.side === 'near') {
          const kmh = Math.round(e.speed * 3.6);
          show(el.timing, `${STR.timing[e.timing]}　${e.power ? `${STR.powerShot} ` : ''}${STR.shots[e.shot]} ${kmh} ${STR.kmh}`, e.timing);
          timingTimer = 1.1;
        }
        // 發球球速字卡（跟場館大螢幕同步）：2.5 秒
        if (e.type === 'hit' && e.serve) {
          el.speedChip.querySelector('b').textContent = Math.round(e.speed * 3.6);
          el.speedChip.classList.add('show');
          clearTimeout(speedTimer);
          speedTimer = setTimeout(() => el.speedChip.classList.remove('show'), 2500);
        }
        if (e.type === 'hit' && e.side === 'far' && e.serve) {
          show(el.timing, `${STR.shots[e.shot]} ${Math.round(e.speed * 3.6)} ${STR.kmh}`, 'cpu');
          timingTimer = 1.1;
        }
        if (e.type === 'whiff' && e.side === 'near') {
          show(el.timing, STR.whiff, 'late');
          timingTimer = 1.1;
        }
        if (e.type === 'dive' && e.side === 'near') {
          show(el.timing, STR.dive, 'perfect');
          timingTimer = 0.8;
        }
        if (e.type === 'rallyEnd') {
          const t = rallyEndText(e);
          message(t.text, t.cls, e.canChallenge && e.against === 'near' ? 3 : 1.6, t.sub);
        }
        if (e.type === 'challenge' && e.side === 'far') message(STR.cpuChallenges, '', 1.2);
        if (e.type === 'game') banner(`${STR.game}　${name(e.winner)}`, e.winner === 'near' ? 'good' : 'bad');
        if (e.type === 'set') banner(`${STR.set}　${name(e.winner)}`, e.winner === 'near' ? 'good' : 'bad', 2.4);
        if (e.type === 'tiebreak') banner(STR.tiebreak, '', 2.2);
        if (e.type === 'timeViolation') banner(`${STR.timeViolation}・${STR.timeViolationDetail[e.penalty]}`, e.side === 'near' ? 'bad' : 'muted', 2.4);
        if (e.type === 'changeEnds') {
          // 跟 Game 的提示錯開一點
          setTimeout(() => banner(STR.changeEnds, 'muted', 1.4), 1200);
        }
      }
    },

    update(g, device, dt) {
      renderScoreboard(g.match, g);
      // 發球計時器：第一發前倒數，剩 5 秒變紅
      const clockOn = g.phase === 'serve' && g.serveClock !== null && g.serveClock !== undefined;
      el.serveClock.classList.toggle('show', clockOn);
      if (clockOn) {
        const v = Math.max(0, Math.ceil(g.serveClock));
        el.serveClockNum.textContent = v;
        el.serveClock.classList.toggle('low', v <= 5);
      }

      const label = statusLabel(g);
      el.label.textContent = label;
      el.label.classList.toggle('show', !!label);

      // 關鍵分（Break／Set／Match Point）：每分開始時跳一張大字卡，寫是誰的機會（2026-12-02 UI 盤點）
      if (g.phase === 'serve' && lastPhase !== 'serve' && !g.practice) {
        const pp = pressurePoint(g.match);
        if (pp) {
          const show2 = () => banner(STR.pressure[pp.type], `pressure ${pp.side === 'near' ? 'good' : 'bad'}`, 2.2, STR.pressureSub[pp.type][pp.side === 'near' ? 0 : 1]);
          if (bannerTimer > 0.2) setTimeout(show2, bannerTimer * 1000); else show2();
        }
      }
      // 發球說明只在前幾次發球顯示（2026-11-30 使用者：下方的東西蓋住畫面），之後就不再出現
      if (g.phase === 'toss' && lastPhase !== 'toss' && g.server === 'near') servesSeen++;
      lastPhase = g.phase;
      if (g.phase === 'changeover') {
        el.prompt.textContent = STR.changeoverPrompt;
        el.prompt.classList.add('show');
      } else if ((g.phase === 'serve' || g.phase === 'toss') && (g.server === 'near' ? servesSeen < PROMPT_SERVES : !cpuServeSeen)) {
        if (g.server === 'far' && g.phaseTime > 2.5) cpuServeSeen = true;
        const text = g.server === 'near'
          ? (device === 'keyboard' ? STR.servePromptKeys : STR.servePromptTouch)
          : STR.cpuServing;
        el.prompt.textContent = text;
        el.prompt.classList.add('show');
      } else {
        el.prompt.classList.remove('show');
      }

      // 你發球時顯示時機條；按下第二下後標記停在按的位置
      // 時機條只在拋球之後出現（站著準備、拍球時不用看）
      const meterOn = g.server === 'near' && (g.phase === 'toss' || (g.phase === 'rally' && g.rally.hits <= 1 && g.phaseTime < 0.8));
      el.serveMeter.classList.toggle('show', meterOn);
      if (meterOn) {
        const sw = g.players.near.swing;
        let t = 0;
        if (g.phase === 'toss') t = sw?.serve ? g.tossTime - sw.t : g.tossTime;
        else if (g.phase === 'rally') t = marker.dataset.t ? Number(marker.dataset.t) : 0;
        if (g.phase !== 'rally') marker.dataset.t = t;
        marker.style.left = `${(100 * Math.min(t, METER_SPAN)) / METER_SPAN}%`;
      } else {
        marker.dataset.t = '';
      }

      // 你可以 Challenge 的時候
      const p = g.pending;
      const canChallenge = g.phase === 'pointOver' && p && p.canChallenge && p.against === 'near';
      el.challengeBtn.classList.toggle('show', !!canChallenge);
      if (canChallenge) {
        const n = g.match.challenges.near;
        el.prompt.textContent = device === 'keyboard' ? STR.challengePromptKeys(n) : STR.challengePromptTouch(n);
        el.prompt.classList.add('show');
      }

      // Hawk-Eye 重播：先停一下製造懸念，再揭曉
      const hawk = g.phase === 'hawkeye' && g.hawkeye;
      el.hawkeye.classList.toggle('show', !!hawk);
      if (hawk) {
        const reveal = g.phaseTime > 1.3;
        const c = hawk.call;
        el.hawkTitle.textContent = `${STR.hawkeye}　${STR.challenge}：${name(hawk.side)}`;
        el.hawkCall.textContent = reveal ? (c.actualIn ? STR.callIn : STR.callOut) : '…';
        el.hawkCall.className = reveal ? (c.actualIn ? 'in' : 'out') : '';
        const mm = Math.round(Math.abs(c.margin) * 1000);
        el.hawkDetail.textContent = reveal ? `${STR.mm(mm)}　${hawk.overturned ? STR.overturned : STR.upheld}` : '';
      }

      messageTimer -= dt;
      timingTimer -= dt;
      bannerTimer -= dt;
      if (messageTimer <= 0) el.message.classList.remove('show');
      if (timingTimer <= 0) el.timing.classList.remove('show');
      if (bannerTimer <= 0) el.banner.classList.remove('show');
    },

    // 練習：每一球打得好不好
    practiceResult(e) {
      let text, cls;
      if (e.kind === 'serve') {
        text = e.good ? `${STR.practiceResult.serveIn}${e.reason === 'ace' ? '　Ace' : ''}` : STR.fault;
      } else {
        // 你打出去的球出界、掛網就顯示原因；發球機的球你沒碰到（對它來說是 Winner）就顯示「沒接到」
        const yourError = ['out', 'net', 'short'].includes(e.reason) && e.hit;
        text = e.good ? STR.practiceResult.good : yourError ? STR.reasons[e.reason] : STR.missed;
      }
      cls = e.good ? 'good' : 'bad';
      message(text, cls, 0.9);
    },

    // 中間短暫跳出一行字（例如教學完成一步）
    flash(text) {
      banner(text, 'good', 1.2);
    },

    reset() {
      messageTimer = timingTimer = bannerTimer = 0;
      for (const n of [el.message, el.timing, el.banner]) n.classList.remove('show');
    },
  };
}
