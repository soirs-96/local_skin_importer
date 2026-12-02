<template>
  <el-card class="mastery-card" shadow="never">
    <template #header>
      <div class="card-header">
        <span class="hx-diamond" />
        <span class="hx-label">我的英雄熟练度</span>
        <span class="mastery-count hx-label">{{ entries.length }} 个</span>

        <div v-show="!collapsed" class="sort-switch" role="group" aria-label="排序方式">
          <button
            class="sort-btn"
            :class="{ 'is-active': mode === 'mastery' }"
            type="button"
            @click="mode = 'mastery'"
          >
            熟练度
          </button>
          <button
            class="sort-btn"
            :class="{ 'is-active': mode === 'winrate' }"
            type="button"
            @click="mode = 'winrate'"
          >
            近 20 局胜率
          </button>
        </div>

        <button class="fold-btn" type="button" @click="collapsed = !collapsed">
          {{ collapsed ? '展开' : '收起' }}
        </button>
      </div>
    </template>

    <div v-if="collapsed" class="folded-text">已收起个人英雄熟练度，点击右上角「展开」查看</div>

    <div v-else-if="entries.length === 0" class="empty-text">
      暂无熟练度数据（需要游戏客户端运行并已登录）
    </div>

    <div v-else-if="mode === 'winrate' && rows.length === 0" class="empty-text">
      最近 20 局里没有你的英雄 —— 客户端本地只保留 20 局记录
    </div>

    <template v-else>
      <div class="mastery-grid">
        <div
          v-for="(row, idx) in visibleRows"
          :key="row.championId"
          class="mastery-tile"
          :class="{ 'is-top': mode === 'mastery' && idx < 3 }"
          :title="tileTooltip(row)"
        >
          <div class="icon-wrap">
            <img
              v-if="row.championIconUrl && !isBroken(row.championIconUrl)"
              class="champ-icon"
              :src="row.championIconUrl"
              :alt="row.championName"
              @error="markBroken(row.championIconUrl)"
            />
            <span v-else class="champ-icon champ-icon--empty">?</span>
            <span class="level-badge">{{ row.championLevel }}</span>
          </div>

          <div class="tile-body">
            <div class="tile-top">
              <span class="champ-name">{{ row.championName }}</span>
              <span class="points-val">{{ formatPoints(row.championPoints) }}</span>
            </div>

            <div class="tile-sub">
              <span v-if="row.highestGrade" class="grade-tag" :class="gradeClass(row.highestGrade)">
                {{ row.highestGrade }}
              </span>
              <span v-if="row.recentGames > 0" class="recent-pill">
                {{ row.recentWins }}胜/{{ row.recentGames }}场
              </span>
              <span v-else-if="row.lastPlayTime" class="last-play">
                {{ formatDate(row.lastPlayTime) }}
              </span>
            </div>

            <div class="points-bar">
              <span class="points-fill" :style="{ width: `${barPercent(row.championPoints)}%` }" />
            </div>
          </div>
        </div>
      </div>

      <div v-if="rows.length > VISIBLE_LIMIT" class="grid-footer">
        <button class="expand-btn" type="button" @click="expanded = !expanded">
          {{ expanded ? '收起列表' : `展开全部 ${rows.length} 个` }}
        </button>
      </div>
    </template>
  </el-card>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  buildMasteryRows,
  sortMasteryRows,
  type ChampionMastery,
  type MasteryRow,
  type MasterySortMode,
  type RecentMatchesSummary
} from '../../../../shared/match';
import { useBrokenIcons } from '../../composables/useBrokenIcons';

const props = defineProps<{ entries: ChampionMastery[]; recent: RecentMatchesSummary | null }>();

const { isBroken, markBroken } = useBrokenIcons();

const mode = ref<MasterySortMode>('mastery');
const expanded = ref<boolean>(false);
const collapsed = ref<boolean>(false);

/** 默认展示 10 个（与上方 5 列对齐，刚好 2 行），大幅压低纵向占比 */
const VISIBLE_LIMIT = 10;

const rows = computed(() =>
  sortMasteryRows(buildMasteryRows(props.entries, props.recent), mode.value)
);

const visibleRows = computed(() =>
  expanded.value ? rows.value : rows.value.slice(0, VISIBLE_LIMIT)
);

const maxPoints = computed<number>(() => {
  let max = 0;
  for (const entry of props.entries) {
    if (entry.championPoints > max) max = entry.championPoints;
  }
  return max;
});

function barPercent(points: number): number {
  if (maxPoints.value <= 0 || points <= 0) return 0;
  return Math.max(6, Math.min(100, Math.round((points / maxPoints.value) * 100)));
}

function gradeClass(grade: string): string {
  if (grade.startsWith('S')) return 'grade-tag--top';
  if (grade.startsWith('A')) return 'grade-tag--high';
  return 'grade-tag--mid';
}

function formatPoints(points: number): string {
  if (points >= 10000) return `${(points / 10000).toFixed(1)}万`;
  return String(points);
}

