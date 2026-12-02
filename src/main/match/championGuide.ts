import axios from 'axios';
import { app } from 'electron';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { lcuIconUrl } from '../../shared/icons';
import {
  DEFAULT_RUNE_TREES,
  DEFAULT_STAT_SHARD_ROWS,
  GUIDE_LANES,
  RUNE_STYLE_NAME_TO_ID,
  bpToPercent,
  computeTierFromRank,
  inferStyleIdFromPerkId,
  normalizeRoleToGuideLane,
  resolveFlashOrder,
  skillNumToKey,
  stripLolHtml,
  type ApplyRunePagePayload,
  type ApplyRunePageResult,
  type ApplySpellsPayload,
  type ApplySpellsResult,
  type ChampionGuideResult,
  type GuideChampionOption,
  type GuideItemBuild,
  type GuideItemEntry,
  type GuideLane,
  type GuideLaneData,
  type GuideMatchup,
  type GuideRunePage,
  type GuideSkillOrder,
  type GuideSpellPair,
  type GuideTierListEntry,
  type GuideTierListResult,
  type RuneCatalog,
  type RuneTooltipMeta,
  type RuneTreeLayout,
  type SkillKey
} from '../../shared/championGuide';
import {
  createLcuClient,
  getSharedLcuAuth,
  resolveLcuAuthAsync,
  type LcuAuth
} from '../lcu';
import { setChampionAliases, setPerkIconUrls } from './iconMeta';

/**
 * OP.GG 风格英雄攻略主进程服务（直连腾讯官方静态攻略 CDN + 按版本号本地缓存 + LCU 一键写入）。
 *
 * 数据源：
 *  - 分路排行 / 禁用率 / 版本号：https://lol.qq.com/act/lbp/common/guides/guideschampion_rank.js
 *  - 单英雄完整攻略（符文/出装/加点/技能/对位）：https://lol.qq.com/act/lbp/common/guides/champDetail/champDetail_{id}.js
 *  - 静态中文词典与图标（国内免代理秒开）：
 *      - 符文：https://game.gtimg.cn/images/lol/act/img/js/runeList/rune_list.js
 *      - 装备：https://game.gtimg.cn/images/lol/act/img/js/items/items.js
 *      - 英雄：https://game.gtimg.cn/images/lol/act/img/js/heroList/hero_list.js
 */

const TENCENT_RANK_URL = 'https://lol.qq.com/act/lbp/common/guides/guideschampion_rank.js';
const TENCENT_DETAIL_URL = (championId: number): string =>
  `https://lol.qq.com/act/lbp/common/guides/champDetail/champDetail_${championId}.js`;
const GTIMG_RUNE_LIST_URL = 'https://game.gtimg.cn/images/lol/act/img/js/runeList/rune_list.js';
const GTIMG_ITEMS_URL = 'https://game.gtimg.cn/images/lol/act/img/js/items/items.js';
const GTIMG_HERO_LIST_URL = 'https://game.gtimg.cn/images/lol/act/img/js/heroList/hero_list.js';

const HTTP_TIMEOUT_MS = 10_000;
const RANK_TTL_MS = 30 * 60_000;
const DETAIL_TTL_MS = 30 * 60_000;
const STATIC_CATALOG_TTL_MS = 6 * 60 * 60_000;
/** 旧版专属页前缀，仅用于兼容识别并平滑替换已存在的旧页 */
const LEGACY_TOOL_RUNE_PAGE_PREFIX = '[皮肤助手]';
/** 最近一次由本工具写入的符文页 ID，便于下次一键写入时原地复用而不占额外槽位 */
let lastManagedRunePageId = 0;

