/**
 * OP.GG 风格英雄攻略（真实当前版本数据）前后端共享类型与纯函数工具。
 *
 * 严格零 Node / Electron 依赖 —— main / preload / renderer 三个目标共用。
 */

export type GuideLane = 'top' | 'jungle' | 'mid' | 'bottom' | 'support';

export const GUIDE_LANES: GuideLane[] = ['top', 'jungle', 'mid', 'bottom', 'support'];

export const GUIDE_LANE_LABELS: Record<GuideLane, string> = {
  top: '上路',
  jungle: '打野',
  mid: '中路',
  bottom: '下路',
  support: '辅助'
};

export const FLASH_SPELL_ID = 4;

export type SkillKey = 'Q' | 'W' | 'E' | 'R';

export interface SummonerSpellMeta {
  id: number;
  key: string;
  name: string;
  description: string;
}

export const SUMMONER_SPELL_META: Record<number, SummonerSpellMeta> = {
  1: { id: 1, key: 'SummonerBoost', name: '净化', description: '移除身上所有限制效果与召唤师技能减益' },
  3: { id: 3, key: 'SummonerExhaust', name: '虚弱', description: '虚弱敌方目标英雄，降低移速和造成伤害' },
  4: { id: 4, key: 'SummonerFlash', name: '闪现', description: '朝鼠标指针方向瞬间传送一小段距离' },
  6: { id: 6, key: 'SummonerHaste', name: '幽灵疾步', description: '获得高额移动速度加成并无视单位碰撞' },
  7: { id: 7, key: 'SummonerHeal', name: '治疗术', description: '回复自身与一名友军生命值并获得短暂加速' },
  11: { id: 11, key: 'SummonerSmite', name: '惩戒', description: '对目标野怪或小兵造成真实伤害' },
  12: { id: 12, key: 'SummonerTeleport', name: '传送', description: '引导后传送至友方防御塔、守卫或小兵处' },
  13: { id: 13, key: 'SummonerMana', name: '清晰术', description: '为自身与附近友军回复法力值' },
  14: { id: 14, key: 'SummonerDot', name: '引燃', description: '引燃目标敌方英雄，造成持续真实伤害并施加重伤' },
  21: { id: 21, key: 'SummonerBarrier', name: '屏障', description: '为自身提供短暂高额护盾' },
  32: { id: 32, key: 'SummonerSnowball', name: '标记', description: '极地大乱斗雪球，命中后可再次施放冲向目标' }
};

export interface GuideSpellPair {
  spellIds: [number, number];
  /** 0~100 百分比数值，例如 47.62 */
  winRate: number;
  /** 0~100 百分比数值，例如 78.01 */
  pickRate: number;
  games: number;
}

export interface GuideRunePage {
  id: string;
  primaryStyleId: number;
  subStyleId: number;
  keystoneId: number;
  /** 完整 9 颗 Riot 符文 ID（基石 + 3 主系 + 2 副系 + 3 碎片） */
  selectedPerkIds: number[];
  /** 0~100 百分比 */
  winRate: number;
  /** 0~100 百分比 */
  pickRate: number;
  games: number;
}

export interface GuideSkillOrder {
  /** 主副加点顺序，例如 ['Q', 'E', 'W'] */
  priority: SkillKey[];
  /** 1~15 级逐级加点序列 */
  levels: SkillKey[];
  /** 0~100 百分比 */
  winRate: number;
  /** 0~100 百分比 */
  pickRate: number;
  games: number;
}

export interface GuideItemEntry {
  itemId: number;
  name: string;
  iconUrl: string;
  price?: number;
  description?: string;
}

export interface GuideItemBuild {
  items: GuideItemEntry[];
  /** 0~100 百分比 */
  winRate: number;
  /** 0~100 百分比 */
  pickRate: number;
  games: number;
}

export interface GuideMatchup {
  championId: number;
  championName: string;
  iconUrl: string;
  /** 0~100 百分比（当前英雄对阵该敌方英雄时的胜率） */
  winRate: number;
  games: number;
  order: number;
}

export interface GuideLaneData {
  lane: GuideLane;
  /** 0~100 百分比 */
  winRate: number;
  /** 0~100 百分比 */
  pickRate: number;
  /** 0~100 百分比 */
  banRate: number;
  /** 分路强度梯队 1~5（0 = 未知） */
  tier: number;
  /** 分路综合排名（0 = 未知） */
  laneRank: number;
  /** 该英雄在此分路的登场占比 0~100 */
  laneShare: number;
  spells: GuideSpellPair[];
  runePages: GuideRunePage[];
  skillOrders: GuideSkillOrder[];
  starterItems: GuideItemBuild[];
  boots: GuideItemBuild[];
  coreBuilds: GuideItemBuild[];
  situationalItems: GuideItemEntry[];
  /** 好打（优势对位） */
  favorableMatchups: GuideMatchup[];
  /** 难打（劣势对位） */
  unfavorableMatchups: GuideMatchup[];
}

