/**
 * 段位徽章：纯矢量海克斯风格段位纹章（SVG Data URI），零网络延迟、任意尺寸锐利。
 *
 * 按英雄联盟十档段位（黑铁 → 王者）分别设计独特的护翼轮廓、金属渐变与中央切面晶核，
 * 不再使用生硬的字母占位；小段位（IV / III / II / I）以底部徽记光点数量体现进阶层次。
 *
 * 主进程和渲染进程共用，放在 shared 且不依赖 Node Buffer（使用 browser/Node 通用的 btoa）。
 */

interface TierTheme {
  /** 外金属亮面 / 中间面 / 暗面 */
  metalLight: string;
  metalMid: string;
  metalDark: string;
  /** 护翼主色与高光 */
  wingLight: string;
  wingDark: string;
  /** 中央切面晶核高光 / 主色 / 暗影 */
  gemBright: string;
  gemMid: string;
  gemDark: string;
  /** 描边与细饰线 */
  rim: string;
  /** 造型级别：0=黑铁/青铜 1=白银/黄金 2=铂金/翡翠 3=钻石 4=大师/宗师/王者 */
  ornament: 0 | 1 | 2 | 3 | 4;
}

const TIER_THEMES: Record<string, TierTheme> = {
  IRON: {
    metalLight: '#8e8a92',
    metalMid: '#555158',
    metalDark: '#262428',
    wingLight: '#6b676f',
    wingDark: '#333036',
    gemBright: '#b5b0ba',
    gemMid: '#6e6a73',
    gemDark: '#2c2930',
    rim: '#a6a1ab',
    ornament: 0
  },
  BRONZE: {
    metalLight: '#d99862',
    metalMid: '#9a5a2c',
    metalDark: '#47250e',
    wingLight: '#bd7640',
    wingDark: '#592e12',
    gemBright: '#ffcb8c',
    gemMid: '#c87236',
    gemDark: '#5a280a',
    rim: '#e8ad76',
    ornament: 0
  },
  SILVER: {
    metalLight: '#e3edf5',
    metalMid: '#8fa3b5',
    metalDark: '#3c4b59',
    wingLight: '#bfd0de',
    wingDark: '#4c5f70',
    gemBright: '#d6f2ff',
    gemMid: '#7cb5d1',
    gemDark: '#2c5166',
    rim: '#eef6fc',
    ornament: 1
  },
  GOLD: {
    metalLight: '#ffe794',
    metalMid: '#cfa03c',
    metalDark: '#69460e',
    wingLight: '#f5cc62',
    wingDark: '#855a14',
    gemBright: '#fff6c2',
    gemMid: '#f0b83a',
    gemDark: '#7d4d08',
    rim: '#fff0ad',
    ornament: 1
  },
  PLATINUM: {
    metalLight: '#a6f2e8',
    metalMid: '#3caea3',
    metalDark: '#124a46',
    wingLight: '#69d9cc',
    wingDark: '#185e58',
    gemBright: '#d4fff9',
    gemMid: '#2dc7b8',
    gemDark: '#0b544e',
    rim: '#bdf7ef',
    ornament: 2
  },
  EMERALD: {
    metalLight: '#f5d982',
    metalMid: '#b58d35',
    metalDark: '#104a33',
    wingLight: '#3ce08c',
    wingDark: '#0c5938',
    gemBright: '#b5ffd9',
    gemMid: '#1fd178',
    gemDark: '#074d2c',
    rim: '#75f5b3',
    ornament: 2
  },
  DIAMOND: {
    metalLight: '#d4ebff',
    metalMid: '#5a94e8',
    metalDark: '#18326b',
    wingLight: '#8ac2ff',
    wingDark: '#224794',
    gemBright: '#edf7ff',
    gemMid: '#66b2ff',
    gemDark: '#1a4294',
    rim: '#d4ecff',
    ornament: 3
  },
  MASTER: {
    metalLight: '#f3d285',
    metalMid: '#a158d9',
    metalDark: '#3c1261',
    wingLight: '#cf7aff',
    wingDark: '#521982',
    gemBright: '#fae0ff',
    gemMid: '#c45cff',
    gemDark: '#4d0e7d',
    rim: '#f5d68e',
    ornament: 4
  },
  GRANDMASTER: {
    metalLight: '#f5cf7a',
    metalMid: '#c4313b',
    metalDark: '#4a0d13',
    wingLight: '#ff5e66',
    wingDark: '#6e141c',
    gemBright: '#ffc7c9',
    gemMid: '#f03a47',
    gemDark: '#660c13',
    rim: '#ff969b',
    ornament: 4
  },
  CHALLENGER: {
    metalLight: '#fff0a6',
    metalMid: '#d9a432',
    metalDark: '#69450b',
    wingLight: '#ffe07d',
    wingDark: '#8c5d11',
    gemBright: '#c7fbff',
    gemMid: '#32d2f2',
    gemDark: '#0c5a78',
    rim: '#fff4bd',
    ornament: 4
  }
};

