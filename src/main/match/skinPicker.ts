import axios from 'axios';
import type { AxiosInstance } from 'axios';
import * as lcu from '../lcu';
import { getStoredUserId } from '../auth';
import { fetchCatalogSkinsByChampion, type CatalogSkin } from '../catalog';
import { fetchMyRatings, fetchSkinRatingStatsBatch, fetchSkinTopComment } from '../rating';
import { readSkinPickerPrefs, writeSkinPickerPrefs } from '../skinPickerState';
import { lcuIconUrl } from '../../shared/icons';
import type { ChampSelectSession, MatchSnapshot } from '../../shared/match';
import type { MySkinRating, SkinRatingStats } from '../../shared/settlement';
import {
  emptySkinPickerSnapshot,
  pickBestSkinItem,
  sortAndMarkSkinPickerItems,
  type EquipSkinResult,
  type SkinPickerItem,
  type SkinPickerPrefs,
  type SkinPickerSnapshot
} from '../../shared/skinPicker';

/**
 * 选人阶段「已有皮肤评分推荐 + 一键装备」服务。
 *
 * 运作流程:
 *  1. 订阅对局轮询快照;进入选人且我方选出英雄(`myChampionId > 0`)时,立即拉取该英雄
 *     的「客户端已拥有皮肤」+「站内目录元数据」+「社区聚合评分」+「我的个人评分」;
 *  2. 按社区综合评分降序排列,标出最高分推荐款,推送给副窗口;
 *  3. 当英雄**锁定**(`myChampionLocked === true`)时:
 *     - 通知副窗口弹出并切到「选皮推荐」标签页;
 *     - 若用户开启了「锁定英雄时自动装备最高分」,自动调 LCU 换皮接口装备最高分皮肤
 *       (每个英雄在一次选人中只自动装备一次,不覆盖用户后续手动切换的选择)。
 */

const SKIN_CAROUSEL_PATH = '/lol-champ-select/v1/skin-carousel-skins';
const MY_SELECTION_PATH = '/lol-champ-select/v1/session/my-selection';
const MY_RATINGS_TTL_MS = 5 * 60_000;
const INVENTORY_TTL_MS = 5 * 60_000;
const TOP_COMMENT_TTL_MS = 5 * 60_000;

