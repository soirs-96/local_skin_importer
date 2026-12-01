<template>
  <div class="skin-picker">
    <!-- 顶部偏好条:随时可切换「锁定英雄时自动装备最高分」 -->
    <div class="prefs-bar">
      <label class="prefs-toggle">
        <span class="prefs-text">锁定英雄自动装备最高分</span>
        <el-switch
          :model-value="prefs.autoEquipBest"
          size="small"
          :disabled="savingPrefs"
          @update:model-value="onToggleAutoEquip"
        />
      </label>
      <el-button
        v-if="snapshot.active"
        size="small"
        text
        class="hx-gold refresh-btn"
        :loading="refreshing || snapshot.loading"
        @click="onRefresh"
      >
        刷新
      </el-button>
    </div>

    <!-- 未进入选人或未选定英雄时的引导态 -->
    <div v-if="!snapshot.active" class="state-box">
      <span class="hx-diamond hx-diamond--blue" />
      <p class="state-title">等待选定英雄</p>
      <p class="state-desc">
        进入英雄选择并选定英雄后，这里会自动列出你当前英雄已拥有的皮肤评分排行，支持一键切换客户端皮肤。
      </p>
    </div>

    <template v-else>
      <!-- 当前英雄头部 -->
      <div class="champ-head">
        <div class="champ-avatar">
          <img
            v-if="snapshot.championIconUrl && !champIconBroken"
            :src="snapshot.championIconUrl"
            :alt="snapshot.championName"
            @error="champIconBroken = true"
          />
          <span v-else class="champ-avatar--empty">?</span>
        </div>
        <div class="champ-meta">
          <div class="champ-title-row">
            <span class="champ-name">{{ snapshot.championName }}</span>
            <span class="champ-badge" :class="snapshot.locked ? 'is-locked' : 'is-hover'">
              {{ snapshot.locked ? '已锁定' : '预选中' }}
            </span>
          </div>
          <span class="champ-sub">
            {{ ownedSummary }}
          </span>
        </div>
        <button
          type="button"
          class="guide-jump-btn"
          title="前往英雄攻略一键配符文与出装"
          @click="emit('go-guide', snapshot.championId)"
        >
          去配符文/出装 ›
        </button>
      </div>

      <div v-if="autoEquippedName" class="notice notice--blue">
        已自动装备最高分皮肤：<strong>{{ autoEquippedName }}</strong>
      </div>

      <div v-if="!snapshot.loggedIn" class="notice notice--gold">
        未登录小程序同步账号，暂无法读取社区评分（仍可一键切换已拥有皮肤）。
      </div>

      <div v-if="snapshot.error" class="notice notice--danger">
        {{ snapshot.error }}
      </div>

      <div v-if="snapshot.loading && snapshot.skins.length === 0" class="state-box state-box--compact">
        <span class="hx-diamond hx-diamond--blue" />
        <p class="state-title">正在读取当前英雄皮肤与评分…</p>
      </div>

      <div v-else-if="snapshot.skins.length === 0" class="state-box state-box--compact">
        <span class="hx-diamond" />
        <p class="state-title">未读到可用皮肤</p>
        <p class="state-desc">请确认游戏客户端处于英雄选择阶段，或点击右上角刷新重试。</p>
      </div>

      <!-- 已有皮肤评分榜 -->
      <div v-else class="skin-list">
        <div
          v-for="(item, idx) in snapshot.skins"
          :key="item.riotSkinId"
          class="skin-card"
          :class="{
            'is-recommended': item.recommended,
            'is-selected': item.selected
          }"
        >
          <div class="skin-card-main">
            <div class="skin-thumb">
              <img
                v-if="thumbSrc(item) && !brokenThumbs.has(item.riotSkinId)"
                :src="thumbSrc(item)"
                :alt="item.name"
                @error="onThumbError(item)"
              />
              <span v-else class="skin-thumb--empty">无图</span>
              <span class="rank-chip" :class="{ 'is-top': idx === 0 && item.recommended }">
                #{{ idx + 1 }}
              </span>
            </div>

            <div class="skin-body">
              <div class="skin-title-row">
                <span class="skin-name" :title="item.name">{{ item.name }}</span>
                <span v-if="item.recommended" class="tag tag--rec">最高推荐</span>
                <span v-else-if="item.isDefault" class="tag tag--default">默认</span>
                <span v-if="item.rarity" class="tag tag--rarity">{{ item.rarity }}</span>
              </div>

              <div class="score-row">
                <template v-if="hasRating(item)">
                  <span class="score-num">{{ formatTen(item.avgScore) }}</span>
                  <span class="score-tier" :style="{ color: tierOf(item.avgScore).color }">
                    {{ tierOf(item.avgScore).label }}
                  </span>
                  <span class="score-count">{{ item.totalCount }} 人评</span>
                </template>
                <span v-else class="score-empty">暂无社区评分</span>

                <span v-if="item.myAvgScore !== null" class="my-score">
                  我评 {{ formatTen(item.myAvgScore) }}
                </span>
              </div>

              <div v-if="hasRating(item)" class="dim-row">
                <span v-for="dim in dimList(item)" :key="dim.key" class="dim-item">
                  {{ dim.label }} {{ dim.value }}
                </span>
              </div>
            </div>

            <div class="skin-action">
              <span v-if="item.selected" class="equipped-tag">已装备</span>
              <el-button
                v-else
                size="small"
                :type="item.recommended ? 'primary' : 'default'"
                :class="item.recommended ? 'equip-btn--rec' : 'hx-gold equip-btn'"
                :loading="equippingId === item.riotSkinId"
                :disabled="equippingId !== null && equippingId !== item.riotSkinId"
                @click="onEquip(item)"
              >
                装备
              </el-button>
            </div>
          </div>

          <!-- #1 最高推荐皮肤：社区精选短评摘录 -->
          <div
            v-if="idx === 0 && item.recommended && item.topComment"
            class="top-comment-bar"
            :title="item.topComment"
          >
            <span class="comment-badge">精选短评</span>
            <span class="comment-excerpt">「{{ item.topComment }}」</span>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { ElMessage } from 'element-plus';
