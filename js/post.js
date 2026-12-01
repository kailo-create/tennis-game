// 後製：環境光遮蔽（AO，東西交接的地方變暗，畫面才不會「平」）＋調色＋抗鋸齒（FXAA）
// 自己寫的著色器，不用 three.js 的附加程式。低畫質關掉，直接畫到螢幕
import * as THREE from '../vendor/three.module.js';

const FULL_VS = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

// 從深度圖還原觀察空間的位置
const VIEW_POS = `
  uniform sampler2D tDepth; uniform mat4 invProj;
  vec3 viewPos(vec2 uv) {
    float d = texture2D(tDepth, uv).x;
    vec4 c = invProj * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
    return c.xyz / c.w;
  }`;

// AO：在每個點周圍取幾個樣本，看附近有多少東西擋住上方的天光
const AO_FS = `
  varying vec2 vUv;
  uniform vec2 texel; uniform float radius; uniform float projScale; uniform float intensity;
  ${VIEW_POS}
  const int N = 8;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  void main() {
    float d = texture2D(tDepth, vUv).x;
    if (d >= 1.0) { gl_FragColor = vec4(1.0, -1e4, 0.0, 1.0); return; }
    vec3 P = viewPos(vUv);
    // 法線：用左右、上下比較近的那一邊算，物體邊緣才不會亂
    vec3 px = viewPos(vUv + vec2(texel.x, 0.0)) - P, nx = P - viewPos(vUv - vec2(texel.x, 0.0));
    vec3 py = viewPos(vUv + vec2(0.0, texel.y)) - P, ny = P - viewPos(vUv - vec2(0.0, texel.y));
    vec3 dx = abs(px.z) < abs(nx.z) ? px : nx;
    vec3 dy = abs(py.z) < abs(ny.z) ? py : ny;
    vec3 Nrm = normalize(cross(dx, dy));
    float r = radius * projScale / -P.z; // 半徑換算成畫面上的大小
    r = min(r, 0.12);
    float a0 = hash(gl_FragCoord.xy) * 6.2831;
    float occ = 0.0;
    for (int i = 0; i < N; i++) {
      float t = (float(i) + 0.5) / float(N);
      float ang = a0 + t * 6.2831 * 3.0;
      vec2 off = vec2(cos(ang), sin(ang)) * r * t;
      vec3 v = viewPos(vUv + off) - P;
      float len = length(v);
      float fall = 1.0 - smoothstep(radius * 0.5, radius, len);
      occ += max(0.0, dot(Nrm, v) / (len + 1e-4) - 0.18) * fall;
    }
    float ao = clamp(1.0 - intensity * occ / float(N), 0.0, 1.0);
    gl_FragColor = vec4(ao, P.z, 0.0, 1.0);
  }`;

// 模糊 AO（只跟深度差不多的鄰居平均，物體邊緣不會糊掉）；AO 圖的 g = 深度，不用再讀深度圖
const BLUR_FS = `
  varying vec2 vUv;
  uniform sampler2D tAO; uniform vec2 texel;
  void main() {
    vec2 c0 = texture2D(tAO, vUv).xy;
    float sum = 0.0, wsum = 0.0;
    for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) {
      vec2 s = texture2D(tAO, vUv + vec2(float(x), float(y)) * texel * 1.5).xy;
      float w = 1.0 / (1.0 + abs(s.y - c0.y) * 8.0);
      sum += s.x * w; wsum += w;
    }
    gl_FragColor = vec4(vec3(sum / wsum), 1.0);
  }`;

