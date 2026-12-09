<template>
  <div class="sync-deck">
    <!-- ==================== 左栏：同步主控制台 ==================== -->
    <section class="deck-left">
      <div class="hx-panel console-card">
        <div class="panel-head">
          <div class="head-left">
            <StatusDot :state="lcuState" :label="lcuTooltip" />
            <span class="hx-diamond" />
            <span class="hx-label">同步指挥舱</span>
          </div>
          <span class="client-pill" :class="`is-${lcuState}`">
            {{ lcuStateText }}
          </span>
        </div>

        <!-- 召唤师身份卡 -->
        <div class="identity-box">
          <div class="identity-main">
            <span class="identity-name">{{ displayAccountName }}</span>
            <span v-if="displayTagLine" class="identity-tag">#{{ displayTagLine }}</span>
          </div>
          <div class="identity-meta">
            <span class="meta-chip">
              <span class="meta-k">大区</span>
              <span class="meta-v">{{ displayGameZone }}</span>
            </span>
            <span class="meta-chip">
              <span class="meta-k">当前绑定</span>
              <span class="meta-v" :title="bindingLabel">{{ bindingLabel }}</span>
            </span>
          </div>
          <div v-if="matchProfileLabel" class="identity-profile">
            {{ matchProfileLabel }}
          </div>
        </div>

        <!-- 数据统计三格 -->
        <div class="stats-grid">
          <div class="stat-tile">
            <span class="stat-k hx-label">已拥有皮肤</span>
            <span class="stat-num">{{ displayOwnedCount }}</span>
            <span
              class="stat-sub"
              :class="{
                'is-live': ownedSource === 'inventory',
                'is-degraded': ownedSource === 'store'
              }"
            >
              {{ ownedSourceSummary }}
            </span>
          </div>

          <div class="stat-tile">
            <span class="stat-k hx-label">图鉴收集</span>
            <span class="stat-num stat-num--blue">{{ completionPercentText }}</span>
            <span class="stat-sub">
              {{ collectableProgressText }}
            </span>
          </div>

          <div class="stat-tile stat-tile--wide">
            <div class="sync-time-row">
              <span class="stat-k hx-label">上次同步</span>
              <span class="sync-time-val">{{ lastSyncTimeText }}</span>
            </div>
            <div v-if="lastSyncResult" class="sync-delta">
              新增 <strong>+{{ lastSyncResult.added }}</strong> · 更新
              <strong>{{ lastSyncResult.updated }}</strong> · 共
              <strong>{{ lastSyncResult.totalOwned }}</strong> 款
            </div>
            <div v-if="clearedManualCount > 0" class="stat-sub is-degraded">
              本次同步清掉了 {{ clearedManualCount }} 款手机端手动点亮的皮肤
            </div>
            <div v-if="removedStaleCount > 0" class="stat-sub is-degraded">
              本次同步清掉了 {{ removedStaleCount }} 款电脑上已经没有的皮肤
            </div>
            <div v-if="!lastSyncResult" class="stat-sub">
              {{ loggedIn ? '点击下方主按钮即可检测客户端并同步' : '请先使用小程序同步码登录' }}
            </div>
          </div>

          <!-- 海克斯藏品价值鉴定格 -->
          <div v-if="collectionValuationVisible" class="stat-tile stat-tile--wide stat-tile--valuation">
            <div class="valuation-head">
              <span class="stat-k hx-label">海克斯藏品价值</span>
              <span v-if="collectionReport?.collectionTitle" class="valuation-title-pill">
                {{ collectionReport.collectionTitle }}
              </span>
            </div>
            <div class="valuation-score-row">
              <span class="stat-num valuation-score-num">{{ collectionScoreText }}</span>
              <span v-if="collectionAvgQualityText" class="valuation-quality-pill">
                品质 {{ collectionAvgQualityText }}/10
              </span>
            </div>
            <div class="valuation-meta-row">
              <span v-if="collectionReport?.qualityTag" class="valuation-tag">
                {{ collectionReport.qualityTag }}
              </span>
              <span v-if="collectionRankText" class="valuation-rank">
                {{ collectionRankText }}
              </span>
              <span v-if="collectionBeatText" class="valuation-beat">
                {{ collectionBeatText }}
              </span>
              <span v-if="(collectionReport?.topRarityCount ?? 0) > 0" class="valuation-top">
                臻品 {{ collectionReport?.topRarityCount }} 款
              </span>
            </div>
          </div>
        </div>

        <!-- 海克斯鎏金一键主按钮 -->
        <div class="primary-action">
          <button
            type="button"
            class="gold-cta"
            :class="{ 'is-busy': runningPipeline }"
            :disabled="runningPipeline"
            @click="onOneClickSync"
          >
            <span class="cta-diamond" />
            <span class="cta-label">
              {{ runningPipeline ? pipelineButtonText : '一键检测并同步至小程序' }}
            </span>
          </button>

          <!-- 紧凑三步状态指示器 -->
          <div class="step-strip">
            <div
              v-for="(step, index) in pipelineSteps"
              :key="step.key"
              class="step-item"
              :class="`is-${step.status}`"
            >
              <span class="step-node" />
              <span class="step-text">{{ step.label }}</span>
              <span v-if="index < pipelineSteps.length - 1" class="step-line" />
            </div>
          </div>

          <p v-if="pipelineHint" class="pipeline-hint" :class="`is-${pipelineHintType}`">
            {{ pipelineHint }}
          </p>
        </div>

        <!-- 账号冲突预警 -->
        <div v-if="accountMismatch" class="mismatch-banner">
          游戏客户端当前为「{{ localAccountId }}」，与已绑定的「{{ bindingLabel }}」不一致。
          直接同步会被拒绝，请点击下方「换绑账号」重建收藏册。
        </div>

        <!-- 次级轻量操作 -->
        <div class="secondary-actions">
          <el-button
            size="small"
            class="hx-gold"
            :loading="lcuChecking"
            :disabled="runningPipeline"
            @click="onRecheck"
          >
            重新检测
          </el-button>
          <el-button
            v-if="loggedIn"
            size="small"
            class="hx-gold"
            :loading="rebinding"
            :disabled="!canRebind || runningPipeline"
            @click="onRebind()"
          >
            换绑账号
          </el-button>
        </div>
      </div>

      <!-- 浏览全量图鉴入口卡 -->
      <div class="hx-panel catalog-entry">
        <div class="catalog-entry-info">
          <div class="catalog-entry-head">
            <span class="hx-diamond hx-diamond--blue" />
            <span class="hx-label">全量皮肤图鉴</span>
          </div>
          <p class="catalog-entry-desc">
            检索全部 {{ catalogSize > 0 ? catalogSize : '—' }} 款皮肤，按英雄、分级筛选并查看已拥有高亮
          </p>
        </div>
        <el-button type="primary" class="catalog-btn" @click="openOverview">浏览全量图鉴</el-button>
      </div>

      <!-- 官方奖池查看入口卡（点击弹出全屏宽敞奖池弹框） -->
      <div class="hx-panel pool-entry">
        <div class="pool-entry-top">
          <div class="catalog-entry-info">
            <div class="catalog-entry-head">
              <span class="hx-diamond" />
              <span class="hx-label">官方奖池查看</span>
            </div>
            <p class="catalog-entry-desc">
              同步小程序活动奖池，实时比对本地已拥有进度与未拥有清单
            </p>
          </div>
          <el-button size="small" class="hx-gold catalog-btn" @click="openPrizePool()">
            查看奖池
          </el-button>
        </div>
        <div v-if="poolSummaries.length > 0" class="pool-entry-chips">
          <button
            v-for="pool in poolSummaries"
            :key="pool.code"
            type="button"
            class="pool-entry-chip"
            @click="openPrizePool(pool.code)"
          >
            <span>{{ pool.name }}</span>
            <span class="pool-entry-count">{{ pool.count }}</span>
          </button>
        </div>
      </div>

      <button type="button" class="version-entry" @click="openDevPanel">{{ APP_VERSION }}</button>
    </section>

    <!-- ==================== 右栏：同步战果与 PC 锐评直达墙 ==================== -->
    <section class="deck-right">
      <!-- 高稀有度皮肤原画锐评墙 -->
      <div class="hx-panel wall-panel">
        <div class="panel-head">
          <div class="head-left">
            <span class="hx-diamond" />
            <span class="hx-label">高稀有度皮肤 · PC 锐评直达</span>
          </div>
          <div class="wall-head-right">
            <span v-if="ratedCount > 0" class="rated-pill">已锐评 {{ ratedCount }} 款</span>
            <el-button
              size="small"
              text
              class="hx-gold"
              :loading="catalogLoading"
              @click="onRefreshWall"
            >
              刷新
            </el-button>
          </div>
        </div>

        <p class="wall-sub">
          优先展示已拥有的终极 / 神话 / 限定皮肤；PC 端撰写四维长评将同步反哺小程序精选锐评。
        </p>

        <div v-if="catalogLoading && highlightSkins.length === 0" class="wall-empty">
          <span class="hx-diamond hx-diamond--blue" />
          <p class="empty-title">正在载入高稀有度皮肤原画墙…</p>
        </div>

        <div v-else-if="highlightSkins.length === 0" class="wall-empty">
          <span class="hx-diamond" />
          <p class="empty-title">暂无可展示的已拥有皮肤</p>
          <p class="empty-desc">
            启动英雄联盟客户端后点击左侧「一键检测并同步至小程序」，这里会自动点亮你的高稀有度藏品。
          </p>
        </div>

        <div v-else class="highlight-grid">
          <article
            v-for="skin in highlightSkins"
            :key="skin.id"
            class="skin-tile"
            :class="{ 'is-rated': isSkinRated(skin.id) }"
          >
            <div class="tile-cover" @click="openDetail(skin)">
              <img
                v-if="skinThumb(skin) && !brokenImages.has(skin.id)"
                :src="skinThumb(skin)"
                :alt="skin.name ?? ''"
                loading="lazy"
                @error="markImageBroken(skin.id)"
              />
              <div v-else class="tile-cover-empty">暂无原画</div>

              <span
                v-if="skin.rarity"
                class="rarity-badge"
                :class="rarityClass(skin.rarity)"
              >
                {{ skin.rarity }}
              </span>
              <span v-if="isSkinRated(skin.id)" class="rated-badge">已评</span>

              <div class="tile-hover-bar">
                <button
                  type="button"
                  class="review-cta"
                  :disabled="!loggedIn"
                  :title="loggedIn ? '打开四维锐评窗口' : '请先登录后写锐评'"
                  @click.stop="openRate(skin)"
                >
                  {{ isSkinRated(skin.id) ? '修改四维锐评' : '写四维锐评（+50 EXP）' }}
                </button>
              </div>
            </div>

            <div class="tile-foot">
              <div class="tile-titles" @click="openDetail(skin)">
                <span class="tile-name" :title="skin.name ?? ''">{{ skin.name ?? skin.nameEn ?? '未知皮肤' }}</span>
                <span class="tile-hero">{{ skin.heroName ?? '—' }}</span>
              </div>
              <button
                type="button"
                class="tile-rate-mini"
                :disabled="!loggedIn"
                @click="openRate(skin)"
              >
                {{ isSkinRated(skin.id) ? '改评' : '锐评 +50' }}
              </button>
            </div>
          </article>
        </div>
      </div>

      <!-- 本命英雄熟练度（精简横向条） -->
      <div class="hx-panel mastery-panel">
        <div class="panel-head mastery-head">
          <div class="head-left">
            <span class="hx-diamond hx-diamond--blue" />
            <span class="hx-label">本命英雄 TOP 5</span>
          </div>
          <span v-if="topChampions.length > 0" class="mastery-meta">按熟练度排序</span>
        </div>

        <div v-if="topFiveChampions.length === 0" class="mastery-empty">
          连接客户端并同步后展示本命英雄熟练度
        </div>

        <div v-else class="mastery-grid">
          <div
            v-for="(champ, idx) in topFiveChampions"
            :key="champ.championId"
            class="mastery-chip"
            :title="`${champ.championName} · ${champ.championPoints.toLocaleString()} 点`"
          >
            <div class="mastery-chip-top">
              <div class="mastery-avatar">
                <img
                  v-if="!brokenChampIcons.has(champ.championId)"
                  :src="lcuIconUrl('champion', champ.championId)"
                  :alt="champ.championName"
                  @error="markChampIconBroken(champ.championId)"
                />
                <span v-else class="mastery-avatar-fallback">
                  {{ champ.championName.slice(0, 1) || '?' }}
                </span>
              </div>
              <div class="mastery-chip-info">
                <span class="mastery-name">{{ champ.championName }}</span>
                <span class="mastery-pts">
                  <span class="mastery-rank">#{{ idx + 1 }}</span>
                  {{ formatPoints(champ.championPoints) }}
                </span>
              </div>
            </div>
            <div class="mastery-track">
              <div
                class="mastery-fill"
                :style="{ width: `${masteryPercent(champ.championPoints)}%` }"
              />
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- 复用的图鉴总览 / 官方奖池 / 皮肤详情 / 四维锐评弹窗 -->
    <SkinOverviewDialog ref="overviewRef" />
    <PrizePoolDialog
      ref="prizePoolRef"
      :owned-ids="effectiveOwnedIds"
      :rated-ids="ratedIds"
      :logged-in="loggedIn"
      @select="openDetail"
      @rate="openRate"
    />
    <SkinDetailDialog v-model="detailOpen" :skin="detailSkin" :owned="detailOwned" />
    <SkinRateDialog
      v-model="rateOpen"
      :skin="rateSkin"
      :my-rating="rateSkin ? getMyRating(rateSkin.id) : null"
      @saved="onRatingSaved"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, reactive, ref, shallowRef, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage, ElMessageBox, ElNotification } from 'element-plus';
