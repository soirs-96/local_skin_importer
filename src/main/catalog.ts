import axios from 'axios';
import { clearStoredToken, getStoredToken } from './auth';
import { BACKEND_BASE_URL } from './config';

const CATALOG_TIMEOUT_MS = 60_000;
const OWNED_TIMEOUT_MS = 30_000;
/** 补拉时的分页大小 */
const CATALOG_PAGE_SIZE = 2000;
/** 首次请求的「大页」,正常一次就能拿完 1.2 万条 */
const CATALOG_FIRST_PAGE_SIZE = 20000;
/** 主进程目录缓存时长(10 分钟)—— 选人阶段切英雄时直接复用,不必反复拉 1.2 万条。 */
const CATALOG_CACHE_TTL_MS = 10 * 60_000;

let catalogCache: { records: CatalogSkin[]; fetchedAt: number } | null = null;
let catalogInflight: Promise<CatalogSkin[]> | null = null;
let poolsCache: { pools: SkinPool[]; fetchedAt: number } | null = null;
const poolSkinsCache = new Map<string, { records: CatalogSkin[]; fetchedAt: number }>();

export interface SkinPool {
  code: string;
  name: string;
  count: number;
}

export interface CatalogSkin {
  id: number;
  skinId: number | null;
  heroId: number | null;
  heroName: string | null;
  name: string | null;
  nameEn: string | null;
  rarity: string | null;
  priceRp: number | null;
  splashUrl: string | null;
  iconUrl: string | null;
}

export interface CatalogResult {
  total: number;
  records: CatalogSkin[];
  /**
   * 响应里是否存在 `skinId` 这个 key。
   * false = 后端未升级,无法比对已拥有状态。
   */
  skinIdFieldPresent: boolean;
}

export interface OwnedSnapshot {
  /** 已同步到后端的已拥有总数(含目录未收录的) */
  totalOwnedCount: number;
  /** 已拥有的游戏内皮肤 ID 列表(t_skin.skin_id 口径,可能含目录没收录的) */
  ownedSkinIds: number[];
  /**
   * 最近一次同步时刻(ISO 字符串)。
   * null = 该用户从未同步过 —— 小程序据此决定要不要显示「已拥有」徽标。
   */
  lastSyncAt: string | null;
}

interface BackendEnvelope<T> {
  code: number;
  data?: T;
  message?: string;
}

interface CatalogPage {
  current: number;
  size: number;
  total: number;
  pages: number;
  records: Record<string, unknown>[];
}

interface OwnedPayload {
  totalOwnedCount?: number;
  ownedSkinIds?: number[];
  lastSyncAt?: string | null;
}

function numOrNull(v: unknown): number | null {
  return typeof v === 'number' ? v : null;
}

function strOrNull(v: unknown): string | null {
  return typeof v === 'string' ? v : null;
}

function toCatalogSkin(raw: Record<string, unknown>): CatalogSkin {
  return {
    id: typeof raw.id === 'number' ? raw.id : 0,
    skinId: numOrNull(raw.skinId),
    heroId: numOrNull(raw.heroId),
    heroName: strOrNull(raw.heroName),
    name: strOrNull(raw.name),
    nameEn: strOrNull(raw.nameEn),
    rarity: strOrNull(raw.rarity),
    priceRp: numOrNull(raw.priceRp),
    splashUrl: strOrNull(raw.splashUrl),
    iconUrl: strOrNull(raw.iconUrl)
  };
}

async function fetchCatalogPage(
  current: number,
  size: number,
  pool?: string
): Promise<CatalogPage> {
  const poolQuery = pool ? `&pool=${encodeURIComponent(pool)}` : '';
  const url = `${BACKEND_BASE_URL}/api/skins/list?current=${current}&size=${size}${poolQuery}`;
  const { data } = await axios.get<BackendEnvelope<CatalogPage>>(url, {
    timeout: CATALOG_TIMEOUT_MS
  });
  if (data.code !== 200 || !data.data) {
    throw new Error(data.message ?? '获取皮肤目录失败');
  }
  return data.data;
}

/**
 * 获取有效官方奖池列表及数量（公开匿名 GET，不带 Authorization）。
 * 过滤掉皮肤数为 0 的奖池，与小程序端保持一致。
 */