/** 罗马小段位映射到底部徽记光点数量（IV→1, III→2, II→3, I→4），段位越高越耀眼。 */
const DIVISION_PIPS: Record<string, number> = {
  IV: 1,
  III: 2,
  II: 3,
  I: 4
};

function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

/** 根据造型级别绘制护翼与冠饰，体现从黑铁到王者的视觉层级。 */
function renderWingsAndCrown(ornament: TierTheme['ornament'], rim: string): string {
  if (ornament === 0) {
    // 黑铁/青铜：厚重锻造肩甲
    return (
      `<path d="M16 32 L4 24 L8 46 L18 54 Z" fill="url(#wg)" stroke="${rim}" stroke-width="1.6" stroke-linejoin="round"/>` +
      `<path d="M84 32 L96 24 L92 46 L82 54 Z" fill="url(#wg)" stroke="${rim}" stroke-width="1.6" stroke-linejoin="round"/>` +
      `<path d="M40 16 L50 8 L60 16 Z" fill="url(#mg)" stroke="${rim}" stroke-width="1.4" stroke-linejoin="round"/>`
    );
  }
  if (ornament === 1) {
    // 白银/黄金：双层展翼 + 尖冠
    return (
      `<path d="M20 26 L4 18 L12 36 L6 42 L20 56 Z" fill="url(#wg)" stroke="${rim}" stroke-width="1.6" stroke-linejoin="round"/>` +
      `<path d="M80 26 L96 18 L88 36 L94 42 L80 56 Z" fill="url(#wg)" stroke="${rim}" stroke-width="1.6" stroke-linejoin="round"/>` +
      `<path d="M36 17 L50 5 L64 17 L50 13 Z" fill="url(#mg)" stroke="${rim}" stroke-width="1.5" stroke-linejoin="round"/>`
    );
  }
  if (ornament === 2) {
    // 铂金/翡翠：流线羽翼 + 三尖冠冕
    return (
      `<path d="M22 24 L3 14 L12 31 L4 37 L15 48 L22 58 Z" fill="url(#wg)" stroke="${rim}" stroke-width="1.6" stroke-linejoin="round"/>` +
      `<path d="M78 24 L97 14 L88 31 L96 37 L85 48 L78 58 Z" fill="url(#wg)" stroke="${rim}" stroke-width="1.6" stroke-linejoin="round"/>` +
      `<path d="M31 18 L38 8 L45 15 L50 4 L55 15 L62 8 L69 18 Z" fill="url(#mg)" stroke="${rim}" stroke-width="1.5" stroke-linejoin="round"/>`
    );
  }
  if (ornament === 3) {
    // 钻石：棱晶翼刃 + 双锋王冠
    return (
      `<path d="M23 22 L2 10 L14 29 L3 36 L14 46 L9 54 L24 62 Z" fill="url(#wg)" stroke="${rim}" stroke-width="1.6" stroke-linejoin="round"/>` +
      `<path d="M77 22 L98 10 L86 29 L97 36 L86 46 L91 54 L76 62 Z" fill="url(#wg)" stroke="${rim}" stroke-width="1.6" stroke-linejoin="round"/>` +
      `<path d="M30 18 L36 6 L44 14 L50 2 L56 14 L64 6 L70 18 L50 14 Z" fill="url(#mg)" stroke="${rim}" stroke-width="1.5" stroke-linejoin="round"/>`
    );
  }
  // 大师/宗师/王者：大展翅羽翼 + 光环冠冕
  return (
    `<path d="M24 22 L2 8 L13 26 L2 32 L14 43 L6 52 L24 64 Z" fill="url(#wg)" stroke="${rim}" stroke-width="1.6" stroke-linejoin="round"/>` +
    `<path d="M76 22 L98 8 L87 26 L98 32 L86 43 L94 52 L76 64 Z" fill="url(#wg)" stroke="${rim}" stroke-width="1.6" stroke-linejoin="round"/>` +
    `<path d="M26 17 L34 5 L43 13 L50 1 L57 13 L66 5 L74 17 L50 12 Z" fill="url(#mg)" stroke="${rim}" stroke-width="1.6" stroke-linejoin="round"/>` +
    `<circle cx="50" cy="11" r="2.8" fill="url(#gg)"/>`
  );
}

