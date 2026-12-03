<template>
  <section class="comp-card">
    <!-- 顶部栏：标题 + 来源/Token/走势徽章 + 一键触发按钮 -->
    <div class="comp-head">
      <div class="comp-head-left">
        <span class="hx-diamond hx-diamond--blue comp-diamond" />
        <span class="comp-title">AI 阵容节奏分析</span>
        <span v-if="!hasTeams" class="meta-pill meta-pill--wait">待进局可用</span>
        <span v-if="trendMeta && hasCurrentResult" class="trend-pill" :class="trendMeta.cls">
          {{ trendMeta.label }}
        </span>
        <span
          v-if="hasCurrentResult && state?.cacheHit"
          class="meta-pill meta-pill--cache"
          title="命中服务端同阵容缓存，不重复消耗今日次数"
        >
          秒回
        </span>
        <span
          v-else-if="hasCurrentResult && state?.source === 'custom_key'"
          class="meta-pill meta-pill--custom"
          title="由本地自定义 DeepSeek Key 生成"
        >
          自定义Key
        </span>
        <span
          v-if="hasCurrentResult && state?.usage"
          class="meta-pill meta-pill--tok"
          :title="`输入 ${state.usage.promptTokens} + 输出 ${state.usage.completionTokens} = ${state.usage.totalTokens} tokens`"
        >
          {{ state.usage.totalTokens }} tok
        </span>
      </div>

      <div class="comp-head-actions">
        <el-button
          size="small"
          type="primary"
          class="analyze-btn"
          :loading="busy"
          :disabled="!canAnalyze"
          @click="onAnalyze(hasCurrentResult)"
        >
          {{ hasCurrentResult ? '重析' : 'AI 分析' }}
        </el-button>
        <button
          v-if="hasCurrentResult || visibleError"
          type="button"
          class="toggle-btn"
          @click="expanded = !expanded"
        >
          {{ expanded ? '收起' : '展开' }}
        </button>
      </div>
    </div>

    <!-- 未生成时的紧凑说明行 -->
    <div v-if="!hasCurrentResult && !busy && !visibleError" class="comp-idle">
      <span v-if="hasTeams" class="idle-text">
        一键推演双方<strong>前/中/后期胜率曲线</strong>与各阶段打法（按需触发，同局缓存复用）
      </span>
      <span v-else class="idle-text">
        进入读条读取双方 10 人阵容后，可一键推演<strong>前/中/后期胜率波动</strong>与打法思路
      </span>
      <span v-if="quotaHint" class="quota-hint">{{ quotaHint }}</span>
    </div>

    <!-- 加载中状态 -->
    <div v-else-if="busy" class="comp-loading">
      <span class="loading-dot" />
      <span>正在结合敌我 10 人阵容推演前中后期胜率与节奏…</span>
    </div>

    <!-- 错误 / 配额 / 后端未上线提示 -->
    <div v-else-if="visibleError && expanded" class="comp-error">
      <p class="err-msg">{{ visibleError }}</p>
      <div class="err-actions">
        <button
          v-if="showConfigKeyBtn"
          type="button"
          class="err-link"
          @click="onOpenLlmConfig"
        >
          配置本地 DeepSeek Key ›
        </button>
        <button type="button" class="err-link" @click="onAnalyze(true)">重试</button>
      </div>
    </div>

    <!-- 分析结果主体 -->
    <div v-if="hasCurrentResult && expanded && !busy" class="comp-body">
      <div v-if="state?.error" class="warn-strip">{{ state.error }}</div>

      <!-- 1. 胜率波动曲线（SVG 双色折线 + 50% 均势虚线） -->
      <div v-if="winRates" class="curve-box">
        <div class="curve-head">
          <span class="curve-label">我方胜率波动推演</span>
          <span class="curve-vs-legend">
            <i class="dot-ally" /> 我方优势 &nbsp; <i class="dot-enemy" /> 敌方占优
          </span>
        </div>

        <svg class="curve-svg" viewBox="0 0 320 88" preserveAspectRatio="none" aria-label="双方胜率波动曲线">
          <defs>
            <linearGradient id="compCurveArea" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#0ac8b9" stop-opacity="0.28" />
              <stop offset="100%" stop-color="#0ac8b9" stop-opacity="0.02" />
            </linearGradient>
          </defs>

          <!-- 50% 均势基准线 -->
          <line x1="20" y1="44" x2="300" y2="44" stroke="rgba(200, 170, 110, 0.32)" stroke-dasharray="3 3" stroke-width="1" />
          <text x="304" y="47" text-anchor="end" fill="rgba(200, 170, 110, 0.65)" font-size="8.5">
            50%
          </text>

          <!-- 渐变填充区域 -->
          <path :d="areaPath" fill="url(#compCurveArea)" />

          <!-- 胜率走势折线 -->
          <polyline
            :points="polylinePoints"
            fill="none"
            stroke="#0ac8b9"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          />

          <!-- 三个阶段节点 -->
          <g v-for="pt in chartPoints" :key="pt.id">
            <circle
              :cx="pt.x"
              :cy="pt.y"
              r="4.2"
              :fill="pt.color"
              stroke="#091428"
              stroke-width="1.5"
            />
            <text
              :x="pt.x"
              :y="pt.y - 8"
              text-anchor="middle"
              :fill="pt.color"
              font-size="10.5"
              font-weight="700"
            >
              {{ pt.value }}%
            </text>
            <text
              :x="pt.x"
              y="83"
              text-anchor="middle"
              fill="rgba(240, 230, 210, 0.72)"
              font-size="9"
            >
              {{ pt.label }}
            </text>
          </g>
        </svg>

        <!-- 三阶段精确对比条 -->
        <div class="ratio-strip">
          <div v-for="pt in chartPoints" :key="`r-${pt.id}`" class="ratio-cell">
            <span class="ratio-name">{{ pt.shortLabel }}</span>
            <span class="ratio-val" :style="{ color: pt.color }">
              {{ pt.value }} : {{ 100 - pt.value }}
            </span>
          </div>
        </div>

        <p v-if="parsed?.summary" class="curve-summary">{{ parsed.summary }}</p>
      </div>

      <!-- 2. 前 / 中 / 后期节奏过滤与要点 -->
      <div v-if="nonEmptyStages.length > 0" class="stages-section">
        <div class="stage-filter-bar">
          <button
            type="button"
            class="stage-chip"
            :class="{ 'is-active': stageFilter === 'all' }"
            @click="stageFilter = 'all'"
          >
            全阶段
          </button>
          <button
            v-for="st in nonEmptyStages"
            :key="`f-${st.id}`"
            type="button"
            class="stage-chip"
            :class="{ 'is-active': stageFilter === st.id }"
            @click="stageFilter = st.id"
          >
            {{ st.label }}
          </button>
        </div>

        <div class="stage-list">
          <div v-for="st in visibleStages" :key="st.id" class="stage-card" :class="`stage-card--${st.id}`">
            <div class="stage-card-head">
              <span class="stage-name">{{ st.label }}</span>
              <span class="stage-win">{{ st.windowLabel }}</span>
            </div>
            <ul class="stage-points">
              <li v-for="(p, idx) in st.points" :key="`${st.id}-${idx}`">{{ p }}</li>
            </ul>
          </div>
        </div>
      </div>

      <!-- 3. 胜负手 / 防备点 -->
      <div v-if="parsed && parsed.keyPoints.length > 0" class="key-box">
        <div class="key-head">
          <span class="hx-diamond key-diamond" />
          <span>胜负手 & 关键防备</span>
        </div>
        <ul class="key-points">
          <li v-for="(kp, idx) in parsed.keyPoints" :key="`kp-${idx}`">{{ kp }}</li>
        </ul>
      </div>

      <!-- 4. 结构异常时的原文兜底展示 -->
      <pre
        v-if="nonEmptyStages.length === 0 && !winRates && state?.markdown"
        class="raw-fallback"
      >{{ state.markdown }}</pre>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue';