/** 根据基石符文名、主系与英雄名生成客户端符文页名称（如「余震 · 蕾欧娜」）。 */
export function buildRunePageName(opts: {
  keystoneName?: string;
  primaryStyleId?: number;
  championName?: string;
}): string {
  const cleanKeystone = str(opts.keystoneName).replace(/^符文\s*#\d+$/, '').trim();
  const primaryStyle =
    DEFAULT_RUNE_TREES.find((t) => t.id === opts.primaryStyleId)?.name ?? '';
  const lead = cleanKeystone || primaryStyle;
  const champ = str(opts.championName);
  if (lead && champ) return `${lead} · ${champ}`.slice(0, 24);
  return (lead || champ || '推荐符文').slice(0, 24);
}

interface CachedRankEntry {
  championId: number;
  winRate: number;
  pickRate: number;
  banRate: number;
  lanes: GuideLane[];
  laneStats: Partial<
    Record<GuideLane, { winRate: number; pickRate: number; laneRank: number; rankDelta: number }>
  >;
}

interface RankSnapshot {
  gameVersion: string;
  updatedAt: string;
  entries: Map<number, CachedRankEntry>;
}

interface TencentItemMeta {
  itemId: number;
  name: string;
  price: number;
  description: string;
}

interface TencentHeroMeta {
  id: number;
  name: string;
  title: string;
  alias: string;
}

interface CachedRuneMeta {
  runes: Record<number, RuneTooltipMeta>;
  iconUrls: Map<number, string>;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

/** 从腾讯攻略 JS 包装文本（var CHAMPION_DETAIL_xx={...};）中安全截出 JSON 对象。 */
export function extractJsObjectJson(rawText: string): unknown {
  const start = rawText.indexOf('{');
  const end = rawText.lastIndexOf('}');
  if (start < 0 || end <= start) {
    throw new Error('攻略数据格式异常（未找到有效 JSON 对象）');
  }
  return JSON.parse(rawText.slice(start, end + 1));
}

function parseJsonString(raw: unknown): unknown {
  if (typeof raw !== 'string') return raw ?? null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

/** 解析 `guideschampion_rank.js` 中的全局胜/选/禁率与各分路排名。 */
export function parseTencentChampionRank(raw: unknown): RankSnapshot {
  const entries = new Map<number, CachedRankEntry>();
  if (!isRecord(raw)) {
    return { gameVersion: '', updatedAt: '', entries };
  }
  const gameVersion = str(raw.gameVer);
  const updatedAt = str(raw.date);
  const list = isRecord(raw.list) ? raw.list : {};

  for (const [key, entry] of Object.entries(list)) {
    if (!isRecord(entry)) continue;
    const championId = num(entry.championid || key);
    if (championId <= 0) continue;

    const lanesRaw = str(entry.lanes)
      .split(',')
      .map((s) => normalizeRoleToGuideLane(s))
      .filter((l): l is GuideLane => l !== null);

    const laneStats: CachedRankEntry['laneStats'] = {};
    for (const lane of GUIDE_LANES) {
      const sub = entry[lane];
      if (!isRecord(sub)) continue;
      const wr = bpToPercent(sub.lanewinrate);
      const pr = bpToPercent(sub.lanshowrate);
      const rank = num(sub.champlanorder);
      const rankDelta = num(sub.hold2);
      if (wr > 0 || pr > 0 || rank > 0) {
        laneStats[lane] = { winRate: wr, pickRate: pr, laneRank: rank, rankDelta };
      }
    }

    entries.set(championId, {
      championId,
      winRate: bpToPercent(entry.winrate),
      pickRate: bpToPercent(entry.showrate),
      banRate: bpToPercent(entry.banrate),
      lanes: lanesRaw,
      laneStats
    });
  }

  return { gameVersion, updatedAt, entries };
}

/** 解析 `rune_list.js`：返回中文符文提示词典 + 国内 CDN 图标表。 */
export function parseTencentRuneList(raw: unknown): CachedRuneMeta {
  const runes: Record<number, RuneTooltipMeta> = {};
  const iconUrls = new Map<number, string>();
  if (!isRecord(raw) || !isRecord(raw.rune)) return { runes, iconUrls };

  for (const [key, entry] of Object.entries(raw.rune)) {
    if (!isRecord(entry)) continue;
    const id = num(key);
    if (id <= 0) continue;
    const icon = str(entry.icon);
    if (icon) iconUrls.set(id, icon);
    const shortDesc = stripLolHtml(str(entry.shortdesc) || str(entry.tooltip));
    const longDesc = stripLolHtml(str(entry.longdesc) || str(entry.tooltip) || shortDesc);
    runes[id] = {
      id,
      name: str(entry.name) || `符文 #${id}`,
      shortDesc,
      longDesc,
      iconUrl: lcuIconUrl('perk', id)
    };
  }
  return { runes, iconUrls };
}

/** 解析 `items.js`：当前版本有效装备词典。 */
export function parseTencentItems(raw: unknown): Map<number, TencentItemMeta> {
  const out = new Map<number, TencentItemMeta>();
  if (!isRecord(raw) || !Array.isArray(raw.items)) return out;
  for (const entry of raw.items) {
    if (!isRecord(entry)) continue;
    const itemId = num(entry.itemId);
    if (itemId <= 0) continue;
    out.set(itemId, {
      itemId,
      name: str(entry.name) || `装备 #${itemId}`,
      price: num(entry.total || entry.price),
      description: stripLolHtml(str(entry.item_desc) || str(entry.plaintext) || str(entry.description))
    });
  }
  return out;
}

/** 解析 `hero_list.js`：全部英雄中文名 / 称号 / 英文 alias。 */
export function parseTencentHeroList(raw: unknown): Map<number, TencentHeroMeta> {
  const out = new Map<number, TencentHeroMeta>();
  if (!isRecord(raw) || !Array.isArray(raw.hero)) return out;
  for (const entry of raw.hero) {
    if (!isRecord(entry)) continue;
    const id = num(entry.heroId);
    if (id <= 0) continue;
    // 注意：腾讯 hero_list.js 里 `name` 是称号(探险家)，`title` 是英雄名(伊泽瑞尔)
    const heroTitle = str(entry.name);
    const heroName = str(entry.title) || heroTitle;
    const alias = str(entry.alias);
    out.set(id, { id, name: heroName, title: heroTitle, alias });
  }
  return out;
}

/** 从 LCU `/lol-game-data/assets/v1/perkstyles.json` 解析实时符文树矩阵。 */
export function parseLcuPerkStyles(raw: unknown): RuneTreeLayout[] {
  const styles = isRecord(raw) && Array.isArray(raw.styles) ? raw.styles : Array.isArray(raw) ? raw : [];
  const out: RuneTreeLayout[] = [];
  for (const style of styles) {
    if (!isRecord(style)) continue;
    const id = num(style.id);
    if (id <= 0) continue;
    const rawSlots = Array.isArray(style.slots) ? style.slots : [];
    const slots: number[][] = [];
    for (const slot of rawSlots) {
      if (!isRecord(slot)) continue;
      const type = str(slot.type);
      // 跳过属性碎片槽(kStatMod)，只取基石 + 3 行常规符文
      if (type === 'kStatMod') continue;
      const perks = Array.isArray(slot.perks)
        ? slot.perks.map((p) => num(p)).filter((p) => p > 0)
        : [];
      if (perks.length > 0) slots.push(perks);
    }
    if (slots.length >= 4) {
      out.push({
        id,
        name: str(style.name) || `符文系 #${id}`,
        iconUrl: lcuIconUrl('perk', id),
        slots: slots.slice(0, 4)
      });
    }
  }
  // 保持 精密 / 主宰 / 巫术 / 坚决 / 启迪 顺序
  const order = [8000, 8100, 8200, 8400, 8300];
  out.sort((a, b) => {
    const ia = order.indexOf(a.id);
    const ib = order.indexOf(b.id);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });
  return out;
}

function parseAmpIds(raw: unknown): number[] {
  return str(raw)
    .split('&')
    .map((s) => num(s))
    .filter((id) => id > 0);
}

function buildItemEntry(itemId: number, itemsMap: Map<number, TencentItemMeta>): GuideItemEntry {
  const meta = itemsMap.get(itemId);
  return {
    itemId,
    name: meta?.name ?? `装备 #${itemId}`,
    iconUrl: lcuIconUrl('item', itemId),
    price: meta?.price,
    description: meta?.description
  };
}

function parseItemBuildTable(
  rawField: unknown,
  itemsMap: Map<number, TencentItemMeta>,
  limit: number
): GuideItemBuild[] {
  const parsed = parseJsonString(rawField);
  if (!isRecord(parsed)) return [];
  const list: GuideItemBuild[] = [];
  for (const entry of Object.values(parsed)) {
    if (!isRecord(entry)) continue;
    const ids = parseAmpIds(entry.itemid);
    if (ids.length === 0) continue;
    list.push({
      items: ids.map((id) => buildItemEntry(id, itemsMap)),
      winRate: bpToPercent(entry.winrate),
      pickRate: bpToPercent(entry.showrate),
      games: num(entry.igamecnt)
    });
  }
  list.sort((a, b) => b.pickRate - a.pickRate || b.games - a.games);
  return list.slice(0, limit);
}

function parseSituationalItems(
  rawField: unknown,
  itemsMap: Map<number, TencentItemMeta>,
  excludeIds: Set<number>
): GuideItemEntry[] {
  const arr = Array.isArray(rawField) ? rawField : parseJsonString(rawField);
  if (!Array.isArray(arr)) return [];
  const scored: Array<{ id: number; showrate: number; games: number }> = [];
  for (const entry of arr) {
    if (!isRecord(entry)) continue;
    const id = num(entry.itemid);
    if (id <= 0 || excludeIds.has(id)) continue;
    const meta = itemsMap.get(id);
    // 只收成品/关键中件(价格 >= 1000 或未命中词典时保留高登场率条目)，过滤掉小散件如短剑/魔抗斗篷
    if (meta && meta.price > 0 && meta.price < 1000 && id !== 3070) continue;
    scored.push({
      id,
      showrate: num(entry.showrate),
      games: num(entry.igamecnt)
    });
  }
  scored.sort((a, b) => b.showrate - a.showrate || b.games - a.games);
  const seen = new Set<number>();
  const out: GuideItemEntry[] = [];
  for (const item of scored) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(buildItemEntry(item.id, itemsMap));
    if (out.length >= 12) break;
  }
  return out;
}

function parseSpells(rawField: unknown): GuideSpellPair[] {
  const parsed = parseJsonString(rawField);
  if (!isRecord(parsed)) return [];
  const out: GuideSpellPair[] = [];
  for (const entry of Object.values(parsed)) {
    if (!isRecord(entry)) continue;
    const ids = parseAmpIds(entry.spellid);
    if (ids.length < 2) continue;
    out.push({
      spellIds: [ids[0], ids[1]],
      winRate: bpToPercent(entry.winrate),
      pickRate: bpToPercent(entry.showrate),
      games: num(entry.igamecnt)
    });
  }
  out.sort((a, b) => b.pickRate - a.pickRate || b.games - a.games);
  return out.slice(0, 3);
}

function parseRunePages(
  mainViceRaw: unknown,
  perkDetailRaw: unknown,
  trees: RuneTreeLayout[]
): GuideRunePage[] {
  const mainVice = parseJsonString(mainViceRaw);
  const perkDetail = parseJsonString(perkDetailRaw);
  if (!isRecord(perkDetail)) return [];

  const mainViceMap = isRecord(mainVice) ? mainVice : {};
  const pages: GuideRunePage[] = [];
  const seenPerkKeys = new Set<string>();

  // 遍历所有主副系分组，每组取最热门的 1~2 套，再按总选用率排前 4 套（与 OP.GG 右侧列表一致）
  const groupKeys = Object.keys(perkDetail).sort((a, b) => num(a) - num(b));
  for (const gKey of groupKeys) {
    const groupObj = perkDetail[gKey];
    if (!isRecord(groupObj)) continue;
    const mv = isRecord(mainViceMap[gKey]) ? mainViceMap[gKey] : null;
    const mvPrimary = mv ? RUNE_STYLE_NAME_TO_ID[str(mv.mainname)] ?? 0 : 0;
    const mvSub = mv ? RUNE_STYLE_NAME_TO_ID[str(mv.viceperk)] ?? 0 : 0;

    const subKeys = Object.keys(groupObj).sort((a, b) => num(a) - num(b));
    let takenInGroup = 0;
    for (const sKey of subKeys) {
      const item = groupObj[sKey];
      if (!isRecord(item)) continue;
      const perkIds = parseAmpIds(item.perk);
      if (perkIds.length < 9) continue;
      const dedupeKey = perkIds.join('&');
      if (seenPerkKeys.has(dedupeKey)) continue;
      seenPerkKeys.add(dedupeKey);

      const keystoneId = perkIds[0];
      const primaryStyleId = mvPrimary || inferStyleIdFromPerkId(keystoneId, trees);
      const subStyleId = mvSub || inferStyleIdFromPerkId(perkIds[4], trees);

      pages.push({
        id: `${gKey}-${sKey}`,
        primaryStyleId,
        subStyleId,
        keystoneId,
        selectedPerkIds: perkIds.slice(0, 9),
        winRate: bpToPercent(item.winrate),
        pickRate: bpToPercent(item.showrate),
        games: num(item.igamecnt)
      });
      takenInGroup += 1;
      if (takenInGroup >= 2) break;
    }
  }

  pages.sort((a, b) => b.pickRate - a.pickRate || b.games - a.games);
  return pages.slice(0, 4);
}

function parseSkillOrders(rawField: unknown, totalGames: number): GuideSkillOrder[] {
  const parsed = parseJsonString(rawField);
  if (!isRecord(parsed)) return [];
  const out: GuideSkillOrder[] = [];

  for (const entry of Object.values(parsed)) {
    if (!isRecord(entry)) continue;
    const priority = str(entry.qwe)
      .split('&')
      .map((s) => skillNumToKey(s))
      .filter((k): k is SkillKey => k !== null && k !== 'R');
    if (priority.length < 3) continue;

    // 选出该主副加点下选用率最高的一条 1-15 级序列
    let bestLevels: SkillKey[] = [];
    let bestSkRate = -1;
    let bestSkWin = 0;
    const sks = isRecord(entry.sks) ? entry.sks : {};
    for (const skEntry of Object.values(sks)) {
      if (!isRecord(skEntry)) continue;
      const levels = str(skEntry.sk)
        .split('&')
        .map((s) => skillNumToKey(s))
        .filter((k): k is SkillKey => k !== null);
      if (levels.length < 15) continue;
      const rate = num(skEntry.sk_s);
      if (rate > bestSkRate) {
        bestSkRate = rate;
        bestSkWin = bpToPercent(skEntry.sk_w);
        bestLevels = levels.slice(0, 15);
      }
    }
    if (bestLevels.length < 15) continue;

    const pickRate = bpToPercent(entry.qwe_s);
    const winRate = bpToPercent(entry.qwe_w) || bestSkWin;
    const estGames = totalGames > 0 && pickRate > 0 ? Math.round((totalGames * pickRate) / 100) : 0;

    out.push({
      priority: priority.slice(0, 3),
      levels: bestLevels,
      winRate,
      pickRate,
      games: estGames
    });
  }

  out.sort((a, b) => b.pickRate - a.pickRate);
  return out.slice(0, 2);
}

function parseMatchups(
  rawList: unknown,
  heroesMap: Map<number, TencentHeroMeta>
): { favorable: GuideMatchup[]; unfavorable: GuideMatchup[] } {
  if (!Array.isArray(rawList)) return { favorable: [], unfavorable: [] };

  const all: Array<GuideMatchup & { easyOrder: number; hardOrder: number }> = [];
  for (const entry of rawList) {
    if (!isRecord(entry)) continue;
    const opponentId = num(entry.championid2);
    if (opponentId <= 0) continue;
    const games = num(entry.igamecnt);
    if (games <= 0) continue;
    const winRate = bpToPercent(entry.winrate);
    const hero = heroesMap.get(opponentId);
    all.push({
      championId: opponentId,
      championName: hero?.name ?? `#${opponentId}`,
      iconUrl: lcuIconUrl('champion', opponentId),
      winRate,
      games,
      order: 0,
      easyOrder: num(entry.easy_order),
      hardOrder: num(entry.hard_order)
    });
  }

  // 好打（胜率高 / 带有 easy_order）：优先按胜率降序排列，展示前 10 位
  const favorable = [...all]
    .filter((m) => m.winRate >= 50 || m.easyOrder > 0)
    .sort((a, b) => b.winRate - a.winRate || b.games - a.games)
    .slice(0, 10)
    .map((m, idx) => ({
      championId: m.championId,
      championName: m.championName,
      iconUrl: m.iconUrl,
      winRate: m.winRate,
      games: m.games,
      order: idx + 1
    }));

  // 难打（胜率低 / 带有 hard_order）：优先按胜率升序排列，展示前 10 位
  const unfavorable = [...all]
    .filter((m) => m.winRate < 50 || m.hardOrder > 0)
    .sort((a, b) => a.winRate - b.winRate || b.games - a.games)
    .slice(0, 10)
    .map((m, idx) => ({
      championId: m.championId,
      championName: m.championName,
      iconUrl: m.iconUrl,
      winRate: m.winRate,
      games: m.games,
      order: idx + 1
    }));

  return { favorable, unfavorable };
}

/** 将 `champDetail_{id}.js` 与排行、装备、英雄词典合成为前端可直接渲染的完整攻略对象。 */
export function parseTencentChampionDetail(
  championId: number,
  detailRaw: unknown,
  rankSnapshot: RankSnapshot,
  itemsMap: Map<number, TencentItemMeta>,
  heroesMap: Map<number, TencentHeroMeta>,
  runeTrees: RuneTreeLayout[]
): ChampionGuideResult {
  const hero = heroesMap.get(championId);
  const rankEntry = rankSnapshot.entries.get(championId);

  const root = isRecord(detailRaw) ? detailRaw : {};
  const list = isRecord(root.list) ? root.list : {};
  const laneObj = isRecord(list.championLane) ? list.championLane : {};
  const fightObj = isRecord(list.championFight) ? list.championFight : {};

  const gameVersion = str(root.gameVer) || rankSnapshot.gameVersion || '';
  const updatedAt = str(root.date) || rankSnapshot.updatedAt || '';

  const lanes: Partial<Record<GuideLane, GuideLaneData>> = {};
  const laneWeights: Array<{ lane: GuideLane; weight: number }> = [];

  for (const lane of GUIDE_LANES) {
    const rawLane = laneObj[lane];
    if (!isRecord(rawLane)) continue;

    const totalGames = num(rawLane.igamecnt);
    const laneShare = bpToPercent(rawLane.lanrate);
    const runePages = parseRunePages(rawLane.mainviceperk, rawLane.perkdetail, runeTrees);
    const coreBuilds = parseItemBuildTable(rawLane.core3itemjson, itemsMap, 5);
    const starterItems = parseItemBuildTable(rawLane.itemoutjson, itemsMap, 3);
    const boots = parseItemBuildTable(rawLane.shoesjson, itemsMap, 3);
    const spells = parseSpells(rawLane.spellidjson);
    const skillOrders = parseSkillOrders(rawLane.skilljson, totalGames);

    // 若既没有符文也没有核心出装，跳过冷门噪点分路
    if (runePages.length === 0 && coreBuilds.length === 0) continue;

    // 备选散件不排除核心装（OP.GG 风格是展示全量热门成品图标墙），仅去重鞋子里的基础草鞋
    const situationalItems = parseSituationalItems(rawLane.hold3, itemsMap, new Set([1001, 2003]));
    const { favorable, unfavorable } = parseMatchups(fightObj[lane], heroesMap);

    const rankLane = rankEntry?.laneStats[lane];
    const winRate =
      bpToPercent(rawLane.lanewinrate) ||
      rankLane?.winRate ||
      (totalGames > 0 ? Math.round((num(rawLane.wincnt) * 10000) / totalGames) / 100 : 0) ||
      rankEntry?.winRate ||
      0;
    const pickRate = bpToPercent(rawLane.lanshowrate) || rankLane?.pickRate || rankEntry?.pickRate || 0;
    const banRate = rankEntry?.banRate ?? 0;
    const tier = num(rawLane.hold1);
    const laneRank = num(rawLane.champlanorder) || rankLane?.laneRank || 0;

    lanes[lane] = {
      lane,
      winRate,
      pickRate,
      banRate,
      tier,
      laneRank,
      laneShare,
      spells,
      runePages,
      skillOrders,
      starterItems,
      boots,
      coreBuilds,
      situationalItems,
      favorableMatchups: favorable,
      unfavorableMatchups: unfavorable
    };
    laneWeights.push({ lane, weight: laneShare || pickRate || totalGames });
  }

  laneWeights.sort((a, b) => b.weight - a.weight);
  const availableLanes = laneWeights.map((w) => w.lane);
  const defaultLane: GuideLane = availableLanes[0] ?? 'mid';

  return {
    championId,
    championName: hero?.name ?? `#${championId}`,
    championTitle: hero?.title ?? '',
    championIconUrl: lcuIconUrl('champion', championId),
    gameVersion,
    updatedAt,
    defaultLane,
    availableLanes,
    lanes
  };
}

/* -------------------------------------------------------------------------- */
/*                               内存 + 磁盘缓存                                */
/* -------------------------------------------------------------------------- */

function cacheDir(): string {
  return path.join(app.getPath('userData'), 'guide-cache');
}

async function readDiskJson<T>(filename: string, maxAgeMs: number): Promise<T | null> {
  try {
    const filePath = path.join(cacheDir(), filename);
    const stat = await fs.stat(filePath);
    if (Date.now() - stat.mtimeMs > maxAgeMs) return null;
    const content = await fs.readFile(filePath, 'utf8');
    return JSON.parse(content) as T;
  } catch {
    return null;
  }
}

async function writeDiskJson(filename: string, data: unknown): Promise<void> {
  try {
    const dir = cacheDir();
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, filename), JSON.stringify(data), 'utf8');
  } catch (e: unknown) {
    console.warn('[championGuide] disk cache write failed', filename, e);
  }
}

