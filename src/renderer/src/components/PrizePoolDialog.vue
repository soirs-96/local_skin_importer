<template>
  <el-dialog
    v-model="visible"
    title="官方奖池查看"
    width="94%"
    top="3vh"
    destroy-on-close
    class="prize-pool-dialog"
    @open="onOpen"
  >
    <div class="pool-modal">
      <!-- 顶部：奖池切换 + 收集进度 + 刷新 -->
      <div class="pool-top">
        <div class="pool-chips" role="tablist" aria-label="奖池列表">
          <button
            v-for="pool in pools"
            :key="pool.code"
            type="button"
            class="pool-chip"
            :class="{ 'is-active': activePoolCode === pool.code }"
            @click="selectPool(pool.code)"
          >
            <span class="pool-chip-name">{{ pool.name }}</span>
            <span class="pool-chip-count">{{ pool.count }}</span>
          </button>
        </div>

        <div class="pool-top-right">
          <span v-if="activePool && poolSkins.length > 0" class="pool-progress-pill">
            已收集 {{ ownedCount }} / {{ poolSkins.length }}（{{ completionPercent }}%）· 未拥有
            <strong>{{ unownedCount }}</strong>
          </span>
          <el-button
            size="small"
            class="hx-gold"
            :loading="poolsLoading || skinsLoading"
            @click="onRefresh"
          >
            刷新奖池
          </el-button>
        </div>
      </div>

      <!-- 进度条 -->
      <div v-if="activePool && poolSkins.length > 0" class="pool-meter-track">
        <div class="pool-meter-fill" :style="{ width: `${completionPercent}%` }" />
      </div>

      <!-- 筛选栏：拥有状态 + 官方分级 + 搜索 -->
      <div v-if="pools.length > 0" class="pool-filters">
        <div class="own-tabs">
          <button
            type="button"
            class="own-tab"
            :class="{ 'is-active': ownership === 'all' }"
            @click="ownership = 'all'"
          >
            <span>全部</span>
            <span class="own-tab-count">{{ poolSkins.length }}</span>
          </button>
          <button
            type="button"
            class="own-tab"
            :class="{ 'is-active': ownership === 'owned' }"
            @click="ownership = 'owned'"
          >
            <span>已拥有</span>
            <span class="own-tab-count">{{ ownedCount }}</span>
          </button>
          <button
            type="button"
            class="own-tab"
            :class="{ 'is-active': ownership === 'unowned' }"
            @click="ownership = 'unowned'"
          >
            <span>未拥有</span>
            <span class="own-tab-count">{{ unownedCount }}</span>
          </button>
        </div>

        <div v-if="rarityChips.length > 0" class="rarity-chips">
          <button
            v-for="item in rarityChips"
            :key="item.name"
            type="button"
            class="rarity-chip"
            :class="{ 'is-active': activeRarity === item.name }"
            @click="toggleRarity(item.name)"
          >
            <span v-if="item.color" class="rarity-dot" :style="{ background: item.color }" />
            <span>{{ item.name }}</span>
            <span class="rarity-chip-count">{{ item.count }}</span>
            <span v-if="activeRarity === item.name" class="rarity-chip-x">×</span>
          </button>
        </div>

        <div class="pool-search-wrap">
          <el-input
            v-model="keyword"
            size="small"
            clearable
            placeholder="搜索皮肤名或英雄名"
            class="pool-search"
          />
          <button v-if="hasActiveFilter" type="button" class="pool-reset-btn" @click="resetFilters">
            重置
          </button>
        </div>
      </div>

      <!-- 主体区域：加载 / 错误 / 空态 / 紧凑小头像皮肤网格 -->
      <div v-if="poolsLoading && pools.length === 0" class="pool-state">
        <span class="hx-diamond hx-diamond--blue" />
        <p class="state-title">正在读取官方奖池列表…</p>
      </div>

      <div v-else-if="poolsError && pools.length === 0" class="pool-state">
        <p class="state-title">奖池列表加载失败</p>
        <p class="state-desc">{{ poolsError }}</p>
        <el-button size="small" class="hx-gold" @click="loadPools(true)">重试</el-button>
      </div>

      <div v-else-if="pools.length === 0" class="pool-state">
        <p class="state-title">暂无开放中的官方奖池</p>
      </div>

      <div v-else-if="skinsLoading && poolSkins.length === 0" class="pool-state">
        <span class="hx-diamond hx-diamond--blue" />
        <p class="state-title">正在载入「{{ activePool?.name }}」皮肤…</p>
      </div>

      <div v-else-if="skinsError && poolSkins.length === 0" class="pool-state">
        <p class="state-title">加载奖池皮肤失败</p>
        <p class="state-desc">{{ skinsError }}</p>
        <el-button size="small" class="hx-gold" @click="loadPoolSkins(activePoolCode, true)">
          重试
        </el-button>
      </div>

      <div v-else-if="filteredSkins.length === 0" class="pool-state">
        <p class="state-title">{{ emptyTitle }}</p>
        <p class="state-desc">{{ emptyHint }}</p>
      </div>

      <div v-else class="pool-grid-scroll">
        <div class="pool-grid">
          <article
            v-for="skin in visibleSkins"
            :key="skin.id"
            class="pool-card"
            :class="{
              'is-owned': isSkinOwned(skin),
              'is-locked': !isSkinOwned(skin)
            }"
            @click="onSelect(skin)"
          >
            <div class="pool-thumb">
              <img
                v-if="skinThumb(skin) && !brokenImages.has(skin.id)"
                :src="skinThumb(skin)"
                :alt="skin.name ?? ''"
                loading="lazy"
                @error="markImageBroken(skin.id)"
              />
              <div v-else class="pool-thumb-empty">无图</div>

              <span
                v-if="tierBadge(skin.rarity)"
                class="pool-rarity-badge"
                :style="{
                  background: tierBadge(skin.rarity)!.color,
                  color: tierBadge(skin.rarity)!.textColor
                }"
              >
                {{ skin.rarity }}
              </span>

              <span
                v-if="isSkinOwned(skin) && ratedIds.has(skin.id)"
                class="pool-status-badge is-rated"
              >
                已评
              </span>
              <span v-else-if="isSkinOwned(skin)" class="pool-status-badge is-owned">
                已拥有
              </span>
            </div>

            <div class="pool-card-foot">
              <div class="pool-card-titles">
                <span class="pool-card-name" :title="skin.name ?? ''">
                  {{ skin.name ?? skin.nameEn ?? '未知皮肤' }}
                </span>
                <span class="pool-card-hero">{{ skin.heroName ?? '—' }}</span>
              </div>
              <button
                v-if="isSkinOwned(skin)"
                type="button"
                class="pool-rate-mini"
                :disabled="!loggedIn"
                :title="loggedIn ? '写四维锐评' : '请先登录后写锐评'"
                @click.stop="emit('rate', skin)"
              >
                {{ ratedIds.has(skin.id) ? '改评' : '评' }}
              </button>
            </div>
          </article>
        </div>

        <div v-if="remainingCount > 0" class="pool-load-more">
          <el-button size="small" class="hx-gold" @click="visibleLimit += PAGE_STEP">
            加载更多（剩余 {{ remainingCount }} 款）
          </el-button>
          <el-button size="small" text class="hx-gold" @click="visibleLimit = filteredSkins.length">
            展开全部
          </el-button>
        </div>
      </div>

      <div class="pool-footer">
        <span class="footer-count">
          当前筛选共 {{ filteredSkins.length }} 款 · 与小程序奖池同步
        </span>
      </div>
    </div>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, reactive, ref, shallowRef, watch } from 'vue';
