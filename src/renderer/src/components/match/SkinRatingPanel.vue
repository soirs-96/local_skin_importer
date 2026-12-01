<template>
  <div v-if="view" class="settlement">
    <!-- 皮肤 -->
    <div class="skin-block">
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
        <span class="skin-name">{{ skinName }}</span>
        <span v-if="rarity" class="skin-rarity">{{ rarity }}</span>
        <span v-if="chromaNote" class="skin-chroma">{{ chromaNote }}</span>
        <span v-if="fallbackNote" class="skin-unknown">{{ fallbackNote }}</span>
        <span v-else-if="!view.usedSkin.riotSkinId" class="skin-unknown">
          未识别到具体皮肤 —— 这一局用的哪款皮肤没读出来
        </span>
        <span v-else-if="!view.skin" class="skin-unknown">
          这款皮肤还不在皮肤鉴赏目录里
        </span>
      </div>
    </div>

    <!-- 本局战绩 -->
    <div v-if="battleLine" class="battle">
      <span class="hx-label">本局</span>
      <span class="battle-text">{{ battleLine }}</span>
    </div>

    <!-- 现有评分 -->
    <div class="section">
      <div class="section-head">
        <span class="hx-label">现有评分</span>
        <span v-if="hasStats" class="stat-count">{{ view.stats?.totalCount }} 人评过</span>
      </div>
      <div v-if="hasStats" class="stat-block">
        <div class="stat-total">
          <span class="stat-score">{{ totalTen }}</span>
          <span class="stat-tier" :style="{ color: tierColor }">{{ tierLabel }}</span>
        </div>
        <div class="stat-dims">
          <span v-for="dim in avgDims" :key="dim.key" class="stat-dim">
            <span class="dim-label">{{ dim.label }}</span>
            <span class="dim-value">{{ dim.value }}</span>
          </span>
        </div>
      </div>
      <p v-else class="empty-text">还没有人评分</p>
    </div>

    <!-- 打分 -->
    <div v-if="canRate" class="section">
      <div class="section-head">
        <span class="hx-label">给它打分</span>
        <span v-if="view.myRating" class="rated-hint">你已打过,再提交会覆盖</span>
      </div>
      <div class="rate-list">
        <div v-for="dim in RATING_DIMENSIONS" :key="dim.key" class="rate-row">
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
import type { SettlementView } from '../../../../shared/settlement';
import { positionLabel } from '../../../../shared/gameLabels';

const props = defineProps<{
  view: SettlementView | null;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'submitted', payload: { curatedBonus: boolean }): void;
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
/** 图片降级链:图标 → 原画 → 占位符(抄小程序 skin-drawer) */
const imageBroken = ref(false);
const imageStage = ref<'icon' | 'splash'>('icon');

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
 */
function resetForm(): void {
  imageBroken.value = false;
  imageStage.value = 'icon';
  submitError.value = '';
  contentWarn.value = '';
  submitSuccess.value = null;
  const view = props.view;
  ratings.value = {
    handFeel: view?.myRating?.handFeel ?? 0,
    artwork: view?.myRating?.artwork ?? 0,
    model: view?.myRating?.model ?? 0,
    mockery: view?.myRating?.mockery ?? 0
  };
  content.value = view?.myRating?.content ?? '';
}

