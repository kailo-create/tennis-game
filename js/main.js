import { DT, FORMAT_IDS, PERFECT_TIMING, PLAYER, RETURN_STANCE, RETURN_STANCE_IDS, SERVE } from './config.js';
import { createGame, stepGame, tossIdeal } from './game.js';
import { createAI, aiControl, autoShot, createMoveAssist, assistMove } from './ai.js';
import { buildShotPad, createInput } from './input.js';
import { createRenderer } from './render.js';
import { createHud } from './hud.js';
import { STR } from './strings.js';
import { DIFFICULTY_IDS, ROSTER, VENUES, VENUE_IDS, findPlayer, playerStats } from './roster.js';
import { pressurePoint } from './score.js';
import { createMatchStats, firstServePct, recordEvent, startPoint } from './stats.js';
import { addMatch, addPractice, addTournament, emptyRecords, loadRecords, saveRecords, winRate } from './records.js';
import { createTournament, currentMatch, groupStandings, reportResult, roundDifficulty, roundsOf, ROUNDS } from './tournament.js';
import { CALENDAR, CHAMPION_COINS, POINTS, createSeason, finishEvent, loadSeason, nextEvent, rankings, saveSeason, startEvent } from './season.js';
import { createTutorial, currentStep, next as nextStep, stepsFor, tutorialEvent } from './tutorial.js';
import { ACTIONS, defaultKeys, keyLabel, loadKeys, saveKeys, setKey } from './keys.js';
import { SETTING_IDS, loadSettings, saveSettings } from './settings.js';
import { avatarSvg } from './avatar.js';
import { createVoice, rallyCall, scoreCall } from './voice.js';
import { createHighlights, shouldReplay } from './highlights.js';
import { createSound } from './sound.js';
import { AUTO, QUALITY_IDS, TIERS, createAutoQuality, initialTier, sampleFrame } from './quality.js';
import { RACKETS, STATS, UPGRADE, applyCareer, buyRacket, equipRacket, findRacket, loadCareer, matchReward, REWARD, saveCareer, upgradeStat } from './career.js';

// 線上版（https）：註冊離線快取 sw.js；本機開發（localhost）不註冊，改了檔案馬上看得到
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});

// iPhone Safari 不理會 viewport 的 user-scalable=no：雙指縮放、連點兩下都會把畫面放大跑掉，這裡直接擋掉
for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) addEventListener(ev, (e) => e.preventDefault(), { passive: false });
addEventListener('touchmove', (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });

const $ = (id) => document.getElementById(id);
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// ---------- 介面文字 ----------
document.title = STR.title;
$('challenge-btn').textContent = STR.challenge;
$('menu-title').textContent = STR.title;
$('menu-sub').textContent = STR.chooseFormat;
$('pause-title').textContent = STR.paused;
$('resume-btn').textContent = STR.resume;
$('restart-btn').textContent = STR.restart;
$('menu-btn').textContent = STR.toMenu;
$('over-menu-btn').textContent = STR.toMenu;
// iPhone 加到主畫面開啟時底部空一格（iOS 26 的 WebKit 問題 301108：頁面比螢幕矮時，可視範圍少算狀態列那一段、底下不畫）：
// 主畫面模式時 html 至少跟螢幕一樣高（theme.css html.ios-standalone），iOS 就會給完整的畫面。
// 2026-11-30 的做法（JS 把 #app 拉到螢幕高度）沒用：WebKit 照樣只畫到短的那條線，還讓畫面多一截、選單滑動時整頁往上移
{
  if (navigator.standalone === true) document.documentElement.classList.add('ios-standalone');
  // 保險：頁面一被捲動就拉回原位
  const lock = () => {
    const se = document.scrollingElement || document.documentElement;
    if (scrollY || se.scrollTop || document.body.scrollTop) { scrollTo(0, 0); se.scrollTop = 0; document.body.scrollTop = 0; }
  };
  addEventListener('scroll', lock, { passive: true });
  visualViewport?.addEventListener('scroll', lock);
  visualViewport?.addEventListener('resize', lock);
  addEventListener('touchend', () => setTimeout(lock, 50), { passive: true });
}

// 手機首頁：長篇操作說明換成一句話（操作在新手教學裡學），2026-11-30 使用者：專注手機直拿、重新檢視畫面
const touchFirst = matchMedia('(pointer: coarse)').matches || new URLSearchParams(location.search).has('touch');
$('assist-note').textContent = touchFirst ? STR.assistNoteTouch : STR.assistNote;
$('difficulty-title').textContent = STR.difficultyTitle;
$('player-title').textContent = STR.yourPlayer;
$('opponent-title').textContent = STR.opponent;
$('venue-title').textContent = STR.venueTitle;
$('practice-kind-title').textContent = STR.practiceKindTitle;
$('feed-title').textContent = STR.feedTitle;
$('placement-title').textContent = STR.placementTitle;
$('records-title').textContent = STR.modes.records;
$('keys-title').textContent = STR.modes.keys;
$('keys-note').textContent = STR.keysNote;
$('credits-title').textContent = STR.creditsTitle;
$('credits').innerHTML = STR.credits.map(([what, who, url]) => `<p><b>${what}</b>　${who}<a href="${url}" target="_blank" rel="noopener">${url.replace('https://', '')}</a></p>`).join('');
$('settings-sub').textContent = STR.settingsTitle;
$('keys-sub').textContent = STR.keysTitle;
$('keys-reset').textContent = STR.keysReset;
$('bracket-menu').textContent = STR.toMenu;
$('coach-exit').textContent = STR.coachExit;
$('practice-exit').textContent = STR.exitPractice;
document.querySelector('#replay-badge small').textContent = STR.replaySkip;
for (const b of document.querySelectorAll('[data-back]')) b.textContent = `‹ ${STR.back}`;

// ---------- 設定（記在瀏覽器裡） ----------
const choice = {
  format: 'set6', difficulty: 'normal', player: 'kai', opponent: 'random', venue: 'summer', time: 'auto',
  practiceKind: 'rally', feed: 'mixed', placement: 'random',
};
try { Object.assign(choice, JSON.parse(localStorage.getItem('tennis.choice') || '{}')); } catch { /* 沒存過或不能存就用預設 */ }
const saveChoice = () => {
  try { localStorage.setItem('tennis.choice', JSON.stringify(choice)); } catch { /* 忽略 */ }
  if (typeof renderQuick === 'function') renderQuick();
};

let records = loadRecords();
let career = loadCareer(); // 金幣、球拍、能力升級
// 巡迴賽（首頁資訊列載入時就要讀，所以宣告放前面）
let season = loadSeason();
let seasonMsg = '';
let matchDifficulty = 'normal'; // 這場電腦的難度（錦標賽每輪會變難）
let keymap = loadKeys();
let settings = loadSettings();
const voice = createVoice();
const sound = createSound();
// 網址加 ?mute：完全不出聲（開發測試用，不改存檔裡的音量）
const muted = new URLSearchParams(location.search).has('mute');
const outVolume = () => (muted ? 0 : settings.volume);
sound.setVolume(outVolume());
let muteSounds = false; // 快轉測試時不出聲

// 暫停選單的音量（主審語音；之後的音效也用這個）
$('volume-label').textContent = STR.volume;
$('volume').value = Math.round(settings.volume * 100);
$('volume').addEventListener('input', (e) => {
  settings.volume = Number(e.target.value) / 100;
  sound.setVolume(outVolume());
  saveSettings(settings);
});

// 一組按鈕，點一個就選它
function buttonGroup(container, key, items, render, onPick) {
  container.innerHTML = '';
  for (const id of items) {
    const b = document.createElement('button');
    b.dataset.id = id;
    b.innerHTML = render(id);
    b.addEventListener('click', () => {
      choice[key] = id;
      saveChoice();
      for (const x of container.children) x.classList.toggle('selected', x.dataset.id === id);
      onPick?.(id);
    });
    b.classList.toggle('selected', choice[key] === id);
    container.appendChild(b);
  }
}

const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;
// 球員卡：小頭像＋名字＋類型（2026-12-02 UI 盤點：看不出長什麼樣）
const playerChip = (id) => {
  const p = findPlayer(id);
  return `<span class="avatar">${avatarSvg(p.look)}</span><span class="pname">${esc(p.name)}</span><small>${STR.types[p.type]}${p.lefty ? `・${STR.lefty}` : ''}</small>`;
};

function statBars(id) {
  const stats = playerStats(findPlayer(id));
  return Object.entries(STR.statNames).map(([k, label]) => {
    // 0.85 ~ 1.15 對應到 0% ~ 100%
    const pct = Math.round(Math.max(0, Math.min(1, (stats[k] - 0.85) / 0.3)) * 100);
    return `<div class="stat"><span>${label}</span><i><b style="width:${pct}%"></b></i><em>${Math.round(stats[k] * 100)}</em></div>`;
  }).join('');
}
// 選到的球員：大頭像、國籍、類型、弱點＋能力（數字：100 = 平均）
const showStats = () => {
  const p = findPlayer(choice.player);
  $('player-stats').innerHTML = `<div class="pcard"><span class="avatar big">${avatarSvg(p.look)}</span>
    <div><b>${esc(p.name)}</b><small>${p.country}・${STR.types[p.type]}${p.lefty ? `・${STR.lefty}` : ''}</small>
    <small>${STR.weaknessTitle}：${STR.weaknesses[p.weakness]}</small></div></div>${statBars(choice.player)}`;
};

buttonGroup($('format-list'), 'format', FORMAT_IDS, (id) => STR.formats[id]);
buttonGroup($('difficulty-list'), 'difficulty', DIFFICULTY_IDS, (id) => STR.difficulty[id]);
buttonGroup($('player-list'), 'player', ROSTER.map((p) => p.id), playerChip, showStats);
buttonGroup($('opponent-list'), 'opponent', ['random', ...ROSTER.map((p) => p.id)],
  (id) => (id === 'random' ? `${STR.random}` : playerChip(id)));
buttonGroup($('venue-list'), 'venue', VENUE_IDS, (id) => `${STR.venues[id].name}<small>${STR.venues[id].desc}</small>`);
$('time-title').textContent = STR.timeTitle;
buttonGroup($('time-list'), 'time', ['auto', 'day', 'night'], (id) => STR.times[id]);
buttonGroup($('practice-kind-list'), 'practiceKind', ['rally', 'serve'], (id) => STR.practiceKinds[id], () => updateSetupSections());
buttonGroup($('feed-list'), 'feed', ['mixed', 'topspin', 'slice', 'flat', 'lob'], (id) => STR.feeds[id]);
buttonGroup($('placement-list'), 'placement', ['random', 'forehand', 'backhand', 'wide'], (id) => STR.placements[id]);
showStats();

