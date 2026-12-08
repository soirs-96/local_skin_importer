<template>
  <div v-if="view" class="settlement">
    <!-- 顶部合并卡：皮肤图 + 名称/稀有度 + 本局战绩一行收口 -->
    <div class="hero-card">
      <div class="skin-art">
        <img
          v-if="skinImage && !imageBroken"
          :src="skinImage"
          :alt="skinName"
          @error="onImageError"
        />
        <span v-else class="skin-art--empty">无图</span>
      </div>

      <div class="skin-meta">
        <div class="skin-title-row">
          <span class="skin-name">{{ skinName }}</span>
          <span v-if="rarity" class="skin-rarity">{{ rarity }}</span>
          <span v-if="chromaNote" class="skin-chroma">{{ chromaNote }}</span>
          <span v-if="hasMyReview" class="skin-rated-tag is-reviewed">已评·已有评价</span>
          <span v-else-if="view.myRating" class="skin-rated-tag is-starred">已打星</span>
        </div>

        <div v-if="battleLine" class="battle-line">
          <span class="battle-badge">本局</span>
          <span class="battle-text">{{ battleLine }}</span>
        </div>

        <span v-if="fallbackNote" class="skin-unknown">{{ fallbackNote }}</span>
        <span v-else-if="!view.usedSkin.riotSkinId" class="skin-unknown">
          未识别到具体皮肤 —— 这一局用的哪款皮肤没读出来
        </span>
        <span v-else-if="!view.skin" class="skin-unknown">
          这款皮肤还不在皮肤鉴赏目录里
        </span>
      </div>
    </div>

    <!-- 现有评分：左侧大号总分 + 右侧四维 2×2 紧凑矩阵 -->
    <div v-if="hasStats" class="stat-card">
      <div class="stat-summary">
        <div class="stat-total">
          <span class="stat-score">{{ totalTen }}</span>
          <span class="stat-tier" :style="{ color: tierColor }">{{ tierLabel }}</span>
        </div>
        <span class="stat-count">现有评分 · {{ view.stats?.totalCount }} 人评过</span>
      </div>

      <div class="stat-dims">
        <div v-for="dim in avgDims" :key="dim.key" class="stat-dim">
          <span class="dim-label">{{ dim.label }}</span>
          <span class="dim-value">{{ dim.value }}</span>
        </div>
      </div>
    </div>

    <div v-else class="stat-empty">
      <span class="hx-label">现有评分</span>
      <span class="empty-text">还没有人评分，来做第一个鉴赏官</span>
    </div>

    <!-- 给它打分：2×2 四维星级网格 + 锐评输入框 + 底部操作栏 -->
    <div v-if="canRate" class="rate-section">
      <div class="section-head">
        <span class="hx-label">给它打分</span>
        <div class="section-head-right">
          <template v-if="restoredFromDraft">
            <span class="draft-badge">已缓存草稿</span>
            <button type="button" class="draft-discard-btn" @click="discardDraft">
              放弃草稿
            </button>
          </template>
          <span v-else-if="hasMyReview" class="rated-hint is-reviewed">
            已评分且已有评价，再提交会覆盖
          </span>
          <span v-else-if="view.myRating" class="rated-hint">
            已打星（待补锐评），再提交会覆盖
          </span>
        </div>
      </div>

      <div class="rate-grid">
        <div v-for="dim in RATING_DIMENSIONS" :key="dim.key" class="rate-cell">
          <span class="rate-label">{{ dim.label }}</span>
          <el-rate
            v-model="ratings[dim.key]"
            :max="5"
            :allow-half="false"
            :disabled="submitting"
            class="rate-stars"
          />
        </div>
      </div>

      <el-input
        v-model="content"
        type="textarea"
        :rows="3"
        :maxlength="500"
        resize="none"
        show-word-limit
        placeholder="写满 20 字锐评可同步至小程序精选区并获 +50 EXP（可选）"
        class="content-input"
      />

      <p v-if="curatedProgressHint" class="curated-hint" :class="{ 'is-ready': curatedReady }">
        {{ curatedProgressHint }}
      </p>
      <p v-if="submitError" class="submit-error">{{ submitError }}</p>
      <p v-if="contentWarn" class="submit-warn">{{ contentWarn }}</p>
      <div
        v-if="submitSuccess"
        class="submit-success"
        :class="{ 'is-curated': submitSuccess.curatedBonus }"
      >
        <span class="success-diamond" />
        <span class="success-text">{{ submitSuccess.message }}</span>
      </div>

      <div class="actions">
        <el-button class="later-btn" text @click="emit('close')">稍后再评</el-button>
        <el-button class="submit-btn" type="primary" :loading="submitting" @click="onSubmit">
          提交评分
        </el-button>
      </div>
    </div>

    <div v-else class="blocked-block">
      <p class="blocked-text">{{ blockedReason }}</p>
      <div class="actions">
        <el-button class="later-btn" text @click="emit('close')">关闭</el-button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import {
  RATING_DIMENSIONS,
  RATING_TIERS,
  scoreToTier,
  toTen,
  type RatingDimensionKey,
  type TierKey
} from '../../../../shared/ratingTier';
import type { MyRating, SettlementView, SkinRatingStats } from '../../../../shared/settlement';
import { positionLabel } from '../../../../shared/gameLabels';
import {
  clearRatingDraft,
  getRatingDraft,
  isDraftDifferentFromRating,
  saveRatingDraft
} from '../../utils/settlementCache';

