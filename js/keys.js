// 鍵盤按鍵設定：每個動作可以綁一個主要按鍵（第一個），預設還有備用按鍵
// 存在瀏覽器裡（localStorage）
const KEY = 'tennis.keys';

export const ACTIONS = ['up', 'down', 'left', 'right', 'lob', 'flat', 'slice', 'topspin', 'drop', 'auto', 'power', 'dive', 'challenge', 'pause'];

export const DEFAULT_KEYS = {
  up: ['KeyW', 'ArrowUp'],
  down: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  lob: ['KeyI'],
  flat: ['KeyJ'],
  slice: ['KeyK'],
  topspin: ['KeyL'],
  drop: ['KeyU'], // 吊網小球（2026-11-30，手機往下輕切一下）
  auto: ['Space'],
  power: ['KeyO'], // 按住再按擊球鍵 = 強力球
  dive: ['ShiftLeft', 'ShiftRight'],
  challenge: ['KeyC'],
  pause: ['Escape', 'KeyP'],
};

const copy = (m) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, v.slice()]));

export function defaultKeys() {
  return copy(DEFAULT_KEYS);
}

export function loadKeys(storage = globalThis.localStorage) {
  const map = defaultKeys();
  try {
    const saved = JSON.parse(storage?.getItem(KEY) || '{}');
    for (const a of ACTIONS) if (Array.isArray(saved[a]) && saved[a].length) map[a] = saved[a].slice();
  } catch { /* 沒存過或壞掉就用預設 */ }
  return map;
}

export function saveKeys(map, storage = globalThis.localStorage) {
  try { storage?.setItem(KEY, JSON.stringify(map)); } catch { /* 不能存就算了 */ }
}

// 把某個動作的主要按鍵換成 code；如果別的動作正在用這個鍵，兩個動作互換按鍵（不會一鍵兩用）
// Esc 固定留給暫停，不能綁到別的動作（避免改到沒辦法暫停）
export const RESERVED = ['Escape'];

// 互換時如果沒有適合的鍵可以給，從這裡挑一個還沒人用的
const SPARE = ['KeyQ', 'KeyE', 'KeyR', 'KeyF', 'KeyG', 'KeyH', 'KeyN', 'KeyM', 'KeyV', 'KeyB', 'KeyX', 'KeyZ'];

function freeKey(map, a, exclude) {
  const used = new Set(ACTIONS.flatMap((x) => map[x]));
  return [...DEFAULT_KEYS[a], ...SPARE].find((c) => !used.has(c) && c !== exclude && !RESERVED.includes(c));
}

export function setKey(map, action, code) {
  if (RESERVED.includes(code) && action !== 'pause') return map;
  const oldPrimary = map[action][0];
  for (const a of ACTIONS) {
    if (a === action || !map[a].includes(code)) continue;
    // 對方拿到我原本的主要鍵；那個鍵是 Esc 或已被占用時，改給一個沒人用的鍵
    const give = !RESERVED.includes(oldPrimary) ? oldPrimary : freeKey(map, a, code);
    map[a] = map[a].map((c) => (c === code ? give : c)).filter((c, i, arr) => c && arr.indexOf(c) === i);
    if (!map[a].length) map[a] = [freeKey(map, a, code)];
  }
  map[action] = [code, ...map[action].slice(1).filter((c) => c !== code)];
  // 互換後仍可能有重複（換過來的鍵剛好是 action 的備用鍵），把重複的從 action 的備用鍵拿掉
  const others = new Set(ACTIONS.filter((a) => a !== action).flatMap((a) => map[a]));
  map[action] = map[action].filter((c, i) => i === 0 || !others.has(c));
  if (!map.pause.includes('Escape')) map.pause.push('Escape');
  return map;
}

// code → 動作
export function buildLookup(map) {
  const lookup = {};
  for (const a of ACTIONS) for (const code of map[a]) lookup[code] = a;
  return lookup;
}

const NAMES = {
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
  Space: '空白鍵', ShiftLeft: '左 Shift', ShiftRight: '右 Shift', Escape: 'Esc', Enter: 'Enter',
  ControlLeft: '左 Ctrl', ControlRight: '右 Ctrl', AltLeft: '左 Alt', AltRight: '右 Alt', Tab: 'Tab',
  Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']',
  Minus: '-', Equal: '=', Backquote: '`', Backslash: '\\',
};

export function keyLabel(code) {
  if (NAMES[code]) return NAMES[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return `數字鍵 ${code.slice(6)}`;
  return code;
}