import type { CatalogSkin, SkinPool } from '../../../preload/index';
import {
  dedupeBySkinId,
  dropDefaultSkins,
  filterSkins,
  isOwned,
  rarityPriority,
  type OwnershipFilter
} from '../composables/skinCatalogLogic';

const PAGE_STEP = 120;

const TIER_COLORS: Record<string, string> = {
  卓越: '#b8a6de',
  圣堂: '#3fb79a',
  终极: '#e0562c',
  神话: '#c22bd6',
  限定: '#2673dc',
  传说: '#e8802b',
  史诗: '#8b32d4',
  王者: '#1cb6a8',
  勇士: '#45c257',
  典藏: '#c9a44e'
};

function readableTextOn(hex: string): string {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  if (!m) return '#ffffff';
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const r = lin(parseInt(m[1], 16) / 255);
  const g = lin(parseInt(m[2], 16) / 255);
  const b = lin(parseInt(m[3], 16) / 255);
  const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return (L + 0.05) / 0.05 >= 1.05 / (L + 0.05) ? '#000000' : '#ffffff';
}

const badgeCache = new Map<string, { color: string; textColor: string } | null>();

function tierBadge(rarity: string | null): { color: string; textColor: string } | null {
  if (!rarity) return null;
  if (badgeCache.has(rarity)) return badgeCache.get(rarity) ?? null;
  const color = Object.prototype.hasOwnProperty.call(TIER_COLORS, rarity)
    ? TIER_COLORS[rarity]
    : null;
  const res = color ? { color, textColor: readableTextOn(color) } : null;
  badgeCache.set(rarity, res);
  return res;
}

