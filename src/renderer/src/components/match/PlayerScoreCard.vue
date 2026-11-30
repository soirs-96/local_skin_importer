<template>
  <el-card class="score-card" shadow="never">
    <template #header>
      <div class="card-header">
        <span class="hx-diamond" />
        <span class="hx-label">表现分</span>
        <span class="scope-label hx-label">近 {{ summary.games }} 场排位</span>
        <el-tooltip
          placement="top"
          content="分数按各位置基准值折算（辅助经济份额低不吃亏）；同场对比为与同场十人均值之差。"
        >
          <span class="help-badge" tabindex="0">?</span>
        </el-tooltip>
      </div>
    </template>

    <!-- 紧凑双栏：左大号综合分徽章 + 右四维指标双列进度条 -->
    <div class="score-body">
      <div class="score-badge">
        <div class="big-score">
          <span class="big-num">{{ summary.score.toFixed(1) }}</span>
          <span class="big-unit">分</span>
        </div>
        <div class="badge-meta">
          <span class="vs-pill" :class="vsClass">{{ vsText }}</span>
          <span class="badge-sub">
            {{ mainPositionText }} · 补刀 {{ csShareText }}
          </span>
        </div>
      </div>

      <div class="dims-grid">
        <div v-for="dim in dims" :key="dim.key" class="dim-tile">
          <div class="dim-head">
            <span class="dim-name">{{ dim.name }}</span>
            <span class="dim-val">{{ dim.value }}</span>
          </div>
          <span class="dim-bar">
            <span class="dim-fill" :style="{ width: dim.pct + '%' }" />
          </span>
        </div>
      </div>
    </div>

    <div v-if="summary.byPosition.length > 1" class="pos-list">
      <div v-for="row in summary.byPosition" :key="row.position" class="pos-chip">
        <span class="pos-name">{{ row.label }}</span>
        <span class="pos-score">{{ row.score.toFixed(1) }}</span>
        <span class="pos-games">{{ row.games }}场</span>
      </div>
    </div>
  </el-card>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { PlayerScoreSummary } from '../../../../shared/scoring';

const props = defineProps<{ summary: PlayerScoreSummary }>();

/** 同场对比:他跟同场那几个人比出来的差值。 */
const vsText = computed<string>(() => {
  const value = props.summary.vsAverage;
  if (value > 0.05) return `同场 +${value.toFixed(1)}`;
  if (value < -0.05) return `同场 ${value.toFixed(1)}`;
  return '同场持平';
});

const vsClass = computed<string>(() => {
  if (props.summary.vsAverage > 0.05) return 'is-up';
  if (props.summary.vsAverage < -0.05) return 'is-down';
  return '';
});

const mainPositionText = computed<string>(() => {
  const main = props.summary.byPosition[0];
  if (!main) return '位置未识别';
  return main.games > 0 ? `${main.label} ${main.games}场` : main.label;
});

interface DimRow {
  key: string;
  name: string;
  pct: number;
  value: string;
}

const dims = computed<DimRow[]>(() => {
  const s = props.summary;
  return [
    {
      key: 'kp',
      name: '参团率',
      pct: Math.round(s.breakdown.participation * 100),
      value: `${Math.round(s.metrics.kp * 100)}%`
    },
    {
      key: 'gold',
      name: '经济份额',
      pct: Math.round(s.breakdown.economy * 100),
      value: `${Math.round(s.metrics.goldShare * 100)}%`
    },
    {
      key: 'damage',
      name: '伤害份额',
      pct: Math.round(s.breakdown.damage * 100),
      value: `${Math.round(s.metrics.damageShare * 100)}%`
    },
    {
      key: 'kda',
      name: 'KDA',
      pct: Math.round(s.breakdown.kda * 100),
      value: s.metrics.kda.toFixed(1)
    }
  ];
});

const csShareText = computed<string>(() => `${Math.round(props.summary.metrics.csShare * 100)}%`);
</script>

<style scoped>
.score-card :deep(.el-card__header) {
  padding: 10px 14px;
}
.score-card :deep(.el-card__body) {
  padding: 12px 14px;
}
.card-header {
  display: flex;
  align-items: center;
  gap: 8px;
}
.scope-label {
  margin-left: auto;
  color: var(--hx-text-faint);
}
.help-badge {
  width: 17px;
  height: 17px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--hx-line-strong);
  color: var(--hx-gold);
  font-family: monospace;
  font-size: 11px;
  cursor: help;
}

.score-body {
  display: grid;
  grid-template-columns: 204px minmax(0, 1fr);
  gap: 16px;
  align-items: center;
}

.score-badge {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 14px;
  background: var(--hx-inset);
  border: 1px solid var(--hx-line-strong);
}

.big-score {
  display: flex;
  align-items: baseline;
  gap: 5px;
}

.big-num {
  font-family: monospace;
  font-size: 34px;
  line-height: 1;
  color: var(--hx-gold-bright);
  text-shadow: 0 0 16px var(--hx-gold-glow);
}

.big-unit {
  font-size: 12px;
  color: var(--hx-text-dim);
}

.badge-meta {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.vs-pill {
  font-size: 11px;
  color: var(--hx-text-dim);
}
.vs-pill.is-up {
  color: var(--hx-blue);
}
.vs-pill.is-down {
  color: var(--hx-danger);
}

.badge-sub {
  font-size: 11px;
  color: var(--hx-text-faint);
}

.dims-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px 18px;
}

.dim-tile {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
}

.dim-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.dim-name {
  font-size: 11px;
  color: var(--hx-text-dim);
}

.dim-val {
  font-family: monospace;
  font-size: 12px;
  color: var(--hx-text);
}

.dim-bar {
  height: 5px;
  background: var(--hx-panel-3);
  overflow: hidden;
}

.dim-fill {
  display: block;
  height: 100%;
  background: linear-gradient(90deg, var(--hx-blue-deep), var(--hx-blue));
}

.pos-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 12px;
  margin-top: 10px;
  padding-top: 8px;
  border-top: 1px solid var(--hx-line-soft);
}

.pos-chip {
  display: inline-flex;
  align-items: baseline;
  gap: 5px;
  padding: 2px 8px;
  background: var(--hx-panel-2);
  border: 1px solid var(--hx-line-soft);
  font-size: 11px;
}

.pos-name {
  color: var(--hx-text-dim);
}

.pos-score {
  font-family: monospace;
  color: var(--hx-gold);
}

.pos-games {
  font-size: 10px;
  color: var(--hx-text-faint);
}

@media (max-width: 680px) {
  .score-body {
    grid-template-columns: 1fr;
  }
}
</style>