/** 底部小段位切面光点（1~4 颗菱形晶点）。 */
function renderDivisionPips(division: string, color: string): string {
  const count = DIVISION_PIPS[division.toUpperCase().trim()] ?? 0;
  if (count <= 0) return '';
  const spacing = 9;
  const startX = 50 - ((count - 1) * spacing) / 2;
  const y = 78;
  let out = '';
  for (let i = 0; i < count; i += 1) {
    const cx = startX + i * spacing;
    out += `<polygon points="${cx},${y - 3.2} ${cx + 2.8},${y} ${cx},${y + 3.2} ${cx - 2.8},${y}" fill="${color}" stroke="#081018" stroke-width="0.9"/>`;
  }
  return out;
}

export function tierIconDataUrl(tier: string, division = ''): string | null {
  const theme = TIER_THEMES[tier.toUpperCase()];
  if (!theme) return null;

  const wings = renderWingsAndCrown(theme.ornament, theme.rim);
  const pips = renderDivisionPips(division, theme.gemBright);

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">` +
    `<defs>` +
    `<linearGradient id="mg" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0%" stop-color="${theme.metalLight}"/>` +
    `<stop offset="52%" stop-color="${theme.metalMid}"/>` +
    `<stop offset="100%" stop-color="${theme.metalDark}"/>` +
    `</linearGradient>` +
    `<linearGradient id="wg" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0%" stop-color="${theme.wingLight}"/>` +
    `<stop offset="100%" stop-color="${theme.wingDark}"/>` +
    `</linearGradient>` +
    `<linearGradient id="gg" x1="0.2" y1="0" x2="0.8" y2="1">` +
    `<stop offset="0%" stop-color="${theme.gemBright}"/>` +
    `<stop offset="48%" stop-color="${theme.gemMid}"/>` +
    `<stop offset="100%" stop-color="${theme.gemDark}"/>` +
    `</linearGradient>` +
    `</defs>` +
    wings +
    // 主盾体（多边形铠甲轮廓）
    `<path d="M50 13 L79 23 L76 58 L50 93 L24 58 L21 23 Z" fill="url(#mg)" stroke="${theme.rim}" stroke-width="2.2" stroke-linejoin="round"/>` +
    // 内嵌暗色凹槽盾面
    `<path d="M50 20 L72 28 L69.5 55 L50 84 L30.5 55 L28 28 Z" fill="#0b121b" fill-opacity="0.72" stroke="${theme.metalLight}" stroke-opacity="0.45" stroke-width="1.2"/>` +
    // 中央切面晶核（六角棱钻 + 高光切面）
    `<polygon points="50,27 65,45 50,69 35,45" fill="url(#gg)" stroke="${theme.gemBright}" stroke-width="1.5" stroke-linejoin="round"/>` +
    `<polygon points="50,27 65,45 50,47" fill="#ffffff" fill-opacity="0.32"/>` +
    `<polygon points="50,27 35,45 50,47" fill="#ffffff" fill-opacity="0.16"/>` +
    `<polygon points="50,47 65,45 50,69" fill="#000000" fill-opacity="0.22"/>` +
    // 盾面顶部折光棱线
    `<path d="M50 13 L50 25" stroke="${theme.rim}" stroke-opacity="0.65" stroke-width="1.4"/>` +
    pips +
    `</svg>`;

  return `data:image/svg+xml;base64,${toBase64(svg)}`;
}