export async function fetchSkinPools(force = false): Promise<SkinPool[]> {
  const now = Date.now();
  if (!force && poolsCache && now - poolsCache.fetchedAt < CATALOG_CACHE_TTL_MS) {
    return poolsCache.pools;
  }
  const url = `${BACKEND_BASE_URL}/api/skins/pools`;
  const { data } = await axios.get<BackendEnvelope<unknown[]>>(url, {
    timeout: OWNED_TIMEOUT_MS
  });
  if (data.code !== 200 || !Array.isArray(data.data)) {
    throw new Error(data.message ?? '获取奖池列表失败');
  }
  const pools: SkinPool[] = [];
  for (const item of data.data) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as Record<string, unknown>;
    const code = typeof raw.code === 'string' ? raw.code.trim() : '';
    if (!code) continue;
    const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : code;
    const count = typeof raw.count === 'number' && Number.isFinite(raw.count) ? raw.count : 0;
    if (count > 0) {
      pools.push({ code, name, count });
    }
  }
  poolsCache = { pools, fetchedAt: now };
  return pools;
}

/**
 * 按奖池编码拉取该奖池下的全部皮肤（公开匿名 GET，不带 Authorization）。
 */
export async function fetchPoolSkins(poolCode: string, force = false): Promise<CatalogSkin[]> {
  const code = poolCode.trim();
  if (!code) return [];
  const now = Date.now();
  const cached = poolSkinsCache.get(code);
  if (!force && cached && now - cached.fetchedAt < CATALOG_CACHE_TTL_MS) {
    return cached.records;
  }
  const first = await fetchCatalogPage(1, CATALOG_FIRST_PAGE_SIZE, code);
  let raw = first.records;
  if (raw.length < first.total) {
    const pages = Math.ceil(first.total / CATALOG_PAGE_SIZE);
    raw = [];
    for (let current = 1; current <= pages; current++) {
      const page = await fetchCatalogPage(current, CATALOG_PAGE_SIZE, code);
      raw.push(...page.records);
    }
  }
  const records = raw.map(toCatalogSkin);
  poolSkinsCache.set(code, { records, fetchedAt: now });
  return records;
}

export async function fetchCatalog(): Promise<CatalogResult> {
  const first = await fetchCatalogPage(1, CATALOG_FIRST_PAGE_SIZE);
  let raw = first.records;

  // 后端把结果截断了(理论上不会:1.2 万 < 2 万),按 2000/页补拉。
  if (raw.length < first.total) {
    const pages = Math.ceil(first.total / CATALOG_PAGE_SIZE);
    raw = [];
    for (let current = 1; current <= pages; current++) {
      const page = await fetchCatalogPage(current, CATALOG_PAGE_SIZE);
      raw.push(...page.records);
    }
  }

  // 老后端的响应里根本没有 `skinId` 这个 key;新后端会带(值可能是 null)。
  // 必须在映射之前看原始 JSON 的 key 是否存在 —— 用「非空比例」判断会把
  // 「后端没升级」和「库里大量 skin_id 为 NULL」两种故障混为一谈。
  const skinIdFieldPresent =
    raw.length > 0 && Object.prototype.hasOwnProperty.call(raw[0], 'skinId');

  const records = raw.map(toCatalogSkin);
  catalogCache = { records, fetchedAt: Date.now() };
  return {
    total: first.total,
    records,
    skinIdFieldPresent
  };
}

/**
 * 按英雄编号(Riot championId)取站内目录里该英雄的全部皮肤。
 *
 * 复用 10 分钟主进程目录缓存,首次选人拉一次后后续切英雄都是内存命中(<1ms)。
 * 按 `Math.floor(skinId / 1000) === championId` 匹配,避免后端自增 heroId 与 Riot championId 不一致。
 */
export async function fetchCatalogSkinsByChampion(championId: number): Promise<CatalogSkin[]> {
  if (!Number.isFinite(championId) || championId <= 0) return [];
  const now = Date.now();
  let records: CatalogSkin[];
  if (catalogCache && now - catalogCache.fetchedAt < CATALOG_CACHE_TTL_MS) {
    records = catalogCache.records;
  } else {
    if (!catalogInflight) {
      catalogInflight = fetchCatalog()
        .then((res) => res.records)
        .finally(() => {
          catalogInflight = null;
        });
    }
    records = await catalogInflight;
  }
  const seen = new Set<number>();
  const out: CatalogSkin[] = [];
  for (const r of records) {
    if (typeof r.skinId !== 'number' || Math.floor(r.skinId / 1000) !== championId) continue;
    if (seen.has(r.skinId)) continue;
    seen.add(r.skinId);
    out.push(r);
  }
  return out;
}

