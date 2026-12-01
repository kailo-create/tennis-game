// 座標系統（單位：公尺）
// x：左右（從近端球員往網子看，右邊是 +x）
// y：高度
// z：球場長邊，網子在 z = 0，近端（玩家）在 z > 0，遠端在 z < 0

export const COURT = {
  halfLength: 11.885,
  singlesHalfWidth: 4.115,
  doublesHalfWidth: 5.485,
  serviceLine: 6.4,
  // 線寬：底線最寬 10 cm，其他 5 cm。線畫在界內，線的外緣就是邊界；中線跨在正中間
  baselineWidth: 0.1,
  lineWidth: 0.05,
  netCenterHeight: 0.914,
  netPostHeight: 1.07,
  netPostX: 6.4,
};

export const GRAVITY = 9.81;

// 物理和預測共用同一個時間步長，預測才會跟實際飛行一致
export const DT = 1 / 240;

export const BALL = {
  radius: 0.033,
  // 空氣阻力係數：0.5 * 空氣密度 * 阻力係數 * 截面積 / 質量
  dragK: 0.0195,
};

// 場地：restitution = 彈起高度比例，friction = 落地後水平速度保留比例
export const SURFACES = {
  hard: { name: 'hard', restitution: 0.78, friction: 0.72 },
  clay: { name: 'clay', restitution: 0.82, friction: 0.62 },
  grass: { name: 'grass', restitution: 0.66, friction: 0.82 },
  // 比較快的硬地（都市夜賽）
  hardFast: { name: 'hardFast', restitution: 0.75, friction: 0.78 },
};

// 球路
// clearance：過網時球比網子高多少
// magnus：旋轉造成的額外垂直加速度（負的往下壓，正的往上飄）
// bounce：旋轉對彈跳的影響
// depth：預設落點離網多遠
// scatter：落點的隨機誤差（公尺）
// maxSpeed：球速上限（m/s），超過就把弧線拉高
export const SHOTS = {
  // 2026-12-01 使用者：整體球速太慢——抽球、平擊、殺球都加快（過網低一點、上旋更強把球往下拉）
  flat: { clearance: 0.36, magnus: -1.5, bounce: { e: 0, f: 0.02 }, depth: 9.6, scatter: 0.5, maxSpeed: 52 },
  topspin: { clearance: 0.95, magnus: -10, bounce: { e: 0.05, f: 0.06 }, depth: 9.4, scatter: 0.38, maxSpeed: 48 },
  slice: { clearance: 0.5, magnus: 2.5, bounce: { e: -0.12, f: -0.06 }, depth: 9.0, scatter: 0.45, maxSpeed: 36 },
  lob: { clearance: 4.5, magnus: -3, bounce: { e: 0.02, f: 0.02 }, depth: 10.0, scatter: 0.6, maxSpeed: 24 },
  // 小球（Drop Shot，2026-11-30 使用者要「突然掉小球」）：輕輕切過網、落在網前 2～3 m、反彈又低又短
  drop: { clearance: 0.5, magnus: 3, bounce: { e: -0.3, f: -0.18 }, depth: 3.4, scatter: 0.45, maxSpeed: 17 },
  // 高壓殺球：網前遇到高球時自動變成這種（不用另外按鍵）
  smash: { clearance: 0.35, magnus: -2, bounce: { e: 0.04, f: 0.05 }, depth: 8.8, scatter: 0.45, maxSpeed: 55 },
};

export const SHOT_TYPES = ['flat', 'topspin', 'slice', 'lob'];

export const PLAYER = {
  maxSpeed: 6.2,
  accel: 28,
  swingSpeedFactor: 0.35, // 揮拍時移動速度打折
  baselineZ: 12.4,
  netLimit: 0.6, // 不能比這更靠近網子
  maxX: 9,
  maxZ: 18,
  // 按下擊球鍵後多久球拍碰到球
  swingLead: 0.12,
  // 碰球時間點往後還能容許多久（球晚一點進入範圍也算打到）
  contactWindow: 0.3,
  swingDuration: 0.45,
  // 擊球範圍：front = 球在球員前方多遠，lateral = 球在球員側邊多遠
  idealFront: 0.55,
  // 時機誤差換算：碰球比理想時間早或晚幾秒算最差（用時間算，球快球慢一樣公平）
  timingWindow: 0.2,
  frontMin: -2.2,
  frontMax: 1.9,
  lateralMax: 1.6,
  reachMax: 1.75,
  heightMin: 0.08,
  heightMax: 2.6,
  // 高壓殺球：離網 smashZone 公尺以內，球在 smashFrom 以上、smashMax 以下都打得到，而且會變成 Smash
  smashZone: 8,
  smashFrom: 2.5,
  smashMax: 3.4,
  // 揮拍時自動往理想擊球位置微調（每秒最多幾公尺、總共最多幾公尺）
  assistSpeed: 2.5,
  assistMax: 0.5,
};

