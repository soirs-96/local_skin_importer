<template>
  <div class="ai-panel">
    <!-- 子视图切换条：仅在独立嵌入模式展示；当顶部已有独立「攻略 / AI选人」Tab 时隐藏 -->
    <div v-if="!hideSubviewBar" class="subview-bar">
      <div class="subview-tabs">
        <button
          type="button"
          class="subview-btn"
          :class="{ 'is-active': subView === 'guide' }"
          @click="subView = 'guide'"
        >
          <span>英雄攻略</span>
          <span class="subview-tag">真实数据</span>
        </button>
        <button
          type="button"
          class="subview-btn"
          :class="{ 'is-active': subView === 'ai' }"
          @click="subView = 'ai'"
        >
          <span>AI 选人</span>
        </button>
      </div>
      <span v-if="liveChampBadge" class="live-champ-hint" @click="openLiveHeroGuide">
        当前：{{ liveChampBadge }}
      </span>
    </div>

    <!-- 子视图 B：OP.GG 风格英雄攻略（真实版本符文 / 加点 / 出装 / 克制 + 一键写入客户端） -->
    <ChampionGuidePanel
      v-if="!hideSubviewBar && subView === 'guide'"
      :champion-id="guideChampionId"
      :preferred-role="champSelect?.myRole"
      :in-champ-select="Boolean(champSelect)"
      :is-aram="isLikelyAram"
    />

    <!-- 子视图 A：AI 阵容选人 + 对局思路 -->
    <template v-else>
    <!-- 顶部状态栏：VIP 身份 / 配额徽标 + 生成/刷新按钮 -->
    <div class="top-bar">
      <div class="top-main">
        <div class="status-line">
          <span
            class="vip-badge"
            :class="vipBadgeClass"
            :title="vipBadgeTooltip"
          >
            <span class="vip-dot" />
            <span>{{ vipBadgeText }}</span>
          </span>
          <span v-if="state?.cacheHit" class="cache-tag" title="命中 1 小时同阵容缓存，不消耗今日次数">
            秒回
          </span>
          <span
            v-else-if="state?.source === 'custom_key'"
            class="custom-tag"
            title="当前结果由开发者面板中的自定义 Key 兜底生成"
          >
            自定义 Key
          </span>
        </div>

        <div class="meta-line">
          <span class="role-badge" :class="{ 'is-ready': Boolean(myRoleLabel) }">
            {{ myRoleLabel || '位置未定' }}
          </span>
          <span class="progress-text">{{ pickProgressText }}</span>
          <span v-if="generatedAtText" class="gen-time">{{ generatedAtText }}</span>
        </div>
      </div>

      <div class="top-actions">
        <el-button
          size="small"
          type="primary"
          class="gen-btn"
          :loading="busy"
          :disabled="!canGenerate"
          @click="onRecommend"
        >
          {{ state?.markdown ? '刷新' : '生成推荐' }}
        </el-button>
      </div>
    </div>

    <!-- 未登录提示（无本地自定义 Key 时） -->
    <div v-if="statusLoaded && !aiStatus && !llmConfigured" class="notice-card">
      <p class="notice-text">
        {{
          statusError
            ? statusError
            : '请先在主窗口使用小程序同步码登录，即可零配置免费体验官方 AI 阵容推荐。'
        }}
      </p>
      <button type="button" class="notice-btn" @click="refreshStatus">重新检测登录状态</button>
    </div>

    <!-- 后端熔断暂停提示 -->
    <div v-else-if="aiStatus && !aiStatus.enabled && !llmConfigured" class="warn-bar">
      官方 AI 阵容推荐服务暂时维护中，请稍后再试。
    </div>

    <!-- 未解锁 VIP 且当日免费尝鲜次数用尽时的海克斯鎏金激励卡片 -->
    <section v-if="showVipUnlockCard" class="vip-unlock-card">
      <div class="vip-unlock-head">
        <span class="hx-diamond" />
        <div class="vip-unlock-titles">
          <h4 class="vip-unlock-title">解锁无限次 VIP AI 阵容推荐</h4>
          <p class="vip-unlock-sub">
            今日免费尝鲜次数已用完，满足以下{{ requireModeText }}即可自动解锁至臻 VIP：
          </p>
        </div>
      </div>

      <div class="unlock-tracks">
        <!-- 进度条 1：海克斯段位 -->
        <div class="track-item">
          <div class="track-head">
            <span class="track-label">
              海克斯段位：<strong>{{ currentTierText }}</strong>（达最高段位「王者·至臻大宗师」自动解锁）
            </span>
            <span class="track-metric" :class="{ 'is-done': isMaxTier }">
              {{ isMaxTier ? '已达标 ✓' : `${currentExp} / ${targetExp} EXP` }}
            </span>
          </div>
          <div class="track-bar">
            <div class="track-fill track-fill--gold" :style="{ width: `${tierPercent}%` }" />
          </div>
        </div>

        <!-- 进度条 2：精选四维长评 -->
        <div class="track-item">
          <div class="track-head">
            <span class="track-label">
              精选长评进度：<strong>{{ currentReviewCount }} / {{ targetReviewCount }} 条</strong>（在桌面端写满
              {{ targetReviewCount }} 条 ≥20 字锐评永久解锁）
            </span>
            <span class="track-metric" :class="{ 'is-done': isReviewMet }">
              {{ isReviewMet ? '已达标 ✓' : `${reviewPercent}%` }}
            </span>
          </div>
          <div class="track-bar">
            <div class="track-fill track-fill--blue" :style="{ width: `${reviewPercent}%` }" />
          </div>
        </div>
      </div>

      <div class="vip-unlock-foot">
        <button type="button" class="review-cta-btn" @click="onGoWriteReview">
          去写皮肤锐评 (+50 EXP) ›
        </button>
      </div>
    </section>

    <!-- VIP 今日配额已用完提示 -->
    <div v-else-if="isVipQuotaExhausted && !llmConfigured" class="warn-bar">
      今日至臻 VIP 推荐次数已用完（{{ aiStatus?.usedToday }}/{{ aiStatus?.dailyLimit }}），明日 0 点自动刷新。
    </div>

    <div v-if="state?.usedFallback" class="warn-bar">
      当前展示为降级内容（AI 响应未完整匹配模板）
    </div>
    <div v-if="visibleError" class="err-bar">{{ visibleError }}</div>

    <!-- 推荐内容区 -->
    <template v-if="parsed">
      <!-- 双卡片对比：主推英雄 vs 备选英雄（点击任意英雄直跳真实攻略页） -->
      <div v-if="primaryChamps.length > 0 || backupChamps.length > 0" class="hero-compare">
        <section class="hero-box hero-box--primary">
          <div class="box-title hx-label">主推英雄</div>
          <div v-if="primaryChamps.length > 0" class="hero-list">
            <div
              v-for="(c, idx) in primaryChamps"
              :key="`p-${idx}`"
              class="hero-item"
              :class="{ 'is-clickable': c.championId > 0 }"
              :title="c.championId > 0 ? `点击查看 ${c.text} 当前版本真实符文与出装` : c.text"
              @click="c.championId > 0 && openHeroGuide(c.championId)"
            >
              <div class="hero-head">
                <img
                  v-if="c.iconUrl && !isBroken(c.iconUrl)"
                  class="hero-icon"
                  :src="c.iconUrl"
                  :alt="c.text"
                  @error="markBroken(c.iconUrl)"
                />
                <span v-else class="hero-icon hero-icon--empty">{{ c.text.slice(0, 1) }}</span>
                <div class="hero-meta">
                  <span class="hero-name" :title="c.text">{{ c.text }}</span>
                  <span v-if="c.tag" class="hero-note" :title="c.tag">{{ c.tag }}</span>
                </div>
                <span v-if="c.championId > 0" class="hero-guide-link">攻略 ›</span>
              </div>
              <p v-if="c.reason" class="hero-reason" :title="c.reason">{{ c.reason }}</p>
            </div>
          </div>
          <span v-else class="box-empty">—</span>
        </section>

        <section class="hero-box hero-box--backup">
          <div class="box-title hx-label">备选英雄</div>
          <div v-if="backupChamps.length > 0" class="hero-list">
            <div
              v-for="(c, idx) in backupChamps"
              :key="`b-${idx}`"
              class="hero-item"
              :class="{ 'is-clickable': c.championId > 0 }"
              :title="c.championId > 0 ? `点击查看 ${c.text} 当前版本真实符文与出装` : c.text"
              @click="c.championId > 0 && openHeroGuide(c.championId)"
            >
              <div class="hero-head">
                <img
                  v-if="c.iconUrl && !isBroken(c.iconUrl)"
                  class="hero-icon"
                  :src="c.iconUrl"
                  :alt="c.text"
                  @error="markBroken(c.iconUrl)"
                />
                <span v-else class="hero-icon hero-icon--empty">{{ c.text.slice(0, 1) }}</span>
                <div class="hero-meta">
                  <span class="hero-name" :title="c.text">{{ c.text }}</span>
                  <span v-if="c.tag" class="hero-note" :title="c.tag">{{ c.tag }}</span>
                </div>
                <span v-if="c.championId > 0" class="hero-guide-link">攻略 ›</span>
              </div>
              <p v-if="c.reason" class="hero-reason" :title="c.reason">{{ c.reason }}</p>
            </div>
          </div>
          <span v-else class="box-empty">—</span>
        </section>
      </div>

      <div v-if="primaryChamps.length > 0 || backupChamps.length > 0" class="guide-tip-bar">
        <span>点击上方任意英雄卡片，直接切到「英雄攻略」查看当前版本真实符文、加点、出装并一键应用。</span>
      </div>

      <!-- 精简对局思路说明 -->
      <section v-if="strategyText" class="sub-box">
        <div class="box-head">
          <span class="box-title hx-label">对局思路</span>
          <button
            v-if="strategyText.length > 70"
            type="button"
            class="expand-btn"
            @click="strategyExpanded = !strategyExpanded"
          >
            {{ strategyExpanded ? '收起' : '展开' }}
          </button>
        </div>
        <p class="strategy-text" :class="{ 'is-clamped': !strategyExpanded }">
          {{ strategyText }}
        </p>
      </section>

      <!-- 降级模式等非标准分段兜底 -->
      <template v-if="extraSections.length > 0">
        <section v-for="(sec, idx) in extraSections" :key="`x-${idx}`" class="sub-box">
          <div class="box-title hx-label">{{ sec.title }}</div>
          <ul v-if="sec.items.length > 0" class="extra-list">
            <li v-for="(line, i) in sec.items" :key="i">{{ line }}</li>
          </ul>
          <p v-if="sec.text" class="strategy-text">{{ sec.text }}</p>
        </section>
      </template>
    </template>

    <!-- 空状态引导（未展示 VIP 激励卡时） -->
    <div v-else-if="!busy && !showVipUnlockCard" class="state-box">
      <span class="hx-diamond hx-diamond--blue" />
      <p class="state-title">
        {{ champSelect ? '选人阶段已就绪' : '等待进入英雄选择' }}
      </p>
      <p class="state-desc">
        {{
          champSelect
            ? myRoleLabel
              ? '点击右上角「生成推荐」，官方 AI 将结合当前双方阵容给出主推/备选英雄与对局思路；悬停英雄或切到「英雄攻略」可看当前版本真实符文与出装。'
              : '等待客户端分配位置后即可生成针对性推荐；也可直接切到「英雄攻略」搜英雄配符文。'
            : '进入选人阶段自动为你提供阵容建议；平时也可点上方「英雄攻略」随时查任意英雄当前版本出装与符文。'
        }}
      </p>
    </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { ElMessage } from 'element-plus';