// 换了一条皮肤或换了一局 → 复位
watch(
  () => `${props.view?.key ?? ''}:${props.view?.skin?.id ?? 0}`,
  resetForm,
  { immediate: true }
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
    return '没认出具体哪款皮肤,先按这个英雄的默认皮肤记';
  }
  if (view.skinFallback) {
    return '站内还没有这款皮肤,先按这个英雄的默认皮肤记';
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
  if (!view.usedSkin.riotSkinId) return '没识别到具体皮肤,这一局没法打分';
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
      contentWarn.value = '星级分已经存上了,但评价文字没存上 —— 后端只放行桌面端/管理员账号的文字';
      return;
    }
    const savedLen = (result.savedContent ?? '').trim().length;
    const curatedBonus = savedLen >= CURATED_MIN_CONTENT_LENGTH;
    submitSuccess.value = {
      curatedBonus,
      message: curatedBonus
        ? '锐评已同步至小程序精选区 · 鉴赏经验 +50 EXP'
        : '四维评分已提交至小程序'
    };
    emit('submitted', { curatedBonus });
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
  gap: 14px;
}
.skin-block {
  display: flex;
  gap: 14px;
  align-items: flex-start;
}
.skin-art {
  width: 74px;
  height: 74px;
  flex-shrink: 0;
  border: 1px solid var(--hx-line);
  background: var(--hx-panel-2);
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
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
}
.skin-name {
  font-size: 16px;
  color: var(--hx-gold);
  letter-spacing: 0.04em;
}
.skin-rarity {
  font-size: 11px;
  color: var(--hx-text-dim);
}
.skin-chroma {
  font-size: 11px;
  color: var(--hx-blue);
  letter-spacing: 0.04em;
}
.skin-unknown {
  font-size: 11px;
  color: var(--hx-text-faint);
  line-height: 1.6;
}
.battle {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 7px 10px;
  background: var(--hx-panel-2);
  border: 1px solid var(--hx-line);
}
.battle-text {
  font-size: 13px;
  color: var(--hx-text-regular);
}
.section {
  border-top: 1px solid var(--hx-line);
  padding-top: 12px;
}
.section-head {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 10px;
}
.stat-count {
  font-size: 11px;
  color: var(--hx-text-faint);
}
.stat-block {
  padding: 10px 12px;
  background: var(--hx-panel-2);
  border: 1px solid var(--hx-line);
}
.stat-total {
  display: flex;
  align-items: baseline;
  gap: 10px;
}
.stat-score {
  font-size: 24px;
  color: var(--hx-gold);
  letter-spacing: 0.04em;
}
.stat-tier {
  font-size: 13px;
}
.stat-dims {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 16px;
  margin-top: 8px;
}
.stat-dim {
  display: flex;
  align-items: baseline;
  gap: 6px;
}
.dim-label {
  font-size: 11px;
  color: var(--hx-text-faint);
}
.dim-value {
  font-size: 13px;
  color: var(--hx-text-regular);
}
.rate-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-bottom: 12px;
}
.content-input {
  --el-textarea-bg-color: var(--hx-inset);
  --el-textarea-text-color: var(--hx-text);
  --el-border-color: var(--hx-line-strong);
}
.submit-warn {
  margin: 10px 0 0;
  font-size: 12px;
  color: var(--hx-gold);
  line-height: 1.6;
}
.curated-hint {
  margin: 6px 0 0;
  font-size: 11px;
  color: var(--hx-text-faint);
  line-height: 1.4;
}
.curated-hint.is-ready {
  color: var(--hx-blue-bright);
}
.submit-success {
  margin-top: 10px;
  padding: 8px 10px;
  display: flex;
  align-items: center;
  gap: 8px;
  border: 1px solid var(--hx-tint-blue-mid);
  background: var(--hx-tint-blue-faint);
  color: var(--hx-blue-bright);
  font-size: 12px;
  line-height: 1.5;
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
  box-shadow: 0 0 14px var(--hx-gold-glow);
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
.rate-row {
  display: flex;
  align-items: center;
  gap: 14px;
}
.rate-label {
  font-size: 13px;
  color: var(--hx-text-dim);
  width: 66px;
  flex-shrink: 0;
}
.rate-stars {
  --el-rate-fill-color: var(--hx-gold);
  --el-rate-icon-color: var(--hx-text-disabled);
}
.rated-hint {
  font-size: 11px;
  color: var(--hx-text-faint);
}
.submit-error {
  margin: 10px 0 0;
  font-size: 12px;
  color: var(--hx-danger);
}
.actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 14px;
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
.empty-text {
  margin: 0;
  font-size: 12px;
  color: var(--hx-text-faint);
}
.blocked-block {
  border-top: 1px solid var(--hx-line);
  padding-top: 12px;
}
.blocked-text {
  margin: 0;
  font-size: 12px;
  color: var(--hx-text-faint);
}
</style>