// 合成：抗鋸齒（FXAA）→ 畫面 × AO → 調色（對比、飽和度、亮部暖暗部冷）→ 色調映射 → sRGB
// 不用 MSAA：HDR 畫面做 4x MSAA 在手機、內顯上太慢，FXAA 只多讀 9 次
const FINAL_FS = `
  varying vec2 vUv;
  uniform sampler2D tColor; uniform sampler2D tAO; uniform float aoOn; uniform float showAO;
  uniform float saturation; uniform float contrast; uniform vec3 lift; uniform vec3 gain;
  uniform vec2 texel;
  // 亮度先壓到 0~1 再開根號，接近眼睛看到的明暗（HDR 畫面直接算會漏掉暗處的鋸齒）
  float lum(vec3 c) { float y = dot(c, vec3(0.299, 0.587, 0.114)); return sqrt(y / (1.0 + y)); }
  vec3 fxaa(vec2 uv) {
    vec3 nw = texture2D(tColor, uv + vec2(-1.0, -1.0) * texel).rgb;
    vec3 ne = texture2D(tColor, uv + vec2(1.0, -1.0) * texel).rgb;
    vec3 sw = texture2D(tColor, uv + vec2(-1.0, 1.0) * texel).rgb;
    vec3 se = texture2D(tColor, uv + vec2(1.0, 1.0) * texel).rgb;
    vec3 m = texture2D(tColor, uv).rgb;
    float lNW = lum(nw), lNE = lum(ne), lSW = lum(sw), lSE = lum(se), lM = lum(m);
    float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE)));
    float lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));
    if (lMax - lMin < max(0.03, lMax * 0.1)) return m;
    vec2 dir = vec2(-((lNW + lNE) - (lSW + lSE)), (lNW + lSW) - (lNE + lSE));
    float reduce = max((lNW + lNE + lSW + lSE) * 0.03125, 1.0 / 128.0);
    dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + reduce), -8.0, 8.0) * texel;
    vec3 a = 0.5 * (texture2D(tColor, uv + dir * (1.0 / 3.0 - 0.5)).rgb + texture2D(tColor, uv + dir * (2.0 / 3.0 - 0.5)).rgb);
    vec3 b = a * 0.5 + 0.25 * (texture2D(tColor, uv - dir * 0.5).rgb + texture2D(tColor, uv + dir * 0.5).rgb);
    float lB = lum(b);
    return (lB < lMin || lB > lMax) ? a : b;
  }
  void main() {
    vec4 c = vec4(fxaa(vUv), 1.0);
    float ao = mix(1.0, texture2D(tAO, vUv).x, aoOn);
    vec3 col = mix(c.rgb, vec3(0.5), showAO) * ao;
    float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(vec3(l), col, saturation);
    col = pow(max(col, 0.0) / 0.18, vec3(contrast)) * 0.18;
    col = col * gain + lift * (1.0 - smoothstep(0.0, 0.25, l));
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export function createPost(renderer) {
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  const qScene = new THREE.Scene();
  qScene.add(quad);
  const qCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const depth = new THREE.DepthTexture(1, 1);
  depth.type = THREE.UnsignedIntType;
  const color = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 0, depthTexture: depth });
  const aoRT = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  const blurRT = new THREE.WebGLRenderTarget(1, 1);

  const invProj = { value: new THREE.Matrix4() };
  const shared = { tDepth: { value: depth }, invProj };
  const aoMat = new THREE.ShaderMaterial({
    vertexShader: FULL_VS, fragmentShader: AO_FS, depthTest: false, depthWrite: false,
    uniforms: { ...shared, texel: { value: new THREE.Vector2() }, radius: { value: 1.1 }, projScale: { value: 1 }, intensity: { value: 3.2 } },
  });
  const blurMat = new THREE.ShaderMaterial({
    vertexShader: FULL_VS, fragmentShader: BLUR_FS, depthTest: false, depthWrite: false,
    uniforms: { tAO: { value: aoRT.texture }, texel: { value: new THREE.Vector2() } },
  });
  const finalMat = new THREE.ShaderMaterial({
    vertexShader: FULL_VS, fragmentShader: FINAL_FS, depthTest: false, depthWrite: false,
    uniforms: {
      tColor: { value: color.texture }, tAO: { value: blurRT.texture }, aoOn: { value: 1 }, showAO: { value: 0 },
      texel: { value: new THREE.Vector2() },
      saturation: { value: 0.92 }, contrast: { value: 1.08 },
      lift: { value: new THREE.Vector3(0.0, 0.004, 0.012) }, gain: { value: new THREE.Vector3(1.03, 1.0, 0.96) },
    },
  });
  finalMat.toneMapped = true;

  let enabled = true;
  const pass = (mat, target) => {
    quad.material = mat;
    renderer.setRenderTarget(target);
    renderer.render(qScene, qCam);
  };

  return {
    uniforms: { ao: aoMat.uniforms, final: finalMat.uniforms }, // 開發用：調參數、只看 AO（final.showAO = 1）
    get enabled() { return enabled; },
    set enabled(v) { enabled = v; },
    // 白天、夜晚調色不一樣
    grade({ night }) {
      const u = finalMat.uniforms;
      u.saturation.value = night ? 0.95 : 0.92;
      u.gain.value.set(...(night ? [0.98, 1.0, 1.04] : [1.03, 1.0, 0.96]));
    },
    setSize(w, h, pixelRatio) {
      const W = Math.max(1, Math.floor(w * pixelRatio)), H = Math.max(1, Math.floor(h * pixelRatio));
      color.setSize(W, H);
      finalMat.uniforms.texel.value.set(1 / W, 1 / H);
      // AO 用一半解析度算，省時間
      const aw = Math.max(1, W >> 1), ah = Math.max(1, H >> 1);
      aoRT.setSize(aw, ah);
      blurRT.setSize(aw, ah);
      aoMat.uniforms.texel.value.set(1 / aw, 1 / ah);
      blurMat.uniforms.texel.value.set(1 / aw, 1 / ah);
    },
    // 先把場景所有材質的 shader 編譯好：畫到 color 這張圖上（開後製）和直接畫到螢幕的 shader 版本不一樣，兩種都編
    // 自動畫質換級時才不會邊玩邊編譯、卡一下（2026-11-29 使用者回報「玩一陣子突然卡一下」）
    async compile(scene, camera) {
      const prev = renderer.getRenderTarget();
      try {
        for (const target of [color, null]) {
          renderer.setRenderTarget(target);
          await renderer.compileAsync(scene, camera);
        }
      } finally { renderer.setRenderTarget(prev); }
    },
    render(scene, camera) {
      if (!enabled) {
        renderer.setRenderTarget(null);
        renderer.render(scene, camera);
        return;
      }
      renderer.setRenderTarget(color);
      renderer.render(scene, camera);
      invProj.value.copy(camera.projectionMatrixInverse);
      aoMat.uniforms.projScale.value = camera.projectionMatrix.elements[5] * 0.5;
      if (finalMat.uniforms.aoOn.value > 0) {
        pass(aoMat, aoRT);
        pass(blurMat, blurRT);
      }
      pass(finalMat, null);
    },
  };
}