// 首頁說明：跟著目前的按鍵設定
function renderHelp() {
  const k = (a) => keyLabel(keymap[a][0]);
  const rows = [
    ['擊球', `${k('lob')} Lob　${k('flat')} Flat　${k('slice')} Slice　${k('topspin')} Topspin　${k('drop')} 吊網小球　${k('auto')} 自動`],
    ['跑位', `按著方向鍵自己跑（前後左右），放開就自動跑到球的位置`],
    ['落點', `擊球那一下的方向鍵：${k('left')} ${k('right')} 打左右邊，${k('up')} 打深，${k('down')} 打短`],
    ['發球', `${k('flat')} Power　${k('slice')} Spin（按兩下：拋球、擊球），方向鍵移動落點`],
    ['強力球', `按住 ${k('power')} 再按擊球鍵（Flat、Topspin、Slice）：球更快，但時機要更準`],
    ['撲救', k('dive')],
    ['Challenge', k('challenge')],
    ['暫停', keymap.pause.map(keyLabel).join(' 或 ')],
  ];
  $('help').innerHTML = rows.map(([a, b]) => `<dt>${a}</dt><dd>${esc(b)}</dd>`).join('');
}
renderHelp();

// ---------- 首頁 → 各頁 ----------
const VIEWS = ['home', 'setup', 'records', 'keys', 'shop', 'first-run'];
function showView(v) {
  for (const id of VIEWS) $(id).classList.toggle('hidden', id !== v);
  if (v === 'home') renderMeBar();
  $('menu').scrollTop = 0;
}

const MODE_IDS = ['tour', 'match', 'tournament', 'practice', 'shop', 'records', 'keys', 'tutorial'];
$('mode-list').innerHTML = MODE_IDS.map((id) => `<button data-mode="${id}"><b>${STR.modes[id]}</b><small>${STR.modeDesc[id]}</small></button>`).join('');
// 快速開始：用上次的設定（場館、長度、難度、球員）直接開打，手機不用捲一長串設定
function renderQuick() {
  $('quick-btn').querySelector('b').textContent = STR.quickStart;
  $('quick-btn').querySelector('small').textContent = STR.quickStartDesc(STR.venues[choice.venue]?.name || '', STR.formats[choice.format] || '', STR.difficulty[choice.difficulty] || '');
}
renderQuick();
$('quick-btn').addEventListener('click', () => { setupFor = 'match'; startMatch(); });

// ---------- 商店：買球拍、升級能力（金幣只是遊戲幣） ----------
const shopCoinsText = () => STR.coins(career.coins);
function renderShopButton() {
  const b = $('mode-list').querySelector('[data-mode="shop"] small');
  if (b) b.textContent = `${STR.modeDesc.shop}・${shopCoinsText()}`;
  renderMeBar();
}
// 首頁玩家資訊列（2026-12-02 UI 盤點）：你的球員、金幣、世界排名（有巡迴賽才有）
function renderMeBar() {
  const p = findPlayer(choice.player);
  const rank = season ? rankings(season).find((r) => r.id === season.playerId)?.rank : null;
  $('me-bar').innerHTML = `<span class="avatar">${avatarSvg(p.look)}</span><b>${esc(p.name)}</b>
    <span class="chip coin">${career.coins}<small>${STR.coinsUnit}</small></span>
    ${rank ? `<span class="chip">${STR.worldNo} ${rank}</span>` : ''}`;
}
function renderShop() {
  $('shop-title').textContent = STR.modes.shop;
  $('shop-coins').textContent = shopCoinsText();
  $('shop-rackets-title').textContent = STR.shopRackets;
  $('shop-upgrades-title').textContent = STR.shopUpgrades;
  $('shop-rackets').innerHTML = RACKETS.map((r) => {
    const t = STR.rackets[r.id];
    const owned = career.owned.includes(r.id), on = career.racket === r.id;
    // 買不起：按鈕變灰、寫還差多少（2026-12-02 UI 盤點：0 金幣時每顆都亮黃色，看起來都能買）
    const poor = !owned && career.coins < r.cost;
    const btn = on ? STR.equipped : owned ? STR.equip : STR.buy(r.cost);
    const color = `#${r.color.toString(16).padStart(6, '0')}`;
    return `<div class="shop-row${on ? ' on' : ''}"><span class="swatch" style="background:${color}"></span>
      <span class="what"><b>${t.name}</b><small>${t.desc}</small></span>
      <button data-racket="${r.id}" ${on ? 'disabled' : ''} class="${owned ? '' : poor ? 'poor' : 'primary'}">${btn}${poor ? `<small>${STR.shortBy(r.cost - career.coins)}</small>` : ''}</button></div>`;
  }).join('');
  $('shop-upgrades').innerHTML = STATS.map((st) => {
    const lv = career.levels[st];
    const full = lv >= UPGRADE.max;
    const pips = Array.from({ length: UPGRADE.max }, (_, i) => `<i class="${i < lv ? 'on' : ''}"></i>`).join('');
    const cost = UPGRADE.cost(lv), poor = !full && career.coins < cost;
    return `<div class="shop-row"><span class="what"><b>${STR.statNames[st]}</b><span class="pips">${pips}</span></span>
      <button data-stat="${st}" ${full ? 'disabled' : ''} class="${poor ? 'poor' : 'primary'}">${full ? STR.maxed : STR.upgradeBtn(cost)}${poor ? `<small>${STR.shortBy(cost - career.coins)}</small>` : ''}</button></div>`;
  }).join('');
  for (const b of $('shop-rackets').querySelectorAll('[data-racket]')) {
    b.addEventListener('click', () => {
      const id = b.dataset.racket;
      if (career.owned.includes(id)) equipRacket(career, id);
      else if (buyRacket(career, id) === 'poor') { flashShop(b); return; }
      saveCareer(career);
      renderShop();
      renderShopButton();
    });
  }
  for (const b of $('shop-upgrades').querySelectorAll('[data-stat]')) {
    b.addEventListener('click', () => {
      if (upgradeStat(career, b.dataset.stat) === 'poor') { flashShop(b); return; }
      saveCareer(career);
      renderShop();
      renderShopButton();
    });
  }
}
// 錢不夠：按鈕抖一下、短暫顯示「金幣不夠」
function flashShop(btn) {
  const old = btn.innerHTML;
  btn.textContent = STR.notEnough;
  btn.classList.add('shake');
  setTimeout(() => { btn.innerHTML = old; btn.classList.remove('shake'); }, 900);
}
renderShopButton();
for (const b of $('mode-list').children) {
  b.addEventListener('click', () => {
    const id = b.dataset.mode;
    if (id === 'tour') openTour();
    else if (id === 'match' || id === 'tournament' || id === 'practice') openSetup(id);
    else if (id === 'tutorial') startTutorial();
    else if (id === 'records') { renderRecords(); showView('records'); }
    else if (id === 'shop') { renderShop(); showView('shop'); }
    else if (id === 'keys') { renderSettings(); renderKeys(); showView('keys'); }
  });
}
for (const b of document.querySelectorAll('[data-back]')) b.addEventListener('click', () => { input.cancelCapture(); showView('home'); });

// 第一次打開（沒打過比賽、沒選過）：直接問要不要先玩教學，不用自己去首頁找（載入最後 toMenu 之後才檢查）
let firstRunCheck = () => {};
{
  const KEY = 'tennis.onboarded';
  const F = STR.firstRun;
  $('first-title').textContent = F.title;
  $('first-text').textContent = F.text;
  $('first-yes').querySelector('b').textContent = F.yes;
  $('first-yes').querySelector('small').textContent = F.yesSub;
  $('first-no').textContent = F.no;
  const done = () => { try { localStorage.setItem(KEY, '1'); } catch { /* 存不了就算了 */ } };
  $('first-yes').addEventListener('click', () => { done(); showView('home'); startTutorial(); });
  $('first-no').addEventListener('click', () => { done(); showView('home'); });
  firstRunCheck = () => {
    let seen = true;
    try { seen = !!localStorage.getItem(KEY); } catch { /* 讀不到就不問 */ }
    if (!seen && !(records.matches.played > 0)) showView('first-run');
  };
}

let setupFor = 'match';
// 開賽設定分步驟（2026-12-02 UI 盤點：以前 6 區一長串要一直滑）：一頁選一件事，最後一步才是開始
const SETUP_STEPS = { match: ['player', 'opponent', 'venue', 'rules'], tournament: ['player', 'venue', 'rules'], practice: ['practice', 'player', 'venue'], tour: ['player', 'rules'] };
let setupStep = 0;
function updateSetupSections() {
  const steps = SETUP_STEPS[setupFor];
  setupStep = Math.max(0, Math.min(steps.length - 1, setupStep));
  for (const sec of $('setup').querySelectorAll('section')) {
    const forModes = sec.dataset.for.split(' ');
    const needPractice = sec.dataset.practice;
    const show = forModes.includes(setupFor) && (!needPractice || choice.practiceKind === needPractice) && sec.dataset.step === steps[setupStep];
    sec.classList.toggle('hidden', !show);
  }
  $('setup-steps').innerHTML = steps.map((s, i) => `<button data-i="${i}" class="${i === setupStep ? 'on' : i < setupStep ? 'done' : ''}"><b>${i + 1}</b>${STR.setupSteps[s]}</button>`).join('');
  const last = setupStep === steps.length - 1;
  $('start-btn').textContent = last ? { match: STR.startMatch, tournament: STR.startTournament, practice: STR.startPractice, tour: STR.tour.start }[setupFor] : STR.setupNext;
  $('step-prev').textContent = STR.setupPrev;
  $('step-prev').classList.toggle('hidden', setupStep === 0);
  // 最後一步：一行摘要（選了誰、去哪打）
  const opp = setupFor === 'match' ? (choice.opponent === 'random' ? STR.random : findPlayer(choice.opponent).name) : null;
  const parts = [findPlayer(choice.player).name + (opp ? ` vs ${opp}` : ''), setupFor !== 'tour' ? STR.venues[choice.venue]?.name : null].filter(Boolean);
  $('setup-summary').textContent = last ? parts.join('・') : '';
  $('menu').scrollTop = 0;
  $('setup').scrollTop = 0;
}
$('setup-steps').addEventListener('click', (e) => {
  const b = e.target.closest('[data-i]');
  if (!b) return;
  setupStep = Number(b.dataset.i);
  updateSetupSections();
});
$('step-prev').addEventListener('click', () => { setupStep--; updateSetupSections(); });
function openSetup(kind) {
  setupFor = kind;
  setupStep = 0;
  $('setup-title').textContent = STR.modes[kind];
  updateSetupSections();
  showView('setup');
}
$('start-btn').addEventListener('click', () => {
  if (setupStep < SETUP_STEPS[setupFor].length - 1) { setupStep++; updateSetupSections(); return; }
  if (setupFor === 'match') startMatch();
  else if (setupFor === 'tournament') startTournament();
  else if (setupFor === 'tour') { season = createSeason({ playerId: choice.player, difficulty: choice.difficulty, format: choice.format }); saveSeason(season); showSeason(); }
  else startPractice();
});