const props = defineProps<{
  view: SettlementView | null;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (
    e: 'submitted',
    payload: {
      skinId: number;
      myRating: MyRating;
      stats: SkinRatingStats | null;
      curatedBonus: boolean;
    }
  ): void;
  (e: 'draft-change'): void;
}>();

const CURATED_MIN_CONTENT_LENGTH = 20;

/** 四维星级。1~5 整数 —— 小程序就是整数星,半星会破坏口径对齐。 */
const ratings = ref<Record<RatingDimensionKey, number>>({
  handFeel: 0,
  artwork: 0,
  model: 0,
  mockery: 0
});

const submitting = ref(false);
const submitError = ref('');
/** 星级存上了但评价文字没存上 —— 后端只放行桌面端/管理员账号的文字 */
const contentWarn = ref('');
/** 提交成功后的正反馈提示（命中 ≥20 字四维锐评时高亮展示 +50 EXP） */
const submitSuccess = ref<{ curatedBonus: boolean; message: string } | null>(null);
/** 评价文字 */
const content = ref('');
/** 当前表单是否恢复自本地未提交草稿（切 Tab / 接受对局不再丢失） */
const restoredFromDraft = ref(false);
let initializingForm = false;
/** 图片降级链:图标 → 原画 → 占位符(抄小程序 skin-drawer) */
const imageBroken = ref(false);
const imageStage = ref<'icon' | 'splash'>('icon');

const hasMyReview = computed<boolean>(
  () => Boolean(props.view?.myRating && (props.view.myRating.content ?? '').trim().length > 0)
);

const trimmedLength = computed<number>(() => content.value.trim().length);
const curatedReady = computed<boolean>(() => trimmedLength.value >= CURATED_MIN_CONTENT_LENGTH);
const curatedProgressHint = computed<string>(() => {
  if (submitSuccess.value) return '';
  const len = trimmedLength.value;
  if (len === 0) return '';
  if (len < CURATED_MIN_CONTENT_LENGTH) {
    return `再写 ${CURATED_MIN_CONTENT_LENGTH - len} 字即可同步至小程序精选区 · 鉴赏经验 +50 EXP`;
  }
  return '已达 20 字精选锐评标准 · 提交后将同步至小程序精选区 (+50 EXP)';
});

/**
 * 表单复位。
 *
 * ⚠️ **只在「换一局 / 换皮肤」时复位** —— 同一局的结算数据补齐(胜负/位置)
 * 会刷新 view,跟着复位会把玩家正在写的评价文字吃掉。
 * 优先恢复该皮肤的本地未提交草稿，避免接受对局/切换标签页时丢失已写内容。
 */
