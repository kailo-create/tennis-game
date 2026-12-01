// 畫質分級：high / medium / low；設定裡選 auto 時依裝置挑一級，玩的時候太卡就自動降一級
// 不碰 Three.js，實際套用在 render.js 的 setQuality
export const QUALITY_IDS = ['auto', 'high', 'medium', 'low'];
export const TIERS = ['high', 'medium', 'low'];

// 每一級的內容（render.js 照這個套用）
export const QUALITY = {
  // post = 後製（環境光遮蔽＋調色＋FXAA，js/post.js）：改用 FXAA 後實測只多花約 1 fps，高、中都開；低關掉
  // pixels = 畫面最多畫幾個像素（百萬）：解析度倍數照畫面大小算（pixelRatioFor），手機螢幕小可以畫得很清楚、電腦大螢幕不會太吃效能
  // （以前固定倍數：高 1.5 倍；電腦 Retina 2 倍時實測太慢，iPhone 3 倍螢幕上又太糊）
  high: { pixels: 2.4, shadows: true, shadowSize: 4096, crowd: 1, post: true, people: true },
  medium: { pixels: 1.7, shadows: true, shadowSize: 2048, crowd: 0.9, post: true, people: true },
  // 低：手機預設；people = 主審、線審、球童用寫實人物（低畫質用簡單人偶，省 12 個蒙皮人物）
  // 低畫質也有影子（2026-11-29 使用者覺得手機太粗糙）：只算球場附近（shadowNear），1024 就夠清楚，看台的屋簷影子沒有
  low: { pixels: 1.0, shadows: true, shadowSize: 1024, shadowNear: true, crowd: 0.45, post: false, people: false },
};

// 解析度倍數：讓 寬 × 高 × 倍數² 不超過這一級的像素上限；最少 1 倍，最多到螢幕本身的倍數（再高看不出來）
export function pixelRatioFor(tier, width, height, deviceRatio = 1) {
  const r = Math.sqrt((QUALITY[tier].pixels * 1e6) / Math.max(1, width * height));
  return Math.max(1, Math.min(deviceRatio, 3, r));
}

// 自動模式的第一級：觸控裝置（手機、平板）先用低（2026-11-28 使用者回報 iPhone 很卡；自動只降不升，從低開始最保險，想要好一點可在設定手動選），電腦用高
export function initialTier({ touch = false, cores = 8 } = {}) {
  if (touch) return 'low';
  if (cores <= 2) return 'medium';
  return 'high';
}

// 量每一格的時間，平均太慢就降一級；一直很順就升一級（手機從低開始，跑得動就升上去，2026-11-29）
// 降過一次之後就不再升（避免畫面在兩級之間一直跳）
// sample(dt) 回傳新的等級，沒有要換時回傳 null
// hitch：超過這麼久的單一格算「卡一下」（載入素材、編譯 shader），不算進平均；但一直卡就還是算慢
// strikes：連續幾個 window 都太慢才降（剛開始畫面暖機時會慢個幾秒，不要誤判）
// fastFps／upStrikes：連續 upStrikes 個 window 都至少 fastFps 才升一級
export const AUTO = { window: 3, slowFps: 45, skip: 1, hitch: 0.08, strikes: 2, fastFps: 55, upStrikes: 3 };

export function createAutoQuality(tier) {
  return { tier, time: 0, frames: 0, hitches: 0, slow: 0, fast: 0, ceiling: false, skip: AUTO.skip };
}

export function sampleFrame(q, dt) {
  // 剛開始（或剛換等級）的頭一秒不算：載入、編譯 shader 會卡一下
  if (q.skip > 0) {
    q.skip -= dt;
    return null;
  }
  if (dt > AUTO.hitch) {
    q.hitches++;
    if (q.hitches < 10) return null;
  }
  q.time += dt;
  q.frames++;
  if (q.time < AUTO.window) return null;
  const fps = q.frames / q.time;
  q.lastFps = fps;
  q.time = 0;
  q.frames = 0;
  q.hitches = 0;
  const i = TIERS.indexOf(q.tier);
  if (fps >= AUTO.fastFps && i > 0 && !q.ceiling) {
    q.slow = 0;
    if (++q.fast < AUTO.upStrikes) return null;
    q.fast = 0;
    q.tier = TIERS[i - 1];
    q.skip = AUTO.skip + 2; // 升級後要編譯新的 shader，多等一下再量
    return q.tier;
  }
  q.fast = 0;
  if (fps >= AUTO.slowFps || i === TIERS.length - 1) { q.slow = 0; return null; }
  if (++q.slow < AUTO.strikes) return null;
  q.slow = 0;
  q.ceiling = true;
  q.tier = TIERS[i + 1];
  q.skip = AUTO.skip;
  return q.tier;
}