export interface ChampionGuideResult {
  championId: number;
  championName: string;
  championTitle: string;
  championIconUrl: string;
  gameVersion: string;
  updatedAt: string;
  defaultLane: GuideLane;
  availableLanes: GuideLane[];
  lanes: Partial<Record<GuideLane, GuideLaneData>>;
  /** 非召唤师峡谷模式（如大乱斗）回退到峡谷数据时为 true */
  isSrFallback?: boolean;
}

export interface GuideChampionOption {
  id: number;
  name: string;
  title: string;
  alias: string;
  iconUrl: string;
  lanes: GuideLane[];
}

export interface GuideTierListEntry {
  championId: number;
  championName: string;
  championTitle: string;
  iconUrl: string;
  lane: GuideLane;
  /** 分路强度排位（1 起） */
  rank: number;
  /** 分路梯队 1~5（T1~T5） */
  tier: number;
  /** 排名变化（正数上升，负数下降，0 无变化） */
  rankDelta: number;
  /** 0~100 百分比 */
  winRate: number;
  /** 0~100 百分比 */
  pickRate: number;
  /** 0~100 百分比 */
  banRate: number;
}

export interface GuideTierListResult {
  gameVersion: string;
  updatedAt: string;
  lanes: Record<GuideLane, GuideTierListEntry[]>;
}

/** 按分路内排位百分位计算 T1~T5 梯队（0-based index）。 */
export function computeTierFromRank(rankIndex: number, total: number): number {
  if (total <= 0) return 3;
  const pct = (rankIndex + 1) / total;
  if (pct <= 0.15) return 1;
  if (pct <= 0.35) return 2;
  if (pct <= 0.6) return 3;
  if (pct <= 0.82) return 4;
  return 5;
}

export interface RuneTooltipMeta {
  id: number;
  name: string;
  shortDesc: string;
  longDesc: string;
  iconUrl: string;
}

export interface RuneTreeLayout {
  id: number;
  name: string;
  iconUrl: string;
  /** 固定 4 行：第 0 行为基石，第 1~3 行为普通符文 */
  slots: number[][];
}

export interface RuneCatalog {
  trees: RuneTreeLayout[];
  /** 固定 3×3 属性碎片矩阵 */
  statShardRows: number[][];
  runes: Record<number, RuneTooltipMeta>;
}

export interface ApplyRunePagePayload {
  championName: string;
  /** 基石符文中文名（如「余震」「征服者」），用于命名符文页 */
  keystoneName?: string;
  primaryStyleId: number;
  subStyleId: number;
  selectedPerkIds: number[];
}

export interface ApplyRunePageResult {
  ok: boolean;
  pageName?: string;
  error?: string;
}

export interface ApplySpellsPayload {
  spellIds: [number, number];
}

export interface ApplySpellsResult {
  ok: boolean;
  spell1Id?: number;
  spell2Id?: number;
  error?: string;
}

/** 16.23 默认 5 大符文系结构（LCU 未连接时的内置兜底）。 */
export const DEFAULT_RUNE_TREES: RuneTreeLayout[] = [
  {
    id: 8000,
    name: '精密',
    iconUrl: 'lcuicon://perk/8000.png',
    slots: [
      [8005, 8008, 8021, 8010],
      [9101, 9111, 8009],
      [9104, 9105, 9103],
      [8014, 8017, 8299]
    ]
  },
  {
    id: 8100,
    name: '主宰',
    iconUrl: 'lcuicon://perk/8100.png',
    slots: [
      [8112, 8128, 9923],
      [8126, 8139, 8143],
      [8137, 8140, 8141],
      [8135, 8105, 8106]
    ]
  },
  {
    id: 8200,
    name: '巫术',
    iconUrl: 'lcuicon://perk/8200.png',
    slots: [
      [8214, 8229, 8230, 8992],
      [8224, 8226, 8275],
      [8210, 8234, 8233],
      [8237, 8232, 8236]
    ]
  },
  {
    id: 8400,
    name: '坚决',
    iconUrl: 'lcuicon://perk/8400.png',
    slots: [
      [8437, 8439, 8465],
      [8446, 8463, 8401],
      [8429, 8444, 8473],
      [8451, 8453, 8242]
    ]
  },
  {
    id: 8300,
    name: '启迪',
    iconUrl: 'lcuicon://perk/8300.png',
    slots: [
      [8351, 8360, 8369],
      [8306, 8304, 8321],
      [8313, 8352, 8345],
      [8347, 8410, 8316]
    ]
  }
];