import {
  RATING_DIMENSIONS,
  RATING_TIERS,
  scoreToTier,
  toTen,
  type RatingDimensionKey
} from '../../../../shared/ratingTier';
import type {
  SkinPickerItem,
  SkinPickerPrefs,
  SkinPickerSnapshot
} from '../../../../shared/skinPicker';

const props = defineProps<{
  snapshot: SkinPickerSnapshot;
  prefs: SkinPickerPrefs;
}>();

const emit = defineEmits<{
  (e: 'update:prefs', next: SkinPickerPrefs): void;
  (e: 'refresh'): void;
  (e: 'go-guide', championId: number): void;
}>();

const champIconBroken = ref(false);
const savingPrefs = ref(false);
const refreshing = ref(false);
const equippingId = ref<number | null>(null);

/** 图片降级链:图标失败 → 尝试原画 → 占位符 */
const splashFallbackIds = reactive(new Set<number>());
const brokenThumbs = reactive(new Set<number>());

watch(
  () => props.snapshot.championId,
  () => {
    champIconBroken.value = false;
    splashFallbackIds.clear();
    brokenThumbs.clear();
  }
);

const ownedSummary = computed<string>(() => {
  const total = props.snapshot.skins.length;
  const nonDefault = props.snapshot.skins.filter((s) => !s.isDefault).length;
  if (props.snapshot.loading && total === 0) return '正在读取已拥有皮肤…';
  if (nonDefault === 0 && total > 0) return '当前仅拥有默认皮肤';
  return `已拥有 ${nonDefault} 款皮肤（含默认共 ${total} 款）`;
});

const autoEquippedName = computed<string>(() => {
  const id = props.snapshot.autoEquippedSkinId;
  if (!id) return '';
  return props.snapshot.skins.find((s) => s.riotSkinId === id)?.name ?? '';
});

function thumbSrc(item: SkinPickerItem): string {
  if (splashFallbackIds.has(item.riotSkinId)) return item.splashUrl ?? '';
  return item.iconUrl ?? item.splashUrl ?? '';
}

function onThumbError(item: SkinPickerItem): void {
  if (!splashFallbackIds.has(item.riotSkinId) && item.splashUrl && item.iconUrl) {
    splashFallbackIds.add(item.riotSkinId);
    return;
  }
  brokenThumbs.add(item.riotSkinId);
}

function hasRating(item: SkinPickerItem): boolean {
  return item.totalCount > 0 && item.avgScore !== null;
}