/* -------------------------------------------------------------------------- */
/*                                 单实例服务                                   */
/* -------------------------------------------------------------------------- */

let rankCache: { value: RankSnapshot; fetchedAt: number } | null = null;
let runeMetaCache: { value: CachedRuneMeta; fetchedAt: number } | null = null;
let itemsCache: { value: Map<number, TencentItemMeta>; fetchedAt: number } | null = null;
let heroesCache: { value: Map<number, TencentHeroMeta>; fetchedAt: number } | null = null;
let lcuTreesCache: { value: RuneTreeLayout[]; fetchedAt: number } | null = null;
const detailCache = new Map<string, { value: ChampionGuideResult; fetchedAt: number }>();

async function fetchText(url: string): Promise<string> {
  const { data } = await axios.get<string>(url, {
    responseType: 'text',
    timeout: HTTP_TIMEOUT_MS,
    headers: { 'User-Agent': 'Mozilla/5.0 LOL-Skin-Assistant' }
  });
  return typeof data === 'string' ? data : JSON.stringify(data);
}

async function fetchJsonData(url: string): Promise<unknown> {
  const { data } = await axios.get(url, {
    timeout: HTTP_TIMEOUT_MS,
    headers: { 'User-Agent': 'Mozilla/5.0 LOL-Skin-Assistant' }
  });
  return data;
}