import {
  buildCompKey,
  type CompAnalysisRequest,
  type CompAnalysisState,
  type CompPowerTrend
} from '../../../../shared/compAnalysis';
import type { AiStatus } from '../../../../shared/match';

const props = defineProps<{
  gameMode: string;
  allyChampions: string[];
  enemyChampions: string[];
  myChampion?: string;
  rosterHighlights?: string[];
}>();

const state = shallowRef<CompAnalysisState | null>(null);
const aiStatus = shallowRef<AiStatus | null>(null);
const busy = ref(false);
const expanded = ref(true);
const stageFilter = ref<'all' | 'early' | 'mid' | 'late'>('all');

const requestPayload = computed<CompAnalysisRequest>(() => ({
  gameMode: props.gameMode || '5v5 峡谷',
  allyChampions: props.allyChampions,
  enemyChampions: props.enemyChampions,
  myChampion: props.myChampion,
  rosterHighlights: props.rosterHighlights
}));

const currentCompKey = computed<string>(() => buildCompKey(requestPayload.value));

const hasTeams = computed<boolean>(
  () => props.allyChampions.length > 0 && props.enemyChampions.length > 0
);

const canAnalyze = computed<boolean>(() => hasTeams.value && !busy.value);

/** 仅当主进程缓存的结果与当前十人阵容一致时才渲染，避免展示上一把的旧分析。 */
const isMatchingComp = computed<boolean>(
  () => Boolean(state.value?.compKey && state.value.compKey === currentCompKey.value)
);