// 撲救：往球的方向飛撲 duration 秒，之後趴在地上 recover 秒才能動
// 飛撲時擊球範圍變大，碰到球就自動用 Slice 救回去，但球速打折、準度變差
export const DIVE = {
  speed: 8.5,
  duration: 0.4,
  recover: 0.8,
  frontMin: -1.2,
  frontMax: 2.4,
  lateralMax: 2.4,
  reachMax: 2.6,
  heightMax: 1.9,
  speedFactor: 0.7,
  stretch: 1.2,
};

// 發球
// 拋球：從 tossHeight 高度以 tossVy 往上拋
// lead：按下擊球鍵後多久碰到球
// idealAfterApex：最高點後多久擊球最好
// window：時機誤差多少秒算最差
// minHitHeight：球低於這個高度就打不到（算發球失誤）
export const SERVE = {
  tossHeight: 1.5,
  tossVy: 5.0, // 拋球頂點約 2.8 m：球員跳起來、手臂伸直剛好碰得到（太高的話畫面上球拍碰不到球）
  lead: 0.16,
  idealAfterApex: 0.06,
  window: 0.45,
  minHitHeight: 1.9,
  regrabHeight: 1.1,
  serverX: 0.6,
  serverZ: 12.2,
  receiverX: 2.5,
  receiverZ: 12.9,
  // 瞄準範圍：預設深度、最深、最淺（離網公尺），左右最靠線留多少
  boxDepth: 5.6,
  aimDeep: 6.25,
  aimShort: 3.6,
  aimSideMargin: 0.15,
  // 發球前推方向鍵時，瞄準點移動速度（每秒走完整個範圍的幾倍）
  aimSpeed: 1.3,
};

// 發球兩種：Power = 強力快速球，Spin = 帶旋轉、會轉彎的變化球
// scatter：時機完美時的落點誤差（公尺）；timingScatter：時機最差時再多加的誤差
// sideAcc：側旋造成的左右加速度（往發球者的左邊彎），落地後也會往旁邊竄
export const SERVES = {
  // 2026-12-01 使用者：要發得出 250 km/h 的感覺——強力發球過網壓低、上限 72 m/s（約 260 km/h）
  power: { clearance: 0.1, magnus: -3, bounce: { e: 0, f: 0.05 }, scatter: 0.12, timingScatter: 1.1, maxSpeed: 72, sideAcc: 0 },
  spin: { clearance: 0.55, magnus: -7, bounce: { e: -0.02, f: 0.02 }, scatter: 0.08, timingScatter: 0.7, maxSpeed: 52, sideAcc: 6.5 },
};
export const SERVE_TYPES = ['power', 'spin'];
// 擊球鍵對應的發球：J / I → Power，K / L → Spin
export const SERVE_KEY = { flat: 'power', lob: 'power', topspin: 'spin', slice: 'spin' };

// 線審：落點離線 closeMargin 公尺以內的球，有 errorRate 的機率判錯
export const LINE_JUDGE = { closeMargin: 0.05, errorRate: 0.2 };

// Hawk-Eye 挑戰次數；落點離線 maxMargin 公尺以內的判決才能 Challenge（明顯的球不跳提示）
export const CHALLENGES = { perSet: 3, tiebreakBonus: 1, maxMargin: 0.3 };

// 比賽長度：setsToWin = 贏幾盤，gamesToWin = 一盤贏幾局，tiebreakAt = 幾比幾進 Tiebreak
export const MATCH_FORMATS = {
  oneGame: { setsToWin: 1, gamesToWin: 1, tiebreakAt: null },
  set3: { setsToWin: 1, gamesToWin: 3, tiebreakAt: 2 },
  set6: { setsToWin: 1, gamesToWin: 6, tiebreakAt: 6 },
  bestOf3: { setsToWin: 2, gamesToWin: 6, tiebreakAt: 6 },
};
export const FORMAT_IDS = ['oneGame', 'set3', 'set6', 'bestOf3'];