import { storeToRefs } from 'pinia';
import StatusDot from '../components/StatusDot.vue';
import PrizePoolDialog from '../components/PrizePoolDialog.vue';
import SkinOverviewDialog from '../components/SkinOverviewDialog.vue';
import SkinDetailDialog from '../components/SkinDetailDialog.vue';
import SkinRateDialog from '../components/SkinRateDialog.vue';
import { APP_VERSION } from '../config/dev';
import { useDevEntry } from '../composables/useDevEntry';
import { useSkinCatalog } from '../composables/useSkinCatalog';
import { useSkinRatings } from '../composables/useSkinRatings';
import {
  parseServerTime,
  pickHighlightSkins,
  rarityPriority
} from '../composables/skinCatalogLogic';
import { useAuthStore } from '../stores/auth';
import { useLogStore, type LogLevel } from '../stores/log';
import type {
  CatalogSkin,
  FetchSkinsResult,
  LcuStatus,
  MatchProfile,
  MySkinRating,
  OwnedDataSource,
  SkinPool,
  SyncOutcome,
  SyncPayload,
  SyncResult,
  TopChampion
} from '../../../preload/index';
import type { BindingInfo } from '../../../shared/binding';
import type { CollectionReport } from '../../../shared/collection';
import { parseSyncError } from '../../../shared/syncErrors';
import { positionCodeLabel } from '../../../shared/matchProfile';
import { formatRankDisplay } from '../../../shared/rankLabels';
import { lcuIconUrl } from '../../../shared/icons';