const hasCurrentResult = computed<boolean>(
  () => isMatchingComp.value && Boolean(state.value?.markdown)
);

const parsed = computed(() => (hasCurrentResult.value ? state.value?.parsed ?? null : null));
const winRates = computed(() => parsed.value?.winRates ?? null);

const visibleError = computed<string | null>(() => {
  if (!isMatchingComp.value) return null;
  if (state.value?.markdown) return null;
  return state.value?.error ?? null;
});

const showConfigKeyBtn = computed<boolean>(() => {
  const code = state.value?.errorCode;
  return (
    code === 'ENDPOINT_NOT_READY' ||
    code === 'NOT_VIP' ||
    code === 'QUOTA_EXCEEDED' ||
    code === 'SERVICE_DISABLED' ||
    code === 'KEY_NOT_CONFIGURED'
  );
});

const quotaHint = computed<string>(() => {
  const st = state.value?.aiStatus ?? aiStatus.value;
  if (!st || !st.enabled) return '';
  if (st.dailyLimit > 0) {
    return `今日余 ${st.remainingToday}/${st.dailyLimit} 次`;
  }
  return '';
});

const TREND_MAP: Record<CompPowerTrend, { label: string; cls: string }> = {
  early: { label: '前期抢节奏', cls: 'trend--early' },
  mid: { label: '中期发力', cls: 'trend--mid' },
  late: { label: '后期大核', cls: 'trend--late' },
  balanced: { label: '全期胶着', cls: 'trend--balanced' }
};

const trendMeta = computed(() => {
  if (!parsed.value?.winRates) return null;
  return TREND_MAP[parsed.value.trend];
});

function rateToY(rate: number): number {
  // 20% -> y=68, 50% -> y=44, 80% -> y=20
  const clamped = Math.max(20, Math.min(80, rate));
  return Math.round(68 - ((clamped - 20) / 60) * 48);
}

function rateColor(rate: number): string {
  if (rate >= 52) return '#0ac8b9';
  if (rate <= 48) return '#ef6c6c';
  return '#c8aa6e';
}

const chartPoints = computed(() => {
  const wr = winRates.value;
  if (!wr) return [];
  return [
    {
      id: 'early' as const,
      label: '前期 0-15m',
      shortLabel: '前期',
      x: 52,
      y: rateToY(wr.early),
      value: wr.early,
      color: rateColor(wr.early)
    },
    {
      id: 'mid' as const,
      label: '中期 15-25m',
      shortLabel: '中期',
      x: 160,
      y: rateToY(wr.mid),
      value: wr.mid,
      color: rateColor(wr.mid)
    },
    {
      id: 'late' as const,
      label: '后期 25m+',
      shortLabel: '后期',
      x: 268,
      y: rateToY(wr.late),
      value: wr.late,
      color: rateColor(wr.late)
    }
  ];
});

const polylinePoints = computed<string>(() =>
  chartPoints.value.map((p) => `${p.x},${p.y}`).join(' ')
);

const areaPath = computed<string>(() => {
  const pts = chartPoints.value;
  if (pts.length !== 3) return '';
  return `M ${pts[0].x} 70 L ${pts[0].x} ${pts[0].y} L ${pts[1].x} ${pts[1].y} L ${pts[2].x} ${pts[2].y} L ${pts[2].x} 70 Z`;
});

const nonEmptyStages = computed(() =>
  (parsed.value?.stages ?? []).filter((s) => s.points.length > 0)
);

const visibleStages = computed(() => {
  if (stageFilter.value === 'all') return nonEmptyStages.value;
  return nonEmptyStages.value.filter((s) => s.id === stageFilter.value);
});