const props = defineProps<{
  ownedIds: Set<number>;
  ratedIds: Set<number>;
  loggedIn: boolean;
}>();

const emit = defineEmits<{
  select: [skin: CatalogSkin, owned: boolean];
  rate: [skin: CatalogSkin];
}>();

const visible = ref(false);
const pendingPoolCode = ref<string>('');

const poolsLoading = ref(false);
const poolsError = ref('');
const pools = shallowRef<SkinPool[]>([]);
const activePoolCode = ref('');

const skinsLoading = ref(false);
const skinsError = ref('');
const poolSkinCache = new Map<string, CatalogSkin[]>();
const poolSkins = shallowRef<CatalogSkin[]>([]);

const ownership = ref<OwnershipFilter>('all');
const activeRarity = ref('');
const keyword = ref('');
const visibleLimit = ref(PAGE_STEP);

const brokenImages = reactive(new Set<number>());

const activePool = computed<SkinPool | null>(
  () => pools.value.find((p) => p.code === activePoolCode.value) ?? null
);

const ownedCount = computed<number>(() =>
  poolSkins.value.filter((s) => isOwned(s, props.ownedIds)).length
);

const unownedCount = computed<number>(() => Math.max(0, poolSkins.value.length - ownedCount.value));

const completionPercent = computed<number>(() => {
  if (poolSkins.value.length === 0) return 0;
  return Math.min(100, Math.round((ownedCount.value / poolSkins.value.length) * 1000) / 10);
});