function resetForm(): void {
  initializingForm = true;
  imageBroken.value = false;
  imageStage.value = 'icon';
  submitError.value = '';
  contentWarn.value = '';
  submitSuccess.value = null;
  const view = props.view;
  const draft = getRatingDraft(view?.skin?.id);
  if (draft && isDraftDifferentFromRating(draft, view?.myRating)) {
    ratings.value = {
      handFeel: draft.handFeel,
      artwork: draft.artwork,
      model: draft.model,
      mockery: draft.mockery
    };
    content.value = draft.content;
    restoredFromDraft.value = true;
  } else {
    ratings.value = {
      handFeel: view?.myRating?.handFeel ?? 0,
      artwork: view?.myRating?.artwork ?? 0,
      model: view?.myRating?.model ?? 0,
      mockery: view?.myRating?.mockery ?? 0
    };
    content.value = view?.myRating?.content ?? '';
    restoredFromDraft.value = false;
  }
  initializingForm = false;
}

function persistDraft(): void {
  const skinId = props.view?.skin?.id;
  if (!skinId) return;
  const currentDraft = {
    skinId,
    handFeel: ratings.value.handFeel,
    artwork: ratings.value.artwork,
    model: ratings.value.model,
    mockery: ratings.value.mockery,
    content: content.value
  };
  if (isDraftDifferentFromRating(currentDraft, props.view?.myRating)) {
    saveRatingDraft(currentDraft);
    restoredFromDraft.value = true;
  } else {
    clearRatingDraft(skinId);
    restoredFromDraft.value = false;
  }
  emit('draft-change');
}

function discardDraft(): void {
  const skinId = props.view?.skin?.id;
  clearRatingDraft(skinId);
  resetForm();
  emit('draft-change');
}

// 换了一条皮肤或换了一局 → 复位（自动恢复草稿）
watch(
  () => `${props.view?.key ?? ''}:${props.view?.skin?.id ?? 0}`,
  resetForm,
  { immediate: true }
);

// 实时缓存未提交的星级与评价草稿，防止接局切页清空输入
watch(
  [
    () => ratings.value.handFeel,
    () => ratings.value.artwork,
    () => ratings.value.model,
    () => ratings.value.mockery,
    content
  ],
  () => {
    if (initializingForm) return;
    persistDraft();
  },
  { flush: 'sync' }
);

/**
 * 客户端给的皮肤名是英文资源名(`game_character_displayname_Ahri_Snow_Dawn`)
 * —— 去掉前缀、 underscores 换空格,至少人能读。
 */
function prettySkinName(raw: string): string {
  const short = raw
    .replace(/^game_character_displayname_/i, '')
    .replace(/^gamecharacterdisplayname_/i, '')
    .replace(/_/g, ' ')
    .trim();
  return short || raw;
}

const chromaName = computed<string>(() => props.view?.usedSkin.chromaName ?? '');

const chromaNote = computed<string>(() => {
  const raw = chromaName.value;
  if (!raw) return '';
  const baseName = props.view?.skin?.name ?? '';
  const short = baseName && raw.startsWith(baseName) ? raw.slice(baseName.length).trim() : raw;
  return short ? `炫彩 · ${short}` : '炫彩';
});

const skinName = computed<string>(() => {
  const view = props.view;
  const skin = view?.skin;
  if (skin?.name) return skin.name;
  if (skin?.nameEn) return skin.nameEn;
  const displayName = view?.usedSkin.displayName;
  if (displayName) return prettySkinName(displayName);
  return '未知皮肤';
});

const fallbackNote = computed<string>(() => {
  const view = props.view;
  if (!view) return '';
  if (view.usedSkin.source === 'champion-default') {
    return '没认出具体哪款皮肤，先按这个英雄的默认皮肤记';
  }
  if (view.skinFallback) {
    return '站内还没有这款皮肤，先按这个英雄的默认皮肤记';
  }
  return '';
});

const rarity = computed<string>(() => props.view?.skin?.rarity ?? '');

