import type { MyRating, SettlementView, SkinRatingStats } from '../../../shared/settlement';

const DRAFTS_STORAGE_KEY = 'hx:settlement-rating-drafts:v1';
const HISTORY_STORAGE_KEY = 'hx:settlement-history:v1';
const MAX_DRAFTS = 30;
const MAX_HISTORY = 12;

export interface RatingDraft {
  skinId: number;
  handFeel: number;
  artwork: number;
  model: number;
  mockery: number;
  content: string;
  updatedAt: number;
}

export type SettlementBadgeStatus = 'draft' | 'reviewed' | 'starred' | 'unrated';

function readJson<T>(key: string, fallback: T): T {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return fallback;
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // 存储满或禁用时静默跳过，不阻断打分交互
  }
}

function readDraftMap(): Record<string, RatingDraft> {
  const raw = readJson<unknown>(DRAFTS_STORAGE_KEY, {});
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return raw as Record<string, RatingDraft>;
}

function writeDraftMap(map: Record<string, RatingDraft>): void {
  const entries = Object.entries(map)
    .filter(([, v]) => v && typeof v.skinId === 'number' && v.skinId > 0)
    .sort((a, b) => (b[1].updatedAt ?? 0) - (a[1].updatedAt ?? 0))
    .slice(0, MAX_DRAFTS);
  writeJson(DRAFTS_STORAGE_KEY, Object.fromEntries(entries));
}

export function getRatingDraft(skinId: number | null | undefined): RatingDraft | null {
  if (!skinId || skinId <= 0) return null;
  const map = readDraftMap();
  const hit = map[String(skinId)];
  if (!hit || typeof hit !== 'object') return null;
  return {
    skinId,
    handFeel: Number(hit.handFeel) || 0,
    artwork: Number(hit.artwork) || 0,
    model: Number(hit.model) || 0,
    mockery: Number(hit.mockery) || 0,
    content: typeof hit.content === 'string' ? hit.content : '',
    updatedAt: Number(hit.updatedAt) || 0
  };
}

export function saveRatingDraft(draft: Omit<RatingDraft, 'updatedAt'>): void {
  if (!draft.skinId || draft.skinId <= 0) return;
  const map = readDraftMap();
  map[String(draft.skinId)] = {
    ...draft,
    updatedAt: Date.now()
  };
  writeDraftMap(map);
}

export function clearRatingDraft(skinId: number | null | undefined): void {
  if (!skinId || skinId <= 0) return;
  const map = readDraftMap();
  if (!(String(skinId) in map)) return;
  delete map[String(skinId)];
  writeDraftMap(map);
}

/**
 * 判断草稿相对于服务端已有评分是否存在未保存改动。
 * 若全部星级和文字都与服务端一致（或全为空且未评过），则视为无草稿。
 */
export function isDraftDifferentFromRating(
  draft: Pick<RatingDraft, 'handFeel' | 'artwork' | 'model' | 'mockery' | 'content'>,
  myRating: MyRating | null | undefined
): boolean {
  const baseHandFeel = myRating?.handFeel ?? 0;
  const baseArtwork = myRating?.artwork ?? 0;
  const baseModel = myRating?.model ?? 0;
  const baseMockery = myRating?.mockery ?? 0;
  const baseContent = (myRating?.content ?? '').trim();
  const draftContent = draft.content.trim();

  return (
    draft.handFeel !== baseHandFeel ||
    draft.artwork !== baseArtwork ||
    draft.model !== baseModel ||
    draft.mockery !== baseMockery ||
    draftContent !== baseContent
  );
}

export function hasActiveDraftForView(view: SettlementView | null | undefined): boolean {
  const skinId = view?.skin?.id;
  if (!skinId) return false;
  const draft = getRatingDraft(skinId);
  if (!draft) return false;
  return isDraftDifferentFromRating(draft, view?.myRating);
}

export function getSettlementBadgeStatus(
  view: SettlementView,
  hasDraft: boolean
): SettlementBadgeStatus {
  if (hasDraft) return 'draft';
  if (view.myRating) {
    return (view.myRating.content ?? '').trim().length > 0 ? 'reviewed' : 'starred';
  }
  return 'unrated';
}

export function loadSettlementHistory(): SettlementView[] {
  const raw = readJson<unknown>(HISTORY_STORAGE_KEY, []);
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (item): item is SettlementView =>
        Boolean(item) && typeof item === 'object' && typeof (item as SettlementView).key === 'string'
    )
    .slice(0, MAX_HISTORY);
}

export function saveSettlementHistory(list: SettlementView[]): void {
  writeJson(HISTORY_STORAGE_KEY, list.slice(0, MAX_HISTORY));
}

/**
 * 将新结算插入或更新到历史列表顶部（按 key 去重，保留最近 12 场）。
 */
export function upsertSettlementHistory(
  list: SettlementView[],
  incoming: SettlementView
): SettlementView[] {
  const idx = list.findIndex((item) => item.key === incoming.key);
  let next: SettlementView[];
  if (idx >= 0) {
    next = [...list];
    next[idx] = incoming;
  } else {
    next = [incoming, ...list].slice(0, MAX_HISTORY);
  }
  saveSettlementHistory(next);
  return next;
}

/**
 * 提交评分成功后，同步更新历史列表中所有同款皮肤的 myRating 与聚合 stats。
 */
export function updateHistoryRating(
  list: SettlementView[],
  skinId: number,
  myRating: MyRating,
  stats: SkinRatingStats | null
): SettlementView[] {
  let changed = false;
  const next = list.map((item) => {
    if (item.skin?.id !== skinId) return item;
    changed = true;
    return {
      ...item,
      myRating,
      stats: stats ?? item.stats
    };
  });
  if (changed) {
    saveSettlementHistory(next);
  }
  return next;
}
