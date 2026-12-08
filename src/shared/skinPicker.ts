/**
 * 选人阶段「已有皮肤推荐 / 一键装备」的跨进程类型与纯排序逻辑。
 *
 * ⚠️ **这个文件不许 import 任何东西** —— main / preload / renderer 三个构建目标都引用它。
 */

/** 主进程 → 渲染进程的选皮状态推送频道。 */
export const SKIN_PICKER_CHANNEL = 'match:skin-picker';

/** 副窗口切换标签页的推送频道。 */
export const SECONDARY_WINDOW_TAB_CHANNEL = 'settlement:tab';

/** 副窗口折叠态(Mini 悬浮球 ↔ 完整卡片)变化的推送频道。 */
export const SECONDARY_WINDOW_COLLAPSED_CHANNEL = 'settlement:collapsed';

/** 副窗口请求唤醒主窗口并打开 AI Key 配置弹窗的推送频道。 */
export const OPEN_LLM_CONFIG_CHANNEL = 'llm:open-config-modal';

/** 副窗口请求唤醒主窗口并跳转开黑大厅的推送频道。 */
export const OPEN_LOBBY_CHANNEL = 'lobby:open-main-window';

/** 副窗口请求唤醒主窗口并直接打开皮肤图鉴/评分弹窗的推送频道。 */
export const OPEN_SKIN_REVIEW_CHANNEL = 'sync:open-skin-review';

export type SecondaryWindowTab =
  | 'lobby-prep'
  | 'ally-scout'
  | 'hero-guide'
  | 'ai-recommend'
  | 'skin-picker'
  | 'in-game'
  | 'settlement';

export interface SkinPickerPrefs {
  /** 锁定英雄时是否自动帮客户端切到评分最高的已拥有皮肤(默认关闭)。 */
  autoEquipBest: boolean;
}

export interface SkinPickerItem {
  /** 游戏内皮肤 ID (= championId * 1000 + index),也是 LCU 换皮接口入参。 */
  riotSkinId: number;
  /** 站内皮肤 ID (t_skin.id); null = 站内目录未收录。 */
  catalogId: number | null;
  name: string;
  rarity: string | null;
  iconUrl: string | null;
  splashUrl: string | null;
  /** 是否英雄默认皮肤 (riotSkinId % 1000 === 0)。 */
  isDefault: boolean;
  /** 客户端当前是否正选中这款皮肤。 */
  selected: boolean;
  /** 是否本英雄当前推荐的最高分皮肤。 */
  recommended: boolean;
  /** 社区综合评分(后端 1~5 分制,界面用 toTen 换算 10 分制); null = 暂无评分。 */
  avgScore: number | null;
  /** 社区评分人数。 */
  totalCount: number;
  avgHandFeel: number | null;
  avgArtwork: number | null;
  avgModel: number | null;
  avgMockery: number | null;
  /** 我自己给这款皮肤打的四维均分(1~5 分制); null = 我没打过。 */
  myAvgScore: number | null;
  /** 社区精选短评摘录(优先给 #1 最高推荐皮肤展示); null/undefined = 暂无短评。 */
  topComment?: string | null;
}

export interface SkinPickerSnapshot {
  /** 当前是否在选人阶段且已选出英雄。 */
  active: boolean;
  /** 英雄是否已锁定(锁定后才能稳定换皮,也会触发自动弹出/自动装备)。 */
  locked: boolean;
  championId: number;
  championName: string;
  championIconUrl: string | null;
  /** 客户端当前选中的游戏内皮肤 ID; 0 = 未知。 */
  selectedSkinId: number;
  /** 若本次触发了自动装备,记下自动装备的皮肤 ID; null = 未自动装备。 */
  autoEquippedSkinId: number | null;
  /** 按社区评分降序排列的已拥有皮肤列表。 */
  skins: SkinPickerItem[];
  loading: boolean;
  /** 是否已登录小程序同步账号(未登录无法拉取社区评分)。 */
  loggedIn: boolean;
  error: string | null;
  updatedAt: number;
}