function formatTen(score: number | null): string {
  const ten = toTen(score);
  return ten === null ? '—' : ten.toFixed(1);
}

function tierOf(score: number | null): { label: string; color: string } {
  const key = scoreToTier(toTen(score));
  return RATING_TIERS[key];
}

function dimList(item: SkinPickerItem): { key: RatingDimensionKey; label: string; value: string }[] {
  const values: Record<RatingDimensionKey, number | null> = {
    handFeel: item.avgHandFeel,
    artwork: item.avgArtwork,
    model: item.avgModel,
    mockery: item.avgMockery
  };
  return RATING_DIMENSIONS.map((d) => ({
    key: d.key,
    label: d.label,
    value: formatTen(values[d.key])
  }));
}

async function onToggleAutoEquip(val: string | number | boolean): Promise<void> {
  const enabled = Boolean(val);
  savingPrefs.value = true;
  try {
    const next = await window.api.setSkinPickerPrefs({ autoEquipBest: enabled });
    emit('update:prefs', next);
  } catch (e: unknown) {
    ElMessage.error(e instanceof Error ? e.message : '保存设置失败');
  } finally {
    savingPrefs.value = false;
  }
}

async function onRefresh(): Promise<void> {
  refreshing.value = true;
  try {
    emit('refresh');
  } finally {
    refreshing.value = false;
  }
}

async function onEquip(item: SkinPickerItem): Promise<void> {
  equippingId.value = item.riotSkinId;
  try {
    const res = await window.api.equipSkin(item.riotSkinId);
    if (res.ok) {
      ElMessage.success(`已切换为「${item.name}」`);
    } else {
      ElMessage.warning(res.message ?? '切换皮肤失败');
    }
  } catch (e: unknown) {
    ElMessage.error(e instanceof Error ? e.message : '切换皮肤失败');
  } finally {
    equippingId.value = null;
  }
}
</script>

<style scoped>
.skin-picker {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.prefs-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 10px;
  background: var(--hx-panel-2);
  border: 1px solid var(--hx-line);
}

.prefs-toggle {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
}

.prefs-text {
  font-size: 12px;
  color: var(--hx-text-dim);
}

.refresh-btn {
  padding: 2px 6px;
  font-size: 12px;
}

.champ-head {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 10px;
  background: var(--hx-panel-2);
  border: 1px solid var(--hx-line);
}