import ChampionGuidePanel from './ChampionGuidePanel.vue';
import type {
  AiStatus,
  ChampSelectSession,
  LlmStatus,
  RecommendationState
} from '../../../../shared/match';
import {
  buildChampionIndex,
  extractChampionEntries,
  parseRecommendation,
  type ChampionIndex,
  type RecommendationSection
} from '../../../../shared/recommendation';
import { champSelectRoleLabel } from '../../../../shared/gameLabels';
import { lcuIconUrl } from '../../../../shared/icons';
import { useBrokenIcons } from '../../composables/useBrokenIcons';

const props = defineProps<{
  champSelect: ChampSelectSession | null;
  /** 从「选皮推荐」等外部跳转进来时指定聚焦的英雄 ID */
  guideFocusChampionId?: number;
  /** 递增序号，确保同一英雄二次点击跳转也能强制切回「英雄攻略」 */
  guideFocusSeq?: number;
  /** 顶部已拆分为独立「攻略」「AI选人」Tab 时隐藏内部子视图切换条 */
  hideSubviewBar?: boolean;
}>();

const emit = defineEmits<{
  (e: 'go-guide', championId: number): void;
}>();

const VIP_SOURCE_LABELS: Record<string, string> = {
  MANUAL: '管理员授予特权',
  TIER_CHALLENGER: '海克斯最高段位「王者·至臻大宗师」达标',
  REVIEW_50: '精选四维长评达标解锁',
  NONE: '普通免费体验用户'
};