// ---------- 全螢幕 ----------
// 支援的瀏覽器（Android Chrome、電腦）才顯示按鈕；iPhone 要用「加到主畫面」
const root = document.documentElement;
const requestFs = root.requestFullscreen || root.webkitRequestFullscreen;
if (requestFs) {
  document.body.classList.add('can-fullscreen');
  $('fullscreen-btn').addEventListener('click', () => {
    if (document.fullscreenElement || document.webkitFullscreenElement) {
      (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    } else {
      requestFs.call(root).catch?.(() => {});
    }
  });
}

// ---------- 遊戲 ----------
// 手機手勢的字（滑的時候寫在手指旁邊）；發球時換成 Power／Spin（updateButtonLabels）
const gestureLabels = {};
const input = createInput({
  surface: $('stage'),
  trail: $('swipe-trail'),
  labels: gestureLabels,
  actionButtons: document.querySelectorAll('[data-action]'),
  // 來回球：畫面右下常駐球種盤（2026-11-30 使用者給參考圖：每一格 = 球種＋方向）；球場上點一下 = 全自動、滑照舊
  shotPad: $('shot-pad'),
  moveStick: $('move-stick'),
});
$('move-stick').insertAdjacentHTML('beforeend', `<i class="up">${STR.stick.front}</i><i class="down">${STR.stick.back}</i><i class="left">${STR.stick.left}</i><i class="right">${STR.stick.right}</i><b class="knob"></b><small class="hint">${STR.stick.diveHint}</small>`);
buildShotPad($('shot-pad'), STR.wheel);
const view = createRenderer($('stage'));
// 載入畫面：球員載入完就淡出，最多等 2.5 秒（2026-11-30 使用者：打開要等很久）
// 還沒載完的（球員、場邊的人）在背景繼續載，首頁上方顯示一行小字，載完自動換上寫實人物
{
  const done = () => $('loading')?.classList.add('done');
  view.playersReady.then(done, done);
  setTimeout(done, 2500);
  document.body.classList.add('assets-loading');
  const allDone = () => document.body.classList.remove('assets-loading');
  view.ready.then(allDone, allDone);
}
// 發球前拍球落地的聲音（畫面上的拍球，物理裡沒有這顆球）
view.hooks.onServeBounce = (x, z) => {
  if (mode === 'playing' && !muteSounds) sound.onEvents([{ type: 'bounce', x, z, impact: 4 }], {});
};

// 畫質：自動時依裝置挑一級，玩的時候太卡再往下降（只在這次開啟有效）
let autoQuality = null;
let pendingTier = null; // 等兩分之間再換的畫質
function applyQuality() {
  pendingTier = null;
  if (settings.quality === 'auto') {
    autoQuality = createAutoQuality(initialTier({
      touch: matchMedia('(pointer: coarse)').matches || new URLSearchParams(location.search).has('touch'),
      cores: navigator.hardwareConcurrency || 8,
      memory: navigator.deviceMemory || 8,
    }));
    view.setQuality(autoQuality.tier);
    // 人物素材載入、shader 編譯完之後才開始量（再多等 8 秒：剛開始 GPU 暖機會慢一陣子）
    const q = autoQuality;
    q.skip = Infinity;
    view.ready.then(() => { q.skip = AUTO.skip + 8; });
  } else {
    autoQuality = null;
    view.setQuality(settings.quality);
  }
}
applyQuality();
const hud = createHud({
  scoreboard: $('scoreboard'),
  rows: Object.fromEntries(['near', 'far'].map((side) => {
    const row = document.querySelector(`#scoreboard .row[data-side="${side}"]`);
    return [side, {
      serve: row.querySelector('.serve'), sets: row.querySelector('.sets'),
      games: row.querySelector('.games'), points: row.querySelector('.pts'),
    }];
  })),
  label: $('label'),
  banner: $('banner'),
  message: $('message'),
  timing: $('timing'),
  prompt: $('prompt'),
  challengeBtn: $('challenge-btn'),
  serveMeter: $('serve-meter'),
  serveClock: $('serve-clock'),
  speedChip: $('speed-chip'),
  serveClockNum: $('serve-clock').querySelector('b'),
  hawkeye: $('hawkeye'),
  hawkTitle: $('hawk-title'),
  hawkCall: $('hawk-call'),
  hawkDetail: $('hawk-detail'),
});

// 網址加 ?demo 時兩邊都由電腦打，方便看畫面
const demo = new URLSearchParams(location.search).has('demo');

// mode：畫面狀態 menu（主選單，背景是電腦對打）、playing、paused、over、bracket
// app：正在玩什麼 menu / match / tournament / practice / tutorial
let mode = 'menu';
let app = 'menu';
let game, ai, nearAI, assist, matchStats, venueId, night;
let tournament = null;
let tutorial = null;
let practiceCount = { shots: 0, good: 0 };

const pick = (list) => list[Math.floor(Math.random() * list.length)];
// 時段：auto 照場館預設（都市夜賽是夜晚，其他白天）
const isNight = (id, time) => (time === 'auto' ? VENUES[id].night : time === 'night');

// 建一場新的比賽或練習
function newGame({ background = false, practice = null, farId = null, venue = null, time = null } = {}) {
  recorder = [];
  highlights = createHighlights();
  replayPending = null;
  replay = null;
  let nearPlayer, farPlayer, difficulty, format; // difficulty 也記在 matchDifficulty（金幣、戰績用）
  if (background) {
    venueId = venue || pick(VENUE_IDS);
    night = time ? isNight(venueId, time) : VENUES[venueId].night;
    nearPlayer = pick(ROSTER);
    farPlayer = pick(ROSTER.filter((p) => p !== nearPlayer));
    difficulty = 'normal';
    format = 'set6';
  } else {
    venueId = venue || choice.venue;
    night = isNight(venueId, time || choice.time);
    nearPlayer = findPlayer(choice.player);
    const oppId = farId || choice.opponent;
    farPlayer = oppId === 'random' ? pick(ROSTER.filter((p) => p !== nearPlayer)) : findPlayer(oppId);
    if (farPlayer === nearPlayer) farPlayer = pick(ROSTER.filter((p) => p !== nearPlayer));
    difficulty = app === 'tournament' && tournament ? roundDifficulty(tournament) : choice.difficulty;
    format = choice.format;
  }
  // 你的球員：拿商店買的球拍（拍框顏色）
  if (!background) nearPlayer = { ...nearPlayer, look: { ...nearPlayer.look, racket: findRacket(career.racket).color } };
  game = createGame({ format, surface: VENUES[venueId].surface, nearPlayer, farPlayer, practice, serveClock: app !== 'tutorial' });
  // 你的球員：套上能力升級和球拍屬性
  if (!background) game.players.near.stats = applyCareer(game.players.near.stats, career);
  ai = createAI('far', Math.random, difficulty);
  matchDifficulty = difficulty;
  nearAI = background || demo ? createAI('near', Math.random, 'normal') : null;
  assist = createMoveAssist('near');
  game.players.near.returnBack = RETURN_STANCE[settings.returnStance] ?? 0;
  matchStats = createMatchStats();
  hideTvCard();
  // 正式比賽（單場、錦標賽、巡迴賽）開打：先出開賽介紹字卡
  if (!background && !practice && (app === 'match' || app === 'tournament')) setTimeout(() => { if (mode === 'playing') showTvCard(introCard(), 5); }, 900);
  view.setMatch(game, venueId, night, app === 'tournament' && tournament?.tourEvent !== undefined ? STR.tour.eventsEn[CALENDAR[tournament.tourEvent].id] : null);
  // 計分板顯示球員名字
  // 計分板：國籍代碼＋名字（跟轉播一樣）
  // 手機直拿只放姓氏（跟電視轉播一樣，全名放不下會被截掉）
  const nameHtml = (p) => `${p.country ? `<em>${p.country}</em>` : ''}<span class="full">${esc(p.name)}</span><span class="short">${esc(p.name.split(' ').pop())}</span>`;
  $('label-you').innerHTML = nameHtml(nearPlayer);
  $('label-cpu').innerHTML = nameHtml(farPlayer);
  hud.reset();
  window.__game = game;
}

function setMode(m) {
  mode = m;
  $('menu').classList.toggle('show', m === 'menu');
  $('pause').classList.toggle('show', m === 'paused');
  $('over').classList.toggle('show', m === 'over');
  $('bracket').classList.toggle('show', m === 'bracket');
  $('season').classList.toggle('show', m === 'season');
  if (m !== 'replay' && m !== 'playing') { replay = null; replayPending = null; }
  document.body.dataset.mode = m;
  document.body.dataset.app = app;
}

function toMenu() {
  input.cancelCapture();
  coachHighlight([]);
  voice.stop();
  savePracticeProgress();
  app = 'menu';
  tournament = null;
  tutorial = null;
  newGame({ background: true });
  showView('home');
  setMode('menu');
}

// ---------- 單場比賽 ----------
function startMatch() {
  app = 'match';
  newGame();
  setMode('playing');
}

// ---------- 練習 ----------
function practiceConfig() {
  return choice.practiceKind === 'serve'
    ? { kind: 'serve' }
    : { kind: 'rally', feed: choice.feed, placement: choice.placement };
}

function startPractice() {
  app = 'practice';
  practiceCount = { shots: 0, good: 0 };
  newGame({ practice: practiceConfig() });
  updatePracticeHud();
  setMode('playing');
}

function updatePracticeHud() {
  const { shots, good } = practiceCount;
  const pct = shots ? Math.round((100 * good) / shots) : 0;
  $('practice-count').textContent = `${STR.practiceGood(good, shots)}　${STR.practiceRate(pct)}`;
}

function savePracticeProgress() {
  if (app !== 'practice' || !practiceCount.shots) return;
  const serve = game.practice?.kind === 'serve';
  addPractice(records, serve
    ? { serves: practiceCount.shots, servesIn: practiceCount.good }
    : { shots: practiceCount.shots, good: practiceCount.good });
  saveRecords(records);
  practiceCount = { shots: 0, good: 0 };
}
$('practice-exit').addEventListener('click', toMenu);

// ---------- 錦標賽 ----------
function startTournament() {
  app = 'tournament';
  tournament = createTournament({ playerId: choice.player, venue: choice.venue, difficulty: choice.difficulty, format: choice.format });
  tournament.time = choice.time;
  showBracket();
}

function opponentCard(id) {
  const p = findPlayer(id);
  return `
    <p class="sub">${STR.nextOpponent}</p>
    <div class="opp-name"><span class="dot" style="background:${hex(p.look.shirt)}"></span>${esc(p.name)}<small>${STR.types[p.type]}${p.lefty ? `・${STR.lefty}` : ''}</small></div>
    <div class="stats">${statBars(id)}</div>
    <dl class="help">
      <dt>${STR.strengthsTitle}</dt><dd>${STR.typeStrengths[p.type]}</dd>
      <dt>${STR.weaknessTitle}</dt><dd>${STR.weaknesses[p.weakness]}：${STR.weaknessTip[p.weakness]}</dd>
      <dt>${STR.difficultyTitle}</dt><dd>${STR.difficulty[roundDifficulty(tournament)] || ''}</dd>
    </dl>`;
}

// 種子序號（世界巡迴賽照排名排的前 4 名）
const seedTag = (t, id) => { const i = t.seeds?.indexOf(id) ?? -1; return i >= 0 && i < 4 ? `<sup class="seed">${i + 1}</sup>` : ''; };

function showBracket() {
  const t = tournament;
  // 背景換成這次錦標賽的場館（電腦對打）
  newGame({ background: true, venue: t.venue, time: t.time });
  $('bracket-title').textContent = STR.bracketTitle(t.tourEvent !== undefined ? STR.tour.events[CALENDAR[t.tourEvent].id] : STR.venues[t.venue].name);
  $('bracket-menu').textContent = t.tourEvent !== undefined ? STR.tour.back : STR.toMenu;
  const pairHtml = (m) => (m ? `
      <div class="pair">${[m.a, m.b].map((id) => `<span class="${[id === t.playerId ? 'me' : '', m.winner === id ? 'won' : m.winner ? 'lost' : ''].join(' ')}">${seedTag(t, id)}${esc(findPlayer(id).name)}</span>`).join('')}${m.score ? `<small>${esc(m.score)}</small>` : ''}</div>`
      : `<div class="pair tbd"><span>${STR.tbd}</span><span>${STR.tbd}</span></div>`);
  // 年終總決賽（循環賽）：兩組的戰績表＋四強、決賽
  $('bracket-draw').classList.toggle('rr', t.kind === 'rr');
  if (t.kind === 'rr') {
    $('bracket-draw').innerHTML = ['A', 'B'].map((gid) => `<div class="round"><p class="sub">${STR.groupTitle(gid)}</p>
      <ol class="group-table">${groupStandings(t, gid).map((r, i) => `<li class="${r.id === t.playerId ? 'me' : ''}${t.round >= 3 && i < 2 ? ' adv' : ''}"><span>${i + 1}</span><b>${esc(findPlayer(r.id).name)}</b><i>${STR.winLoss(r.wins, r.losses)}</i></li>`).join('')}</ol></div>`).join('')
      + `<div class="round"><p class="sub">${STR.rounds.sf}・${STR.rounds.final}</p>${[0, 1].map((k) => pairHtml(t.matches[3]?.[k])).join('')}${pairHtml(t.matches[4]?.[0])}</div>`;
  } else
  // 還沒打到的輪次用「待定」補滿：八強 4 場、四強 2 場、決賽 1 場
  $('bracket-draw').innerHTML = ROUNDS.map((roundId, i) => {
    const round = t.matches[i] || Array.from({ length: 4 >> i }, () => null);
    return `<div class="round"><p class="sub">${STR.rounds[roundId]}</p>${round.map(pairHtml).join('')}
    </div>`;
  }).join('');
  const cur = currentMatch(t);
  if (cur) {
    $('bracket-card').innerHTML = opponentCard(cur.opponent);
    $('bracket-play').textContent = STR.playRound(STR.rounds[cur.round]);
    $('bracket-play').classList.remove('hidden');
  } else {
    const lastRound = t.kind === 'rr' && t.round <= 2 ? STR.groupOut : STR.rounds[roundsOf(t)[t.round]];
    $('bracket-card').innerHTML = `<h2 class="${t.status === 'champion' ? 'good' : ''}">${t.status === 'champion' ? STR.champion : STR.eliminated(lastRound)}</h2>`;
    $('bracket-play').classList.add('hidden');
  }
  setMode('bracket');
}
$('bracket-play').addEventListener('click', () => {
  const cur = currentMatch(tournament);
  if (!cur) return;
  newGame({ farId: cur.opponent, venue: tournament.venue, time: tournament.time });
  setMode('playing');
});
$('bracket-menu').addEventListener('click', () => {
  // 世界巡迴賽：回到賽季頁（這一站打完了就結算積分）
  if (tournament?.tourEvent !== undefined) backToSeason();
  else toMenu();
});

// ---------- 世界巡迴賽 ----------
let quitArmed = false;
function openTour() {
  season = season || loadSeason();
  if (season) showSeason();
  else openSetup('tour');
}
function showSeason() {
  app = 'tour';
  tournament = null;
  quitArmed = false;
  const s = season, ev = nextEvent(s), R = rankings(s);
  const me = R.find((r) => r.id === s.playerId);
  newGame({ background: true, venue: (ev || CALENDAR[CALENDAR.length - 1]).venue });
  $('season-back').textContent = STR.back;
  $('season-title').textContent = STR.tour.title(s.year);
  $('season-me').innerHTML = `<b>${esc(findPlayer(s.playerId).name)}</b>　${STR.tour.myRank(me.rank, me.points.toLocaleString())}${ev ? `　<small>${STR.tour.stage(s.index + 1, CALENDAR.length)}</small>` : ''}`;
  $('season-msg').textContent = seasonMsg;
  $('season-msg').classList.toggle('hidden', !seasonMsg);
  seasonMsg = '';
  if (ev) {
    const v = STR.venues[ev.venue];
    $('season-next').innerHTML = `
      <span class="lvl lvl-${ev.level}">${STR.tour.levels[ev.level]}</span>
      <h3>${STR.tour.events[ev.id]}</h3>
      <small>${STR.tour.month(ev.month)}・${esc(v.court)}・${v.desc}</small>
      <div class="pts">${STR.tour.pointsLine(POINTS[ev.level])}</div>`;
    $('season-play').textContent = s.current ? STR.tour.resume : STR.tour.play;
  } else {
    $('season-next').innerHTML = `<h3 class="good">${STR.tour.finished(me.rank)}</h3>`;
    $('season-play').textContent = STR.tour.newSeason;
  }
  $('season-cal-title').textContent = STR.tour.calendar;
  $('season-cal').innerHTML = CALENDAR.map((e, i) => {
    const res = s.results[i];
    const status = res ? `<i class="${res.reached === 3 ? 'won' : ''}">${STR.tour.reached[res.reached]}　+${res.points}</i>` : i === s.index ? `<i class="next">${STR.tour.next}</i>` : '<i></i>';
    return `<li class="${i === s.index ? 'cur' : ''}${res ? ' done' : ''}"><span>${STR.tour.month(e.month)}</span><b>${STR.tour.events[e.id]}</b><em class="lvl lvl-${e.level}">${STR.tour.levels[e.level]}</em>${status}</li>`;
  }).join('');
  $('season-rank-title').textContent = STR.tour.ranking;
  $('season-table').innerHTML = R.map((r) => {
    const p = findPlayer(r.id);
    // 跟上一站比名次升降
    const prev = s.lastRanks?.[r.id];
    const move = prev ? prev - r.rank : 0;
    const mv = move > 0 ? `<u class="up">▲${move}</u>` : move < 0 ? `<u class="down">▼${-move}</u>` : '<u>–</u>';
    return `<li class="${r.id === s.playerId ? 'me' : ''}"><span>${r.rank}</span>${mv}<em>${p.country || ''}</em><b>${esc(p.name)}${r.id === s.playerId ? `<small>${STR.tour.you}</small>` : ''}</b><i>${r.points.toLocaleString()}</i></li>`;
  }).join('');
  $('season-quit').textContent = STR.tour.quit;
  setMode('season');
}
// 從籤表回來：這一站打完就結算積分、換下一站
function backToSeason() {
  const t = season?.current;
  if (t && t.status !== 'playing') {
    const ev = nextEvent(season);
    const res = finishEvent(season);
    if (res) seasonMsg = STR.tour.earned(STR.tour.events[ev.id], STR.tour.reached[res.reached], res.points);
    saveSeason(season);
  }
  showSeason();
}
$('season-play').addEventListener('click', () => {
  if (!nextEvent(season)) { season = null; saveSeason(null); openSetup('tour'); setMode('menu'); return; }
  tournament = startEvent(season);
  saveSeason(season);
  app = 'tournament';
  showBracket();
});
$('season-back').addEventListener('click', toMenu);
$('season-quit').addEventListener('click', () => {
  if (!quitArmed) { quitArmed = true; $('season-quit').textContent = STR.tour.quitConfirm; return; }
  season = null;
  saveSeason(null);
  toMenu();
});

// ---------- 轉播字卡 ----------
// 開賽介紹（兩位球員、國籍、世界排名、這是哪一站哪一輪）、換邊時的本場數據；畫面下方，幾秒後自己收起來
let tvTimer = 0;
function showTvCard(html, seconds) {
  const el = $('tv-card');
  el.innerHTML = html;
  el.classList.remove('show');
  void el.offsetWidth; // 重新播進場動畫
  el.classList.add('show');
  clearTimeout(tvTimer);
  tvTimer = setTimeout(() => el.classList.remove('show'), seconds * 1000);
}
function hideTvCard() { clearTimeout(tvTimer); $('tv-card').classList.remove('show'); }
function introCard() {
  const near = game.players.near.entry, far = game.players.far.entry;
  const t = app === 'tournament' ? tournament : null;
  const cur = t ? currentMatch(t) : null;
  const ev = t?.tourEvent !== undefined ? CALENDAR[t.tourEvent] : null;
  const title = ev ? STR.tour.events[ev.id] : STR.venues[venueId]?.name || '';
  const sub = [cur ? STR.rounds[cur.round] : '', STR.venues[venueId]?.court || ''].filter(Boolean).join('・');
  // 世界排名：巡迴賽用這個賽季的；單場比賽、一般錦標賽也顯示（有賽季用賽季的，沒有就用開季前的排名）
  const R = rankings(season || createSeason({ playerId: near.id, difficulty: 'normal', format: 'set6' }));
  const tag = (p) => {
    const bits = [];
    const r = R?.find((x) => x.id === p.id);
    if (r) bits.push(STR.tv.worldRank(r.rank));
    const seed = t?.seeds?.indexOf(p.id) ?? -1;
    if (seed >= 0 && seed < 4) bits.push(STR.tv.seed(seed + 1));
    bits.push(STR.types[p.type] + (p.lefty ? `・${STR.lefty}` : ''));
    return bits.join('　');
  };
  const row = (p) => `<div class="tv-row"><span class="dot" style="background:${hex(p.look.shirt)}"></span><em>${p.country || ''}</em><b>${esc(p.name)}</b><small>${tag(p)}</small></div>`;
  return `<div class="tv-head"><b>${esc(title)}</b><small>${esc(sub)}</small></div>${row(near)}<div class="tv-vs">${STR.tv.vs}</div>${row(far)}`;
}
function statsCard() {
  const n = matchStats.near, f = matchStats.far;
  // 還沒發過球：一發進球率顯示「–」，不是 0%
  const pct = (x) => (x.firstServes ? `${firstServePct(x)}%` : '–');
  const rows = [
    ['firstServe', pct(n), pct(f)],
    ['aces', n.aces, f.aces],
    ['winners', n.winners, f.winners],
    ['unforcedErrors', n.unforcedErrors, f.unforcedErrors],
  ];
  const near = game.players.near.entry, far = game.players.far.entry;
  return `<div class="tv-head"><b>${STR.tv.matchStats}</b></div>
    <div class="tv-stats"><span></span><em>${near.country || esc(near.name)}</em><em>${far.country || esc(far.name)}</em>
    ${rows.map(([k, a, b]) => `<span>${STR.tv.rows[k]}</span><b>${a}</b><b>${b}</b>`).join('')}</div>`;
}

// ---------- 新手教學 ----------
function startTutorial() {
  app = 'tutorial';
  tutorial = createTutorial({ touch: input.device === 'touch' });
  applyTutorialStep(true);
  setMode('playing');
}

let tutorialPracticeKey = '';
function applyTutorialStep(force = false) {
  const step = currentStep(tutorial);
  // 練習設定一樣就不用重開（說明頁沿用上一步的練習）
  const practice = step.practice || (tutorialPracticeKey ? null : { kind: 'rally', feed: 'topspin', placement: 'forehand' });
  if (practice) {
    const key = JSON.stringify(practice);
    if (force || key !== tutorialPracticeKey) {
      tutorialPracticeKey = key;
      newGame({ practice });
    }
  }
  renderCoach();
}

function renderCoach() {
  const step = currentStep(tutorial);
  const touch = input.device === 'touch' || input.device === 'mouse';
  const list = stepsFor(tutorial);
  $('coach-step').textContent = STR.tutorialStep(list.indexOf(step) + 1, list.length);
  $('coach-title').textContent = step.title;
  $('coach-text').textContent = touch ? step.text.touch : step.text.keys.replace(/\{(\w+)\}/g, (m, a) => (keymap[a] ? keyLabel(keymap[a][0]) : m));
  $('coach-progress').textContent = step.need ? STR.coachProgress(tutorial.done, step.need) : '';
  $('coach-next').textContent = step.need ? STR.coachSkip : STR.coachNext;
  $('coach-next').classList.toggle('primary', !step.need);
  coachHighlight(touch ? step.highlight || [] : []);
}
// 要按的地方發亮＋手指動畫（2026-12-02 UI 盤點：教學說「按抽球」但沒指給你看）
let coachTargets = [];
function coachHighlight(selectors) {
  for (const el of coachTargets) el.classList.remove('coach-glow');
  coachTargets = selectors.flatMap((sel) => [...document.querySelectorAll(sel)]);
  for (const el of coachTargets) el.classList.add('coach-glow');
  placeCoachHand();
}
function placeCoachHand() {
  const hand = $('coach-hand');
  // 目標現在看不到（球種盤、搖桿在發球時淡掉；發球鈕只有輪到你發球才出現）就先不出手指
  const live = document.body.classList.contains('controls-live');
  const el = coachTargets.find((t) => (t.closest('#shot-pad, #move-stick') ? live : t.getBoundingClientRect().width > 0));
  const r = el?.getBoundingClientRect();
  const app = $('app').getBoundingClientRect();
  hand.classList.toggle('show', !!(r && r.width));
  if (r && r.width) { hand.style.left = `${r.left - app.left + r.width / 2}px`; hand.style.top = `${r.top - app.top + r.height / 2}px`; }
}
addEventListener('resize', () => { if (coachTargets.length) placeCoachHand(); });
$('coach-next').addEventListener('click', () => {
  nextStep(tutorial);
  if (tutorial.finished) { toMenu(); return; }
  applyTutorialStep();
});
$('coach-exit').addEventListener('click', toMenu);

// ---------- 比賽結束 ----------
function scoreText(m, side) {
  const o = side === 'near' ? 'far' : 'near';
  return m.setHistory.map((s) => `${s[side]}-${s[o]}${s.tiebreak ? `(${Math.min(s.tiebreak.near, s.tiebreak.far)})` : ''}`).join(' ');
}

function statsTable() {
  const n = matchStats.near, f = matchStats.far;
  const rows = [
    // 沒發過球的那一方顯示「–」，不是 0% / 0 km/h
    ['firstServe', n.firstServes ? `${firstServePct(n)}%` : '–', f.firstServes ? `${firstServePct(f)}%` : '–'],
    ['aces', n.aces, f.aces],
    ['doubleFaults', n.doubleFaults, f.doubleFaults],
    ['fastestServe', n.fastestServe ? `${n.fastestServe} km/h` : '–', f.fastestServe ? `${f.fastestServe} km/h` : '–'],
    ['winners', n.winners, f.winners],
    ['unforcedErrors', n.unforcedErrors, f.unforcedErrors],
    ['breakPoints', `${n.breakPointsWon}/${n.breakPointChances}`, `${f.breakPointsWon}/${f.breakPointChances}`],
    ['pointsWon', n.pointsWon, f.pointsWon],
  ];
  const head = `<tr><th></th><th>${esc(game.players.near.entry.name)}</th><th>${esc(game.players.far.entry.name)}</th></tr>`;
  return head + rows.map(([k, a, b]) => `<tr><td>${STR.statRows[k]}</td><td>${a}</td><td>${b}</td></tr>`).join('');
}

function showMatchOver() {
  const m = game.match;
  const won = m.winner === 'near';
  const score = scoreText(m, 'near');
  $('over-call').textContent = STR.match;
  $('over-title').textContent = won ? STR.youWin : STR.youLose;
  $('over-sets').innerHTML = m.setHistory.map((s) => {
    const tb = s.tiebreak ? `<sup>${Math.min(s.tiebreak.near, s.tiebreak.far)}</sup>` : '';
    return `<span>${s.near}-${s.far}${tb}</span>`;
  }).join('');
  $('over-stats').innerHTML = statsTable();
  $('over-rally').textContent = STR.longestRally(matchStats.longestRally);
  $('over').classList.toggle('won', won);

  if (!demo) {
    addMatch(records, {
      won, difficulty: matchDifficulty, venue: venueId, player: game.players.near.entry.id,
      opponent: game.players.far.entry.id, me: matchStats.near, longestRally: matchStats.longestRally, score,
    });
  }
  if (app === 'tournament') {
    reportResult(tournament, { won, score });
    if (tournament.tourEvent !== undefined && season) saveSeason(season); // season.current 就是這個 tournament
    if (tournament.status !== 'playing') addTournament(records, { champion: tournament.status === 'champion' });
    $('again-btn').textContent = tournament.status === 'playing' ? STR.nextRound : STR.viewBracket;
  } else {
    $('again-btn').textContent = STR.playAgain;
  }
  saveRecords(records);
  // 金幣：照難度、比賽長度、輸贏；錦標賽拿冠軍另外加
  if (!demo) {
    let coins = matchReward({ won, difficulty: matchDifficulty, format: choice.format });
    if (app === 'tournament' && tournament.status === 'champion') coins += tournament.tourEvent !== undefined ? CHAMPION_COINS[CALENDAR[tournament.tourEvent].level] : REWARD.champion;
    career.coins += coins;
    saveCareer(career);
    renderShopButton();
    // 下一個目標：還沒買的球拍裡最便宜的那支，差多少
    const next = RACKETS.filter((r) => !career.owned.includes(r.id)).sort((a, b) => a.cost - b.cost)[0];
    const goal = next ? (career.coins >= next.cost ? STR.canBuy(STR.rackets[next.id].name) : STR.toNext(next.cost - career.coins, STR.rackets[next.id].name)) : '';
    $('over-reward').textContent = `${STR.reward(coins, career.coins)}${goal ? `　${goal}` : ''}`;
  } else $('over-reward').textContent = '';
  setMode('over');
}

$('again-btn').addEventListener('click', () => {
  if (app === 'tournament') showBracket();
  else startMatch();
});
$('over-menu-btn').addEventListener('click', toMenu);
$('resume-btn').addEventListener('click', () => setMode('playing'));
$('restart-btn').addEventListener('click', () => {
  if (app === 'practice') startPractice();
  else if (app === 'tutorial') startTutorial();
  else if (app === 'tournament') { newGame({ farId: currentMatch(tournament)?.opponent, venue: tournament.venue, time: tournament.time }); setMode('playing'); }
  else startMatch();
});
$('menu-btn').addEventListener('click', toMenu);

// ---------- 戰績頁 ----------
let resetArmed = false;
function renderRecords() {
  const r = records;
  resetArmed = false;
  $('records-reset').textContent = STR.recordsReset;
  if (!r.matches.played && !r.practice.shots && !r.practice.serves) {
    $('records-body').innerHTML = `<p class="note">${STR.recordsEmpty}</p>`;
    return;
  }
  const t = r.totals;
  const rateList = (table, names) => Object.entries(table).map(([k, v]) =>
    `<dt>${esc(names(k))}</dt><dd>${winRate(v)}%（${STR.wl(v.won, v.played)}）</dd>`).join('');
  const fsPct = t.firstServes ? Math.round((100 * t.firstServesIn) / t.firstServes) : 0;
  const practicePct = r.practice.shots ? Math.round((100 * r.practice.good) / r.practice.shots) : 0;
  const servePct = r.practice.serves ? Math.round((100 * r.practice.servesIn) / r.practice.serves) : 0;
  $('records-body').innerHTML = `
    <div class="big-stats">
      <div><b>${r.matches.played}</b><small>${STR.recordsMatches}</small></div>
      <div><b>${winRate(r.matches)}%</b><small>${STR.recordsWinRate}</small></div>
      <div><b>${r.tournaments.titles}</b><small>${STR.recordsTitles}</small></div>
    </div>
    <p class="sub">${STR.recordsByDifficulty}</p>
    <dl class="help">${rateList(r.byDifficulty, (k) => STR.difficulty[k] || k)}</dl>
    <p class="sub">${STR.recordsByVenue}</p>
    <dl class="help">${rateList(r.byVenue, (k) => STR.venues[k]?.name || k)}</dl>
    <p class="sub">${STR.recordsTotals}</p>
    <dl class="help">
      <dt>${STR.statRows.firstServe}</dt><dd>${fsPct}%</dd>
      <dt>${STR.statRows.aces}</dt><dd>${t.aces}</dd>
      <dt>${STR.statRows.doubleFaults}</dt><dd>${t.doubleFaults}</dd>
      <dt>${STR.statRows.winners}</dt><dd>${t.winners}</dd>
      <dt>${STR.statRows.unforcedErrors}</dt><dd>${t.unforcedErrors}</dd>
      <dt>${STR.statRows.breakPoints}</dt><dd>${t.breakPointsWon}/${t.breakPointChances}</dd>
    </dl>
    <p class="sub">${STR.recordsBest}</p>
    <dl class="help">
      <dt>${STR.statRows.fastestServe}</dt><dd>${r.best.fastestServe} km/h</dd>
      <dt>${STR.longestRally('').trim()}</dt><dd>${r.best.longestRally}</dd>
    </dl>
    <p class="sub">${STR.recordsPractice}</p>
    <dl class="help">
      <dt>${STR.practiceKinds.rally}</dt><dd>${STR.practiceRate(practicePct)}（${r.practice.good}/${r.practice.shots}）</dd>
      <dt>${STR.practiceKinds.serve}</dt><dd>${STR.practiceRate(servePct)}（${r.practice.servesIn}/${r.practice.serves}）</dd>
    </dl>
    <p class="sub">${STR.recordsRecent}</p>
    <ul class="recent">${r.recent.map((m) => `<li class="${m.won ? 'won' : 'lost'}"><b>${m.won ? STR.winShort : STR.lossShort}</b>
      ${esc(findPlayer(m.opponent).name)}　${esc(m.score)}<small>${esc(STR.venues[m.venue]?.name || '')}・${esc(STR.difficulty[m.difficulty] || '')}</small></li>`).join('')}</ul>`;
}
$('records-reset').addEventListener('click', () => {
  if (!resetArmed) {
    resetArmed = true;
    $('records-reset').textContent = STR.recordsResetConfirm;
    return;
  }
  records = emptyRecords();
  saveRecords(records);
  renderRecords();
});

// ---------- 設定頁：輔助提示開關 ----------
function renderSettings() {
  $('settings-list').innerHTML = SETTING_IDS.map((id) => `
    <button class="setting ${settings[id] ? 'on' : ''}" data-setting="${id}">
      <span><b>${STR.settingNames[id]}</b><small>${STR.settingDesc[id]}</small></span>
      <i>${settings[id] ? STR.on : STR.off}</i>
    </button>`).join('');
  for (const b of $('settings-list').querySelectorAll('[data-setting]')) {
    b.addEventListener('click', () => {
      const id = b.dataset.setting;
      settings[id] = !settings[id];
      saveSettings(settings);
      renderSettings();
    });
  }
  $('quality-title').textContent = STR.qualityTitle;
  buttonGroupFor($('quality-list'), QUALITY_IDS, settings.quality, (id) => STR.qualities[id], (id) => {
    settings.quality = id;
    saveSettings(settings);
    applyQuality();
    renderSettings();
  });
  $('quality-note').textContent = STR.qualityNote(settings.quality === 'auto', view.quality);
}

// 跟 buttonGroup 一樣，但選的值不存在 choice 裡
function buttonGroupFor(container, items, current, render, onPick) {
  container.innerHTML = '';
  for (const id of items) {
    const b = document.createElement('button');
    b.innerHTML = render(id);
    b.classList.toggle('selected', current === id);
    b.addEventListener('click', () => onPick(id));
    container.appendChild(b);
  }
}

// ---------- 按鍵設定 ----------
function renderKeys() {
  $('keys-list').innerHTML = ACTIONS.map((a) => {
    const [main, ...alt] = keymap[a];
    return `<div class="key-row"><span>${STR.keyActions[a]}</span><button data-key="${a}">${esc(keyLabel(main))}</button><small>${alt.map((c) => esc(keyLabel(c))).join(' ')}</small></div>`;
  }).join('');
  for (const b of $('keys-list').querySelectorAll('[data-key]')) {
    b.addEventListener('click', () => {
      for (const x of $('keys-list').querySelectorAll('[data-key]')) x.classList.remove('waiting');
      b.classList.add('waiting');
      b.textContent = STR.keysPress;
      input.captureKey((code) => {
        const a = b.dataset.key;
        // 按 Esc：設定暫停鍵時就是 Esc，其他動作代表取消
        if (code !== 'Escape' || a === 'pause') setKey(keymap, a, code);
        saveKeys(keymap);
        input.setKeys(keymap);
        renderKeys();
        renderHelp();
      });
    });
  }
}
$('keys-reset').addEventListener('click', () => {
  keymap = defaultKeys();
  saveKeys(keymap);
  input.setKeys(keymap);
  renderKeys();
  renderHelp();
});

// ---------- 主迴圈 ----------

let last = performance.now();
let acc = 0;
const pendingShots = [];
const pendingActions = [];
// 發球瞄準點：發球前推方向鍵會連續移動，下一分保留上次的位置
const serveAim = { x: 0, y: 0 };
const clamp1 = (v) => Math.max(-1, Math.min(1, v));
const playingApp = () => app === 'match' || app === 'tournament' || app === 'practice' || app === 'tutorial';

const servingNow = () => (game.phase === 'serve' || game.phase === 'toss') && game.server === 'near';

function updateServeAim(inp, dt) {
  if (!servingNow()) return;
  // 手機：正在滑的時候，發球落點跟著手指（放開時就打到這裡）
  // 手機滑的時候：只挑外角／中間／內角三個位置（深淺固定），不用精準滑到某一點
  if (input.preview?.serveAim) { const x = input.preview.serveAim.x; serveAim.x = Math.abs(x) < 0.35 ? 0 : Math.sign(x) * 0.85; serveAimMarker(); return; }
  serveAim.x = clamp1(serveAim.x + inp.move.x * SERVE.aimSpeed * 2 * dt);
  serveAim.y = clamp1(serveAim.y + inp.move.y * SERVE.aimSpeed * 2 * dt);
}

function currentAim(inp) {
  return servingNow() ? { ...serveAim } : { x: inp.move.x, y: inp.move.y };
}

// 手機往上滑時自動挑的球種（2026-11-29 使用者覺得手勢選球種太難）：
// 對手在網前 → Lob 挑過去；擊球點很低 → Slice；其他 → Topspin
function smartShot() {
  if (Math.abs(game.players.far.pos.z) < 5) return 'lob';
  const h = assist.plan?.ball?.y;
  if (h !== undefined && h < 0.45) return 'slice';
  return 'topspin';
}

// 擊球輸入 → 這一拍的球種和落點；中心（auto）在來回中自動選，發球時當 Spin
function resolveShot(s) {
  if (!s) return { shot: null, shotAim: null, power: false };
  if (servingNow()) {
    // 手機手勢：滑的角度、長短 = 發球落點；快甩 = Power，一般滑或點一下 = Spin
    // 手機發球整個簡化（2026-12-01 使用者：時機、快慢、落點都太難掌握）：
    // 點一下拋球，再點一下（或滑一下）就發——不用抓時機，等到最好的時機自動揮；
    // 落點照發球前畫面上的瞄準點，滑的話只決定左右（外角／中間／內角）；往上快甩 = Power，其他 = Spin（穩）
    // 2026-12-01 再簡化：一個動作就發完——拋球那一下就決定發法，拋球後自動在最好的時機揮拍（以前要再滑一次，滑得慢放開時球已經掉下來、只剩 100 km/h）
    if (s.gesture) {
      if (game.phase === 'toss') return { shot: null, shotAim: null }; // 拋球後不用再按
      if (s.serveAim && s.type !== 'auto') { serveAim.x = Math.abs(s.serveAim.x) < 0.35 ? 0 : Math.sign(s.serveAim.x) * 0.85; serveAimMarker(); }
      // 往上（或左右）滑 = 強力發球，不管滑多快（2026-12-01 使用者：不知道怎麼發快——以前要快甩才算）；點一下、往下滑 = 穩的 Spin
      // 強力發球：時機有一點隨機、球更重，發外角偶爾會失誤（約 1 成）；Spin 幾乎不會失誤
      const power = !!s.power || s.type === 'topspin' || s.type === 'lob';
      autoServe = { shot: power ? 'flat' : 'slice', pace: power ? 1.08 : 1, at: tossIdeal() - SERVE.lead + (Math.random() - 0.5) * (power ? 0.12 : 0.06) };
      return { shot: 'flat', shotAim: null }; // 拋球
    }
    return { shot: s.type === 'auto' ? 'slice' : s.type, shotAim: null };
  }
  if (s.type === 'auto') {
    const p = autoShot(game, 'near');
    return { shot: p.shot, shotAim: p.aim };
  }
  // 手機往上滑：球種自動挑、落點照手指
  if (s.type === 'smart') return { shot: smartShot(), shotAim: s.aim, power: false, pace: s.pace ?? 1 };
  // 球種鍵沒拖就放開：落點自動挑
  return { shot: s.type, shotAim: s.aim ?? autoShot(game, 'near').aim, power: !!s.power, pace: s.pace ?? 1 };
}

// 跑不到：離預計的擊球位置還很遠（超過 1.1 m），而且球快到了
function needDive() {
  if (game.phase !== 'rally' || game.rally.lastHitter !== 'far') return false;
  const plan = assist.plan;
  if (!plan || plan.leave || !plan.stand) return false;
  const p = game.players.near.pos;
  // 網前（離網 7 m 內）不自動撲救：球來得快，以前幾乎每拍都變成飛撲（2026-12-01 使用者）
  if (Math.abs(p.z) < 7) return false;
  return Math.hypot(plan.stand.x - p.x, plan.stand.z - p.z) > 1.5 && plan.t - game.time < 0.5;
}

// 手機太早滑（離擊球還超過半秒）：不揮拍、提示太早；不然會先揮空，揮完之前再滑都沒反應（2026-11-30 使用者回報滑了沒反應）
const TOO_EARLY = 0.5;
function dropTooEarly() {
  const s = pendingShots[0];
  if (!s?.gesture || servingNow()) return;
  const cue = timingCue();
  if (cue && cue.remaining > TOO_EARLY) {
    pendingShots.shift();
    hud.flash(STR.tooEarly);
  }
}

const KEY_AIM_WINDOW = 0.35; // 離擊球幾秒內方向鍵改成瞄準
let stickMovedThisPoint = false;
let stickNudged = false; // 教學：這一格有推搖桿
let autoServe = null; // 手機發球：拋球後等到最好的時機自動揮（{ shot, pace, at }）
let serveAimMarker = () => {}; // 發球落點按鈕的亮燈（滑動改了瞄準點時也要更新）
const KEY_SHIFT = 0.7; // 球飛過來時方向鍵能把自動跑位的目標點挪多少公尺
function humanControl(inp) {
  dropTooEarly();
  const raw = { x: inp.move.x, z: -inp.move.y };
  // 手機左下搖桿有推：自己跑，自動跑位暫停（不推就照常自動）；遠端換邊時方向跟著鏡頭
  const st = inp.stick;
  const manual = st && Math.hypot(st.x, st.y) > 0.15;
  // 自動跑位照樣每格算（時機條、自動撲救要用它算好的擊球點）
  const auto = settings.moveAssist ? assistMove(assist, game, raw) : raw;
  // 鍵盤方向鍵、手把左搖桿（2026-11-30 使用者：沒辦法操控他前後左右跑）：按著就自己跑、自動跑位暫停；
  // 只有快打到球（離擊球 0.35 秒內）或揮拍中，方向鍵才是瞄準、讓自動跑位把人帶到擊球點，不會為了瞄準跑走揮空
  // 球正飛過來：自動跑位帶你去擊球點，方向鍵只加一點偏移（想多站左邊一點、繞正拍），不然常常為了瞄準跑走揮空
  const plan = assist?.plan;
  const incoming = game.phase === 'rally' && settings.moveAssist && plan && !plan.leave && game.rally.lastHitter !== 'near';
  const aiming = !!game.players.near.swing || (incoming && plan.t - game.time < KEY_AIM_WINDOW);
  const keyOn = !servingNow() && Math.hypot(raw.x, raw.z) > 0.15;
  // 用搖桿推過位置之後，這一分剩下的時間不再自動拉回中間（推到網前就待在網前）；球打過來時照樣自動跑去接
  if (game.phase !== 'rally') stickMovedThisPoint = false;
  if (manual) { stickMovedThisPoint = true; if (app === 'tutorial') stickNudged = true; }
  let move = auto;
  // 對方發球前：走到選的接發球站位（只調前後；推搖桿就照搖桿）
  const me = game.players.near;
  if (!manual && game.server === 'far' && game.phase === 'serve' && !me.walkTo && !stickMovedThisPoint) {
    const tz = Math.sign(me.pos.z || 1) * (SERVE.receiverZ + (me.returnBack || 0));
    const dz = tz - me.pos.z;
    move = Math.abs(dz) < 0.05 ? { x: 0, z: 0 } : { x: 0, z: Math.sign(dz) * Math.min(1, Math.abs(dz) * 2) };
  }
  if (manual) move = { x: st.x, z: -st.y };
  else if (stickMovedThisPoint && !incoming) move = { x: 0, z: 0 };
  else if (keyOn && !aiming) {
    if (incoming && plan.stand) {
      // 自動跑位的目標點往按的方向左右挪一點（最多 KEY_SHIFT 公尺），還在打得到的範圍內
      const me = game.players.near.pos;
      let tx = plan.stand.x + raw.x * KEY_SHIFT;
      // 前後不挪：站前站後會讓球比時機提示早到／晚到，時機條就不準了
      const tz = plan.stand.z;
      // 挪完球還要在身體側邊好打的距離（0.45～1.0 m，平常是 0.7），不然往正拍那邊挪會把球擠到身體前面打不到
      if (plan.ball) {
        const side = Math.sign(plan.ball.x - plan.stand.x) || 1;
        const lat = Math.max(0.45, Math.min(1.0, (plan.ball.x - tx) * side));
        tx = plan.ball.x - side * lat;
      }
      const dx = tx - me.x, dz = tz - me.z, d = Math.hypot(dx, dz);
      move = d < 0.03 ? { x: 0, z: 0 } : { x: (dx / d) * Math.min(1, d * 2.5), z: (dz / d) * Math.min(1, d * 2.5) };
    } else move = raw; // 球不在過來的路上：完全自己跑
  }
  const c = {
    move,
    aim: currentAim(inp),
    dive: false,
    challenge: false,
  };
  // 手機：球太遠、跑不到擊球位置時，滑了就自動飛撲（2026-11-30 撲救改自動，往下滑改成切球）
  const s = pendingShots.shift();
  if (s?.gesture && needDive()) c.dive = true;
  else Object.assign(c, resolveShot(s));
  // 手機發球：時機到了才揮（點得太晚就馬上揮）
  if (game.phase !== 'toss' && game.phase !== 'serve') autoServe = null;
  else if (autoServe && !c.shot && game.tossTime >= autoServe.at) { c.shot = autoServe.shot; c.pace = autoServe.pace; autoServe = null; }
  while (pendingActions.length) {
    const a = pendingActions.shift();
    if (a === 'dive') c.dive = true;
    if (a === 'challenge') c.challenge = true;
  }
  return c;
}

const IDLE = { move: { x: 0, z: 0 }, aim: { x: 0, y: 0 }, shot: null, dive: false, challenge: false };

// 來回球的時機提示：用自動跑位算好的擊球點和時間，算出「離最佳放開時間還有幾秒」
// 手機的擊球時機條（畫面下方，跟發球一樣）：指針往右走，走到綠色時放開手指最好
// 地上的時機圈從後面看是扁的，手機小螢幕上不好判斷，所以多一條
const RALLY_METER = { span: 1.1, lead: 0.8 }; // 整條 = 1.1 秒；指針在 0.8 秒前從最左邊出發
{
  const m = $('rally-meter'), pct = (t) => `${(100 * t) / RALLY_METER.span}%`;
  const half = PERFECT_TIMING * PLAYER.timingWindow * 1.6;
  m.querySelector('.zone').style.left = pct(RALLY_METER.lead - half);
  m.querySelector('.zone').style.width = pct(2 * half);
  m.querySelector('.late').style.left = pct(RALLY_METER.lead + half);
  m.querySelector('.late').style.right = '0';
  m.querySelector('.caption').textContent = STR.serveMeter;
  $('smash-cue').textContent = STR.smashCue;
}
let rallyMeterHold = 0;
function updateRallyMeter(cue, on) {
  const m = $('rally-meter'), marker = m.querySelector('.marker');
  // 網前的高球：亮「SMASH」，往上滑就是殺球
  const plan = assist?.plan;
  const smash = on && !!cue && !!plan?.ball && plan.ball.y > PLAYER.smashFrom && Math.abs(game.players.near.pos.z) < PLAYER.smashZone;
  $('smash-cue').classList.toggle('show', smash);
  if (on && cue && cue.remaining < RALLY_METER.lead && cue.remaining > -0.3) {
    const t = RALLY_METER.lead - cue.remaining;
    marker.style.left = `${(100 * Math.min(t, RALLY_METER.span)) / RALLY_METER.span}%`;
    m.classList.add('show');
    rallyMeterHold = 0.5;
  } else if (rallyMeterHold > 0) {
    // 放開（揮拍）後指針停在放的位置一下，看得出早還是晚
    rallyMeterHold -= 1 / 60;
    if (rallyMeterHold <= 0) m.classList.remove('show');
  } else m.classList.remove('show');
}

function timingCue() {
  if (!settings.timingCue || !settings.moveAssist) return null;
  if (nearAI || game.phase !== 'rally' || game.rally.lastHitter !== 'far' || game.rally.result) return null;
  const plan = assist.plan;
  if (!plan || plan.leave || !plan.ball || game.players.near.swing || game.players.near.dive) return null;
  const remaining = plan.t - PLAYER.swingLead - game.time;
  return { x: plan.ball.x, z: plan.ball.z, remaining, perfect: PERFECT_TIMING * PLAYER.timingWindow };
}

// 手勢的字：來回中照球路；發球時往上滑 = Power、先下再上 = Spin
let servingLabels = null;
let controlsLive = null;
function updateButtonLabels() {
  // 轉播字卡只在發球前、兩分之間出現；一開始來回就收起來，不擋比賽
  // （啟動時 game 還沒建立：要先檢查，不然整個 main.js 在載入時就中斷）
  if (game?.phase === 'rally' && tvTimer) { hideTvCard(); tvTimer = 0; }
  // 球種盤、搖桿只在用得到的時候出現（來回中、對方發球時）；自己發球、兩分之間藏起來，不蓋住畫面
  // 練習的發球機餵球空檔（feed）也算：教學「跑位」那一步要推搖桿（2026-12-02）
  const live = mode === 'playing' && (game.phase === 'rally' || game.phase === 'feed' || ((game.phase === 'serve' || game.phase === 'toss') && game.server === 'far'));
  if (live !== controlsLive) { controlsLive = live; document.body.classList.toggle('controls-live', live); }
  const serving = mode === 'playing' && servingNow();
  // 發球按鈕：輪到自己發球、還沒拋球時出現
  // 接發站位按鈕：對方發球、還沒拋球時出現
  document.body.classList.toggle('return-ready', mode === 'playing' && game.server === 'far' && game.phase === 'serve' && !game.practice);
  if (app === 'tutorial' && coachTargets.length) placeCoachHand();
  const ready = serving && game.phase === 'serve';
  if (ready !== document.body.classList.contains('serve-ready')) {
    document.body.classList.toggle('serve-ready', ready);
    if (ready) serveAimMarker(); // 換發球區：外角／T 點的標示跟著換
  }
  if (serving === servingLabels) return;
  servingLabels = serving;
  document.body.classList.toggle('serving', serving);
  Object.assign(gestureLabels, serving
    ? { topspin: STR.serves.power, slice: STR.serves.spin, drop: STR.serves.spin, lob: STR.serves.power, flat: STR.serves.power, power: STR.serves.power, auto: '', dive: '' }
    : { ...STR.shots, power: STR.gestureHeavy, smart: STR.gestureSmart, auto: STR.gestureAuto, dive: STR.dive });
}
updateButtonLabels();

// ---------- 手機發球按鈕（2026-12-01）----------
// 強力／旋轉：當成發球手勢放進佇列（resolveShot 一樣處理：拋球＋自動在最好的時機揮拍）
// 落點（2026-12-02 使用者：要能調整落點、發出犀利的球）：左邊一個小發球區，拖曳圓點到任何位置（左右＋深淺）；
// 上 = 發深（靠發球線）、下 = 靠網；兩邊標外角／T 點（照這一分發哪一區）。最短只到一半深（SERVE_PAD_SHORT），再短強力發球會慢到 160 km/h 以下
const SERVE_PAD_SHORT = -0.5;
{
  const box = $('serve-buttons');
  const B = STR.serveButtons;
  const pad = box.querySelector('.aim-box');
  const dot = pad.querySelector('.dot');
  pad.querySelector('.aim-title').textContent = B.aim;
  box.querySelector('.aim-hint').textContent = B.hint;
  pad.querySelector('.lbl.c').textContent = B.body;
  box.querySelector('.power b').textContent = B.power;
  box.querySelector('.power small').textContent = B.powerSub;
  box.querySelector('.spin b').textContent = B.spin;
  box.querySelector('.spin small').textContent = B.spinSub;
  box.querySelector('.spin').dataset.tag = B.secondTag;
  // 外角在哪一邊：發球區在中線左邊 → 左邊是外角（serveAim.x 正 = 發球者右邊）
  const wideSign = () => Math.sign((game?.rally?.serveBox?.x0 ?? 0) + (game?.rally?.serveBox?.x1 ?? 0)) || -1;
  const markAim = () => {
    // 第二發：提醒再失誤就輸這一分，旋轉發球亮起來
    const second = game?.serveNumber === 2;
    box.classList.toggle('second', second);
    box.querySelector('.aim-hint').textContent = second ? B.second : B.hint;
    const w = wideSign();
    pad.querySelector('.lbl.l').textContent = w < 0 ? B.wide : B.t;
    pad.querySelector('.lbl.r').textContent = w < 0 ? B.t : B.wide;
    pad.classList.toggle('t-left', w > 0);
    const y = Math.max(SERVE_PAD_SHORT, serveAim.y);
    dot.style.left = `${((serveAim.x + 1) / 2) * 100}%`;
    dot.style.top = `${((1 - y) / (1 - SERVE_PAD_SHORT)) * 100}%`;
    // 靠線多近（0 ~ 1）：圓點變色提醒風險
    dot.classList.toggle('risky', Math.abs(serveAim.x) > 0.78);
  };
  const aimAt = (e) => {
    const r = pad.getBoundingClientRect();
    const fx = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    const fy = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
    serveAim.x = fx * 2 - 1;
    serveAim.y = 1 - fy * (1 - SERVE_PAD_SHORT);
    markAim();
  };
  let dragging = null;
  pad.addEventListener('pointermove', (e) => { if (e.pointerId === dragging) { e.preventDefault(); aimAt(e); } });
  const stop = (e) => { if (e.pointerId === dragging) dragging = null; };
  pad.addEventListener('pointerup', stop);
  pad.addEventListener('pointercancel', stop);
  box.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    hideTvCard(); // 開始操作就收起開賽字卡
    if (!servingNow() || game.phase !== 'serve') return;
    if (pad.contains(e.target)) {
      dragging = e.pointerId;
      aimAt(e);
      try { pad.setPointerCapture(e.pointerId); } catch { /* 手指已經放開就不用抓 */ }
      return;
    }
    const b = e.target.closest('button');
    if (!b) return;
    const power = b.dataset.serve === 'power';
    pendingShots.push({ gesture: true, type: power ? 'topspin' : 'auto', power, serveAim: null });
    b.classList.add('hit');
    setTimeout(() => b.classList.remove('hit'), 200);
  });
  serveAimMarker = markAim;
}