/**
 * 站内目录里的 skinId 集合。
 *
 * 返回 null = 后端还没升级(响应里没有 `skinId` 字段),无法判断「哪些皮肤是站内收录的」,
 * 调用方要自己决定退路 —— 别拿空集合去过滤,那会把已拥有数清零。
 */
export async function fetchCatalogSkinIds(): Promise<Set<number> | null> {
  const result = await fetchCatalog();
  if (!result.skinIdFieldPresent) return null;
  // 目录没拉全就抛 —— 拿半份目录去取交集,会把用户真有的皮滤掉。
  // 这份集合是「全量对账」的依据,必须是完整的。
  if (result.records.length !== result.total) {
    throw new Error(`皮肤目录不完整(拉到 ${result.records.length} / ${result.total})`);
  }
  const ids = new Set<number>();
  for (const r of result.records) {
    if (typeof r.skinId === 'number') ids.add(r.skinId);
  }
  return ids;
}

/**
 * 按**游戏内皮肤 id**(Riot itemId)查站内目录里的一条。
 *
 * ⚠️ **这个请求必须匿名 —— 不附 Authorization 头。**
 * 桌面端没有全局 axios 拦截器,是每个调用点自己决定带不带头。
 * `SkinController.listSkins` 没有 `@AllowsDesktopToken`,
 * 带了桌面端 token 反而会被 DesktopScopeInterceptor 拦成 403。
 * (目录是公开数据,匿名查就行。)
 *
 * ⚠️ **不要去复用渲染进程那份 1.2 万条目录缓存** ——
 * `useSkinCatalog.ts` 里的 catalogCache 只有调过 load() 的页面才有,
 * 局末那一刻多半还没拉过。窄查询才是对的。
 */
export async function fetchCatalogSkinBySkinId(riotSkinId: number): Promise<CatalogSkin | null> {
  if (!Number.isFinite(riotSkinId) || riotSkinId <= 0) return null;
  const url = `${BACKEND_BASE_URL}/api/skins/list?current=1&size=1&skinId=${riotSkinId}`;
  const { data } = await axios.get<BackendEnvelope<CatalogPage>>(url, {
    timeout: CATALOG_TIMEOUT_MS
  });
  if (data.code !== 200 || !data.data) return null;
  const record = data.data.records[0];
  return record ? toCatalogSkin(record) : null;
}

/**
 * 拉 /skins/my-owned。token 过期时(401)清掉本地 token 并给出可执行的提示 ——
 * 留着过期 token 只会让「已登录」的假象一直挂着,数据却永远同步不上。
 */
async function fetchOwnedPayload(url: string, token: string): Promise<OwnedPayload> {
  try {
    const { data } = await axios.get<BackendEnvelope<OwnedPayload>>(url, {
      timeout: OWNED_TIMEOUT_MS,
      headers: { Authorization: `Bearer ${token}` }
    });
    if (data.code !== 200 || !data.data) {
      throw new Error(data.message ?? '获取已拥有皮肤失败');
    }
    return data.data;
  } catch (e) {
    if (axios.isAxiosError(e) && e.response?.status === 401) {
      clearStoredToken();
      throw new Error('登录已过期,请用同步码重新登录');
    }
    throw e;
  }
}

export async function fetchMyOwned(): Promise<OwnedSnapshot> {
  const token = getStoredToken();
  if (!token) throw new Error('未登录:请先登录后再查看已拥有皮肤');

  const url = `${BACKEND_BASE_URL}/api/skins/my-owned`;
  const data = await fetchOwnedPayload(url, token);
  const ownedSkinIds = (data.ownedSkinIds ?? []).filter(
    (v): v is number => typeof v === 'number'
  );
  return {
    totalOwnedCount: data.totalOwnedCount ?? ownedSkinIds.length,
    ownedSkinIds,
    lastSyncAt: typeof data.lastSyncAt === 'string' ? data.lastSyncAt : null
  };
}