export interface OwnedCarouselSkin {
  riotSkinId: number;
  name: string;
  isDefault: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/**
 * 从 `/lol-champ-select/v1/skin-carousel-skins` 提取当前英雄可用的皮肤列表。
 *
 * 仅保留未禁用且已拥有(或大乱斗骰子/活动已解锁)的主皮肤,跳过炫彩。
 */
export function parseCarouselOwnedSkins(raw: unknown, championId: number): OwnedCarouselSkin[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<number>();
  const out: OwnedCarouselSkin[] = [];

  for (const item of raw) {
    if (!isRecord(item)) continue;
    if (item.disabled === true) continue;
    // 跳过炫彩子项(部分客户端会在顶层带上 parentSkinId)
    if (typeof item.parentSkinId === 'number' && item.parentSkinId > 0) continue;

    const id = Number(item.id);
    if (!Number.isFinite(id) || id <= 0) continue;
    if (championId > 0 && Math.floor(id / 1000) !== championId) continue;

    const ownership = isRecord(item.ownership) ? item.ownership : null;
    const isBase = item.isBase === true || id % 1000 === 0;
    const unlocked =
      isBase ||
      item.unlocked === true ||
      ownership?.owned === true ||
      (isRecord(ownership?.rental) && ownership.rental.rented === true);
    if (!unlocked) continue;
    if (seen.has(id)) continue;
    seen.add(id);

    const name = typeof item.name === 'string' && item.name.trim() ? item.name.trim() : '';
    out.push({ riotSkinId: id, name, isDefault: isBase });
  }
  return out;
}

/**
 * 把选人会话里的皮肤字段归一成游戏内皮肤 ID(`championId * 1000 + index`)。
 *
 * 国际服给 `mySkinId`(完整 id),国服常给 `mySelectedSkinId`(可能是完整 id 也可能是序号)。
 */
export function resolveCurrentSelectedSkinId(
  session: ChampSelectSession,
  ownedIds: Set<number>
): number {
  const champId = session.myChampionId;
  if (champId <= 0) return 0;

  if (session.mySkinId > 0 && Math.floor(session.mySkinId / 1000) === champId) {
    return session.mySkinId;
  }

  const sel = session.mySelectedSkinId;
  if (sel >= 0) {
    if (sel >= champId * 1000 && Math.floor(sel / 1000) === champId) {
      return sel;
    }
    const candidate = champId * 1000 + sel;
    if (ownedIds.has(candidate) || sel === 0) {
      return candidate;
    }
  }
  return 0;
}

/** 把用户个人四维评分(1~5 整数)算成 1~5 均分。 */
function computeMyAvg(rating: MySkinRating | undefined): number | null {
  if (!rating) return null;
  const dims = [rating.handFeel, rating.artwork, rating.model, rating.mockery].filter(
    (v) => Number.isFinite(v) && v > 0
  );
  if (dims.length === 0) return null;
  return dims.reduce((sum, v) => sum + v, 0) / dims.length;
}

/**
 * 合并「客户端已拥有皮肤」+「站内目录」+「社区聚合评分」+「我的评分」,并按评分排序。
 */
export function buildSkinPickerItems(
  owned: OwnedCarouselSkin[],
  catalogSkins: CatalogSkin[],
  statsMap: Map<number, SkinRatingStats>,
  myRatingsMap: Map<number, MySkinRating>,
  selectedSkinId: number,
  topCommentsMap?: Map<number, string>
): SkinPickerItem[] {
  const catalogByRiotId = new Map<number, CatalogSkin>();
  for (const c of catalogSkins) {
    if (typeof c.skinId === 'number' && !catalogByRiotId.has(c.skinId)) {
      catalogByRiotId.set(c.skinId, c);
    }
  }

  const items: SkinPickerItem[] = owned.map((entry) => {
    const catalog = catalogByRiotId.get(entry.riotSkinId) ?? null;
    const stats = catalog ? (statsMap.get(catalog.id) ?? null) : null;
    const mine = catalog ? myRatingsMap.get(catalog.id) : undefined;
    const topComment = catalog ? (topCommentsMap?.get(catalog.id) ?? null) : null;

    return {
      riotSkinId: entry.riotSkinId,
      catalogId: catalog?.id ?? null,
      name: catalog?.name || entry.name || (entry.isDefault ? '经典原画' : `皮肤 #${entry.riotSkinId}`),
      rarity: catalog?.rarity ?? stats?.rarity ?? null,
      iconUrl: catalog?.iconUrl ?? stats?.iconUrl ?? null,
      splashUrl: catalog?.splashUrl ?? stats?.splashUrl ?? null,
      isDefault: entry.isDefault,
      selected: selectedSkinId > 0 && entry.riotSkinId === selectedSkinId,
      recommended: false,
      avgScore: stats?.avgScore ?? null,
      totalCount: stats?.totalCount ?? 0,
      avgHandFeel: stats?.avgHandFeel ?? null,
      avgArtwork: stats?.avgArtwork ?? null,
      avgModel: stats?.avgModel ?? null,
      avgMockery: stats?.avgMockery ?? null,
      myAvgScore: computeMyAvg(mine),
      ...(topComment ? { topComment } : {})
    };
  });

  return sortAndMarkSkinPickerItems(items);
}

/** 调用 LCU 给当前选人会话切换皮肤。 */
export async function patchChampSelectSkin(
  client: AxiosInstance,
  riotSkinId: number
): Promise<void> {
  await client.patch(MY_SELECTION_PATH, { selectedSkinId: riotSkinId }, { timeout: 5000 });
}

type StateListener = (snapshot: SkinPickerSnapshot) => void;
type LockListener = (championId: number) => void;

class SkinPickerService {
  private snapshot: SkinPickerSnapshot = emptySkinPickerSnapshot();
  private prefs: SkinPickerPrefs = { autoEquipBest: false };
  private prefsLoaded = false;

  private listeners = new Set<StateListener>();
  private lockListeners = new Set<LockListener>();

  /** 本次选人会话递增序号,离开选人后重置,确保下一局选同英雄也会重新弹出/自动装备。 */
  private sessionEpoch = 0;
  private inChampSelect = false;
  /** 本次选人已经触发过自动弹出的 key(`${epoch}:${championId}`) */
  private notifiedLockKey = '';
  /** 本次选人已经触发过自动装备的 key(`${epoch}:${championId}`) */
  private autoEquippedKey = '';
  /** 防并发乱序:每次拉取递增加一,晚回来的旧英雄请求直接丢弃 */
  private loadSeq = 0;

  private myRatingsCache: { userId: number; map: Map<number, MySkinRating>; fetchedAt: number } | null =
    null;
  private inventoryCache: { ids: number[]; fetchedAt: number } | null = null;
  private topCommentCache = new Map<number, { text: string | null; fetchedAt: number }>();
  private lastSession: ChampSelectSession | null = null;