function formatDate(timestampMs: number): string {
  const d = new Date(timestampMs);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

function tileTooltip(row: MasteryRow): string {
  const parts = [
    row.championName,
    `Lv.${row.championLevel}`,
    `熟练度 ${row.championPoints.toLocaleString()}`
  ];
  if (row.highestGrade) parts.push(`最高评级 ${row.highestGrade}`);
  if (row.recentGames > 0) {
    const rate = Math.round((row.recentWins / row.recentGames) * 100);
    parts.push(`近20局 ${row.recentWins}胜/${row.recentGames}场 (${rate}%)`);
  }
  if (row.lastPlayTime) parts.push(`最近使用 ${formatDate(row.lastPlayTime)}`);
  return parts.join(' · ');
}
</script>

<style scoped>
.card-header {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.mastery-count {
  font-size: 10px;
  color: var(--hx-text-faint);
  margin-right: auto;
}

.sort-switch {
  display: inline-flex;
  border: 1px solid var(--hx-line);
  background: var(--hx-panel-2);
}

.sort-btn {
  background: transparent;
  border: none;
  color: var(--hx-text-faint);
  font-family: inherit;
  font-size: 11px;
  letter-spacing: 0.04em;
  padding: 3px 9px;
  cursor: pointer;
  transition:
    color 0.12s,
    background 0.12s;
}

.sort-btn + .sort-btn {
  border-left: 1px solid var(--hx-line);
}

.sort-btn:hover {
  color: var(--hx-text);
}

.sort-btn.is-active {
  color: var(--hx-blue-bright);
  background: var(--hx-tint-blue);
  font-weight: 600;
}

.fold-btn {
  background: transparent;
  border: 1px solid var(--hx-line);
  color: var(--hx-text-dim);
  font-family: inherit;
  font-size: 11px;
  letter-spacing: 0.08em;
  padding: 3px 10px;
  cursor: pointer;
}

.fold-btn:hover {
  color: var(--hx-gold);
  border-color: var(--hx-line-strong);
}

.folded-text,
.empty-text {
  font-size: 12px;
  color: var(--hx-text-faint);
}

/* 多列紧凑卡片网格：默认宽度下每行 5 个，窄屏自适应换行 */
.mastery-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(168px, 1fr));
  gap: 8px;
}

.mastery-tile {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 7px 9px;
  background: var(--hx-panel-2);
  border: 1px solid var(--hx-line);
  min-width: 0;
  transition:
    border-color 0.14s,
    background 0.14s;
}

.mastery-tile:hover {
  border-color: var(--hx-line-strong);
  background: var(--hx-panel-3);
}

.mastery-tile.is-top {
  border-color: color-mix(in srgb, var(--hx-gold) 45%, transparent);
  background: color-mix(in srgb, var(--hx-gold) 7%, var(--hx-panel-2));
}

.icon-wrap {
  position: relative;
  width: 34px;
  height: 34px;
  flex-shrink: 0;
}

.champ-icon {
  width: 34px;
  height: 34px;
  object-fit: cover;
  display: block;
  border: 1px solid var(--hx-line-strong);
  background: var(--hx-panel-3);
}

.champ-icon--empty {
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  color: var(--hx-text-faint);
}

.level-badge {
  position: absolute;
  right: -4px;
  bottom: -4px;
  min-width: 16px;
  padding: 0 3px;
  font-size: 9px;
  line-height: 13px;
  text-align: center;
  font-family: monospace;
  font-weight: 700;
  color: var(--hx-gold-bright);
  background: var(--hx-panel);
  border: 1px solid var(--hx-gold-deep);
}

.tile-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.tile-top {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 6px;
  min-width: 0;
}

.champ-name {
  font-size: 12px;
  font-weight: 600;
  color: var(--hx-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.points-val {
  flex-shrink: 0;
  font-size: 12px;
  font-family: monospace;
  font-weight: 700;
  color: var(--hx-gold);
  font-variant-numeric: tabular-nums;
}

.tile-sub {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 10px;
  line-height: 1.2;
  min-height: 13px;
}

.grade-tag {
  font-family: monospace;
  font-weight: 700;
  flex-shrink: 0;
}

.grade-tag--top {
  color: var(--hx-gold-bright);
}

.grade-tag--high {
  color: var(--hx-blue-bright);
}

.grade-tag--mid {
  color: var(--hx-text-dim);
}

.recent-pill {
  color: var(--hx-blue-bright);
  font-family: monospace;
  white-space: nowrap;
}

.last-play {
  color: var(--hx-text-faint);
  font-family: monospace;
  white-space: nowrap;
}

.points-bar {
  height: 2px;
  width: 100%;
  background: var(--hx-line-faintest);
  overflow: hidden;
  margin-top: 1px;
}

.points-fill {
  display: block;
  height: 100%;
  background: linear-gradient(90deg, var(--hx-gold-deep), var(--hx-gold-bright));
}

.grid-footer {
  margin-top: 10px;
  display: flex;
  justify-content: center;
}

.expand-btn {
  background: transparent;
  border: 1px solid var(--hx-line);
  color: var(--hx-text-dim);
  font-family: inherit;
  font-size: 11px;
  letter-spacing: 0.06em;
  padding: 4px 14px;
  cursor: pointer;
  transition:
    color 0.12s,
    border-color 0.12s;
}

.expand-btn:hover {
  color: var(--hx-gold);
  border-color: var(--hx-line-strong);
}
</style>