/** 当前赛季 3×3 属性碎片矩阵（进攻 / 灵活 / 防御）。 */
export const DEFAULT_STAT_SHARD_ROWS: number[][] = [
  [5008, 5005, 5007],
  [5008, 5010, 5001],
  [5011, 5013, 5001]
];

export const RUNE_STYLE_NAME_TO_ID: Record<string, number> = {
  精密: 8000,
  主宰: 8100,
  巫术: 8200,
  启迪: 8300,
  坚决: 8400
};

/** 将 LCU / 前端各种位置别名归一化为攻略分路枚举。 */
export function normalizeRoleToGuideLane(role: string | null | undefined): GuideLane | null {
  const key = (role ?? '').trim().toLowerCase();
  if (!key) return null;
  if (key === 'top' || key === '上路' || key === '上单') return 'top';
  if (key === 'jungle' || key === 'jug' || key === 'jg' || key === '打野') return 'jungle';
  if (key === 'middle' || key === 'mid' || key === '中路' || key === '中单') return 'mid';
  if (key === 'bottom' || key === 'bot' || key === 'adc' || key === '下路' || key === '射手') {
    return 'bottom';
  }
  if (key === 'utility' || key === 'support' || key === 'sup' || key === '辅助') return 'support';
  return null;
}

export function guideLaneLabel(lane: GuideLane): string {
  return GUIDE_LANE_LABELS[lane] ?? lane;
}

/** 万分比数值（腾讯攻略 JSON 的 4762 = 47.62%）转 0~100 百分数。 */
export function bpToPercent(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n) / 100;
}

export function formatGuidePercent(pct: number): string {
  if (!Number.isFinite(pct) || pct <= 0) return '—';
  return `${pct.toFixed(2)}%`;
}

export function formatGamesCount(games: number): string {
  if (!Number.isFinite(games) || games <= 0) return '0 局';
  return `${Math.round(games).toLocaleString('en-US')} 局`;
}

/**
 * 保留玩家闪现 D/F 键位习惯：
 * - 若目标组合不含闪现(4)，保持原顺序；
 * - 若玩家当前 F 键（spell2Id）是闪现，则把闪现放第 2 位；
 * - 否则（D 键是闪现或都没带闪现），把闪现放第 1 位。
 */
export function resolveFlashOrder(
  pair: [number, number],
  currentSpell1Id: number,
  currentSpell2Id: number
): [number, number] {
  const [a, b] = pair;
  if (a !== FLASH_SPELL_ID && b !== FLASH_SPELL_ID) {
    return [a, b];
  }
  const other = a === FLASH_SPELL_ID ? b : a;
  if (currentSpell2Id === FLASH_SPELL_ID && currentSpell1Id !== FLASH_SPELL_ID) {
    return [other, FLASH_SPELL_ID];
  }
  return [FLASH_SPELL_ID, other];
}

/** 从符文树结构里反推某颗符文所属的主/副系 ID（8000~8400）。 */
export function inferStyleIdFromPerkId(
  perkId: number,
  trees: RuneTreeLayout[] = DEFAULT_RUNE_TREES
): number {
  for (const tree of trees) {
    for (const slot of tree.slots) {
      if (slot.includes(perkId)) return tree.id;
    }
  }
  // 按 Riot ID 区间兜底
  if (perkId >= 8000 && perkId < 8100) return 8000;
  if (perkId >= 9100 && perkId < 9200) return 8000;
  if (perkId === 8299) return 8000;
  if ((perkId >= 8100 && perkId < 8200) || perkId === 9923) return 8100;
  if ((perkId >= 8200 && perkId < 8300) || perkId === 8992) return 8200;
  if (perkId >= 8300 && perkId < 8400) return 8300;
  if (perkId === 8410) return 8300;
  if (perkId >= 8400 && perkId < 8500) return 8400;
  return 8000;
}

/** 清洗 Riot / 腾讯静态数据里的富文本标签与占位符，输出干净中文提示文本。 */
export function stripLolHtml(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(?:li|p|div)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/%i:[^%]+%/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** 将腾讯攻略技能编号（1=Q, 2=W, 3=E, 4=R）转为技能键位。 */
export function skillNumToKey(raw: string | number): SkillKey | null {
  const n = Number(raw);
  if (n === 1) return 'Q';
  if (n === 2) return 'W';
  if (n === 3) return 'E';
  if (n === 4) return 'R';
  return null;
}