interface ChampionEntry {
  championId: number;
  text: string;
  tag: string;
  reason: string;
  iconUrl: string | null;
}

const subView = ref<'ai' | 'guide'>(
  (props.guideFocusChampionId ?? 0) > 0 || (props.champSelect?.myChampionId ?? 0) > 0 ? 'guide' : 'ai'
);
const guideChampionId = ref<number>(
  (props.guideFocusChampionId ?? 0) > 0
    ? Number(props.guideFocusChampionId)
    : (props.champSelect?.myChampionId ?? 0)
);

const isLikelyAram = computed<boolean>(() => {
  const cs = props.champSelect;
  if (!cs) return false;
  return !cs.myRole && cs.myChampionLocked && cs.bannedChampions.length === 0;
});

const liveChampBadge = computed<string>(() => {
  const cs = props.champSelect;
  if (!cs || cs.myChampionId <= 0) return '';
  const me = cs.myTeam.find((m) => m.cellId === cs.myCellId) ?? cs.myTeam.find((m) => m.championId === cs.myChampionId);
  return me?.championName || `#${cs.myChampionId}`;
});

function openHeroGuide(championId: number): void {
  if (championId <= 0) return;
  if (props.hideSubviewBar) {
    emit('go-guide', championId);
    return;
  }
  guideChampionId.value = championId;
  subView.value = 'guide';
}