async function loadCached(): Promise<void> {
  try {
    state.value = await window.api.getCompAnalysis();
  } catch {
    // 静默忽略读取异常
  }
  try {
    aiStatus.value = await window.api.getAiStatus();
  } catch {
    // 未登录时忽略
  }
}

async function onAnalyze(force: boolean): Promise<void> {
  if (!canAnalyze.value) return;
  busy.value = true;
  expanded.value = true;
  stageFilter.value = 'all';
  try {
    const res = await window.api.analyzeComp({
      ...requestPayload.value,
      force
    });
    state.value = res;
    if (res.aiStatus) {
      aiStatus.value = res.aiStatus;
    }
  } catch (e: unknown) {
    state.value = {
      compKey: currentCompKey.value,
      markdown: null,
      parsed: null,
      error: e instanceof Error ? e.message : String(e),
      inflight: false,
      generatedAt: null
    };
  } finally {
    busy.value = false;
  }
}

function onOpenLlmConfig(): void {
  void window.api.openLlmConfig();
}

onMounted(() => {
  void loadCached();
});
</script>

<style scoped>
.comp-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 9px 10px;
  background: linear-gradient(180deg, rgba(10, 200, 185, 0.06), rgba(9, 20, 40, 0.92));
  border: 1px solid var(--hx-tint-blue-mid);
}

.comp-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.comp-head-left {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  flex-wrap: wrap;
}

.comp-diamond {
  width: 6px;
  height: 6px;
  flex-shrink: 0;
}

.comp-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--hx-gold-bright);
  letter-spacing: 0.05em;
  white-space: nowrap;
}

.trend-pill,
.meta-pill {
  padding: 0 5px;
  font-size: 9.5px;
  line-height: 16px;
  border-radius: 2px;
  white-space: nowrap;
}

.trend--early {
  color: #f4c66a;
  border: 1px solid rgba(244, 198, 106, 0.45);
  background: rgba(244, 198, 106, 0.1);
}

.trend--mid {
  color: #7cc4ff;
  border: 1px solid rgba(124, 196, 255, 0.45);
  background: rgba(124, 196, 255, 0.1);
}

.trend--late {
  color: var(--hx-blue-bright);
  border: 1px solid var(--hx-tint-blue-mid);
  background: var(--hx-tint-blue-faint);
}

.trend--balanced {
  color: var(--hx-text-dim);
  border: 1px solid var(--hx-border);
  background: var(--hx-inset);
}

.meta-pill--wait {
  color: var(--hx-blue-bright);
  border: 1px solid var(--hx-tint-blue-mid);
  background: var(--hx-inset);
}

.meta-pill--cache {
  color: #7ae2b8;
  border: 1px solid rgba(122, 226, 184, 0.4);
  background: rgba(122, 226, 184, 0.1);
}

.meta-pill--custom {
  color: var(--hx-gold);
  border: 1px solid rgba(200, 170, 110, 0.4);
  background: rgba(200, 170, 110, 0.08);
}

.meta-pill--tok {
  font-family: var(--hx-font-mono);
  color: var(--hx-text-muted);
  border: 1px solid var(--hx-border);
  background: var(--hx-inset);
}

.comp-head-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.analyze-btn {
  height: 24px;
  padding: 0 9px;
  font-size: 11px;
}

.toggle-btn {
  border: 1px solid var(--hx-border);
  background: transparent;
  color: var(--hx-text-dim);
  font-size: 10.5px;
  padding: 2px 6px;
  cursor: pointer;
}

.toggle-btn:hover {
  color: var(--hx-gold-bright);
  border-color: var(--hx-gold-dim);
}

.comp-idle {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 11px;
  color: var(--hx-text-dim);
  line-height: 1.5;
}

.idle-text strong {
  color: var(--hx-text);
  font-weight: 600;
}

.quota-hint {
  font-size: 10px;
  color: var(--hx-text-muted);
  white-space: nowrap;
}

.comp-loading {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 8px 6px;
  font-size: 11.5px;
  color: var(--hx-blue-bright);
}

.loading-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--hx-blue-bright);
  box-shadow: 0 0 8px var(--hx-blue-glow);
  animation: comp-pulse 1s ease-in-out infinite;
}

@keyframes comp-pulse {
  0%,
  100% {
    opacity: 1;
    transform: scale(1);
  }
  50% {
    opacity: 0.4;
    transform: scale(0.8);
  }
}