type LcuState = 'disconnected' | 'running' | 'error';
type StepStatus = 'idle' | 'running' | 'done' | 'error' | 'skipped';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const { loggedIn } = storeToRefs(auth);
const log = useLogStore();
const { openDevPanel } = useDevEntry();

const {
  loading: catalogLoading,
  skins: catalogSkins,
  ownedIds: catalogOwnedIds,
  ownedSource: catalogOwnedSource,
  ownedReported: catalogOwnedReported,
  ownedLastSyncAt,
  catalogSize,
  stats: catalogStats,
  load: loadCatalog
} = useSkinCatalog();

const {
  myRatings,
  load: loadMyRatings,
  get: getMyRating,
  set: setMyRating
} = useSkinRatings();

const lcuStatus = ref<LcuStatus>({ running: false });
const lcuChecking = ref<boolean>(false);
const fetchingSkins = ref<boolean>(false);
const syncing = ref<boolean>(false);
const rebinding = ref<boolean>(false);
const runningPipeline = ref<boolean>(false);

const stepCheck = ref<StepStatus>('idle');
const stepFetch = ref<StepStatus>('idle');
const stepSync = ref<StepStatus>('idle');
const pipelineHint = ref<string>('');
const pipelineHintType = ref<'info' | 'success' | 'warn' | 'error'>('info');

/** 当前绑的是哪个 LOL 账号（shallowRef 以兼容 IPC 结构化克隆）。 */
const binding = shallowRef<BindingInfo | null>(null);
/** 个人海克斯藏品价值鉴定报告（来自后端 GET /api/user/collection/report）。 */
const collectionReport = shallowRef<CollectionReport | null>(null);
const collectionValuationVisible = computed(
  () =>
    loggedIn.value &&
    collectionReport.value !== null &&
    (collectionReport.value.ownedSkinCount ?? 0) > 0 &&
    (collectionReport.value.collectionValueScore ?? 0) > 0
);
const collectionScoreText = computed(() => {
  const score = Number(collectionReport.value?.collectionValueScore ?? 0);
  return score > 0
    ? score.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
    : '—';
});
const collectionAvgQualityText = computed(() => {
  const q = Number(collectionReport.value?.avgQuality10 ?? 0);
  return q > 0 ? q.toFixed(2) : '';
});
const collectionRankText = computed(() => {
  const rank = Number(collectionReport.value?.rankNo ?? 0);
  return rank > 0 ? `全服 #${rank}` : '';
});
const collectionBeatText = computed(() => {
  const beat = Number(collectionReport.value?.beatPercent ?? 0);
  return beat > 0 ? `超越 ${beat.toFixed(1)}%` : '';
});
const skinCount = ref<number>(0);
const lastFetchError = ref<Error | null>(null);
const lastFetchedSkins = shallowRef<FetchSkinsResult | null>(null);
const lastSyncResult = ref<SyncResult | null>(null);
// 后端同步时会把「手机上手动点亮、电脑上没有」的那几款清掉 ——
// 告诉用户,免得他发现收藏凭空少了几款还以为功能坏了。
const clearedManualCount = computed(() => lastSyncResult.value?.clearedManual ?? 0);
// 全量对账时后端会删掉「这次没带上」的 PC 行 —— 同样告诉用户删了多少,
// 不然他看到收藏册凭空少了几款会以为功能坏了。
const removedStaleCount = computed(() => lastSyncResult.value?.removedStale ?? 0);
const lastSyncAtMs = ref<number | null>(null);
/** 已拥有集合的数据来源:库存端点(权威)还是商城目录(降级) */
const ownedSource = ref<OwnedDataSource | null>(null);
const catalogFiltered = ref<boolean>(true);
const topChampions = shallowRef<TopChampion[]>([]);
const matchProfile = shallowRef<MatchProfile>({ ranked: [], positions: [] });

// 弹窗状态
const overviewRef = ref<InstanceType<typeof SkinOverviewDialog> | null>(null);
const prizePoolRef = ref<InstanceType<typeof PrizePoolDialog> | null>(null);
const poolSummaries = shallowRef<SkinPool[]>([]);
const detailOpen = ref(false);
const detailSkin = shallowRef<CatalogSkin | null>(null);
const detailOwned = ref(true);
const rateOpen = ref(false);
const rateSkin = shallowRef<CatalogSkin | null>(null);

const brokenImages = reactive(new Set<number>());
const brokenChampIcons = reactive(new Set<number>());

function markImageBroken(id: number): void {
  brokenImages.add(id);
}

function markChampIconBroken(id: number): void {
  brokenChampIcons.add(id);
}

function openOverview(): void {
  overviewRef.value?.open();
}

function openPrizePool(poolCode?: string): void {
  prizePoolRef.value?.open(poolCode);
}

function openDetail(skin: CatalogSkin, owned = true): void {
  detailSkin.value = skin;
  detailOwned.value = owned;
  detailOpen.value = true;
}

function openRate(skin: CatalogSkin): void {
  if (!loggedIn.value) {
    ElMessage.warning('请先使用小程序同步码登录，再为皮肤写锐评');
    return;
  }
  rateSkin.value = skin;
  rateOpen.value = true;
}

function onRatingSaved(rating: MySkinRating): void {
  setMyRating(rating);
  ElMessage.success('四维锐评已提交并同步至小程序');
}

// ---- 状态与派生数据 --------------------------------------------------------

const lcuState = computed<LcuState>(() => {
  if (lastFetchError.value) return 'error';
  if (lcuStatus.value.running) return 'running';
  return 'disconnected';
});

const lcuStateText = computed<string>(() => {
  if (lcuState.value === 'running') return '客户端已连接';
  if (lcuState.value === 'error') return '连接异常';
  return '未检测到客户端';
});

const lcuTooltip = computed<string>(() => {
  if (lcuState.value === 'error') {
    return lastFetchError.value?.message ?? '游戏客户端连接失败';
  }
  if (lcuState.value === 'running') {
    return '游戏客户端已连接';
  }
  return lcuStatus.value.summary ?? lcuStatus.value.error ?? '未检测到游戏客户端';
});

/** 优先用实时读取的已拥有集合，没开客户端时降级用图鉴/后端缓存的已拥有集合。 */
const effectiveOwnedIds = computed<Set<number>>(() => {
  if (lastFetchedSkins.value && lastFetchedSkins.value.ownedSkinIds.length > 0) {
    return new Set(lastFetchedSkins.value.ownedSkinIds);
  }
  return catalogOwnedIds.value;
});