export interface EquipSkinResult {
  ok: boolean;
  riotSkinId: number;
  message?: string;
}

export function emptySkinPickerSnapshot(): SkinPickerSnapshot {
  return {
    active: false,
    locked: false,
    championId: 0,
    championName: '',
    championIconUrl: null,
    selectedSkinId: 0,
    autoEquippedSkinId: null,
    skins: [],
    loading: false,
    loggedIn: false,
    error: null,
    updatedAt: 0
  };
}

/** 是否有有效的社区评分(至少 1 人评过且有分值)。 */
function hasCommunityRating(item: SkinPickerItem): boolean {
  return item.totalCount > 0 && item.avgScore !== null && Number.isFinite(item.avgScore);
}

/**
 * 按「社区综合评分降序」排列当前英雄已拥有的皮肤,并标出推荐的最高分款:
 *  1. 有社区评分的排在无评分前面,按 avgScore 降序;
 *  2. 评分相同时,按评分人数 totalCount 降序;
 *  3. 都没有社区评分时:有个人评分的优先(按 myAvgScore 降序),其次非默认皮肤排在默认皮肤前;
 *  4. 其余按 riotSkinId 升序保持稳定顺序。
 *
 * 推荐标记规则:
 *  - 优先标排序第一且拥有社区评分的皮肤(优先非默认皮肤,若只有默认皮肤有分则标默认皮肤);
 *  - 若全部皮肤都没有社区评分,则标第一款非默认已拥有皮肤;
 *  - 若玩家只有默认皮肤且无评分,不标推荐(避免无意义自动切默认皮)。
 */
export function sortAndMarkSkinPickerItems(items: SkinPickerItem[]): SkinPickerItem[] {
  const sorted = [...items].sort((a, b) => {
    const aHas = hasCommunityRating(a);
    const bHas = hasCommunityRating(b);
    if (aHas !== bHas) return aHas ? -1 : 1;
    if (aHas && bHas) {
      const scoreDiff = (b.avgScore as number) - (a.avgScore as number);
      if (Math.abs(scoreDiff) > 1e-6) return scoreDiff;
      const countDiff = b.totalCount - a.totalCount;
      if (countDiff !== 0) return countDiff;
    }

    const aMine = a.myAvgScore !== null && Number.isFinite(a.myAvgScore);
    const bMine = b.myAvgScore !== null && Number.isFinite(b.myAvgScore);
    if (aMine !== bMine) return aMine ? -1 : 1;
    if (aMine && bMine) {
      const myDiff = (b.myAvgScore as number) - (a.myAvgScore as number);
      if (Math.abs(myDiff) > 1e-6) return myDiff;
    }

    if (a.isDefault !== b.isDefault) return a.isDefault ? 1 : -1;
    return a.riotSkinId - b.riotSkinId;
  });

  const best = pickBestSkinItem(sorted);
  const bestId = best?.riotSkinId ?? null;
  return sorted.map((item) => ({
    ...item,
    recommended: bestId !== null && item.riotSkinId === bestId
  }));
}

/** 从已排序列表里挑出推荐装备的那一款。 */
export function pickBestSkinItem(sorted: SkinPickerItem[]): SkinPickerItem | null {
  if (sorted.length === 0) return null;
  const topRatedNonDefault = sorted.find((s) => !s.isDefault && hasCommunityRating(s));
  if (topRatedNonDefault) return topRatedNonDefault;
  const topRatedAny = sorted.find((s) => hasCommunityRating(s));
  if (topRatedAny) return topRatedAny;
  const topMyRatedNonDefault = sorted.find((s) => !s.isDefault && s.myAvgScore !== null);
  if (topMyRatedNonDefault) return topMyRatedNonDefault;
  const firstNonDefault = sorted.find((s) => !s.isDefault);
  return firstNonDefault ?? null;
}