function openLiveHeroGuide(): void {
  const id = props.champSelect?.myChampionId ?? 0;
  if (id > 0) openHeroGuide(id);
}

watch(
  () => props.champSelect?.myChampionId ?? 0,
  (nextId, prevId) => {
    if (nextId > 0 && nextId !== prevId) {
      guideChampionId.value = nextId;
      subView.value = 'guide';
    }
  }
);

watch(
  () => props.guideFocusSeq,
  () => {
    const id = props.guideFocusChampionId ?? props.champSelect?.myChampionId ?? 0;
    if (id > 0) {
      guideChampionId.value = id;
      subView.value = 'guide';
    }
  }
);

const state = ref<RecommendationState | null>(null);
const busy = ref<boolean>(false);
const aiStatus = ref<AiStatus | null>(null);
const statusLoaded = ref<boolean>(false);
const statusError = ref<string | null>(null);
const llmStatus = ref<LlmStatus | null>(null);
const championIndex = ref<ChampionIndex>(new Map());
const strategyExpanded = ref<boolean>(false);
const { isBroken, markBroken } = useBrokenIcons();

const llmConfigured = computed<boolean>(() => llmStatus.value?.configured === true);

const effectiveStatus = computed<AiStatus | null>(
  () => aiStatus.value ?? state.value?.aiStatus ?? null
);

const isNonVipExhausted = computed<boolean>(() => {
  const s = effectiveStatus.value;
  return Boolean(s && !s.isVip && s.remainingToday <= 0);
});

const isVipQuotaExhausted = computed<boolean>(() => {
  const s = effectiveStatus.value;
  return Boolean(s && s.isVip && s.remainingToday <= 0);
});

const showVipUnlockCard = computed<boolean>(() => {
  if (llmConfigured.value) return false;
  return isNonVipExhausted.value || state.value?.errorCode === 'NOT_VIP';
});

const vipBadgeText = computed<string>(() => {
  const s = effectiveStatus.value;
  if (s) {
    if (s.isVip) {
      return `至臻 VIP · 今日剩余 ${s.remainingToday}/${s.dailyLimit} 次`;
    }
    return `每日免费体验 · 剩余 ${s.remainingToday}/${s.dailyLimit} 次`;
  }
  if (llmConfigured.value) {
    return '自定义 Key 兜底模式';
  }
  return statusLoaded.value ? '未登录 · 请先同步登录' : '正在读取 AI 权限…';
});

const vipBadgeClass = computed<string>(() => {
  const s = effectiveStatus.value;
  if (s?.isVip) return 'is-vip';
  if (s && s.remainingToday > 0) return 'is-free';
  if (s && s.remainingToday <= 0) return 'is-exhausted';
  if (llmConfigured.value) return 'is-free';
  return 'is-muted';
});

const vipBadgeTooltip = computed<string>(() => {
  const s = effectiveStatus.value;
  if (!s) return '登录后直连官方 AI 阵容推荐代理网关';
  return VIP_SOURCE_LABELS[s.vipSource] ?? '官方 AI 阵容推荐网关';
});