const ratedIds = computed<Set<number>>(() => new Set(myRatings.value.keys()));
const ratedCount = computed<number>(() => myRatings.value.size);

function isSkinRated(skinId: number): boolean {
  return myRatings.value.has(skinId);
}

const highlightSkins = computed<CatalogSkin[]>(() =>
  pickHighlightSkins(catalogSkins.value, effectiveOwnedIds.value, ratedIds.value, 12)
);

const topFiveChampions = computed<TopChampion[]>(() => topChampions.value.slice(0, 5));

const maxMasteryPoints = computed<number>(() => {
  const first = topFiveChampions.value[0]?.championPoints ?? 0;
  return first > 0 ? first : 1;
});

function masteryPercent(points: number): number {
  return Math.max(8, Math.min(100, Math.round((points / maxMasteryPoints.value) * 100)));
}

function formatPoints(points: number): string {
  if (points >= 100_000) return `${(points / 10_000).toFixed(1)} 万`;
  return points.toLocaleString();
}

function skinThumb(skin: CatalogSkin): string {
  return skin.splashUrl || skin.iconUrl || '';
}

function rarityClass(rarity: string | null): string {
  const p = rarityPriority(rarity);
  if (p >= 60) return 'is-ultimate';
  if (p >= 50) return 'is-mythic';
  if (p >= 40) return 'is-limited';
  if (p >= 30) return 'is-legendary';
  return 'is-standard';
}

const displayAccountName = computed<string>(() => {
  const liveName =
    lastFetchedSkins.value?.summoner.displayName || lcuStatus.value.summoner?.displayName;
  if (liveName) return liveName;
  const bound = binding.value?.boundAccount;
  if (bound) return bound.split('#')[0] || bound;
  return '等待连接客户端';
});

const displayTagLine = computed<string>(() => {
  if (lastFetchedSkins.value?.summoner.tagLine) {
    return lastFetchedSkins.value.summoner.tagLine;
  }
  const bound = binding.value?.boundAccount;
  if (bound && bound.includes('#')) {
    return bound.split('#').slice(1).join('#');
  }
  return '';
});

const displayGameZone = computed<string>(() => {
  const zone = lastFetchedSkins.value?.gameZone?.trim();
  if (zone) return `大区 #${zone}`;
  return '自动识别';
});

const bindingLabel = computed<string>(() => {
  const b = binding.value;
  if (!b) return '—';
  if (!b.bound) return '未绑定';
  return b.boundAccount ?? '已绑定';
});

const localAccountId = computed<string>(() => {
  const summoner = lastFetchedSkins.value?.summoner;
  if (!summoner) return '';
  const tag = summoner.tagLine ? `#${summoner.tagLine}` : '';
  return `${summoner.displayName}${tag}`;
});

const sameAsBound = computed<boolean>(() => {
  const b = binding.value;
  if (!b?.bound || !b.boundAccount) return false;
  return b.boundAccount === localAccountId.value;
});

const accountMismatch = computed<boolean>(() => {
  const b = binding.value;
  if (!b?.bound || !b.boundAccount) return false;
  if (!localAccountId.value) return false;
  return b.boundAccount !== localAccountId.value;
});

const canSync = computed<boolean>(
  () => loggedIn.value && lcuStatus.value.running === true && skinCount.value > 0 && !syncing.value
);

const canRebind = computed<boolean>(
  () => canSync.value && !rebinding.value && !sameAsBound.value
);

const displayOwnedCount = computed<number>(() => {
  if (skinCount.value > 0) return skinCount.value;
  if (catalogOwnedReported.value > 0) return catalogOwnedReported.value;
  return effectiveOwnedIds.value.size;
});

const ownedSourceSummary = computed<string>(() => {
  if (ownedSource.value === 'inventory') return '实时读取自游戏库存';
  if (ownedSource.value === 'store') {
    return catalogFiltered.value ? '商城降级口径' : '备用来源(未比对)';
  }
  if (catalogOwnedSource.value === 'backend') return '来自上次同步记录';
  return '未读取';
});

const completionPercentText = computed<string>(() => {
  const total = catalogStats.value.collectableTotal;
  if (total <= 0) return '—';
  const matched =
    lastFetchedSkins.value && catalogSkins.value.length > 0
      ? catalogSkins.value.filter(
          (s) => s.skinId != null && effectiveOwnedIds.value.has(s.skinId)
        ).length
      : catalogStats.value.ownedMatched;
  const pct = Math.min(100, Math.round((matched / total) * 1000) / 10);
  return `${pct.toFixed(1)}%`;
});

const collectableProgressText = computed<string>(() => {
  const total = catalogStats.value.collectableTotal;
  if (total <= 0) return '图鉴待加载';
  const matched =
    lastFetchedSkins.value && catalogSkins.value.length > 0
      ? catalogSkins.value.filter(
          (s) => s.skinId != null && effectiveOwnedIds.value.has(s.skinId)
        ).length
      : catalogStats.value.ownedMatched;
  return `${matched} / ${total} 可收集`;
});

const lastSyncTimeText = computed<string>(() => {
  const ts = lastSyncAtMs.value ?? parseServerTime(ownedLastSyncAt.value);
  if (ts === null) return '尚未同步';
  return new Date(ts).toLocaleString();
});

const matchProfileLabel = computed<string>(() => {
  const parts: string[] = [];
  const solo = matchProfile.value.ranked.find((r) => r.queueType === 'RANKED_SOLO_5x5');
  const flex = matchProfile.value.ranked.find((r) => r.queueType === 'RANKED_FLEX_5x5');
  const rank = solo ?? flex;
  if (rank) parts.push(`段位 ${formatRankDisplay(rank.tier, rank.division)}`);
  const positions = matchProfile.value.positions
    .map((p) => positionCodeLabel(p.position))
    .filter((label) => label !== '');
  if (positions.length > 0) parts.push(`主玩 ${positions.join('、')}`);
  return parts.join(' · ');
});

const pipelineButtonText = computed<string>(() => {
  if (stepCheck.value === 'running') return '1/3 正在检测游戏客户端…';
  if (stepFetch.value === 'running') return '2/3 正在读取皮肤库存…';
  if (stepSync.value === 'running') return '3/3 正在同步至小程序…';
  return '正在同步…';
});

const pipelineSteps = computed<{ key: string; label: string; status: StepStatus }[]>(() => [
  { key: 'check', label: '检测客户端', status: stepCheck.value },
  {
    key: 'fetch',
    label: skinCount.value > 0 ? `已读 ${skinCount.value} 款` : '读取库存',
    status: stepFetch.value
  },
  {
    key: 'sync',
    label:
      stepSync.value === 'done'
        ? '已同步'
        : stepSync.value === 'skipped'
          ? '刚刚同步过'
          : '同步小程序',
    status: stepSync.value
  }
]);

// ---- 日志与错误工具 --------------------------------------------------------

function pushLog(level: LogLevel, msg: string): void {
  log.push(level, msg);
}

function notifyError(title: string, message: string): void {
  ElNotification({
    title,
    message,
    type: 'error',
    duration: 6000
  });
}

function describeError(e: unknown): string {
  const err = e as { message?: string };
  return err.message ?? '未知错误';
}

// ---- 核心操作链路 ----------------------------------------------------------

