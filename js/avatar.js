// 球員小頭像（選單用，2026-12-02 UI 盤點：球員卡看不出長什麼樣）：照 roster 的外觀畫一個 SVG 半身像
// 膚色、髮色、髮型（短髮／馬尾／包頭）、上衣顏色、頭帶／帽子／遮陽帽
const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;

export function avatarSvg(look = {}) {
  const skin = hex(look.skin ?? 0xd9a580), hair = hex(look.hair ?? 0x2a1c12), shirt = hex(look.shirt ?? 0x29a3d6);
  const gear = look.gearColor !== undefined ? hex(look.gearColor) : '#ffffff';
  const style = look.hairStyle || 'short';
  const back = style === 'ponytail' ? `<path d="M44 22 q12 6 8 22 q-4 -8 -10 -12z" fill="${hair}"/>`
    : style === 'bun' ? `<circle cx="32" cy="7" r="6" fill="${hair}"/>` : '';
  const top = `<path d="M18 22 q0 -14 14 -14 q14 0 14 14 q-6 -6 -14 -6 q-8 0 -14 6z" fill="${hair}"/>`;
  const gearSvg = look.gear === 'cap' ? `<path d="M17 20 q1 -12 15 -12 q14 0 15 12z" fill="${gear}"/><rect x="30" y="17" width="24" height="4" rx="2" fill="${gear}"/>`
    : look.gear === 'visor' ? `<rect x="17" y="15" width="30" height="4" rx="2" fill="${gear}"/><rect x="34" y="17" width="18" height="3" rx="1.5" fill="${gear}"/>`
    : look.gear === 'headband' ? `<rect x="17.5" y="15" width="29" height="4" rx="2" fill="${gear}"/>` : '';
  return `<svg viewBox="0 0 64 64" aria-hidden="true">
    <path d="M8 64 q2 -22 24 -22 q22 0 24 22z" fill="${shirt}"/>
    <rect x="28" y="34" width="8" height="10" fill="${skin}"/>
    ${back}<ellipse cx="32" cy="24" rx="13" ry="15" fill="${skin}"/>${top}${gearSvg}
  </svg>`;
}