  getState(): SkinPickerSnapshot {
    return this.snapshot;
  }

  getPrefs(): SkinPickerPrefs {
    if (!this.prefsLoaded) {
      this.prefs = readSkinPickerPrefs();
      this.prefsLoaded = true;
    }
    return { ...this.prefs };
  }

  setPrefs(patch: Partial<SkinPickerPrefs>): SkinPickerPrefs {
    this.prefs = writeSkinPickerPrefs(patch);
    this.prefsLoaded = true;
    return { ...this.prefs };
  }

  subscribe(listener: StateListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  subscribeChampionLocked(listener: LockListener): () => void {
    this.lockListeners.add(listener);
    return () => {
      this.lockListeners.delete(listener);
    };
  }

  /** 用户提交了新评分后清掉个人评分缓存,下次选人立刻看到新分。 */
  invalidateMyRatingsCache(): void {
    this.myRatingsCache = null;
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener(this.snapshot);
    }
  }

  private emitChampionLocked(championId: number): void {
    for (const listener of this.lockListeners) {
      listener(championId);
    }
  }

  /** 接收对局轮询器的每次快照更新。 */
  handleMatchSnapshot(match: MatchSnapshot): void {
    const cs = match.state === 'champ_select' ? match.champSelect : null;
    if (!cs) {
      this.lastSession = null;
      if (this.inChampSelect) {
        this.inChampSelect = false;
        this.notifiedLockKey = '';
        this.autoEquippedKey = '';
      }
      if (this.snapshot.active) {
        this.loadSeq += 1;
        this.snapshot = emptySkinPickerSnapshot();
        this.emit();
      }
      return;
    }

    if (!this.inChampSelect) {
      this.inChampSelect = true;
      this.sessionEpoch += 1;
      this.notifiedLockKey = '';
      this.autoEquippedKey = '';
    }
    this.lastSession = cs;

    const champId = cs.myChampionId;
    if (champId <= 0) {
      if (this.snapshot.active) {
        this.loadSeq += 1;
        this.snapshot = emptySkinPickerSnapshot();
        this.emit();
      }
      return;
    }

    const myMember =
      cs.myTeam.find((m) => m.cellId === cs.myCellId && cs.myCellId >= 0) ??
      cs.myTeam.find((m) => m.championId === champId) ??
      null;
    const championName = myMember?.championName ?? `#${champId}`;
    const championIconUrl = myMember?.championIconUrl ?? lcuIconUrl('champion', champId);
    const locked = cs.myChampionLocked;

    const championChanged = !this.snapshot.active || this.snapshot.championId !== champId;
    const lockedChanged = this.snapshot.locked !== locked;

    // 英雄刚锁定 → 立刻通知副窗口弹出并切到「选皮推荐」页
    if (locked) {
      const lockKey = `${this.sessionEpoch}:${champId}`;
      if (this.notifiedLockKey !== lockKey) {
        this.notifiedLockKey = lockKey;
        this.emitChampionLocked(champId);
      }
    }

    if (championChanged) {
      void this.loadForChampion(cs, championName, championIconUrl);
      return;
    }

    // 同一英雄:同步锁定状态和当前选中的皮肤高亮
    const ownedIds = new Set(this.snapshot.skins.map((s) => s.riotSkinId));
    const nextSelected = resolveCurrentSelectedSkinId(cs, ownedIds);
    const selectedChanged = nextSelected > 0 && nextSelected !== this.snapshot.selectedSkinId;

    if (lockedChanged || selectedChanged) {
      const effectiveSelected = nextSelected > 0 ? nextSelected : this.snapshot.selectedSkinId;
      this.snapshot = {
        ...this.snapshot,
        locked,
        selectedSkinId: effectiveSelected,
        skins: this.snapshot.skins.map((s) => ({
          ...s,
          selected: effectiveSelected > 0 && s.riotSkinId === effectiveSelected
        })),
        updatedAt: Date.now()
      };
      this.emit();
    }

    // 英雄从预选变成锁定且皮肤列表已经加载完 → 尝试自动装备最高分
    if (locked && !this.snapshot.loading) {
      void this.maybeAutoEquip(champId);
    }
  }