async function onCheckLcu(deep = false): Promise<boolean> {
  lcuChecking.value = true;
  stepCheck.value = 'running';
  lastFetchError.value = null;
  try {
    const s = await window.api.checkLcu(deep);
    lcuStatus.value = s;
    pushLog(
      'INFO',
      `LCU check(deep=${deep}): running=${s.running}` +
        `${s.code ? ' code=' + s.code : ''}${s.summary ? ' summary=' + s.summary : ''}`
    );
    if (s.error) {
      lastFetchError.value = new Error(s.error);
    }
    stepCheck.value = s.running ? 'done' : 'error';
    return s.running;
  } catch (e: unknown) {
    const msg = describeError(e);
    lastFetchError.value = new Error(msg);
    stepCheck.value = 'error';
    pushLog('ERROR', `LCU check failed: ${msg}`);
    notifyError('检测游戏客户端失败', msg);
    return false;
  } finally {
    lcuChecking.value = false;
  }
}

async function onFetchSkins(silent = false): Promise<boolean> {
  fetchingSkins.value = true;
  stepFetch.value = 'running';
  try {
    const result = await window.api.fetchSkins();
    lcuStatus.value = {
      running: true,
      summoner: result.summoner
    };
    skinCount.value = result.ownedSkinIds.length;
    ownedSource.value = result.source;
    catalogFiltered.value = result.catalogFiltered;
    lastFetchedSkins.value = result;
    stepFetch.value = 'done';
    pushLog(
      'INFO',
      `Fetched ${skinCount.value} owned skins (${result.source}) for ${result.summoner.displayName}`
    );
    return true;
  } catch (e: unknown) {
    const msg = describeError(e);
    stepFetch.value = 'error';
    pushLog('ERROR', `Fetch skins failed: ${msg}`);
    if (!silent) notifyError('读取皮肤失败', msg);
    return false;
  } finally {
    fetchingSkins.value = false;
  }
}

async function onFetchTopChampions(): Promise<void> {
  try {
    topChampions.value = await window.api.getTopChampions();
    pushLog('INFO', `本命英雄 ${topChampions.value.length} 个`);
  } catch (e: unknown) {
    pushLog('WARN', `读取本命英雄失败: ${describeError(e)}`);
  }
}

async function onFetchMatchProfile(): Promise<void> {
  try {
    matchProfile.value = await window.api.getMatchProfile();
    pushLog(
      'INFO',
      `段位 ${matchProfile.value.ranked.length} 条 · 主玩位置 ${matchProfile.value.positions.length} 个`
    );
  } catch (e: unknown) {
    pushLog('WARN', `读取段位/位置失败: ${describeError(e)}`);
  }
}

async function onSync(options: { auto?: boolean } = {}): Promise<void> {
  const isAuto = options.auto === true;
  if (!lastFetchedSkins.value) {
    if (isAuto) {
      pushLog('WARN', 'Auto sync skipped: no skins fetched');
      return;
    }
    stepSync.value = 'error';
    pipelineHint.value = '请先确保游戏客户端运行并成功读取皮肤';
    pipelineHintType.value = 'warn';
    return;
  }
  syncing.value = true;
  stepSync.value = 'running';
  try {
    const outcome: SyncOutcome = await window.api.sync(
      buildSyncPayload(lastFetchedSkins.value, isAuto ? 'auto' : 'manual')
    );

    if (outcome.lastSyncAt) {
      lastSyncAtMs.value = outcome.lastSyncAt;
    }

    if (outcome.skipped) {
      stepSync.value = 'skipped';
      pushLog('INFO', 'Sync skipped: 刚刚已同步过');
      if (!isAuto) {
        pipelineHint.value = '刚刚已经同步过一次，数据已是最新';
        pipelineHintType.value = 'info';
      }
      return;
    }

    lastSyncResult.value = outcome.result;
    stepSync.value = 'done';
    if (outcome.result) {
      skinCount.value = outcome.result.totalOwned;
      pushLog(
        'INFO',
        `Sync OK: added=${outcome.result.added} updated=${outcome.result.updated} totalOwned=${outcome.result.totalOwned}`
      );
      if (!isAuto) {
        pipelineHint.value = `同步成功：新增 ${outcome.result.added} 款 · 更新 ${outcome.result.updated} 款 · 当前共 ${outcome.result.totalOwned} 款`;
        pipelineHintType.value = 'success';
      }
    }
    await refreshBinding();
    setTimeout(() => {
      void refreshCollectionReport();
    }, 600);
  } catch (e: unknown) {
    const { puidMismatch, message } = parseSyncError(e);
    stepSync.value = 'error';
    pushLog('ERROR', `Sync failed: ${message}`);
    if (!isAuto) {
      if (puidMismatch) {
        pipelineHint.value = '检测到账号与当前绑定不一致，已弹出改绑确认';
        pipelineHintType.value = 'warn';
        await onRebind();
        return;
      }
      pipelineHint.value = message;
      pipelineHintType.value = 'error';
      notifyError('同步失败', message);
    }
  } finally {
    syncing.value = false;
  }
}

/** 一键串联：检测客户端 → 读取皮肤/本命英雄/段位 → 同步到小程序 → 刷新锐评墙 */
async function onOneClickSync(): Promise<void> {
  if (runningPipeline.value) return;
  runningPipeline.value = true;
  stepCheck.value = 'idle';
  stepFetch.value = 'idle';
  stepSync.value = 'idle';
  pipelineHint.value = '';
  try {
    const running = await onCheckLcu(true);
    if (!running) {
      pipelineHint.value = lcuTooltip.value;
      pipelineHintType.value = 'warn';
      return;
    }

    const fetched = await onFetchSkins(false);
    if (!fetched) {
      pipelineHint.value = '读取皮肤库存失败，请确认客户端已进入主界面';
      pipelineHintType.value = 'error';
      return;
    }

    await Promise.all([onFetchTopChampions(), onFetchMatchProfile()]);

    if (loggedIn.value) {
      await onSync({ auto: false });
    } else {
      stepSync.value = 'skipped';
      pipelineHint.value = '已读取本机皮肤，登录后即可一键同步到小程序';
      pipelineHintType.value = 'info';
    }

    // 同步完成后顺带刷新右侧高稀有度原画墙与个人评分
    await Promise.all([
      loadCatalog(),
      loggedIn.value ? loadMyRatings() : Promise.resolve()
    ]);
    if (loggedIn.value) {
      // 后端在事务提交后异步重算单用户藏品分，稍等片刻再拉取最新身价
      setTimeout(() => {
        void refreshCollectionReport();
      }, 600);
    }
  } finally {
    runningPipeline.value = false;
  }
}

async function onRecheck(): Promise<void> {
  const running = await onCheckLcu(true);
  if (running) {
    const ok = await onFetchSkins(true);
    if (ok) {
      await Promise.all([onFetchTopChampions(), onFetchMatchProfile()]);
      pipelineHint.value = '已刷新客户端与本机库存';
      pipelineHintType.value = 'info';
    }
  } else {
    pipelineHint.value = lcuTooltip.value;
    pipelineHintType.value = 'warn';
  }
}

async function onRefreshWall(): Promise<void> {
  await Promise.all([
    loadCatalog({ force: true }),
    loggedIn.value ? loadMyRatings() : Promise.resolve()
  ]);
}