// 接發球站位（2026-12-02）：對方發球前畫面下方出現「站前／標準／站後」，選了會記住（settings.returnStance）
// 站前：早一點打到球、對方回球時間少，但重砲發球比較來不及；站後：時間多，回球比較慢
{
  const box = $('return-buttons');
  box.querySelector('span').textContent = STR.returnStance.title;
  const btns = box.querySelectorAll('button');
  const mark = () => btns.forEach((b) => b.classList.toggle('on', b.dataset.stance === settings.returnStance));
  btns.forEach((b) => { b.textContent = STR.returnStance[b.dataset.stance]; });
  box.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    hideTvCard();
    const b = e.target.closest('button');
    if (!b || !RETURN_STANCE_IDS.includes(b.dataset.stance)) return;
    settings.returnStance = b.dataset.stance;
    saveSettings(settings);
    if (game) game.players.near.returnBack = RETURN_STANCE[settings.returnStance];
    mark();
  });
  mark();
}

// ---------- 精彩重播：Ace 和 Winner 用慢動作重播最後幾秒 ----------
const REPLAY = { before: 3.2, after: 0.3, speed: 0.4, delay: 700 };
let recorder = [];
let replayPending = null;
let replay = null;
let skipReplay = false;
let highlights = createHighlights();
let lastServeSpeed = 0; // 這一分發球的球速 km/h（挑精彩球用）
addEventListener('pointerdown', () => { if (mode === 'replay') skipReplay = true; });
addEventListener('keydown', () => { if (mode === 'replay') skipReplay = true; });