  /** 手动刷新当前英雄的已拥有皮肤和评分。 */
  async refresh(): Promise<SkinPickerSnapshot> {
    if (!this.lastSession || this.lastSession.myChampionId <= 0) {
      return this.snapshot;
    }
    this.inventoryCache = null;
    this.myRatingsCache = null;
    this.topCommentCache.clear();
    const cs = this.lastSession;
    const myMember =
      cs.myTeam.find((m) => m.cellId === cs.myCellId && cs.myCellId >= 0) ??
      cs.myTeam.find((m) => m.championId === cs.myChampionId) ??
      null;
    await this.loadForChampion(
      cs,
      myMember?.championName ?? `#${cs.myChampionId}`,
      myMember?.championIconUrl ?? lcuIconUrl('champion', cs.myChampionId)
    );
    return this.snapshot;
  }

  private async loadForChampion(
    session: ChampSelectSession,
    championName: string,
    championIconUrl: string | null
  ): Promise<void> {
    const seq = ++this.loadSeq;
    const champId = session.myChampionId;
    const userId = getStoredUserId();
    const loggedIn = userId !== null;

    this.snapshot = {
      active: true,
      locked: session.myChampionLocked,
      championId: champId,
      championName,
      championIconUrl,
      selectedSkinId: 0,
      autoEquippedSkinId: null,
      skins: [],
      loading: true,
      loggedIn,
      error: null,
      updatedAt: Date.now()
    };
    this.emit();

    try {
      const [owned, catalogSkins, myRatingsMap] = await Promise.all([
        this.fetchOwnedSkinsForChampion(champId),
        fetchCatalogSkinsByChampion(champId).catch(() => [] as CatalogSkin[]),
        userId !== null ? this.getMyRatingsMap(userId) : Promise.resolve(new Map<number, MySkinRating>())
      ]);

      if (seq !== this.loadSeq) return;

      // 找出需要查社区聚合评分的站内皮肤 ID
      const ownedSet = new Set(owned.map((s) => s.riotSkinId));
      const catalogIds = catalogSkins
        .filter((c) => typeof c.skinId === 'number' && ownedSet.has(c.skinId))
        .map((c) => c.id);

      let statsMap = new Map<number, SkinRatingStats>();
      if (loggedIn && catalogIds.length > 0) {
        try {
          statsMap = await fetchSkinRatingStatsBatch(catalogIds);
        } catch (e: unknown) {
          console.warn('[skinPicker] 拉取社区评分失败', e);
        }
      }

      if (seq !== this.loadSeq) return;

      const latestCs = this.lastSession ?? session;
      const selectedSkinId = resolveCurrentSelectedSkinId(latestCs, ownedSet);
      const skins = buildSkinPickerItems(owned, catalogSkins, statsMap, myRatingsMap, selectedSkinId);

      // 为 #1 最高推荐皮肤补充一条社区精选短评摘录(静默容错,不阻塞选皮主链路)
      const topRec = skins[0]?.recommended && skins[0].catalogId ? skins[0] : null;
      if (loggedIn && topRec?.catalogId) {
        const topComment = await this.getTopComment(topRec.catalogId);
        if (seq !== this.loadSeq) return;
        if (topComment) {
          skins[0] = { ...skins[0], topComment };
        }
      }

      this.snapshot = {
        active: true,
        locked: latestCs.myChampionLocked,
        championId: champId,
        championName,
        championIconUrl,
        selectedSkinId,
        autoEquippedSkinId: null,
        skins,
        loading: false,
        loggedIn,
        error: null,
        updatedAt: Date.now()
      };
      this.emit();

      if (latestCs.myChampionLocked) {
        await this.maybeAutoEquip(champId);
      }
    } catch (e: unknown) {
      if (seq !== this.loadSeq) return;
      this.snapshot = {
        ...this.snapshot,
        loading: false,
        error: e instanceof Error ? e.message : '读取当前英雄皮肤失败',
        updatedAt: Date.now()
      };
      this.emit();
    }
  }

  private async fetchOwnedSkinsForChampion(championId: number): Promise<OwnedCarouselSkin[]> {
    const auth = await lcu.resolveLcuAuth();
    const client = lcu.createLcuClient(auth);

    // 优先读选人皮肤轮盘接口:最轻最快,且覆盖大乱斗体验/活动解锁皮肤
    try {
      const { data } = await client.get(SKIN_CAROUSEL_PATH, { timeout: 5000 });
      const parsed = parseCarouselOwnedSkins(data, championId);
      if (parsed.length > 0) return parsed;
    } catch {
      // 降级到库存接口
    }

    // 降级:使用 5 分钟缓存的库存皮肤列表 + 默认皮肤
    const now = Date.now();
    let inventoryIds: number[];
    if (this.inventoryCache && now - this.inventoryCache.fetchedAt < INVENTORY_TTL_MS) {
      inventoryIds = this.inventoryCache.ids;
    } else {
      inventoryIds = await lcu.getInventoryOwnedSkinIds(client);
      this.inventoryCache = { ids: inventoryIds, fetchedAt: now };
    }

    const baseId = championId * 1000;
    const ids = new Set<number>([baseId]);
    for (const id of inventoryIds) {
      if (Math.floor(id / 1000) === championId) ids.add(id);
    }

    return [...ids]
      .sort((a, b) => a - b)
      .map((riotSkinId) => ({
        riotSkinId,
        name: '',
        isDefault: riotSkinId % 1000 === 0
      }));
  }