const progress = computed(() => effectiveStatus.value?.progress ?? null);
const currentTierText = computed<string>(() => progress.value?.currentTier || '黑铁 · 见习学徒');
const isMaxTier = computed<boolean>(() => Boolean(progress.value?.isMaxTier));
const currentExp = computed<number>(() => Math.max(0, progress.value?.currentExp ?? 0));
const targetExp = computed<number>(() => Math.max(1, progress.value?.targetExp ?? 15000));
const tierPercent = computed<number>(() =>
  isMaxTier.value ? 100 : Math.min(100, Math.round((currentExp.value / targetExp.value) * 100))
);

const currentReviewCount = computed<number>(() =>
  Math.max(0, progress.value?.currentReviewCount ?? 0)
);
const targetReviewCount = computed<number>(() =>
  Math.max(1, progress.value?.targetReviewCount ?? 50)
);
const isReviewMet = computed<boolean>(() => currentReviewCount.value >= targetReviewCount.value);
const reviewPercent = computed<number>(() =>
  Math.min(100, Math.round((currentReviewCount.value / targetReviewCount.value) * 100))
);
const requireModeText = computed<string>(() =>
  progress.value?.requireMode === 'ALL' ? '全部两条条件' : '任一条件'
);

const visibleError = computed<string | null>(() => {
  if (!state.value?.error) return null;
  // NOT_VIP 已经由鎏金激励卡片完整承接，避免重复叠加刺眼红框
  if (state.value.errorCode === 'NOT_VIP' && showVipUnlockCard.value) return null;
  return state.value.error;
});

const myRoleLabel = computed<string>(() =>
  champSelectRoleLabel(props.champSelect?.myRole ?? '')
);

const pickProgressText = computed<string>(() => {
  const cs = props.champSelect;
  if (!cs) return '等待进入选人';
  const myPicked = cs.myTeam.filter((m) => m.championId > 0).length;
  const enemyPicked = cs.theirTeam.filter((m) => m.championId > 0).length;
  const myTotal = cs.myTeam.length || 5;
  const enemyTotal = cs.theirTeam.length || 5;
  return `我方 ${myPicked}/${myTotal} · 敌方 ${enemyPicked}/${enemyTotal}`;
});

const canGenerate = computed<boolean>(() => {
  if (busy.value || !props.champSelect?.myRole) return false;
  if (llmConfigured.value) return true;
  const s = effectiveStatus.value;
  if (!s) return false;
  if (!s.enabled) return false;
  return s.remainingToday > 0;
});

const generatedAtText = computed<string>(() => {
  if (!state.value?.generatedAt) return '';
  const d = new Date(state.value.generatedAt);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
});

const parsed = computed(() =>
  state.value?.markdown ? parseRecommendation(state.value.markdown) : null
);

function sectionByKeyword(keyword: string): RecommendationSection | null {
  return parsed.value?.sections.find((s) => s.title.includes(keyword)) ?? null;
}

function toChampionEntries(section: RecommendationSection | null): ChampionEntry[] {
  return extractChampionEntries(section, championIndex.value, 4).map((entry) => {
    const isShortTag = Boolean(entry.note) && entry.note.length <= 8 && !/[，,。；;]/.test(entry.note);
    return {
      championId: entry.championId ?? 0,
      text: entry.name,
      tag: isShortTag ? entry.note : '',
      reason: isShortTag ? '' : entry.note,
      iconUrl: entry.championId ? lcuIconUrl('champion', entry.championId) : null
    };
  });
}

const primaryChamps = computed<ChampionEntry[]>(() => toChampionEntries(sectionByKeyword('主推英雄')));
const backupChamps = computed<ChampionEntry[]>(() => toChampionEntries(sectionByKeyword('备选英雄')));