.champ-avatar {
  width: 44px;
  height: 44px;
  border-radius: 50%;
  border: 1px solid var(--hx-line-strong);
  background: var(--hx-panel-3);
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.champ-avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.champ-avatar--empty {
  font-size: 14px;
  color: var(--hx-text-faint);
}

.champ-meta {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.champ-title-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.champ-name {
  font-size: 15px;
  color: var(--hx-gold);
  letter-spacing: 0.04em;
}

.champ-badge {
  font-size: 10px;
  padding: 1px 6px;
  letter-spacing: 0.06em;
  border: 1px solid var(--hx-line);
}

.champ-badge.is-locked {
  color: var(--hx-blue);
  border-color: var(--hx-tint-blue-mid);
  background: var(--hx-tint-blue-faint);
}

.champ-badge.is-hover {
  color: var(--hx-gold);
  border-color: var(--hx-line-strong);
  background: var(--hx-tint-gold-faint);
}

.champ-sub {
  font-size: 11px;
  color: var(--hx-text-faint);
}

.guide-jump-btn {
  margin-left: auto;
  padding: 5px 9px;
  font-family: inherit;
  font-size: 11px;
  font-weight: 600;
  color: #061820;
  background: linear-gradient(90deg, #22d3ee, #06b6d4);
  border: none;
  border-radius: 2px;
  cursor: pointer;
  flex-shrink: 0;
  white-space: nowrap;
}

.guide-jump-btn:hover {
  filter: brightness(1.1);
}

.notice {
  padding: 7px 10px;
  font-size: 12px;
  line-height: 1.5;
  border: 1px solid var(--hx-line);
}

.notice--blue {
  color: var(--hx-blue);
  border-color: var(--hx-tint-blue-mid);
  background: var(--hx-tint-blue-faint);
}

.notice--gold {
  color: var(--hx-gold);
  border-color: var(--hx-line-strong);
  background: var(--hx-tint-gold-faint);
}

.notice--danger {
  color: var(--hx-danger);
  border-color: var(--hx-line-danger);
  background: var(--hx-tint-danger-soft);
}

.skin-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.skin-card {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 9px 10px;
  background: var(--hx-panel-2);
  border: 1px solid var(--hx-line);
  transition: border-color 0.12s;
}

.skin-card-main {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.top-comment-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  padding-top: 6px;
  border-top: 1px dashed var(--hx-line);
  min-width: 0;
}

.comment-badge {
  flex-shrink: 0;
  padding: 0 5px;
  font-size: 10px;
  line-height: 16px;
  color: var(--hx-gold-bright);
  border: 1px solid var(--hx-line-strong);
  background: var(--hx-tint-gold-soft);
}

.comment-excerpt {
  flex: 1;
  min-width: 0;
  font-size: 11px;
  color: var(--hx-text-dim);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.skin-card.is-recommended {
  border-color: var(--hx-line-strong);
  background: linear-gradient(90deg, var(--hx-tint-gold-faint), var(--hx-panel-2) 65%);
}

.skin-card.is-selected {
  border-color: var(--hx-blue);
}

.skin-thumb {
  position: relative;
  width: 54px;
  height: 54px;
  flex-shrink: 0;
  border: 1px solid var(--hx-line);
  background: var(--hx-panel-3);
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
}

.skin-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.skin-thumb--empty {
  font-size: 10px;
  color: var(--hx-text-faint);
}

.rank-chip {
  position: absolute;
  top: 0;
  left: 0;
  padding: 1px 4px;
  font-family: monospace;
  font-size: 10px;
  line-height: 1.2;
  background: var(--hx-badge-bg);
  color: var(--hx-badge-text);
}

.rank-chip.is-top {
  color: var(--hx-gold-bright);
}

.skin-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.skin-title-row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.skin-name {
  font-size: 13px;
  color: var(--hx-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.skin-card.is-recommended .skin-name {
  color: var(--hx-gold);
}

.tag {
  font-size: 10px;
  padding: 0 5px;
  line-height: 16px;
  flex-shrink: 0;
  border: 1px solid var(--hx-line);
}

.tag--rec {
  color: var(--hx-gold);
  border-color: var(--hx-line-strong);
  background: var(--hx-tint-gold-soft);
}

.tag--default {
  color: var(--hx-text-faint);
}

.tag--rarity {
  color: var(--hx-text-dim);
}

.score-row {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 6px;
}

.score-num {
  font-size: 15px;
  font-weight: 600;
  color: var(--hx-gold);
  letter-spacing: 0.02em;
}

.score-tier {
  font-size: 11px;
}

.score-count {
  font-size: 11px;
  color: var(--hx-text-faint);
}

.score-empty {
  font-size: 11px;
  color: var(--hx-text-faint);
}

.my-score {
  font-size: 10px;
  color: var(--hx-blue);
  padding: 0 5px;
  border: 1px solid var(--hx-tint-blue-mid);
  background: var(--hx-tint-blue-faint);
}

.dim-row {
  display: flex;
  flex-wrap: wrap;
  gap: 3px 9px;
  font-size: 10px;
  color: var(--hx-text-faint);
}

.skin-action {
  flex-shrink: 0;
}

.equipped-tag {
  display: inline-block;
  font-size: 11px;
  padding: 4px 8px;
  color: var(--hx-blue);
  border: 1px solid var(--hx-tint-blue-mid);
  background: var(--hx-tint-blue-faint);
}

.equip-btn--rec {
  --el-button-bg-color: var(--hx-blue);
  --el-button-border-color: var(--hx-blue);
  --el-button-hover-bg-color: var(--hx-blue-bright);
  --el-button-hover-border-color: var(--hx-blue-bright);
}

.state-box {
  min-height: 260px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  gap: 10px;
  padding: 24px 16px;
}

.state-box--compact {
  min-height: 160px;
}

.state-title {
  margin: 4px 0 0;
  font-size: 14px;
  color: var(--hx-gold);
  letter-spacing: 0.08em;
}

.state-desc {
  margin: 0;
  max-width: 290px;
  font-size: 12px;
  line-height: 1.7;
  color: var(--hx-text-faint);
}
</style>