/** 皮肤图:图标优先,挂了退到原画。 */
const skinImage = computed<string>(() => {
  const skin = props.view?.skin;
  if (!skin) return '';
  if (imageStage.value === 'splash') return skin.splashUrl ?? '';
  return skin.iconUrl ?? skin.splashUrl ?? '';
});

function onImageError(): void {
  if (imageStage.value === 'icon') {
    imageStage.value = 'splash';
    return;
  }
  imageBroken.value = true;
}

const hasStats = computed<boolean>(() => (props.view?.stats?.totalCount ?? 0) > 0);

const totalTen = computed<string>(() => {
  const score = props.view?.stats?.avgScore;
  const ten = toTen(score);
  return ten === null ? '—' : ten.toFixed(1);
});

const tier = computed<TierKey>(() => scoreToTier(toTen(props.view?.stats?.avgScore ?? null)));
const tierLabel = computed<string>(() => RATING_TIERS[tier.value].label);
const tierColor = computed<string>(() => RATING_TIERS[tier.value].color);

const avgDims = computed<{ key: string; label: string; value: string }[]>(() => {
  const stats = props.view?.stats;
  if (!stats) return [];
  const raw: { key: RatingDimensionKey; value: number | null }[] = [
    { key: 'handFeel', value: stats.avgHandFeel },
    { key: 'artwork', value: stats.avgArtwork },
    { key: 'model', value: stats.avgModel },
    { key: 'mockery', value: stats.avgMockery }
  ];
  return raw.map((item) => {
    const label = RATING_DIMENSIONS.find((d) => d.key === item.key)?.label ?? item.key;
    const ten = toTen(item.value);
    return { key: item.key, label, value: ten === null ? '—' : ten.toFixed(1) };
  });
});

const battleLine = computed<string>(() => {
  const view = props.view;
  if (!view) return '';
  const parts: string[] = [];

  const score = view.match ?? view.live;
  if (score) {
    parts.push(`${score.kills}/${score.deaths}/${score.assists}`);
  }
  if (view.match) {
    const position = positionLabel(
      view.match.mapId,
      view.match.lane,
      view.match.role,
      view.match.roleBoundItemName,
      undefined,
      view.match.teamPosition
    );
    if (position) parts.push(position);
    parts.push(view.match.win ? '胜利' : '失败');
    if (view.match.durationS > 0) {
      const m = Math.floor(view.match.durationS / 60);
      const s = view.match.durationS % 60;
      parts.push(`${m}:${String(s).padStart(2, '0')}`);
    }
  }
  if (parts.length === 0) return '';
  return parts.join(' · ');
});

const canRate = computed<boolean>(() => {
  const view = props.view;
  if (!view) return false;
  if (!view.loggedIn) return false;
  if (!view.skin) return false;
  if (!view.usedSkin.riotSkinId) return false;
  return true;
});

const blockedReason = computed<string>(() => {
  const view = props.view;
  if (!view) return '';
  if (!view.loggedIn) return '用同步码登录后才能打分';
  if (!view.usedSkin.riotSkinId) return '没识别到具体皮肤，这一局没法打分';
  if (!view.skin) return '这款皮肤还不在皮肤鉴赏目录里';
  return '';
});

async function onSubmit(): Promise<void> {
  const view = props.view;
  if (!view?.skin) return;
  const values = Object.values(ratings.value);
  if (values.some((v) => v <= 0)) {
    submitError.value = '四个维度都要打分';
    return;
  }
  submitting.value = true;
  submitError.value = '';
  contentWarn.value = '';
  submitSuccess.value = null;
  const typed = content.value.trim();
  try {
    const result = await window.api.submitRating({
      skinId: view.skin.id,
      handFeel: ratings.value.handFeel,
      artwork: ratings.value.artwork,
      model: ratings.value.model,
      mockery: ratings.value.mockery,
      content: typed === '' ? undefined : typed
    });
    if (typed !== '' && !result.savedContent) {
      contentWarn.value = '星级分已经存上了，但评价文字没存上 —— 后端只放行桌面端/管理员账号的文字';
      return;
    }
    const savedLen = (result.savedContent ?? '').trim().length;
    const curatedBonus = savedLen >= CURATED_MIN_CONTENT_LENGTH;
    clearRatingDraft(view.skin.id);
    restoredFromDraft.value = false;
    emit('draft-change');
    submitSuccess.value = {
      curatedBonus,
      message: curatedBonus
        ? '锐评已同步至小程序精选区 · 鉴赏经验 +50 EXP'
        : '四维评分已提交至小程序'
    };
    emit('submitted', {
      skinId: view.skin.id,
      myRating: {
        handFeel: ratings.value.handFeel,
        artwork: ratings.value.artwork,
        model: ratings.value.model,
        mockery: ratings.value.mockery,
        content: result.savedContent ?? (typed === '' ? null : typed)
      },
      stats: result.stats,
      curatedBonus
    });
  } catch (e: unknown) {
    submitError.value = e instanceof Error ? e.message : '提交失败';
  } finally {
    submitting.value = false;
  }
}
</script>