async function getRankSnapshot(): Promise<RankSnapshot> {
  if (rankCache && Date.now() - rankCache.fetchedAt < RANK_TTL_MS) {
    return rankCache.value;
  }
  const disk = await readDiskJson<unknown>('rank.json', RANK_TTL_MS);
  if (disk) {
    const parsed = parseTencentChampionRank(disk);
    if (parsed.entries.size > 0) {
      rankCache = { value: parsed, fetchedAt: Date.now() };
      return parsed;
    }
  }
  try {
    const text = await fetchText(TENCENT_RANK_URL);
    const raw = extractJsObjectJson(text);
    const parsed = parseTencentChampionRank(raw);
    rankCache = { value: parsed, fetchedAt: Date.now() };
    await writeDiskJson('rank.json', raw);
    return parsed;
  } catch (e: unknown) {
    console.warn('[championGuide] fetch rank failed', e);
    if (rankCache) return rankCache.value;
    return { gameVersion: '', updatedAt: '', entries: new Map() };
  }
}

async function getRuneMeta(): Promise<CachedRuneMeta> {
  if (runeMetaCache && Date.now() - runeMetaCache.fetchedAt < STATIC_CATALOG_TTL_MS) {
    return runeMetaCache.value;
  }
  const disk = await readDiskJson<unknown>('runes.json', STATIC_CATALOG_TTL_MS);
  if (disk) {
    const parsed = parseTencentRuneList(disk);
    if (Object.keys(parsed.runes).length > 0) {
      setPerkIconUrls(parsed.iconUrls);
      runeMetaCache = { value: parsed, fetchedAt: Date.now() };
      return parsed;
    }
  }
  try {
    const raw = await fetchJsonData(GTIMG_RUNE_LIST_URL);
    const parsed = parseTencentRuneList(raw);
    setPerkIconUrls(parsed.iconUrls);
    runeMetaCache = { value: parsed, fetchedAt: Date.now() };
    await writeDiskJson('runes.json', raw);
    return parsed;
  } catch (e: unknown) {
    console.warn('[championGuide] fetch rune_list failed', e);
    return runeMetaCache?.value ?? { runes: {}, iconUrls: new Map() };
  }
}