const rarityChips = computed(() => {
  const counts = new Map<string, number>();
  for (const skin of poolSkins.value) {
    const r = skin.rarity?.trim();
    if (!r) continue;
    counts.set(r, (counts.get(r) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([name, count]) => ({
      name,
      count,
      color: Object.prototype.hasOwnProperty.call(TIER_COLORS, name) ? TIER_COLORS[name] : null
    }))
    .sort((a, b) => {
      const diff = rarityPriority(b.name) - rarityPriority(a.name);
      if (diff !== 0) return diff;
      return b.count - a.count;
    });
});

const hasActiveFilter = computed<boolean>(
  () => ownership.value !== 'all' || activeRarity.value !== '' || keyword.value.trim() !== ''
);

const filteredSkins = computed<CatalogSkin[]>(() => {
  const list = filterSkins(poolSkins.value, props.ownedIds, {
    keyword: keyword.value,
    heroId: null,
    rarity: activeRarity.value || null,
    ownership: ownership.value
  });
  return [...list].sort((a, b) => {
    const rDiff = rarityPriority(b.rarity) - rarityPriority(a.rarity);
    if (rDiff !== 0) return rDiff;
    const oDiff = Number(isOwned(b, props.ownedIds)) - Number(isOwned(a, props.ownedIds));
    if (oDiff !== 0) return oDiff;
    return a.id - b.id;
  });
});

const visibleSkins = computed<CatalogSkin[]>(() =>
  filteredSkins.value.slice(0, visibleLimit.value)
);

const remainingCount = computed<number>(() =>
  Math.max(0, filteredSkins.value.length - visibleSkins.value.length)
);

const emptyTitle = computed<string>(() => {
  if (keyword.value.trim()) return `没有找到「${keyword.value.trim()}」`;
  if (ownership.value === 'owned') return '该奖池下还没有已拥有的皮肤';
  if (ownership.value === 'unowned') return '恭喜！该奖池皮肤已全部集齐';
  return '该筛选条件下暂无皮肤';
});

const emptyHint = computed<string>(() => {
  if (hasActiveFilter.value) return '尝试切换分级或清空搜索关键词查看全部奖池皮肤。';
  return '暂未获取到该奖池的皮肤明细。';
});

watch([ownership, activeRarity, keyword], () => {
  visibleLimit.value = PAGE_STEP;
});

function isSkinOwned(skin: CatalogSkin): boolean {
  return isOwned(skin, props.ownedIds);
}

function skinThumb(skin: CatalogSkin): string {
  return skin.iconUrl || skin.splashUrl || '';
}

function markImageBroken(id: number): void {
  brokenImages.add(id);
}

function toggleRarity(name: string): void {
  activeRarity.value = activeRarity.value === name ? '' : name;
}

function resetFilters(): void {
  ownership.value = 'all';
  activeRarity.value = '';
  keyword.value = '';
}

function onSelect(skin: CatalogSkin): void {
  emit('select', skin, isSkinOwned(skin));
}

function describeError(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

async function loadPools(force = false): Promise<void> {
  poolsLoading.value = true;
  poolsError.value = '';
  try {
    const list = await window.api.fetchSkinPools(force);
    pools.value = list;
    if (list.length === 0) {
      activePoolCode.value = '';
      poolSkins.value = [];
      return;
    }
    const target =
      pendingPoolCode.value && list.some((p) => p.code === pendingPoolCode.value)
        ? pendingPoolCode.value
        : list.some((p) => p.code === activePoolCode.value)
          ? activePoolCode.value
          : list[0].code;
    pendingPoolCode.value = '';
    await selectPool(target, force);
  } catch (e: unknown) {
    poolsError.value = describeError(e);
  } finally {
    poolsLoading.value = false;
  }
}

let loadSeq = 0;

async function loadPoolSkins(code: string, force = false): Promise<void> {
  if (!code) {
    poolSkins.value = [];
    return;
  }
  if (!force && poolSkinCache.has(code)) {
    poolSkins.value = poolSkinCache.get(code) ?? [];
    skinsError.value = '';
    return;
  }
  const seq = ++loadSeq;
  skinsLoading.value = true;
  skinsError.value = '';
  try {
    const raw = await window.api.fetchPoolSkins(code, force);
    if (seq !== loadSeq) return;
    const cleaned = dedupeBySkinId(dropDefaultSkins(raw));
    poolSkinCache.set(code, cleaned);
    poolSkins.value = cleaned;
  } catch (e: unknown) {
    if (seq !== loadSeq) return;
    skinsError.value = describeError(e);
    poolSkins.value = [];
  } finally {
    if (seq === loadSeq) skinsLoading.value = false;
  }
}

async function selectPool(code: string, force = false): Promise<void> {
  if (!code) return;
  const changed = activePoolCode.value !== code;
  activePoolCode.value = code;
  if (changed) {
    activeRarity.value = '';
    visibleLimit.value = PAGE_STEP;
  }
  await loadPoolSkins(code, force);
}

async function onRefresh(): Promise<void> {
  poolSkinCache.clear();
  await loadPools(true);
}

async function onOpen(): Promise<void> {
  if (pools.value.length === 0) {
    await loadPools(false);
    return;
  }
  if (pendingPoolCode.value && pools.value.some((p) => p.code === pendingPoolCode.value)) {
    const code = pendingPoolCode.value;
    pendingPoolCode.value = '';
    await selectPool(code, false);
  } else if (activePoolCode.value) {
    await loadPoolSkins(activePoolCode.value, false);
  }
}

function open(poolCode?: string): void {
  if (poolCode) pendingPoolCode.value = poolCode;
  visible.value = true;
}

defineExpose({ open });
</script>

<style scoped>
.pool-modal {
  display: flex;
  flex-direction: column;
  gap: 10px;
  height: calc(94vh - 120px);
}

.pool-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.pool-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
}

.pool-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 11px;
  border: 1px solid var(--hx-line);
  background: var(--hx-panel-2);
  color: var(--hx-text-dim);
  font-size: 12px;
  cursor: pointer;
  transition:
    border-color 0.14s,
    background 0.14s,
    color 0.14s;
}

.pool-chip:hover {
  border-color: var(--hx-gold);
  color: var(--hx-text);
}

.pool-chip.is-active {
  border-color: var(--hx-gold-bright);
  background: var(--hx-tint-gold-mid);
  color: var(--hx-gold-bright);
}

.pool-chip-count {
  font-family: monospace;
  font-size: 11px;
  opacity: 0.78;
}

.pool-top-right {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
}

.pool-progress-pill {
  font-size: 11px;
  padding: 3px 9px;
  color: var(--hx-gold);
  border: 1px solid var(--hx-line-strong);
  background: var(--hx-tint-gold-faint);
  white-space: nowrap;
}

.pool-progress-pill strong {
  color: var(--hx-gold-bright);
  font-family: monospace;
}

.pool-meter-track {
  height: 4px;
  background: var(--hx-inset);
  border: 1px solid var(--hx-line-soft);
  overflow: hidden;
  flex-shrink: 0;
}

.pool-meter-fill {
  height: 100%;
  background: linear-gradient(90deg, var(--hx-blue), var(--hx-gold));
  transition: width 0.25s ease;
}

.pool-filters {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--hx-line);
}