.comp-error {
  padding: 8px 9px;
  border: 1px solid rgba(239, 108, 108, 0.38);
  background: rgba(239, 108, 108, 0.08);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.err-msg {
  margin: 0;
  font-size: 11px;
  color: #f3a1a1;
  line-height: 1.5;
}

.err-actions {
  display: flex;
  align-items: center;
  gap: 10px;
}

.err-link {
  border: none;
  background: transparent;
  padding: 0;
  font-size: 11px;
  color: var(--hx-gold-bright);
  cursor: pointer;
}

.err-link:hover {
  text-decoration: underline;
}

.comp-body {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.warn-strip {
  padding: 4px 8px;
  font-size: 10.5px;
  color: #f4c66a;
  background: rgba(244, 198, 106, 0.09);
  border: 1px solid rgba(244, 198, 106, 0.35);
}

/* 胜率波动曲线 */
.curve-box {
  padding: 8px 9px;
  background: var(--hx-inset);
  border: 1px solid var(--hx-border);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.curve-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 10.5px;
}

.curve-label {
  color: var(--hx-gold);
  font-weight: 600;
  letter-spacing: 0.04em;
}

.curve-vs-legend {
  color: var(--hx-text-muted);
  font-size: 10px;
  display: inline-flex;
  align-items: center;
}

.dot-ally,
.dot-enemy {
  display: inline-block;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  margin-right: 3px;
}

.dot-ally {
  background: #0ac8b9;
}

.dot-enemy {
  background: #ef6c6c;
}

.curve-svg {
  width: 100%;
  height: 88px;
  display: block;
}

.ratio-strip {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 4px;
  padding-top: 2px;
  border-top: 1px solid rgba(200, 170, 110, 0.14);
}

.ratio-cell {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  font-size: 10.5px;
}

.ratio-name {
  color: var(--hx-text-muted);
}

.ratio-val {
  font-family: var(--hx-font-mono);
  font-weight: 600;
}

.curve-summary {
  margin: 0;
  font-size: 11px;
  color: var(--hx-text);
  line-height: 1.45;
  padding-top: 3px;
  border-top: 1px dashed rgba(200, 170, 110, 0.16);
}

/* 三阶段打法 */
.stages-section {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.stage-filter-bar {
  display: flex;
  align-items: center;
  gap: 4px;
}

.stage-chip {
  padding: 2px 8px;
  font-size: 10.5px;
  color: var(--hx-text-dim);
  background: var(--hx-inset);
  border: 1px solid var(--hx-border);
  cursor: pointer;
}

.stage-chip:hover {
  color: var(--hx-text);
  border-color: var(--hx-gold-dim);
}

.stage-chip.is-active {
  color: var(--hx-blue-bright);
  border-color: var(--hx-tint-blue-mid);
  background: var(--hx-tint-blue-faint);
  font-weight: 600;
}

.stage-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.stage-card {
  padding: 7px 9px;
  background: var(--hx-panel-2);
  border: 1px solid var(--hx-border);
  border-left: 2px solid var(--hx-gold-dim);
}

.stage-card--early {
  border-left-color: #f4c66a;
}

.stage-card--mid {
  border-left-color: #7cc4ff;
}

.stage-card--late {
  border-left-color: #0ac8b9;
}

.stage-card-head {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 4px;
}

.stage-name {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--hx-gold-bright);
}

.stage-win {
  font-size: 10px;
  font-family: var(--hx-font-mono);
  color: var(--hx-text-muted);
}

.stage-points {
  margin: 0;
  padding-left: 14px;
  display: flex;
  flex-direction: column;
  gap: 3px;
  font-size: 11px;
  color: var(--hx-text);
  line-height: 1.5;
}

/* 胜负手 */
.key-box {
  padding: 7px 9px;
  background: rgba(200, 170, 110, 0.08);
  border: 1px solid rgba(200, 170, 110, 0.32);
}

.key-head {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--hx-gold-bright);
  margin-bottom: 4px;
}

.key-diamond {
  width: 5px;
  height: 5px;
}

.key-points {
  margin: 0;
  padding-left: 14px;
  display: flex;
  flex-direction: column;
  gap: 3px;
  font-size: 11px;
  color: var(--hx-text);
  line-height: 1.5;
}

.raw-fallback {
  margin: 0;
  padding: 8px;
  white-space: pre-wrap;
  word-break: break-word;
  font-size: 11px;
  line-height: 1.55;
  color: var(--hx-text);
  background: var(--hx-inset);
  border: 1px solid var(--hx-border);
  font-family: inherit;
}
</style>