function buildSyncPayload(
  source: FetchSkinsResult,
  mode: 'auto' | 'manual' = 'manual'
): SyncPayload {
  const { summoner, ownedSkinIds, gameZone } = source;
  return {
    puuid: summoner.puuid,
    summonerName: summoner.displayName,
    ownedSkinIds,
    topChampions: topChampions.value,
    ranked: matchProfile.value.ranked,
    positions: matchProfile.value.positions,
    mode,
    summonerTag: summoner.tagLine,
    gameZone,
    // 只有完整口径(库存端点)才让后端全量对账 —— 商城目录兜底那份不算
    authoritative: source.authoritative === true
  };
}

async function refreshBinding(): Promise<void> {
  if (!loggedIn.value) {
    binding.value = null;
    return;
  }
  try {
    binding.value = await window.api.getBindingInfo();
  } catch (e: unknown) {
    pushLog('WARN', `读取绑定信息失败: ${parseSyncError(e).message}`);
  }
}

async function refreshCollectionReport(): Promise<void> {
  if (!loggedIn.value) {
    collectionReport.value = null;
    return;
  }
  try {
    collectionReport.value = await window.api.getCollectionReport();
  } catch (e: unknown) {
    pushLog('WARN', `读取藏品价值报告失败: ${parseSyncError(e).message}`);
  }
}

async function confirmRebind(): Promise<boolean> {
  const bound = binding.value?.boundAccount ?? '另一个 LOL 账号';
  const current = localAccountId.value || '当前账号';
  try {
    await ElMessageBox.confirm(
      `你的收藏册当前绑的是「${bound}」,游戏客户端现在是「${current}」。` +
        `改绑会清空「${bound}」已同步的皮肤数据,并按「${current}」重新同步。`,
      '更换绑定的 LOL 账号',
      {
        type: 'warning',
        confirmButtonText: '确认改绑',
        cancelButtonText: '取消'
      }
    );
    return true;
  } catch {
    return false;
  }
}

async function onRebind(): Promise<void> {
  const fetched = lastFetchedSkins.value;
  if (!fetched) {
    ElNotification({
      title: '还不能改绑',
      message: '请先点击一键同步读取本机皮肤',
      type: 'warning',
      duration: 4000
    });
    return;
  }
  if (sameAsBound.value) {
    ElNotification({
      title: '不用改绑',
      message: '当前绑的就是游戏客户端这个账号',
      type: 'info',
      duration: 4000
    });
    return;
  }
  if (!(await confirmRebind())) {
    pushLog('INFO', 'Rebind cancelled by user');
    return;
  }

  rebinding.value = true;
  try {
    const outcome: SyncOutcome = await window.api.rebind(buildSyncPayload(fetched));
    if (outcome.lastSyncAt) {
      lastSyncAtMs.value = outcome.lastSyncAt;
    }
    if (outcome.result) {
      lastSyncResult.value = outcome.result;
      skinCount.value = outcome.result.totalOwned;
      stepSync.value = 'done';
    }
    await refreshBinding();
    setTimeout(() => {
      void refreshCollectionReport();
    }, 600);
    pushLog('INFO', `Rebind OK: totalOwned=${outcome.result?.totalOwned ?? 0}`);
    ElNotification({
      title: '改绑完成',
      message: `已改绑到 ${fetched.summoner.displayName},收藏册已按新账号重建`,
      type: 'success',
      duration: 5000
    });
  } catch (e: unknown) {
    const { message } = parseSyncError(e);
    pushLog('ERROR', `Rebind failed: ${message}`);
    notifyError('改绑失败', message);
  } finally {
    rebinding.value = false;
  }
}

/** 响应副窗口点击「写皮肤锐评 (+50 EXP)」带过来的路由查询参数,自动打开皮肤图鉴/评分弹窗。 */
watch(
  () => route.query.openCatalog,
  async (val) => {
    if (!val) return;
    await nextTick();
    openOverview();
    const { openCatalog: _ignored, ...rest } = route.query;
    void router.replace({ path: '/sync', query: rest });
  },
  { immediate: true }
);

onMounted(async () => {
  await auth.refresh();
  await Promise.all([refreshBinding(), refreshCollectionReport()]);

  // 并行预热图鉴、奖池摘要与个人评分，让页面尽快就绪
  const wallWarmup = Promise.all([
    loadCatalog(),
    loggedIn.value ? loadMyRatings() : Promise.resolve(),
    window.api
      .fetchSkinPools()
      .then((list) => {
        poolSummaries.value = list;
      })
      .catch(() => {})
  ]);

  // 挂载时浅检测客户端，开着就自动静默同步一次
  const running = await onCheckLcu(false);
  if (running) {
    const ok = await onFetchSkins(true);
    if (ok) {
      await Promise.all([onFetchTopChampions(), onFetchMatchProfile()]);
      if (loggedIn.value) {
        await onSync({ auto: true });
      }
    }
  }
  await wallWarmup;
});
</script>

<style scoped>
.sync-deck {
  min-height: 100%;
  box-sizing: border-box;
  display: grid;
  /*
   * 左栏固定 340px,右栏吃掉剩下的全部宽度。
   * 右栏是皮肤墙(内容区),挤不得 —— 宁可左栏窄一点。
   */
  grid-template-columns: 340px minmax(0, 1fr);
  gap: 18px;
  padding: 20px;
  align-items: start;
}

.deck-left,
.deck-right {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
}

.hx-panel {
  background: linear-gradient(180deg, var(--hx-panel-2), var(--hx-panel));
  border: 1px solid var(--hx-line);
  padding: 16px 18px;
  box-shadow: var(--hx-shadow-lighter);
}

.panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  /* 窄栏时让右侧控件整组换到下一行,而不是把标题挤成一字一行 */
  flex-wrap: wrap;
  margin-bottom: 14px;
}

.head-left {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
  flex: 1 1 auto;
}

/* 标题过长时截断 —— CJK 逐字换行比截断难看得多 */
.head-left .hx-label {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}

.client-pill {
  font-size: 11px;
  padding: 2px 8px;
  letter-spacing: 0.06em;
  border: 1px solid var(--hx-line);
  color: var(--hx-text-dim);
  flex-shrink: 0;
  white-space: nowrap;
}
.client-pill.is-running {
  color: var(--hx-blue);
  border-color: var(--hx-tint-blue-mid);
  background: var(--hx-tint-blue-faint);
}
.client-pill.is-error {
  color: var(--hx-danger);
  border-color: var(--hx-line-danger);
  background: var(--hx-tint-danger-soft);
}