const snapPlayer = (p) => ({
  side: p.side, entry: p.entry, stats: p.stats,
  pos: { ...p.pos }, vel: { ...p.vel },
  swing: p.swing && { ...p.swing },
  dive: p.dive && { ...p.dive, dir: { ...p.dive.dir } },
});

// 記下這一刻畫面需要的東西（不含預測、提示），重播時拿來畫
function record() {
  const g = game;
  recorder.push({
    time: g.time, phase: g.phase, phaseTime: g.phaseTime, tossTime: g.tossTime, server: g.server,
    ball: { p: { ...g.ball.p }, v: { ...g.ball.v } },
    players: { near: snapPlayer(g.players.near), far: snapPlayer(g.players.far) },
    rally: { lastHitter: g.rally?.lastHitter, bounces: g.rally?.bounces, result: null, serveBox: g.rally?.serveBox },
    prediction: null, hawkeye: null, pending: null, match: g.match, practice: null,
  });
  while (recorder.length && recorder[0].time < g.time - REPLAY.before - 1) recorder.shift();
}

function startReplay() {
  const end = replayPending.end;
  const frames = recorder.filter((f) => f.time >= end - REPLAY.before && f.time <= end + REPLAY.after);
  replayPending = null;
  if (frames.length < 10) return;
  replay = { frames, t: frames[0].time, i: 0 };
  skipReplay = false;
  setMode('replay');
}