  private async getMyRatingsMap(userId: number): Promise<Map<number, MySkinRating>> {
    const now = Date.now();
    if (
      this.myRatingsCache &&
      this.myRatingsCache.userId === userId &&
      now - this.myRatingsCache.fetchedAt < MY_RATINGS_TTL_MS
    ) {
      return this.myRatingsCache.map;
    }
    try {
      const list = await fetchMyRatings(userId);
      const map = new Map<number, MySkinRating>();
      for (const item of list) {
        map.set(item.skinId, item);
      }
      this.myRatingsCache = { userId, map, fetchedAt: now };
      return map;
    } catch {
      return new Map();
    }
  }

  private async getTopComment(catalogId: number): Promise<string | null> {
    const now = Date.now();
    const cached = this.topCommentCache.get(catalogId);
    if (cached && now - cached.fetchedAt < TOP_COMMENT_TTL_MS) {
      return cached.text;
    }
    try {
      const text = await fetchSkinTopComment(catalogId);
      this.topCommentCache.set(catalogId, { text, fetchedAt: now });
      return text;
    } catch {
      return null;
    }
  }

  private async maybeAutoEquip(championId: number): Promise<void> {
    if (!this.getPrefs().autoEquipBest) return;
    if (!this.snapshot.active || this.snapshot.championId !== championId) return;

    const equipKey = `${this.sessionEpoch}:${championId}`;
    if (this.autoEquippedKey === equipKey) return;

    const best = pickBestSkinItem(this.snapshot.skins);
    if (!best) return;

    this.autoEquippedKey = equipKey;
    if (this.snapshot.selectedSkinId === best.riotSkinId) return;

    const result = await this.equipSkin(best.riotSkinId);
    if (result.ok && this.snapshot.championId === championId) {
      this.snapshot = {
        ...this.snapshot,
        autoEquippedSkinId: best.riotSkinId,
        updatedAt: Date.now()
      };
      this.emit();
    }
  }

  /** 一键为当前选人会话切换皮肤。 */
  async equipSkin(riotSkinId: number): Promise<EquipSkinResult> {
    if (!Number.isFinite(riotSkinId) || riotSkinId <= 0) {
      return { ok: false, riotSkinId, message: '无效的皮肤编号' };
    }
    try {
      const auth = await lcu.resolveLcuAuth();
      const client = lcu.createLcuClient(auth);
      await patchChampSelectSkin(client, riotSkinId);

      if (this.snapshot.active) {
        this.snapshot = {
          ...this.snapshot,
          selectedSkinId: riotSkinId,
          skins: this.snapshot.skins.map((s) => ({
            ...s,
            selected: s.riotSkinId === riotSkinId
          })),
          updatedAt: Date.now()
        };
        this.emit();
      }
      return { ok: true, riotSkinId };
    } catch (e: unknown) {
      const status = axios.isAxiosError(e) ? e.response?.status : undefined;
      if (status === 404) {
        return { ok: false, riotSkinId, message: '当前不在选人阶段，无法切换皮肤' };
      }
      if (status === 400 || status === 403) {
        return { ok: false, riotSkinId, message: '客户端拒绝了本次换皮（请先锁定英雄后再试）' };
      }
      return {
        ok: false,
        riotSkinId,
        message: e instanceof Error ? e.message : '切换皮肤失败'
      };
    }
  }

  /** 测试用:重置状态 */
  _resetForTest(): void {
    this.snapshot = emptySkinPickerSnapshot();
    this.prefs = { autoEquipBest: false };
    this.prefsLoaded = false;
    this.listeners.clear();
    this.lockListeners.clear();
    this.sessionEpoch = 0;
    this.inChampSelect = false;
    this.notifiedLockKey = '';
    this.autoEquippedKey = '';
    this.loadSeq = 0;
    this.myRatingsCache = null;
    this.inventoryCache = null;
    this.topCommentCache.clear();
    this.lastSession = null;
  }
}

export const skinPickerService = new SkinPickerService();