/* ---- 左栏：身份区 ---- */
.identity-box {
  padding: 12px 14px;
  background: var(--hx-inset);
  border: 1px solid var(--hx-line-soft);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.identity-main {
  display: flex;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
}

.identity-name {
  font-size: 18px;
  font-weight: 600;
  color: var(--hx-gold-bright);
  letter-spacing: 0.04em;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.identity-tag {
  font-family: monospace;
  font-size: 12px;
  color: var(--hx-text-faint);
  flex-shrink: 0;
}

.identity-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 14px;
}

.meta-chip {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  font-size: 12px;
  min-width: 0;
}

.meta-k {
  font-size: 10px;
  letter-spacing: 0.14em;
  color: var(--hx-text-faint);
  flex-shrink: 0;
}

.meta-v {
  color: var(--hx-text-regular);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.identity-profile {
  font-size: 11px;
  color: var(--hx-blue);
  letter-spacing: 0.04em;
}

/* ---- 左栏：统计三格 ---- */
.stats-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  margin-top: 12px;
}

.stat-tile {
  padding: 10px 12px;
  background: var(--hx-panel-2);
  border: 1px solid var(--hx-line-soft);
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.stat-tile--wide {
  grid-column: 1 / -1;
}

.stat-k {
  font-size: 10px;
}

.stat-num {
  font-size: 26px;
  font-weight: 600;
  line-height: 1.15;
  color: var(--hx-gold);
  letter-spacing: 0.02em;
}

.stat-num--blue {
  color: var(--hx-blue);
}

.stat-sub {
  font-size: 11px;
  color: var(--hx-text-faint);
}

.stat-sub.is-live {
  color: var(--hx-blue);
}

.stat-sub.is-degraded {
  color: var(--hx-gold);
}

.sync-time-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.sync-time-val {
  font-family: monospace;
  font-size: 11px;
  color: var(--hx-text-dim);
}

.sync-delta {
  font-size: 12px;
  color: var(--hx-text-regular);
}

.sync-delta strong {
  color: var(--hx-gold-bright);
  font-weight: 600;
}

.stat-tile--valuation {
  border-color: color-mix(in srgb, var(--hx-gold) 45%, var(--hx-line));
  background: linear-gradient(
    135deg,
    color-mix(in srgb, var(--hx-gold) 10%, var(--hx-panel-2)),
    color-mix(in srgb, var(--hx-blue) 8%, var(--hx-panel))
  );
  gap: 6px;
}

.valuation-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.valuation-title-pill {
  font-size: 11px;
  font-weight: 600;
  padding: 1px 8px;
  border-radius: 999px;
  color: #0b121c;
  background: linear-gradient(135deg, #f5d375, #c8aa6e);
  white-space: nowrap;
}

.valuation-score-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.valuation-score-num {
  color: var(--hx-gold-bright);
}

.valuation-quality-pill {
  font-size: 11px;
  font-weight: 600;
  color: var(--hx-blue-bright);
  background: color-mix(in srgb, var(--hx-blue) 14%, transparent);
  border: 1px solid color-mix(in srgb, var(--hx-blue) 36%, transparent);
  padding: 1px 7px;
  border-radius: 999px;
  white-space: nowrap;
}

.valuation-meta-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
  font-size: 11px;
  color: var(--hx-text-dim);
}

.valuation-tag {
  color: var(--hx-text-regular);
}

.valuation-rank {
  color: var(--hx-gold-bright);
  font-weight: 600;
}

.valuation-beat {
  color: var(--hx-blue-bright);
  font-weight: 600;
}

.valuation-top {
  color: var(--hx-text-regular);
}

/* ---- 海克斯鎏金一键主按钮 ---- */
.primary-action {
  margin-top: 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.gold-cta {
  width: 100%;
  height: 44px;
  padding: 0 18px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  cursor: pointer;
  border: 1px solid var(--hx-gold-bright);
  background: linear-gradient(
    180deg,
    color-mix(in srgb, var(--hx-gold-bright) 28%, var(--hx-panel-2)),
    color-mix(in srgb, var(--hx-gold) 18%, var(--hx-panel))
  );
  color: var(--hx-gold-bright);
  font-size: 14px;
  font-weight: 600;
  letter-spacing: 0.12em;
  box-shadow: 0 0 18px var(--hx-gold-glow);
  transition:
    filter 0.14s,
    box-shadow 0.14s,
    transform 0.08s;
}

.gold-cta:hover:not(:disabled) {
  filter: brightness(1.12);
  box-shadow: 0 0 24px var(--hx-gold-glow);
}

.gold-cta:active:not(:disabled) {
  transform: translateY(1px);
}

.gold-cta:disabled {
  opacity: 0.72;
  cursor: wait;
}

.cta-diamond {
  width: 7px;
  height: 7px;
  background: var(--hx-gold-bright);
  transform: rotate(45deg);
  flex-shrink: 0;
}

.gold-cta.is-busy .cta-diamond {
  background: var(--hx-blue-bright);
  box-shadow: 0 0 8px var(--hx-blue-glow);
}

/* 紧凑三步状态指示 */
.step-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  padding: 6px 10px;
  background: var(--hx-inset);
  border: 1px solid var(--hx-line-soft);
}

.step-item {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  color: var(--hx-text-faint);
  flex: 1;
  min-width: 0;
}

.step-item:last-child {
  flex: 0 0 auto;
}

.step-node {
  width: 7px;
  height: 7px;
  transform: rotate(45deg);
  border: 1px solid var(--hx-text-faint);
  flex-shrink: 0;
}

.step-text {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.step-line {
  flex: 1;
  height: 1px;
  background: var(--hx-line-soft);
  margin: 0 4px;
}

.step-item.is-running {
  color: var(--hx-blue);
}
.step-item.is-running .step-node {
  border-color: var(--hx-blue);
  background: var(--hx-blue);
  box-shadow: 0 0 6px var(--hx-blue-glow);
}

.step-item.is-done {
  color: var(--hx-gold);
}
.step-item.is-done .step-node {
  border-color: var(--hx-gold);
  background: var(--hx-gold);
}

.step-item.is-skipped {
  color: var(--hx-text-dim);
}
.step-item.is-skipped .step-node {
  border-color: var(--hx-gold-deep);
}

.step-item.is-error {
  color: var(--hx-danger);
}
.step-item.is-error .step-node {
  border-color: var(--hx-danger);
  background: var(--hx-danger);
}

.pipeline-hint {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--hx-text-dim);
}
.pipeline-hint.is-success {
  color: var(--hx-gold);
}
.pipeline-hint.is-warn {
  color: var(--hx-gold);
}
.pipeline-hint.is-error {
  color: var(--hx-danger);
}

.mismatch-banner {
  margin-top: 12px;
  padding: 9px 11px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--hx-gold);
  background: var(--hx-tint-gold-faint);
  border: 1px solid var(--hx-line-strong);
}

.secondary-actions {
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid var(--hx-line-soft);
  display: flex;
  align-items: center;
  gap: 8px;
}

/* ---- 左栏：全量图鉴入口 ---- */
.catalog-entry {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.catalog-entry-info {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.catalog-entry-head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.catalog-entry-desc {
  margin: 0;
  font-size: 12px;
  color: var(--hx-text-dim);
  line-height: 1.5;
}

.catalog-btn {
  flex-shrink: 0;
}

/* ---- 左栏：官方奖池入口 ---- */
.pool-entry {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.pool-entry-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.pool-entry-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.pool-entry-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 8px;
  border: 1px solid var(--hx-line);
  background: var(--hx-inset);
  color: var(--hx-text-dim);
  font-size: 11px;
  cursor: pointer;
  transition:
    border-color 0.14s,
    color 0.14s,
    background 0.14s;
}

.pool-entry-chip:hover {
  border-color: var(--hx-gold);
  background: var(--hx-tint-gold-faint);
  color: var(--hx-gold-bright);
}

.pool-entry-count {
  font-family: monospace;
  font-size: 10px;
  color: var(--hx-gold);
  opacity: 0.85;
}

/* ---- 右栏：高稀有度皮肤锐评直达墙 ---- */
.wall-head-right {
  display: flex;
  align-items: center;
  gap: 8px;
  /* 徽章和按钮不参与压缩,换行时整组落到下一行 */
  flex-shrink: 0;
  margin-left: auto;
}

.rated-pill {
  font-size: 11px;
  padding: 2px 8px;
  color: var(--hx-blue);
  border: 1px solid var(--hx-tint-blue-mid);
  background: var(--hx-tint-blue-faint);
  white-space: nowrap;
}

.wall-sub {
  margin: -6px 0 14px;
  font-size: 12px;
  color: var(--hx-text-faint);
  line-height: 1.5;
}

.wall-empty {
  min-height: 220px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  text-align: center;
  padding: 24px;
  border: 1px dashed var(--hx-line);
  background: var(--hx-inset);
}

.empty-title {
  margin: 4px 0 0;
  font-size: 14px;
  color: var(--hx-gold);
  letter-spacing: 0.06em;
}

.empty-desc {
  margin: 0;
  max-width: 340px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--hx-text-faint);
}

.highlight-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(175px, 1fr));
  gap: 12px;
}