function updateReplay(dt) {
  replay.t += dt * REPLAY.speed;
  while (replay.i < replay.frames.length - 1 && replay.frames[replay.i + 1].time <= replay.t) replay.i++;
  const done = skipReplay || replay.t >= replay.frames[replay.frames.length - 1].time;
  if (done) {
    replay = null;
    setMode('playing');
    return null;
  }
  return replay.frames[replay.i];
}

// 每個遊戲事件：記數據、練習計數、教學進度
function handleEvents(events) {
  // 教學「跑位」那一步：推了搖桿（humanControl 記下來）當成一個事件
  if (stickNudged) { stickNudged = false; events = [...events, { type: 'stick' }]; }
  for (const e of events) {
    if ((app === 'match' || app === 'tournament') && settings.umpireVoice) {
      if (e.type === 'rallyEnd') voice.say(rallyCall(e), outVolume());
      // 主審：發球超時
      if (e.type === 'timeViolation') voice.say(e.penalty === 'warning' ? `Time violation. Warning, ${game.players[e.side].entry.name}` : 'Time violation. First serve fault', outVolume());
      if (e.type === 'point') {
        // 這一分之後同一批事件裡的 game / set / match 一起看，報最重要的那個
        const rest = events.slice(events.indexOf(e) + 1).filter((x) => ['game', 'set', 'match'].includes(x.type));
        const names = { near: game.players.near.entry.name, far: game.players.far.entry.name };
        voice.say(scoreCall(game.match, rest, names, game.server), outVolume());
      }
    }
    if (app === 'match' || app === 'tournament') {
      if (e.type === 'hit' && e.serve) lastServeSpeed = e.speed * 3.6;
      // 擊球震動（Android 才有；iPhone 的瀏覽器不支援 vibrate）
      if (e.type === 'hit' && e.side === 'near' && !nearAI) { try { navigator.vibrate?.(e.timing === 'perfect' ? [18, 40, 18] : 14); } catch { /* 不支援就算了 */ } }
      if (e.type === 'rallyEnd' && shouldReplay(highlights, e, { serveSpeed: lastServeSpeed, pressure: pressurePoint(game.match) }) && settings.replays && !nearAI) {
        replayPending = { at: performance.now() + REPLAY.delay, end: game.time };
      }
      if (e.type === 'serveReady') {
        const pp = pressurePoint(game.match);
        startPoint(matchStats, { server: e.server, serveNumber: e.serveNumber, breakPointFor: pp && pp.type === 'breakPoint' ? pp.side : null });
      }
      recordEvent(matchStats, e);
      // 換邊休息：一坐下就出本場數據字卡（跟 Game 的提示錯開一點）；休息結束、開始來回就收
      if (e.type === 'changeover') setTimeout(() => { if (mode === 'playing' && game.phase === 'changeover') showTvCard(statsCard(), 6); }, 1300);
    }
    if (e.type === 'practiceResult' && (app === 'practice' || app === 'tutorial')) {
      if (app === 'practice') {
        practiceCount.shots++;
        if (e.good) practiceCount.good++;
        updatePracticeHud();
      }
      hud.practiceResult(e);
    }
    if (app === 'tutorial') {
      const before = tutorial.done;
      if (tutorialEvent(tutorial, e)) {
        hud.flash(STR.coachStepDone);
        if (tutorial.finished) { toMenu(); return; }
        applyTutorialStep();
        return; // 換了新的練習，剩下的事件屬於舊的那一局
      }
      if (tutorial.done !== before) renderCoach();
    }
  }
}

