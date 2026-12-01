// 新手教學：一步一步做，每一步做到指定的事才進下一步
// practice = 這一步用的練習模式（發球機餵什麼球、餵到哪）；沒有 practice 的是說明頁，按「下一步」繼續
// count(e, progress) = 這個遊戲事件算不算完成一次（progress 可以記額外狀態）
// 鍵盤版說明裡的 {動作} 會換成目前設定的按鍵
export const STEPS = [
  {
    id: 'intro',
    keysOnly: true, // 手機版從「跑位」開始（2026-12-02 UI 盤點：教學縮短）
    title: '歡迎',
    text: {
      touch: '球打過來時，你的球員會自動跑位。你只要決定：打哪種球、往哪打、什麼時候出手。',
      keys: '球打過來時，你的球員會自動跑位。你只要決定：打哪種球、往哪打、什麼時候出手。',
    },
  },
  // 手機教學 6 步（2026-12-02 UI 盤點：以前 12 步太長）：跑位 → 抽球＋時機 → 瞄準 → 換球種 → 發球 → 完成
  // highlight = 要按的地方（發亮＋手指動畫），只有手機用
  {
    id: 'move',
    touchOnly: true,
    title: '跑位',
    text: {
      touch: '球打過來時，球員會自動跑去接。想自己跑，就推左下的搖桿（放開就停）。推搖桿走幾步。',
      keys: '',
    },
    highlight: ['#move-stick'],
    practice: { kind: 'rally', feed: 'topspin', placement: 'forehand' },
    need: 1,
    count: (e) => e.type === 'stick',
  },
  {
    id: 'topspin',
    title: 'Topspin',
    highlight: ['#shot-pad [data-sec="center"]'],
    text: {
      touch: '球過網後，按住右下的「抽球」，下面時機條的指針走到綠色時放開。打 2 球進對面場地。',
      keys: '按 {topspin} 打 Topspin。打 2 球進對面場地。',
    },
    practice: { kind: 'rally', feed: 'topspin', placement: 'forehand' },
    need: 2,
    count: (e) => e.type === 'practiceResult' && e.good && e.hit?.shot === 'topspin',
  },
  {
    id: 'timing',
    keysOnly: true, // 手機在上一步一起教
    title: '時機',
    text: {
      touch: '球快到時，畫面下方出現時機條，指針走到綠色的那一刻放開手指。打出 1 次 Perfect。',
      keys: '球快到時，擊球點會出現兩個圈。外圈縮到跟小圈重疊、變綠的那一刻按鍵。打出 1 次 Perfect。',
    },
    practice: { kind: 'rally', feed: 'topspin', placement: 'forehand' },
    need: 1,
    count: (e) => e.type === 'hit' && e.side === 'near' && !e.serve && e.timing === 'perfect',
  },
  {
    id: 'direction',
    title: '瞄準',
    highlight: ['#shot-pad [data-sec="topspinL"]', '#shot-pad [data-sec="topspinR"]'],
    text: {
      touch: '有 ◀ 的格子打左邊、有 ▶ 的打右邊。按住時對面會先出現落點，可以滑到別格再放開。左右各打進 1 球。',
      keys: '擊球時一起按方向鍵：{left} 打左邊、{right} 打右邊、{up} 打深、{down} 打短。左邊、右邊各打進 1 球。',
    },
    practice: { kind: 'rally', feed: 'topspin', placement: 'random' },
    need: 2,
    // 左右各一球：用 progress 記已經打過哪邊
    count: (e, p) => {
      if (e.type !== 'practiceResult' || !e.good || e.x === undefined) return false;
      const side = e.x < -0.6 ? 'left' : e.x > 0.6 ? 'right' : null;
      if (!side || p.sides?.[side]) return false;
      p.sides = { ...p.sides, [side]: true };
      return true;
    },
  },
  {
    id: 'slice',
    keysOnly: true,
    title: 'Slice',
    text: {
      touch: '球種盤左下、右下是「切球」Slice：球比較低、落地後會往前滑。最下面「吊網」是網前小球。打 1 球 Slice 進場。',
      keys: '按 {slice} 打 Slice：球比較低、落地後會往前滑。打 1 球 Slice 進場。',
    },
    practice: { kind: 'rally', feed: 'slice', placement: 'backhand' },
    need: 1,
    count: (e) => e.type === 'practiceResult' && e.good && e.hit?.shot === 'slice',
  },
  {
    id: 'lob',
    keysOnly: true,
    title: 'Lob',
    text: {
      touch: '球種盤最上面是「高球」Lob：挑過對手頭頂。打 1 球 Lob 進場。',
      keys: '按 {lob} 打 Lob：高高挑過對手頭頂。打 1 球 Lob 進場。',
    },
    practice: { kind: 'rally', feed: 'topspin', placement: 'random' },
    need: 1,
    count: (e) => e.type === 'practiceResult' && e.good && e.hit?.shot === 'lob',
  },
  {
    id: 'flat',
    keysOnly: true, // 手機的快甩是重抽（強力 Topspin），沒有 Flat
    title: 'Flat',
    text: {
      touch: '往上快速甩一下是強力球（Flat）：又平又快，但時機要更準。打 1 球 Flat 進場。',
      keys: '按 {flat} 打 Flat：又平又快，但比較容易出界。打 1 球 Flat 進場。',
    },
    practice: { kind: 'rally', feed: 'slice', placement: 'random' },
    need: 1,
    count: (e) => e.type === 'practiceResult' && e.good && e.hit?.shot === 'flat',
  },
  {
    id: 'auto',
    keysOnly: true,
    title: '自動',
    text: {
      touch: '不知道打什麼？在畫面上點一下，會自動選球路和落點。打 1 球進場。',
      keys: '不知道打什麼？按 {auto}，會自動選球路和落點。打 1 球進場。',
    },
    practice: { kind: 'rally', feed: 'mixed', placement: 'random' },
    need: 1,
    count: (e) => e.type === 'practiceResult' && e.good,
  },
  {
    id: 'dive',
    keysOnly: true,
    title: '撲救',
    text: {
      touch: '球太遠跑不到時，照樣按一下放開，球員會自動飛撲救球。試一次撲救。',
      keys: '球太遠跑不到時，按 {dive} 飛撲救球。試一次撲救。',
    },
    practice: { kind: 'rally', feed: 'topspin', placement: 'wide' },
    need: 1,
    count: (e) => e.type === 'dive' && e.side === 'near',
  },
  {
    id: 'mix',
    touchOnly: true,
    title: '換球種',
    highlight: ['#shot-pad [data-sec="sliceL"]', '#shot-pad [data-sec="sliceR"]', '#shot-pad [data-sec="lob"]', '#shot-pad [data-sec="drop"]'],
    text: {
      touch: '「切球」球低、落地往前滑；最上面「高球」挑過頭頂；最下面「吊網」放小球。用其中一種打進 1 球。',
      keys: '',
    },
    practice: { kind: 'rally', feed: 'topspin', placement: 'random' },
    need: 1,
    count: (e) => e.type === 'practiceResult' && e.good && ['slice', 'lob', 'drop'].includes(e.hit?.shot),
  },
  {
    id: 'serve',
    title: '發球',
    highlight: ['#serve-buttons .aim-box', '#serve-buttons .serve.power'],
    text: {
      touch: '左下的發球區拖曳選落點，再按「強力發球」或「旋轉發球」，拋球、揮拍會自動完成。發 2 球進發球區。',
      keys: '先用方向鍵移動瞄準點。按 {flat}（Power）或 {slice}（Spin）拋球，看下方的時機條，綠色時再按一次。發 2 球進發球區。',
    },
    practice: { kind: 'serve' },
    need: 2,
    count: (e) => e.type === 'practiceResult' && e.kind === 'serve' && e.good,
  },
  {
    id: 'challenge',
    keysOnly: true,
    title: 'Challenge',
    text: {
      touch: '比賽中，貼線的球判決對你不利時，畫面會出現 Challenge 鈕，可以請 Hawk-Eye 重播。每盤 3 次，挑戰成功不扣次數。',
      keys: '比賽中，貼線的球判決對你不利時，可以按 {challenge} 提出 Challenge，請 Hawk-Eye 重播。每盤 3 次，挑戰成功不扣次數。',
    },
  },
  {
    id: 'done',
    title: '完成',
    text: {
      touch: '教學完成！比賽中貼線的球判決對你不利時，可以按 Challenge 請 Hawk-Eye 重播。去打一場吧！',
      keys: '教學完成！去打一場比賽，或到「練習」繼續練。',
    },
  },
];