const strategyText = computed<string>(() => {
  const sec = sectionByKeyword('思路说明') ?? sectionByKeyword('思路');
  if (!sec) return '';
  const parts: string[] = [];
  if (sec.text) parts.push(sec.text);
  if (sec.items.length > 0) parts.push(sec.items.join('；'));
  return parts
    .join(' ')
    .replace(/\*\*/g, '')
    .replace(/`/g, '')
    .replace(/\s+/g, ' ')
    .trim();
});

const KNOWN_KEYS = ['主推英雄', '备选英雄', '核心天赋', '天赋', '出装思路', '出装', '思路说明', '思路'];

const extraSections = computed<RecommendationSection[]>(() => {
  if (!parsed.value) return [];
  return parsed.value.sections.filter((s) => !KNOWN_KEYS.some((k) => s.title.includes(k)));
});

async function refreshStatus(): Promise<void> {
  statusError.value = null;
  await Promise.all([
    window.api
      .getAiStatus()
      .then((res) => {
        aiStatus.value = res;
      })
      .catch((e: unknown) => {
        aiStatus.value = null;
        statusError.value = (e as { message?: string })?.message ?? '获取 AI 权限状态失败';
      }),
    window.api
      .getLlmStatus()
      .then((res) => {
        llmStatus.value = res;
      })
      .catch(() => {
        llmStatus.value = null;
      })
  ]);
  statusLoaded.value = true;
}

async function onRecommend(): Promise<void> {
  busy.value = true;
  strategyExpanded.value = false;
  try {
    const res = await window.api.requestRecommendation();
    state.value = res;
    if (res.aiStatus) {
      aiStatus.value = res.aiStatus;
    }
    if (res.error && res.errorCode !== 'NOT_VIP') {
      ElMessage.error(res.error);
    }
  } catch (e: unknown) {
    const msg = (e as { message?: string }).message ?? '生成失败';
    ElMessage.error(msg);
    state.value = {
      markdown: state.value?.markdown ?? null,
      usedFallback: false,
      error: msg,
      inflight: false,
      generatedAt: state.value?.generatedAt ?? null
    };
  } finally {
    busy.value = false;
  }
}

function onGoWriteReview(): void {
  void window.api.openMainSkinReview();
}

function onWindowFocus(): void {
  void refreshStatus();
}

onMounted(async () => {
  window.addEventListener('focus', onWindowFocus);
  await Promise.all([
    refreshStatus(),
    window.api
      .getRecommendation()
      .then((res) => {
        state.value = res;
        if (res?.aiStatus && !aiStatus.value) {
          aiStatus.value = res.aiStatus;
        }
      })
      .catch(() => {
        state.value = null;
      }),
    window.api
      .getChampionIndex()
      .then((list) => {
        championIndex.value = buildChampionIndex(list);
      })
      .catch(() => {
        championIndex.value = new Map();
      })
  ]);
});

onBeforeUnmount(() => {
  window.removeEventListener('focus', onWindowFocus);
});
</script>

<style scoped>
.ai-panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}

.subview-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.subview-tabs {
  display: inline-flex;
  padding: 2px;
  background: var(--hx-inset);
  border: 1px solid var(--hx-line);
  gap: 2px;
}

.subview-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 10px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--hx-text-dim);
  font-family: inherit;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.14s ease;
}

.subview-btn:hover {
  color: var(--hx-text);
}

.subview-btn.is-active {
  color: var(--hx-gold-bright);
  border-color: var(--hx-line-strong);
  background: var(--hx-tint-gold-soft);
}

.subview-tag {
  padding: 0 4px;
  font-size: 9px;
  font-weight: 700;
  color: #061820;
  background: #22d3ee;
  border-radius: 2px;
}

.live-champ-hint {
  font-size: 11px;
  color: var(--hx-blue-bright);
  cursor: pointer;
  padding: 2px 7px;
  border: 1px solid var(--hx-tint-blue-mid);
  background: var(--hx-tint-blue-faint);
}

.live-champ-hint:hover {
  color: var(--hx-gold-bright);
  border-color: var(--hx-gold);
}

.hero-item.is-clickable {
  cursor: pointer;
  padding: 4px 5px;
  margin: -4px -5px;
  border-radius: 2px;
  transition: background 0.12s ease;
}

.hero-item.is-clickable:hover {
  background: var(--hx-tint-gold-faint);
}

.hero-guide-link {
  margin-left: auto;
  font-size: 10px;
  color: #38bdf8;
  flex-shrink: 0;
}

.guide-tip-bar {
  padding: 6px 9px;
  font-size: 11px;
  color: var(--hx-text-dim);
  border: 1px dashed var(--hx-line-strong);
  background: var(--hx-inset);
}

.top-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 10px;
  background: var(--hx-panel-2);
  border: 1px solid var(--hx-line);
}

.top-main {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.status-line {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.vip-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.04em;
  border: 1px solid var(--hx-line);
  background: var(--hx-inset);
  color: var(--hx-text-dim);
}

.vip-badge.is-vip {
  color: var(--hx-gold-bright);
  border-color: var(--hx-gold);
  background: linear-gradient(90deg, var(--hx-tint-gold-mid), var(--hx-tint-gold-faint));
}

.vip-badge.is-free {
  color: var(--hx-blue-bright);
  border-color: var(--hx-tint-blue-mid);
  background: var(--hx-tint-blue-faint);
}

.vip-badge.is-exhausted {
  color: var(--hx-gold);
  border-color: var(--hx-line-strong);
  background: var(--hx-tint-gold-soft);
}

.vip-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
  flex-shrink: 0;
}

.cache-tag,
.custom-tag {
  padding: 1px 6px;
  font-size: 10px;
  border: 1px solid var(--hx-tint-blue-mid);
  color: var(--hx-blue-bright);
  background: var(--hx-tint-blue-faint);
}

.custom-tag {
  border-color: var(--hx-line-strong);
  color: var(--hx-gold);
  background: var(--hx-tint-gold-faint);
}

.meta-line {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.role-badge {
  padding: 1px 7px;
  font-size: 11px;
  border: 1px solid var(--hx-line);
  color: var(--hx-text-faint);
  flex-shrink: 0;
}

.role-badge.is-ready {
  color: var(--hx-blue-bright);
  border-color: var(--hx-tint-blue-mid);
  background: var(--hx-tint-blue-faint);
}

.progress-text {
  font-size: 11px;
  color: var(--hx-text-dim);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.top-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.gen-time {
  font-family: monospace;
  font-size: 10px;
  color: var(--hx-text-faint);
}

.gen-btn {
  --el-button-bg-color: var(--hx-blue);
  --el-button-border-color: var(--hx-blue);
  --el-button-hover-bg-color: var(--hx-blue-bright);
  --el-button-hover-border-color: var(--hx-blue-bright);
}

.notice-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border: 1px solid var(--hx-line-strong);
  background: var(--hx-panel-2);
}

.notice-text {
  margin: 0;
  font-size: 12px;
  line-height: 1.55;
  color: var(--hx-text-regular);
}

.notice-btn {
  align-self: flex-start;
  padding: 4px 10px;
  border: 1px solid var(--hx-line-strong);
  background: var(--hx-inset);
  color: var(--hx-gold);
  font-family: inherit;
  font-size: 11px;
  cursor: pointer;
}

/* 海克斯鎏金 VIP 解锁激励卡片 */
.vip-unlock-card {
  display: flex;
  flex-direction: column;
  gap: 11px;
  padding: 12px 13px;
  border: 1px solid var(--hx-gold);
  background: linear-gradient(155deg, var(--hx-tint-gold-mid) 0%, var(--hx-panel-2) 55%);
  box-shadow: inset 0 0 0 1px var(--hx-tint-gold-faint);
}

.vip-unlock-head {
  display: flex;
  align-items: flex-start;
  gap: 9px;
}

.vip-unlock-titles {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.vip-unlock-title {
  margin: 0;
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.06em;
  color: var(--hx-gold-bright);
}

.vip-unlock-sub {
  margin: 0;
  font-size: 11px;
  line-height: 1.45;
  color: var(--hx-text-dim);
}

.unlock-tracks {
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.track-item {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 8px 9px;
  background: var(--hx-inset);
  border: 1px solid var(--hx-line);
}

.track-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.track-label {
  font-size: 11px;
  line-height: 1.45;
  color: var(--hx-text-regular);
}

.track-label strong {
  color: var(--hx-gold-bright);
  font-weight: 600;
}

.track-metric {
  flex-shrink: 0;
  font-family: monospace;
  font-size: 11px;
  color: var(--hx-gold);
}

.track-metric.is-done {
  color: var(--hx-blue-bright);
  font-weight: 600;
}

.track-bar {
  height: 6px;
  width: 100%;
  background: var(--hx-panel-3);
  border: 1px solid var(--hx-line);
  overflow: hidden;
}

.track-fill {
  height: 100%;
  transition: width 0.25s ease;
}

.track-fill--gold {
  background: linear-gradient(90deg, var(--hx-gold-deep), var(--hx-gold-bright));
}

.track-fill--blue {
  background: linear-gradient(90deg, var(--hx-blue), var(--hx-blue-bright));
}

.vip-unlock-foot {
  display: flex;
  justify-content: flex-end;
}

.review-cta-btn {
  padding: 6px 13px;
  border: 1px solid var(--hx-gold);
  background: linear-gradient(180deg, var(--hx-tint-gold-mid), var(--hx-panel-2));
  color: var(--hx-gold-bright);
  font-family: inherit;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.05em;
  cursor: pointer;
  transition:
    background 0.14s,
    border-color 0.14s;
}

.review-cta-btn:hover {
  border-color: var(--hx-gold-bright);
  background: var(--hx-tint-gold-mid);
}

.warn-bar {
  padding: 6px 10px;
  font-size: 11px;
  color: var(--hx-gold);
  border-left: 2px solid var(--hx-gold);
  background: var(--hx-tint-gold-soft);
}

.err-bar {
  padding: 6px 10px;
  font-size: 11px;
  color: var(--hx-danger);
  border-left: 2px solid var(--hx-danger);
  background: var(--hx-tint-danger-soft);
}

/* 横向双卡片对比：主推英雄 vs 备选英雄 */
.hero-compare {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.hero-box {
  padding: 9px 10px;
  background: var(--hx-panel-2);
  border: 1px solid var(--hx-line);
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.hero-box--primary {
  border-color: var(--hx-tint-blue-mid);
  background: linear-gradient(180deg, var(--hx-tint-blue-faint), var(--hx-panel-2));
}

.hero-box--backup {
  border-color: var(--hx-line-strong);
}

.box-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.box-title {
  font-size: 10px;
  letter-spacing: 0.14em;
}

.hero-box--primary .box-title {
  color: var(--hx-blue-bright);
}

.hero-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.hero-item {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
}

.hero-item + .hero-item {
  padding-top: 7px;
  border-top: 1px solid var(--hx-line);
}

.hero-head {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.hero-icon {
  width: 30px;
  height: 30px;
  border: 1px solid var(--hx-line-strong);
  object-fit: cover;
  flex-shrink: 0;
}

.hero-icon--empty {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--hx-panel-3);
  color: var(--hx-gold);
  font-size: 12px;
}

.hero-meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.hero-name {
  font-size: 12px;
  color: var(--hx-text);
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.hero-note {
  display: inline-block;
  align-self: flex-start;
  max-width: 100%;
  padding: 0 5px;
  font-size: 10px;
  line-height: 15px;
  color: var(--hx-gold);
  background: var(--hx-tint-gold-faint);
  border: 1px solid var(--hx-line);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.hero-reason {
  margin: 0;
  font-size: 11px;
  line-height: 1.5;
  color: var(--hx-text-dim);
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
  word-break: break-word;
}

.box-empty {
  font-size: 12px;
  color: var(--hx-text-faint);
}

.sub-box {
  padding: 9px 10px;
  background: var(--hx-panel-2);
  border: 1px solid var(--hx-line);
  display: flex;
  flex-direction: column;
  gap: 7px;
}

/* 天赋分组与芯片 */
.rune-groups {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.rune-group {
  display: flex;
  align-items: flex-start;
  gap: 6px;
}

.rune-group-label {
  flex-shrink: 0;
  min-width: 62px;
  padding: 2px 6px;
  font-size: 10px;
  line-height: 16px;
  text-align: center;
  color: var(--hx-text-dim);
  background: var(--hx-panel-3);
  border: 1px solid var(--hx-line);
}

.rune-group-label.is-primary {
  color: var(--hx-gold-bright);
  border-color: var(--hx-line-strong);
  background: var(--hx-tint-gold-faint);
}

.rune-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  min-width: 0;
}

.rune-chip {
  padding: 2px 7px;
  font-size: 11px;
  line-height: 16px;
  color: var(--hx-text-regular);
  background: var(--hx-inset);
  border: 1px solid var(--hx-line);
}

.rune-chip.is-keystone {
  color: var(--hx-gold-bright);
  border-color: var(--hx-gold);
  background: var(--hx-tint-gold-faint);
  font-weight: 600;
}

/* 6 件核心装备图标流 */
.item-strip {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 6px;
}

.build-slot {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  min-width: 0;
}

.slot-frame {
  width: 40px;
  height: 40px;
  border: 1px solid var(--hx-line-strong);
  background: var(--hx-inset);
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
}

.slot-icon {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.slot-fallback {
  font-size: 11px;
  color: var(--hx-gold);
}

.slot-name {
  width: 100%;
  font-size: 10px;
  color: var(--hx-text-dim);
  text-align: center;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 3 行对局思路 */
.strategy-text {
  margin: 0;
  font-size: 12px;
  line-height: 1.55;
  color: var(--hx-text-regular);
}

.strategy-text.is-clamped {
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.expand-btn {
  padding: 0;
  border: none;
  background: none;
  color: var(--hx-gold);
  font-size: 11px;
  cursor: pointer;
}

.extra-list {
  margin: 0;
  padding-left: 16px;
  font-size: 11px;
  line-height: 1.7;
  color: var(--hx-text-dim);
}

.state-box {
  min-height: 220px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  gap: 10px;
  padding: 20px 16px;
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