async function getTencentItemsMap(): Promise<Map<number, TencentItemMeta>> {
  if (itemsCache && Date.now() - itemsCache.fetchedAt < STATIC_CATALOG_TTL_MS) {
    return itemsCache.value;
  }
  const disk = await readDiskJson<unknown>('items.json', STATIC_CATALOG_TTL_MS);
  if (disk) {
    const parsed = parseTencentItems(disk);
    if (parsed.size > 0) {
      itemsCache = { value: parsed, fetchedAt: Date.now() };
      return parsed;
    }
  }
  try {
    const raw = await fetchJsonData(GTIMG_ITEMS_URL);
    const parsed = parseTencentItems(raw);
    itemsCache = { value: parsed, fetchedAt: Date.now() };
    await writeDiskJson('items.json', raw);
    return parsed;
  } catch (e: unknown) {
    console.warn('[championGuide] fetch items.js failed', e);
    return itemsCache?.value ?? new Map();
  }
}

async function getTencentHeroesMap(): Promise<Map<number, TencentHeroMeta>> {
  if (heroesCache && Date.now() - heroesCache.fetchedAt < STATIC_CATALOG_TTL_MS) {
    return heroesCache.value;
  }
  const disk = await readDiskJson<unknown>('heroes.json', STATIC_CATALOG_TTL_MS);
  if (disk) {
    const parsed = parseTencentHeroList(disk);
    if (parsed.size > 0) {
      registerHeroAliases(parsed);
      heroesCache = { value: parsed, fetchedAt: Date.now() };
      return parsed;
    }
  }
  try {
    const raw = await fetchJsonData(GTIMG_HERO_LIST_URL);
    const parsed = parseTencentHeroList(raw);
    registerHeroAliases(parsed);
    heroesCache = { value: parsed, fetchedAt: Date.now() };
    await writeDiskJson('heroes.json', raw);
    return parsed;
  } catch (e: unknown) {
    console.warn('[championGuide] fetch hero_list.js failed', e);
    return heroesCache?.value ?? new Map();
  }
}