// 擊球時機：|tval| 小於這個值算完美
export const PERFECT_TIMING = 0.25;
// 時機最差時，球會被拉成斜線或推成直線最多幾公尺（方向主要由玩家瞄準決定，這個不要太大）
// 強力球：球速快一點、球比較平，但時機誤差的影響放大（出界、掛網的機會變多）
// 觸控：在畫面上往上快甩；鍵盤：按住強力鍵再按擊球鍵；手把：按住 LT（hold 已不用）
export const POWER_SHOT = { speed: 1.12, clearance: 0.8, timing: 1.6, hold: 0.35, types: ['flat', 'topspin', 'slice'] };
export const TIMING_SHIFT = 0.8;
// 時機不好時的失誤：depth = 深淺誤差放大倍數；從 |時機| > netFrom 開始可能掛網，net = 掛網程度
export const SHOT_ERROR = { depth: 7, netFrom: 0.25, net: 2.2 };

// 電腦共用設定（跟難度有關的在 roster.js 的 DIFFICULTY）
export const AI = {
  serveDelay: 2.4, // 發球前先拍球三下（render.js BOUNCE：0.5 秒後開始、一下 0.55 秒），拍完再拋
  recoverZ: 12.6,
  // 玩家移動輔助的反應時間
  assistReaction: 0.05,
  // 接發球的反應時間倍數
  returnReact: 0.3,
  // 上網：網前站多近、離網多近以內可以截擊
  netZ: 3.2,
  volleyZone: 6.5,
};

export const POINT_OVER_DELAY = 1.8;
// 練習模式：發球機每球之間等多久、這一球結束後多久換下一球
// feedLateral / feedHeight：餵球的人擊球點在他右邊多遠、多高
export const PRACTICE = { feedDelay: 1.1, nextDelay: 0.9, feedLateral: 0.7, feedHeight: 0.9 };
// 你可以 Challenge 時，多給一點時間決定
export const CHALLENGE_WINDOW = 3.0;
export const AI_CHALLENGE_DELAY = 0.7;
export const HAWKEYE_TIME = 3.2;

// 鏡頭：height = 高度，back = 在網子後方多遠，lookZ = 看向球場哪個位置，fov = 上下視角（度）
export const CAMERA = {
  landscape: { height: 5.2, back: 21, lookY: 0.6, lookZ: -1, fov: 50 },
  // shiftUp：直拿時畫面往上推多少（螢幕高度的比例），留空間給下方的球種盤、提示和時機條（0.06 → 0.16：球種盤會蓋到自己的球員）
  portrait: { height: 9.5, back: 19.5, lookY: 0, lookZ: 1, minFov: 63, shiftUp: 0.13 }, // minFov 63：比較寬扁的手機（SE）上下也看得夠，構圖跟一般尺寸一樣
};

// 發球計時器（2026-11-30 使用者：照真的規則）：每一分的第一發前有 25 秒（從這一分開始、球員走回定位就開始算）
// 拋球就停；時間到還沒拋：這場比賽第一次警告，之後每次失去一發（第一發算 Fault，第二發就是 Double Fault）
// 練習、教學不計時
export const SERVE_CLOCK = { seconds: 25 };

// 換邊休息（2026-11-30）：奇數局換邊時走到場邊的椅子坐下（搶七中途換邊、每盤第一局後不坐，照真的規則）
// 休息 duration 秒（真的是 90 秒，遊戲縮短），玩家按任何擊球鍵／點一下就跳過；bench = 椅子的位置（scenery.js 球員休息區）
export const CHANGEOVER = { duration: 8, bench: { x: -9.6, z: 1.6, seat: 0.48 }, minSkip: 0.8 };

// 擦汗（2026-11-30）：6 拍以上的來回之後，每個人約一半機率先走到底線後角落的毛巾架擦臉（wipe 秒），再走回定位
// box = 毛巾架的位置（x 照自己那一邊的右後角，z = 底線後；scenery.js 擺毛巾架）
// 接發球站位（2026-12-02）：站前 = 早一點打到、對方回球時間少，但重砲發球比較來不及；站後 = 時間多、回球比較慢（公尺，正 = 往後）
export const RETURN_STANCE = { front: -1.5, normal: 0, back: 3.0 };
export const RETURN_STANCE_IDS = ['front', 'normal', 'back'];
// 接發球回球：站前 = 搶攻（球平、快，時機要準）；站後 = 穩接（球高、慢，時機寬鬆）
export const RETURN_SHOT = { front: { speed: 1.1, clearance: 0.78, timing: 1.3 }, back: { speed: 0.95, clearance: 1.25, timing: 0.8 } };
export const TOWEL = { minHits: 6, chance: 0, // 2026-11-30 使用者：不用擦汗動畫（chance 0 = 關掉，毛巾架照樣擺著）
  wipe: 1.3, box: { x: 6.3, z: 17.2 } };