// touch = 手機：沒辦法自己選 Slice／Lob（球種自動），那兩步跳過
export function createTutorial({ touch = false } = {}) {
  const t = { index: 0, done: 0, progress: {}, finished: false, touch };
  if (skipped(t, STEPS[0])) next(t);
  return t;
}
// 手機跳過 keysOnly、鍵盤跳過 touchOnly
const skipped = (t, step) => (t.touch ? !!step.keysOnly : !!step.touchOnly);
// 這個裝置會走到的步驟（顯示「第幾步／共幾步」）
export const stepsFor = (t) => STEPS.filter((s) => !skipped(t, s));

export const currentStep = (t) => STEPS[t.index];

// 收到遊戲事件：這一步的完成數 +1；做滿就換下一步，回傳 true 代表剛換步
export function tutorialEvent(t, e) {
  const step = currentStep(t);
  if (!step?.count || t.finished) return false;
  if (!step.count(e, t.progress)) return false;
  t.done++;
  if (t.done >= step.need) {
    next(t);
    return true;
  }
  return false;
}

// 說明頁按「下一步」，或練習步驟想跳過
export function next(t) {
  if (t.index >= STEPS.length - 1) {
    t.finished = true;
    return;
  }
  t.index++;
  t.done = 0;
  t.progress = {};
  if (skipped(t, STEPS[t.index])) next(t);
}