function registerHeroAliases(heroes: Map<number, TencentHeroMeta>): void {
  const aliases = new Map<number, string>();
  for (const [id, meta] of heroes) {
    if (meta.alias) aliases.set(id, meta.alias);
  }
  setChampionAliases(aliases);
}

async function resolveOptionalLcuAuth(): Promise<LcuAuth | null> {
  const shared = getSharedLcuAuth();
  if (shared) return shared;
  try {
    return await resolveLcuAuthAsync();
  } catch {
    return null;
  }
}

async function getRuneTrees(): Promise<RuneTreeLayout[]> {
  if (lcuTreesCache && Date.now() - lcuTreesCache.fetchedAt < STATIC_CATALOG_TTL_MS) {
    return lcuTreesCache.value;
  }
  try {
    const auth = await resolveOptionalLcuAuth();
    if (auth) {
      const client = createLcuClient(auth);
      const { data } = await client.get('/lol-game-data/assets/v1/perkstyles.json', {
        timeout: 4_000
      });
      const parsed = parseLcuPerkStyles(data);
      if (parsed.length >= 5) {
        lcuTreesCache = { value: parsed, fetchedAt: Date.now() };
        return parsed;
      }
    }
  } catch {
    // 客户端未开时静默退回内置 16.23 符文树布局
  }
  return DEFAULT_RUNE_TREES;
}

/**
 * 根据官方分路排行快照构建各分路 T1~T5 强度榜。
 *
 * 过滤掉登场率过低（< 1%）或跨分路占比 < 20% 的极小样本串线噪声（例如中单刺客客串上路），
 * 保留真实主流与双摇摆位英雄，并按官方 `champlanorder` 升序排列。
 */