// 一個時間步：跟畫面更新無關的部分（主迴圈和測試用的快轉共用）
function tick(inp) {
  const human = nearAI ? aiControl(nearAI, game) : humanControl(inp);
  // 練習和教學時遠端是發球機，不用電腦操作
  const far = game.practice ? IDLE : aiControl(ai, game);
  // 這一分是不是關鍵分（得分後觀眾反應比較大）；要在計分之前看
  const pressure = (app === 'match' || app === 'tournament') && !!pressurePoint(game.match);
  stepGame(game, { near: human, far });
  if (mode === 'playing' && !muteSounds) sound.onEvents(game.events, { pressure });
  if (mode === 'playing') {
    hud.consume(game.events);
    handleEvents(game.events);
  }
  view.onEvents(game.events);
  game.events.length = 0;
}

// 網址加 ?debug：提供快轉，一次跑完幾分鐘的遊戲（測試用，正常遊玩不會出現）
if (new URLSearchParams(location.search).has('debug')) {
  window.__tennis = {
    sound,
    timeScale: 1, // 慢動作檢查動作用（0 = 停住）
    stopWhen: null, // (game) => true 時停在那一格
    get game() { return game; },
    get autoQuality() { return autoQuality; },
    // 馬上重播最近 3 秒（檢查重播鏡頭用）
    replayNow() { replayPending = { at: performance.now(), end: game.time }; },
    fastForward(seconds) {
      const idleInput = { move: { x: 0, y: 0 }, shots: [], actions: [] };
      muteSounds = true;
      for (let i = 0; i < seconds / DT && mode === 'playing'; i++) {
        tick(idleInput);
        if (playingApp() && game.phase === 'matchOver') { showMatchOver(); break; }
      }
      muteSounds = false;
      return { mode, phase: game.phase };
    },
  };
}