.own-tabs {
  display: inline-flex;
  border: 1px solid var(--hx-line);
  background: var(--hx-inset);
  flex-shrink: 0;
}

.own-tab {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 9px;
  border: none;
  background: transparent;
  color: var(--hx-text-dim);
  font-size: 11.5px;
  cursor: pointer;
}

.own-tab + .own-tab {
  border-left: 1px solid var(--hx-line-soft);
}

.own-tab:hover {
  color: var(--hx-text);
}

.own-tab.is-active {
  background: var(--hx-tint-blue-faint);
  color: var(--hx-blue-bright);
}

.own-tab-count {
  font-family: monospace;
  font-size: 10.5px;
  opacity: 0.8;
}

.rarity-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.rarity-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 7px;
  border: 1px solid var(--hx-line-soft);
  background: var(--hx-inset);
  color: var(--hx-text-dim);
  font-size: 11px;
  cursor: pointer;
}

.rarity-chip:hover {
  border-color: var(--hx-line-strong);
  color: var(--hx-text);
}

.rarity-chip.is-active {
  border-color: var(--hx-blue);
  background: var(--hx-tint-blue-faint);
  color: var(--hx-blue-bright);
}

.rarity-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  flex-shrink: 0;
}

.rarity-chip-count {
  font-family: monospace;
  font-size: 10px;
  opacity: 0.75;
}