<style scoped>
.settlement {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

/* 顶部合并卡片：皮肤信息 + 本局战绩 */
.hero-card {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 9px 11px;
  background: var(--hx-panel-2);
  border: 1px solid var(--hx-line);
}

.skin-art {
  width: 60px;
  height: 60px;
  flex-shrink: 0;
  border: 1px solid var(--hx-line-strong);
  background: var(--hx-panel-3);
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}

.skin-art img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.skin-art--empty {
  font-size: 11px;
  color: var(--hx-text-faint);
}

.skin-meta {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.skin-title-row {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
}

.skin-name {
  font-size: 15px;
  font-weight: 600;
  color: var(--hx-gold-bright);
  letter-spacing: 0.03em;
  line-height: 1.25;
}

.skin-rarity {
  font-size: 10px;
  color: var(--hx-gold);
  padding: 1px 6px;
  border: 1px solid var(--hx-line);
  background: var(--hx-tint-gold-faint);
  line-height: 1.3;
}

.skin-chroma {
  font-size: 10px;
  color: var(--hx-blue-bright);
  padding: 1px 6px;
  border: 1px solid var(--hx-tint-blue-mid);
  background: var(--hx-tint-blue-faint);
  line-height: 1.3;
}

.skin-rated-tag {
  font-size: 10px;
  padding: 1px 6px;
  line-height: 1.3;
  white-space: nowrap;
}

.skin-rated-tag.is-reviewed {
  color: #5ce6a0;
  border: 1px solid rgba(92, 230, 160, 0.55);
  background: rgba(92, 230, 160, 0.12);
}

.skin-rated-tag.is-starred {
  color: var(--hx-gold-bright);
  border: 1px solid var(--hx-line-strong);
  background: var(--hx-tint-gold-faint);
}

.battle-line {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 12px;
}

.battle-badge {
  flex-shrink: 0;
  font-size: 10px;
  color: var(--hx-text-faint);
  padding: 0 5px;
  border: 1px solid var(--hx-line);
  background: var(--hx-inset);
  line-height: 1.5;
}

.battle-text {
  color: var(--hx-text-regular);
  font-family: monospace;
  font-variant-numeric: tabular-nums;
}

.skin-unknown {
  font-size: 11px;
  color: var(--hx-text-faint);
  line-height: 1.4;
}

/* 现有评分：横向左右分栏 */
.stat-card {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 9px 12px;
  background: var(--hx-panel-2);
  border: 1px solid var(--hx-line);
}

.stat-summary {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding-right: 14px;
  border-right: 1px solid var(--hx-line-soft);
  flex-shrink: 0;
  min-width: 118px;
}

.stat-total {
  display: flex;
  align-items: baseline;
  gap: 8px;
}

.stat-score {
  font-size: 24px;
  font-weight: 700;
  line-height: 1.1;
  color: var(--hx-gold-bright);
  font-family: monospace;
}

.stat-tier {
  font-size: 13px;
  font-weight: 600;
}

.stat-count {
  font-size: 10px;
  color: var(--hx-text-faint);
}

.stat-dims {
  flex: 1;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px 14px;
}

.stat-dim {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 6px;
}

.dim-label {
  font-size: 11px;
  color: var(--hx-text-faint);
}

.dim-value {
  font-size: 12px;
  font-family: monospace;
  font-weight: 600;
  color: var(--hx-text-regular);
}

.stat-empty {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  background: var(--hx-panel-2);
  border: 1px solid var(--hx-line);
}

.empty-text {
  margin: 0;
  font-size: 11px;
  color: var(--hx-text-faint);
}

/* 给它打分区域 */
.rate-section {
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding-top: 2px;
}

.section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.section-head-right {
  display: flex;
  align-items: center;
  gap: 6px;
}

.rated-hint {
  font-size: 11px;
  color: var(--hx-text-faint);
}

.rated-hint.is-reviewed {
  color: #5ce6a0;
}

.draft-badge {
  font-size: 10px;
  padding: 1px 6px;
  color: var(--hx-blue-bright);
  border: 1px solid var(--hx-tint-blue-mid);
  background: var(--hx-tint-blue-faint);
}

.draft-discard-btn {
  padding: 0 4px;
  border: none;
  background: transparent;
  color: var(--hx-text-faint);
  font-size: 11px;
  cursor: pointer;
  text-decoration: underline;
}

.draft-discard-btn:hover {
  color: var(--hx-gold);
}

/* 2×2 四维打分网格，把原本 4 行纵向高度直接压半 */
.rate-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 7px;
}

.rate-cell {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 6px 10px;
  background: var(--hx-panel-2);
  border: 1px solid var(--hx-line);
}

.rate-label {
  font-size: 12px;
  color: var(--hx-text-dim);
  white-space: nowrap;
}

.rate-stars {
  --el-rate-fill-color: var(--hx-gold);
  --el-rate-icon-color: var(--hx-text-disabled);
  --el-rate-icon-size: 16px;
  --el-rate-icon-margin: 3px;
  height: 20px;
}

.content-input {
  --el-textarea-bg-color: var(--hx-inset);
  --el-textarea-text-color: var(--hx-text);
  --el-border-color: var(--hx-line-strong);
}

.curated-hint {
  margin: -3px 0 0;
  font-size: 11px;
  color: var(--hx-text-faint);
  line-height: 1.4;
}

.curated-hint.is-ready {
  color: var(--hx-blue-bright);
}

.submit-error {
  margin: 0;
  font-size: 11px;
  color: var(--hx-danger);
}

.submit-warn {
  margin: 0;
  font-size: 11px;
  color: var(--hx-gold);
  line-height: 1.5;
}

.submit-success {
  padding: 7px 10px;
  display: flex;
  align-items: center;
  gap: 8px;
  border: 1px solid var(--hx-tint-blue-mid);
  background: var(--hx-tint-blue-faint);
  color: var(--hx-blue-bright);
  font-size: 12px;
  line-height: 1.4;
}

.submit-success.is-curated {
  border-color: var(--hx-gold-bright);
  background: linear-gradient(
    90deg,
    color-mix(in srgb, var(--hx-gold-bright) 22%, var(--hx-panel-2)),
    var(--hx-tint-blue-faint)
  );
  color: var(--hx-gold-bright);
  font-weight: 600;
  box-shadow: 0 0 12px var(--hx-gold-glow);
}

.success-diamond {
  width: 6px;
  height: 6px;
  transform: rotate(45deg);
  background: currentColor;
  flex-shrink: 0;
}

.success-text {
  min-width: 0;
}

.actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 2px;
}

.submit-btn {
  --el-button-bg-color: var(--hx-blue);
  --el-button-border-color: var(--hx-blue);
  --el-button-hover-bg-color: var(--hx-blue-bright);
  --el-button-hover-border-color: var(--hx-blue-bright);
}

.later-btn {
  color: var(--hx-gold);
}

.blocked-block {
  padding: 12px;
  background: var(--hx-panel-2);
  border: 1px solid var(--hx-line);
}

.blocked-text {
  margin: 0 0 10px;
  font-size: 12px;
  color: var(--hx-text-faint);
}
</style>