function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;

  const inp = input.read();
  document.body.dataset.device = input.device;
  if (inp.actions.includes('pause') && (mode === 'playing' || mode === 'paused')) {
    setMode(mode === 'playing' ? 'paused' : 'playing');
  }

  const running = mode === 'playing' || mode === 'menu';
  // 觀眾背景聲：比賽中才有；來回中安靜，分與分之間比較吵
  const matchLike = app === 'match' || app === 'tournament';
  const quiet = game.phase === 'rally' || game.phase === 'toss' || game.phase === 'serve';
  // 發球和來回中觀眾完全安靜（2026-11-30 使用者：打球期間不要有觀眾聲，跟真的比賽一樣）；分與分之間才有聲音
  sound.crowd(matchLike && (mode === 'playing' || mode === 'replay') ? (quiet ? 0 : 0.7) : 0);
  // 自動畫質：太卡就降一級（隱藏分頁時不會跑 requestAnimationFrame，不會誤判）
  if (autoQuality && running) {
    const next = sampleFrame(autoQuality, dt);
    if (next) {
      console.info(`畫質自動調為 ${next}（平均 ${autoQuality.lastFps?.toFixed(1)} fps）`);
      // 降級馬上換（已經太卡了）；升級等到兩分之間的空檔才換，換的那一下就算頓一下也不會在擊球時
      if (TIERS.indexOf(next) > TIERS.indexOf(view.quality)) view.setQuality(next);
      else pendingTier = next;
    }
  }
  if (pendingTier && (mode !== 'playing' || !['rally', 'toss'].includes(game.phase))) {
    view.setQuality(pendingTier);
    pendingTier = null;
  }
  if (mode === 'playing' && !nearAI) updateServeAim(inp, dt);
  if (mode === 'playing') {
    pendingShots.push(...inp.shots);
    pendingActions.push(...inp.actions.filter((a) => a !== 'pause'));
  }
  if (running) {
    acc += dt * (window.__tennis?.timeScale ?? 1);
    while (acc >= DT) {
      acc -= DT;
      tick(inp);
      // 開發用：條件成立的那一格就停住（檢查擊球瞬間的動作）
      if (window.__tennis?.stopWhen?.(game)) { window.__tennis.timeScale = 0; window.__tennis.stopWhen = null; acc = 0; break; }
    }
    // 主選單背景的電腦對打打完就重開一場
    if (mode === 'menu' && game.phase === 'matchOver') newGame({ background: true });
    if (mode === 'playing' && playingApp() && game.phase === 'matchOver') showMatchOver();
  } else {
    acc = 0;
  }

  if (mode === 'playing' && (app === 'match' || app === 'tournament')) record();
  if (mode === 'playing' && replayPending && performance.now() >= replayPending.at) startReplay();
  if (mode === 'replay') {
    const f = updateReplay(dt);
    if (f) {
      // 重播進度（0 ~ 1）和主角（打最後一拍的人），render 用來切鏡頭
      const first = replay.frames[0], last = replay.frames[replay.frames.length - 1];
      view.render(f, { replay: true, replayK: (replay.t - first.time) / Math.max(0.01, last.time - first.time), replayHero: last.rally.lastHitter || 'near', landingRing: false, reachRing: false });
      requestAnimationFrame(frame);
      return;
    }
  }

  // 正在畫面上滑（來回中）：對面場地先顯示會打到哪
  const pv = input.preview;
  let shotPreview = settings.shotPreview && (mode === 'playing' || mode === 'paused') && pv && pv.type !== 'auto' && !servingNow() ? pv : null;
  if (shotPreview?.type === 'smart') shotPreview = { ...shotPreview, type: smartShot() };
  const cue = timingCue();
  const touch = input.device === 'touch';
  view.render(game, {
    aim: currentAim(inp), shotPreview, timingCue: cue,
    // 手機自動跑位，擊球範圍圈用不到，不畫（畫面比較乾淨）
    landingRing: settings.landingRing, reachRing: settings.reachRing && !touch,
  });
  updateRallyMeter(cue, touch && mode === 'playing');
  if (mode !== 'menu') hud.update(game, input.device, dt);
  updateButtonLabels();
  requestAnimationFrame(frame);
}
// 所有東西都準備好之後才開主選單（上面宣告的變數都要先存在）
toMenu();
firstRunCheck();
requestAnimationFrame(frame);