.rarity-chip-x {
  margin-left: 1px;
  font-size: 11px;
  line-height: 1;
}

.pool-search-wrap {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-left: auto;
}

.pool-search {
  width: 185px;
}

.pool-reset-btn {
  padding: 4px 8px;
  border: 1px solid var(--hx-tint-blue-mid);
  background: var(--hx-tint-blue-faint);
  color: var(--hx-blue-bright);
  font-size: 11px;
  cursor: pointer;
  white-space: nowrap;
}

.pool-state {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  text-align: center;
  border: 1px dashed var(--hx-line);
  background: var(--hx-inset);
}

.state-title {
  margin: 0;
  font-size: 13px;
  color: var(--hx-gold);
}

.state-desc {
  margin: 0;
  font-size: 12px;
  color: var(--hx-text-faint);
}

.pool-grid-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding-right: 4px;
}

/* 紧凑小头像网格：单屏展示更多款皮肤，头像比例更精致 */
.pool-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(104px, 1fr));
  gap: 8px;
}

.pool-card {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--hx-line);
  background: var(--hx-panel-2);
  overflow: hidden;
  cursor: pointer;
  transition:
    border-color 0.14s,
    transform 0.14s;
}

.pool-card:hover {
  border-color: var(--hx-gold);
  transform: translateY(-2px);
}

.pool-card.is-owned {
  border-color: var(--hx-line-strong);
}

.pool-card.is-locked .pool-thumb img {
  filter: grayscale(48%) brightness(0.72);
}

.pool-card.is-locked:hover .pool-thumb img {
  filter: grayscale(15%) brightness(0.92);
}

.pool-thumb {
  position: relative;
  aspect-ratio: 4 / 3;
  background: var(--hx-inset);
  overflow: hidden;
}

.pool-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  transition:
    transform 0.2s,
    filter 0.2s;
}

.pool-card:hover .pool-thumb img {
  transform: scale(1.05);
}

.pool-thumb-empty {
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 10px;
  color: var(--hx-text-faint);
}

.pool-rarity-badge {
  position: absolute;
  top: 4px;
  left: 4px;
  padding: 0 4px;
  font-size: 9px;
  font-weight: 600;
  line-height: 1.45;
}

.pool-status-badge {
  position: absolute;
  top: 4px;
  right: 4px;
  padding: 0 4px;
  font-size: 9px;
  line-height: 1.45;
  background: rgba(5, 7, 10, 0.84);
}

.pool-status-badge.is-owned {
  color: var(--hx-gold-bright);
  border: 1px solid var(--hx-gold);
}

.pool-status-badge.is-rated {
  color: var(--hx-blue-bright);
  border: 1px solid var(--hx-blue);
}

.pool-card-foot {
  padding: 4px 6px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  min-width: 0;
}

.pool-card-titles {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.pool-card-name {
  font-size: 10.5px;
  color: var(--hx-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pool-card.is-locked .pool-card-name {
  color: var(--hx-text-dim);
}

.pool-card-hero {
  font-size: 9.5px;
  color: var(--hx-text-faint);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pool-rate-mini {
  flex-shrink: 0;
  padding: 1px 5px;
  border: 1px solid var(--hx-line-strong);
  background: var(--hx-tint-gold-faint);
  color: var(--hx-gold);
  font-size: 9.5px;
  cursor: pointer;
}

.pool-rate-mini:hover:not(:disabled) {
  border-color: var(--hx-gold-bright);
  background: var(--hx-tint-gold-mid);
}

.pool-rate-mini:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.pool-load-more {
  margin-top: 12px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
}

.pool-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-top: 4px;
}

.footer-count {
  font-size: 11px;
  color: var(--hx-text-faint);
}
</style>

<style>
.prize-pool-dialog .el-dialog__body {
  overflow: hidden;
  padding: 12px 16px;
}
</style>