export function buildGuideTierList(
  rank: RankSnapshot,
  heroes: Map<number, TencentHeroMeta>
): GuideTierListResult {
  const lanes: Record<GuideLane, GuideTierListEntry[]> = {
    top: [],
    jungle: [],
    mid: [],
    bottom: [],
    support: []
  };

  for (const lane of GUIDE_LANES) {
    interface RawRow {
      entry: CachedRankEntry;
      stat: { winRate: number; pickRate: number; laneRank: number; rankDelta: number };
    }
    const allRows: RawRow[] = [];
    for (const entry of rank.entries.values()) {
      const stat = entry.laneStats[lane];
      if (!stat || stat.laneRank <= 0) continue;
      allRows.push({ entry, stat });
    }

    const filtered = allRows.filter(({ entry, stat }) => {
      if (stat.pickRate < 1) return false;
      if (entry.pickRate > 0 && stat.pickRate / entry.pickRate < 0.2) return false;
      return true;
    });

    const chosen = (filtered.length >= 10 ? filtered : allRows).sort(
      (a, b) => a.stat.laneRank - b.stat.laneRank
    );

    const total = chosen.length;
    lanes[lane] = chosen.map(({ entry, stat }, idx) => {
      const hero = heroes.get(entry.championId);
      return {
        championId: entry.championId,
        championName: hero?.name || `英雄 #${entry.championId}`,
        championTitle: hero?.title || '',
        iconUrl: lcuIconUrl('champion', entry.championId),
        lane,
        rank: idx + 1,
        tier: computeTierFromRank(idx, total),
        rankDelta: stat.rankDelta,
        winRate: stat.winRate || entry.winRate,
        pickRate: stat.pickRate,
        banRate: entry.banRate
      };
    });
  }

  return {
    gameVersion: rank.gameVersion,
    updatedAt: rank.updatedAt,
    lanes
  };
}

/** 返回当前版本各分路英雄强度排行（T1~T5 梯队、胜率/登场率/禁用率）。 */
export async function getGuideTierList(): Promise<GuideTierListResult> {
  const [rank, heroes] = await Promise.all([getRankSnapshot(), getTencentHeroesMap()]);
  return buildGuideTierList(rank, heroes);
}

/** 返回全量英雄列表，供「英雄攻略」顶部搜索框离线/随时查英雄。 */
export async function getGuideChampionList(): Promise<GuideChampionOption[]> {
  const [heroes, rank] = await Promise.all([getTencentHeroesMap(), getRankSnapshot()]);
  const out: GuideChampionOption[] = [];
  for (const [id, hero] of heroes) {
    const rankEntry = rank.entries.get(id);
    out.push({
      id,
      name: hero.name,
      title: hero.title,
      alias: hero.alias,
      iconUrl: lcuIconUrl('champion', id),
      lanes: rankEntry?.lanes ?? []
    });
  }
  out.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
  return out;
}

/** 返回视觉符文矩阵所需的 5 大符文树布局 + 3×3 属性碎片 + 全部中文提示。 */
export async function getRuneCatalog(): Promise<RuneCatalog> {
  const [trees, runeMeta] = await Promise.all([getRuneTrees(), getRuneMeta()]);
  return {
    trees,
    statShardRows: DEFAULT_STAT_SHARD_ROWS,
    runes: runeMeta.runes
  };
}

/** 拉取指定英雄当前版本的完整 OP.GG 风格攻略数据（按版本号本地缓存）。 */
export async function getChampionGuide(
  championId: number,
  preferredRole?: string,
  isAram = false
): Promise<ChampionGuideResult> {
  if (!Number.isInteger(championId) || championId <= 0) {
    throw new Error('无效的英雄 ID');
  }

  const [rank, itemsMap, heroesMap, trees] = await Promise.all([
    getRankSnapshot(),
    getTencentItemsMap(),
    getTencentHeroesMap(),
    getRuneTrees(),
    // 顺手预热符文图标 URL 注册表，确保渲染进程请求 lcuicon://perk/{id}.png 时秒命中
    getRuneMeta()
  ]);

  const versionTag = rank.gameVersion || 'latest';
  const memKey = `${versionTag}:${championId}`;
  const cached = detailCache.get(memKey);
  let base: ChampionGuideResult | null = null;

  if (cached && Date.now() - cached.fetchedAt < DETAIL_TTL_MS) {
    base = cached.value;
  } else {
    const diskFilename = `detail-${versionTag.replace(/[^0-9A-Za-z._-]/g, '_')}-${championId}.json`;
    const diskRaw = await readDiskJson<unknown>(diskFilename, DETAIL_TTL_MS);
    if (diskRaw) {
      base = parseTencentChampionDetail(championId, diskRaw, rank, itemsMap, heroesMap, trees);
    } else {
      const text = await fetchText(TENCENT_DETAIL_URL(championId));
      const raw = extractJsObjectJson(text);
      base = parseTencentChampionDetail(championId, raw, rank, itemsMap, heroesMap, trees);
      await writeDiskJson(diskFilename, raw);
    }
    detailCache.set(memKey, { value: base, fetchedAt: Date.now() });
  }

  const preferredLane = normalizeRoleToGuideLane(preferredRole);
  const defaultLane =
    preferredLane && base.lanes[preferredLane] ? preferredLane : base.defaultLane;

  return {
    ...base,
    defaultLane,
    isSrFallback: isAram ? true : undefined
  };
}

/* -------------------------------------------------------------------------- */
/*                                LCU 一键写入                                  */
/* -------------------------------------------------------------------------- */

interface LcuPerkPage {
  id: number;
  name: string;
  current: boolean;
  isEditable: boolean;
  isDeletable: boolean;
}