.skin-tile {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--hx-line);
  background: var(--hx-panel-2);
  overflow: hidden;
  transition:
    border-color 0.14s,
    transform 0.14s;
}

.skin-tile:hover {
  border-color: var(--hx-gold);
  transform: translateY(-2px);
}

.skin-tile.is-rated {
  border-color: var(--hx-tint-blue-mid);
}

.tile-cover {
  position: relative;
  aspect-ratio: 16 / 10;
  background: var(--hx-inset);
  overflow: hidden;
  cursor: pointer;
}

.tile-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  transition: transform 0.22s;
}

.skin-tile:hover .tile-cover img {
  transform: scale(1.04);
}

.tile-cover-empty {
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  color: var(--hx-text-faint);
}

.rarity-badge {
  position: absolute;
  top: 6px;
  left: 6px;
  padding: 1px 6px;
  font-size: 10px;
  letter-spacing: 0.06em;
  background: var(--hx-badge-bg);
  color: var(--hx-badge-text);
  border: 1px solid var(--hx-line-strong);
}

.rarity-badge.is-ultimate {
  color: #ffb84d;
  border-color: rgba(255, 184, 77, 0.7);
}
.rarity-badge.is-mythic {
  color: #d6a4ff;
  border-color: rgba(157, 110, 227, 0.75);
}
.rarity-badge.is-limited {
  color: #6ed3f6;
  border-color: rgba(53, 184, 232, 0.75);
}

.rated-badge {
  position: absolute;
  top: 6px;
  right: 6px;
  padding: 1px 6px;
  font-size: 10px;
  background: rgba(5, 7, 10, 0.85);
  color: var(--hx-blue-bright);
  border: 1px solid var(--hx-blue);
}

.tile-hover-bar {
  position: absolute;
  inset: auto 0 0 0;
  padding: 20px 8px 8px;
  background: linear-gradient(180deg, transparent, rgba(5, 7, 10, 0.92) 55%);
  display: flex;
  justify-content: center;
  opacity: 0;
  transition: opacity 0.16s;
}

.skin-tile:hover .tile-hover-bar,
.tile-hover-bar:focus-within {
  opacity: 1;
}

.review-cta {
  width: 100%;
  padding: 5px 8px;
  border: 1px solid var(--hx-gold-bright);
  background: rgba(16, 26, 36, 0.92);
  color: var(--hx-gold-bright);
  font-size: 11px;
  letter-spacing: 0.04em;
  cursor: pointer;
  transition:
    background 0.12s,
    color 0.12s;
}

.review-cta:hover:not(:disabled) {
  background: var(--hx-gold);
  color: #070b11;
}

.review-cta:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.tile-foot {
  padding: 8px 10px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
}

.tile-titles {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  cursor: pointer;
}

.tile-name {
  font-size: 12px;
  color: var(--hx-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tile-hero {
  font-size: 10px;
  color: var(--hx-text-faint);
}

.tile-rate-mini {
  flex-shrink: 0;
  padding: 3px 7px;
  border: 1px solid var(--hx-line-strong);
  background: var(--hx-tint-gold-faint);
  color: var(--hx-gold);
  font-size: 10px;
  letter-spacing: 0.04em;
  cursor: pointer;
  transition:
    border-color 0.12s,
    background 0.12s;
}

.tile-rate-mini:hover:not(:disabled) {
  border-color: var(--hx-gold-bright);
  background: var(--hx-tint-gold-mid);
}

.tile-rate-mini:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

/* ---- 右栏：本命英雄 Top 5（精简横向条） ---- */
.mastery-panel {
  padding: 12px 14px;
}

.mastery-head {
  margin-bottom: 10px;
}

.mastery-meta {
  font-size: 11px;
  color: var(--hx-text-faint);
  flex-shrink: 0;
  white-space: nowrap;
}

.mastery-empty {
  padding: 10px 12px;
  font-size: 12px;
  color: var(--hx-text-faint);
  background: var(--hx-inset);
  border: 1px dashed var(--hx-line-soft);
}

.mastery-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(118px, 1fr));
  gap: 8px;
}

.mastery-chip {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 7px 8px;
  border: 1px solid var(--hx-line-soft);
  background: var(--hx-panel-2);
  min-width: 0;
}

.mastery-chip-top {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.mastery-avatar {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  border: 1px solid var(--hx-line-strong);
  background: var(--hx-panel-3);
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.mastery-avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.mastery-avatar-fallback {
  font-size: 11px;
  color: var(--hx-gold);
}

.mastery-chip-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.mastery-name {
  font-size: 11.5px;
  color: var(--hx-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mastery-pts {
  display: flex;
  align-items: baseline;
  gap: 4px;
  font-family: monospace;
  font-size: 10.5px;
  color: var(--hx-gold);
  white-space: nowrap;
}

.mastery-rank {
  color: var(--hx-text-faint);
  font-size: 10px;
}

.mastery-track {
  height: 3px;
  background: var(--hx-inset);
  overflow: hidden;
}

.mastery-fill {
  height: 100%;
  background: linear-gradient(90deg, var(--hx-gold), var(--hx-blue));
  transition: width 0.25s ease;
}

/* 版本号:低调放在左栏底部，点它可以进开发者模式 */
.version-entry {
  align-self: flex-start;
  padding: 2px 4px;
  border: none;
  background: none;
  cursor: pointer;
  color: var(--hx-text-faint);
  font-size: 10px;
  letter-spacing: 0.18em;
  font-family: monospace;
  opacity: 0.5;
}
.version-entry:hover {
  color: var(--hx-gold);
  opacity: 0.95;
}

/*
 * 断点按「内容区」算,不是视口 —— 媒体查询量的是整个窗口宽度,
 * 不含左边 212px 导航栏,也不含页面自己的左右内边距。
 * 视口 - 212(导航) - 40(内边距) - 340(左栏) - 18(间距) = 右栏宽度,
 * 右栏掉到 440px 以下就开始挤 —— 对应视口 1060px。
 */
@media (max-width: 1060px) {
  .sync-deck {
    grid-template-columns: 1fr;
  }
}
</style>