/**
 * 一键将攻略符文页写入客户端并设为当前页：
 *  1. 优先查找并覆盖本工具专属页（`[皮肤助手] ...`），不破坏玩家原有自定义符文页；
 *  2. 若尚未创建过专属页：
 *     - 还有空余符文页槽位 → 直接新建；
 *     - 槽位已满 → 替换当前正在使用的可编辑符文页（绝不碰 Riot 官方预设页）。
 */
export async function applyRunePageToLcu(
  payload: ApplyRunePagePayload
): Promise<ApplyRunePageResult> {
  if (
    !payload ||
    !Number.isInteger(payload.primaryStyleId) ||
    !Number.isInteger(payload.subStyleId) ||
    !Array.isArray(payload.selectedPerkIds) ||
    payload.selectedPerkIds.length < 9
  ) {
    return { ok: false, error: '符文数据不完整，无法写入客户端' };
  }

  const auth = await resolveOptionalLcuAuth();
  if (!auth) {
    return { ok: false, error: '未检测到运行中的英雄联盟客户端' };
  }

  const client = createLcuClient(auth);
  let keystoneName = str(payload.keystoneName);
  if (!keystoneName && payload.selectedPerkIds[0] > 0) {
    const meta = await getRuneMeta().catch(() => null);
    keystoneName = meta?.runes[payload.selectedPerkIds[0]]?.name ?? '';
  }
  const pageName = buildRunePageName({
    keystoneName,
    primaryStyleId: payload.primaryStyleId,
    championName: payload.championName
  });
  const body = {
    name: pageName,
    primaryStyleId: payload.primaryStyleId,
    subStyleId: payload.subStyleId,
    selectedPerkIds: payload.selectedPerkIds.slice(0, 9),
    current: true
  };

  try {
    const [pagesRes, invRes] = await Promise.all([
      client.get<LcuPerkPage[]>('/lol-perks/v1/pages', { timeout: 5_000 }),
      client
        .get<{ ownedPageCount?: number }>('/lol-perks/v1/inventory', { timeout: 5_000 })
        .catch(() => ({ data: { ownedPageCount: 2 } }))
    ]);

    const pages = Array.isArray(pagesRes.data) ? pagesRes.data : [];
    const ownedCount = Math.max(1, num(invRes.data?.ownedPageCount) || 2);
    const editablePages = pages.filter((p) => p.isEditable && p.isDeletable);

    // 优先复用本工具上次创建的页，或平滑替换旧版 `[皮肤助手]` 符文页
    const existingToolPage =
      editablePages.find((p) => lastManagedRunePageId > 0 && p.id === lastManagedRunePageId) ??
      editablePages.find((p) => str(p.name).startsWith(LEGACY_TOOL_RUNE_PAGE_PREFIX));
    if (existingToolPage) {
      await client.delete(`/lol-perks/v1/pages/${existingToolPage.id}`, { timeout: 5_000 });
    } else if (editablePages.length >= ownedCount) {
      // 槽位已满时替换当前选中的可编辑页（否则取最后一条可编辑页）
      const target = editablePages.find((p) => p.current) ?? editablePages[editablePages.length - 1];
      if (!target) {
        return { ok: false, error: '当前没有可编辑的自定义符文页槽位' };
      }
      await client.delete(`/lol-perks/v1/pages/${target.id}`, { timeout: 5_000 });
    }

    const created = await client.post<{ id?: number }>('/lol-perks/v1/pages', body, {
      timeout: 5_000
    });
    const newId = num(created.data?.id);
    if (newId > 0) {
      lastManagedRunePageId = newId;
      await client.put('/lol-perks/v1/currentpage', newId, {
        timeout: 5_000,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    return { ok: true, pageName };
  } catch (e: unknown) {
    const status = (e as { response?: { status?: number } })?.response?.status;
    console.warn('[championGuide] applyRunePageToLcu failed', status, e);
    return {
      ok: false,
      error: status === 400 ? '当前阶段客户端拒绝修改符文页' : '写入符文页失败，请确认客户端已就绪'
    };
  }
}

/**
 * 选人阶段一键切换召唤师技能，并自动保留玩家闪现 D/F 键位习惯。
 */
export async function applySummonerSpellsToLcu(
  payload: ApplySpellsPayload
): Promise<ApplySpellsResult> {
  if (!payload || !Array.isArray(payload.spellIds) || payload.spellIds.length < 2) {
    return { ok: false, error: '召唤师技能数据无效' };
  }

  const auth = await resolveOptionalLcuAuth();
  if (!auth) {
    return { ok: false, error: '未检测到运行中的英雄联盟客户端' };
  }

  const client = createLcuClient(auth);
  try {
    let cur1 = 0;
    let cur2 = 0;
    try {
      const { data } = await client.get<{ spell1Id?: number; spell2Id?: number }>(
        '/lol-champ-select/v1/session/my-selection',
        { timeout: 4_000 }
      );
      cur1 = num(data?.spell1Id);
      cur2 = num(data?.spell2Id);
    } catch {
      // 拿不到当前键位时默认闪现放 D 键
    }

    const [spell1Id, spell2Id] = resolveFlashOrder(payload.spellIds, cur1, cur2);
    await client.patch(
      '/lol-champ-select/v1/session/my-selection',
      { spell1Id, spell2Id },
      { timeout: 5_000 }
    );
    return { ok: true, spell1Id, spell2Id };
  } catch (e: unknown) {
    const status = (e as { response?: { status?: number } })?.response?.status;
    console.warn('[championGuide] applySummonerSpellsToLcu failed', status, e);
    if (status === 404) {
      return { ok: false, error: '仅在英雄选择阶段可一键更换召唤师技能' };
    }
    return { ok: false, error: '更换召唤师技能失败，请确认当前处于选人阶段' };
  }
}
