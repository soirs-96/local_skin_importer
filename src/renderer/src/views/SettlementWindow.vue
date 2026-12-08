<template>
  <!-- 边缘贴靠 Mini 悬浮球模式（56×56 无边框海克斯鎏金圆形悬浮球） -->
  <div v-if="collapsed" class="mini-orb-shell">
    <button
      type="button"
      class="mini-orb"
      :class="`is-${orbStatus}`"
      :title="orbTooltip"
      @mousedown="onOrbMouseDown"
    >
      <span class="orb-ring" />
      <span class="orb-core">
        <span class="orb-emblem" />
      </span>
      <span class="orb-indicator" :class="`is-${orbStatus}`" />
    </button>
  </div>

  <!-- 完整 460×620 全生命周期对局伴侣卡片 -->
  <div v-else class="settlement-window">
    <header class="titlebar">
      <div class="titlebar-left">
        <nav class="tabs">
          <button
            type="button"
            class="tab-btn"
            :class="{ 'is-active': activeTab === 'lobby-prep' }"
            title="大厅备战：战力速览、自动接局、同步皮肤"
            @click="selectTab('lobby-prep')"
          >
            <span>大厅</span>
            <span v-if="inLobbyPhase" class="tab-dot tab-dot--blue" />
          </button>
          <button
            type="button"
            class="tab-btn"
            :class="{ 'is-active': activeTab === 'ally-scout' }"
            title="选人透视：队友战力、战前思路、位置快捷发言"
            @click="selectTab('ally-scout')"
          >
            <span>选人</span>
            <span v-if="inChampSelect && !isChampLocked" class="tab-dot tab-dot--blue" />
          </button>
          <button
            type="button"
            class="tab-btn"
            :class="{ 'is-active': activeTab === 'hero-guide' }"
            title="英雄攻略（真实数据）：版本分路强度榜、一键配符文、技能与出装"
            @click="selectTab('hero-guide')"
          >
            <span>攻略</span>
            <span v-if="inChampSelect && myChampId > 0" class="tab-dot tab-dot--blue" />
          </button>
          <button
            type="button"
            class="tab-btn"
            :class="{ 'is-active': activeTab === 'ai-recommend' }"
            title="AI 选人：根据敌我 BP 阵容推荐英雄与对局思路"
            @click="selectTab('ai-recommend')"
          >
            <span>AI选人</span>
            <span v-if="inChampSelect && hasDraftPicks" class="tab-dot tab-dot--blue" />
          </button>
          <button
            type="button"
            class="tab-btn"
            :class="{ 'is-active': activeTab === 'skin-picker' }"
            title="选皮推荐：已拥有皮肤评分榜与一键换肤"
            @click="selectTab('skin-picker')"
          >
            <span>选皮</span>
            <span v-if="pickerSnapshot.active" class="tab-dot tab-dot--blue" />
          </button>
          <button
            type="button"
            class="tab-btn"
            :class="{ 'is-active': activeTab === 'in-game' }"
            title="局内实战：敌我十人战力、敌方闪现计时与快捷话术"
            @click="selectTab('in-game')"
          >
            <span>对局</span>
            <span v-if="inLoadingPhase || inGamePhase" class="tab-dot tab-dot--blue" />
          </button>
          <button
            type="button"
            class="tab-btn"
            :class="{ 'is-active': activeTab === 'settlement' }"
            title="局末打分：四维评分与精选锐评同步小程序"
            @click="selectTab('settlement')"
          >
            <span>结算</span>
            <span v-if="hasQueuedNext || view !== null" class="tab-dot tab-dot--gold" />
          </button>
        </nav>
      </div>

      <div class="titlebar-actions">
        <button
          type="button"
          class="win-btn"
          :class="{ 'is-pinned': pinned }"
          :title="pinned ? '取消窗口置顶' : '窗口置顶'"
          @click="togglePin"
        >
          <span class="pin-dot" />
          <span>{{ pinned ? '置顶' : '未顶' }}</span>
        </button>
        <button
          type="button"
          class="win-btn win-btn--collapse"
          title="折叠为边缘 Mini 悬浮球"
          @click="collapseToOrb"
        >
          —
        </button>
        <button type="button" class="win-btn win-btn--close" title="关闭窗口" @click="closeWindow">
          ×
        </button>
      </div>
    </header>

    <div v-if="activeTab === 'settlement' && hasQueuedNext" class="queued-bar">
      <span>检测到新一局已结束</span>
      <el-button size="small" text class="queued-btn" @click="loadLatestSettlement">
        切换到新对局
      </el-button>
    </div>

    <main class="body">
      <LobbyPrepPanel
        v-if="activeTab === 'lobby-prep'"
        :snapshot="matchSnapshot"
        @go-guide="onGoHeroGuide"
      />

      <!-- 选人：我方5人战力 + 战前赢法思路 + 位置自主发言（空态可提前自定义话术） -->
      <AllyScoutPanel
        v-else-if="activeTab === 'ally-scout'"
        :champ-select="matchSnapshot?.champSelect ?? null"
        :mastery="matchSnapshot?.mastery ?? []"
        @go-ai="selectTab('ai-recommend')"
      />

      <ChampionGuidePanel
        v-else-if="activeTab === 'hero-guide'"
        :champion-id="guideChampionId"
        :preferred-role="matchSnapshot?.champSelect?.myRole"
        :in-champ-select="inChampSelect"
        :is-aram="isLikelyAram"
      />

      <AiRecommendPanel
        v-else-if="activeTab === 'ai-recommend'"
        :champ-select="matchSnapshot?.champSelect ?? null"
        :hide-subview-bar="true"
        @go-guide="onGoHeroGuide"
      />

      <SkinPickerPanel
        v-else-if="activeTab === 'skin-picker'"
        :snapshot="pickerSnapshot"
        :prefs="pickerPrefs"
        @update:prefs="(next) => (pickerPrefs = next)"
        @refresh="onRefreshPicker"
        @go-guide="onGoHeroGuide"
      />

      <!-- 对局：敌我十人常驻战力透视 + AI 双方阵容分析 + 敌方闪现计时(Alt+1~5) + 局内快捷话术 -->
      <LoadingScoutPanel
        v-else-if="activeTab === 'in-game'"
        :mastery="matchSnapshot?.mastery ?? []"
        :match-state="matchSnapshot?.state"
        :gameflow-phase="matchSnapshot?.gameflowPhase"
        :game-mode="matchSnapshot?.live?.gameMode"
      />

      <template v-else>
        <!-- 已完成对局头像条：保留近期对局皮肤，标明已锐评 / 已打星 / 草稿 / 待评 -->
        <div v-if="settlementHistory.length > 0" class="settled-strip">
          <div class="settled-strip-head">
            <span class="settled-strip-label">已完成对局</span>
            <span class="settled-strip-stat">
              已评 {{ ratedHistoryCount }} / {{ settlementHistory.length }}
            </span>
          </div>
          <div class="settled-avatars">
            <button
              v-for="item in settlementHistory"
              :key="item.key"
              type="button"
              class="settled-avatar-btn"
              :class="[
                `is-${avatarBadgeStatus(item)}`,
                { 'is-active': view?.key === item.key }
              ]"
              :title="avatarTooltip(item)"
              @click="selectSettlement(item.key)"
            >
              <div class="settled-avatar-thumb">
                <img
                  v-if="avatarThumb(item) && !brokenAvatarKeys.has(item.key)"
                  :src="avatarThumb(item)"
                  :alt="item.skin?.name ?? item.championName"
                  @error="markAvatarBroken(item.key)"
                />
                <span v-else class="settled-avatar-fallback">
                  {{ (item.skin?.name || item.championName || '?').slice(0, 1) }}
                </span>
              </div>
              <span class="settled-avatar-tag" :class="`is-${avatarBadgeStatus(item)}`">
                {{ avatarBadgeLabel(item) }}
              </span>
            </button>
          </div>
        </div>

        <div v-if="loading && !view" class="state-box">
          <span class="hx-diamond hx-diamond--blue" />
          <p class="state-title">正在读取本局结算…</p>
        </div>

        <SkinRatingPanel
          v-else-if="view"
          :view="view"
          @close="onDismiss"
          @submitted="onSubmitted"
          @draft-change="onDraftChange"
        />

        <div v-else class="state-box">
          <span class="hx-diamond" />
          <p class="state-title">暂无本局结算记录</p>
          <p class="state-desc">
            结束一局对局后这里会自动弹出，为你本局使用的皮肤打分。
          </p>
          <div class="state-actions">
            <el-button size="small" class="hx-gold" :loading="loading" @click="loadLatestSettlement">
              刷新
            </el-button>
            <el-button size="small" text class="hx-gold" @click="closeWindow">关闭</el-button>
          </div>
        </div>
      </template>
    </main>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from 'vue';
import { ElMessage, ElNotification } from 'element-plus';
import LoadingScoutPanel from '../components/match/LoadingScoutPanel.vue';
import LobbyPrepPanel from '../components/match/LobbyPrepPanel.vue';
import AllyScoutPanel from '../components/match/AllyScoutPanel.vue';
import ChampionGuidePanel from '../components/match/ChampionGuidePanel.vue';
import AiRecommendPanel from '../components/match/AiRecommendPanel.vue';
import SkinPickerPanel from '../components/match/SkinPickerPanel.vue';
import SkinRatingPanel from '../components/match/SkinRatingPanel.vue';
import { isLoadingPhase } from '../composables/loadingScoutLogic';
import { useAutoAccept } from '../composables/useAutoAccept';
import { useTheme } from '../composables/useTheme';
import {
  getSettlementBadgeStatus,
  hasActiveDraftForView,
  loadSettlementHistory,
  updateHistoryRating,
  upsertSettlementHistory,
  type SettlementBadgeStatus
} from '../utils/settlementCache';
import type { MatchSnapshot } from '../../../shared/match';
import type {
  LocalSettlement,
  MyRating,
  SettlementView,
  SkinRatingStats
} from '../../../shared/settlement';
import {
  emptySkinPickerSnapshot,
  type SecondaryWindowTab,
  type SkinPickerPrefs,
  type SkinPickerSnapshot
} from '../../../shared/skinPicker';

// 确保副窗口激活主题响应式与跨窗口 storage 同步
useTheme();

const { enabled: autoAcceptEnabled } = useAutoAccept();

const activeTab = ref<SecondaryWindowTab>('lobby-prep');
const pinned = ref(true);
const collapsed = ref(false);
const guideFocusChampionId = ref<number>(0);

function onGoHeroGuide(championId: number): void {
  if (championId > 0) {
    guideFocusChampionId.value = championId;
  }
  selectTab('hero-guide');
}

// ---- 对局状态(供大厅备战 / AI 推荐 / 加载期战力透视共用) --------------------
const matchSnapshot = shallowRef<MatchSnapshot | null>(null);
const inLobbyPhase = computed<boolean>(() => matchSnapshot.value?.state === 'lobby');
const inChampSelect = computed<boolean>(() => matchSnapshot.value?.state === 'champ_select');
const inGamePhase = computed<boolean>(() => matchSnapshot.value?.state === 'in_game');
const isChampLocked = computed<boolean>(
  () => matchSnapshot.value?.champSelect?.myChampionLocked === true
);
const myChampId = computed<number>(() => matchSnapshot.value?.champSelect?.myChampionId ?? 0);
const guideChampionId = computed<number>(() =>
  guideFocusChampionId.value > 0 ? guideFocusChampionId.value : myChampId.value
);
const isLikelyAram = computed<boolean>(() => {
  const cs = matchSnapshot.value?.champSelect;
  if (!cs) return false;
  return !cs.myRole && cs.myChampionLocked && cs.bannedChampions.length === 0;
});

watch(myChampId, (nextId, prevId) => {
  if (nextId > 0 && nextId !== prevId) {
    guideFocusChampionId.value = nextId;
  }
});
const hasDraftPicks = computed<boolean>(() => {
  const cs = matchSnapshot.value?.champSelect;
  if (!cs) return false;
  if (cs.theirTeam.some((m) => m.championId > 0)) return true;
  return cs.myTeam.filter((m) => m.championId > 0).length >= 2;
});
const inLoadingPhase = computed<boolean>(() => isLoadingPhase(matchSnapshot.value));

function applyOrbTransparency(isCollapsed: boolean): void {
  const root = document.documentElement;
  const body = document.body;
  const appEl = document.getElementById('app');
  root.classList.toggle('hx-orb-mode', isCollapsed);
  body.classList.toggle('hx-orb-mode', isCollapsed);
  if (isCollapsed) {
    // 折叠为 56×56 悬浮球时立刻清掉残留的全局 Toast/通知，防止在极窄窗口内被挤压盖住圆球
    ElMessage.closeAll();
    ElNotification.closeAll();
    root.style.setProperty('background', 'transparent', 'important');
    body.style.setProperty('background', 'transparent', 'important');
    appEl?.style.setProperty('background', 'transparent', 'important');
  } else {
    root.style.removeProperty('background');
    body.style.removeProperty('background');
    appEl?.style.removeProperty('background');
  }
}

watch(collapsed, applyOrbTransparency, { immediate: true });

function selectTab(tab: SecondaryWindowTab): void {
  activeTab.value = tab;
  if (typeof window.api?.setSettlementActiveTab === 'function') {
    void window.api.setSettlementActiveTab(tab).catch(() => {});
  }
}

// ---- 局末结算状态（含近期完成对局头像队列与草稿保护） --------------------------
const settlementHistory = shallowRef<SettlementView[]>(loadSettlementHistory());
const activeSettlementKey = ref<string>(settlementHistory.value[0]?.key ?? '');
const draftVersion = ref<number>(0);
const brokenAvatarKeys = reactive(new Set<string>());
const loading = ref(true);
const queuedKey = ref('');

const view = computed<SettlementView | null>(() => {
  const list = settlementHistory.value;
  if (list.length === 0) return null;
  return list.find((item) => item.key === activeSettlementKey.value) ?? list[0] ?? null;
});

const ratedHistoryCount = computed<number>(() =>
  settlementHistory.value.filter((item) => item.myRating !== null).length
);

const hasQueuedNext = computed<boolean>(
  () => queuedKey.value !== '' && queuedKey.value !== (view.value?.key ?? '')
);

function onDraftChange(): void {
  draftVersion.value += 1;
}

function markAvatarBroken(key: string): void {
  brokenAvatarKeys.add(key);
}

function avatarThumb(item: SettlementView): string {
  return item.skin?.iconUrl || item.skin?.splashUrl || '';
}

function avatarBadgeStatus(item: SettlementView): SettlementBadgeStatus {
  // 依赖 draftVersion 让草稿状态变化立刻触发头像徽标刷新
  void draftVersion.value;
  return getSettlementBadgeStatus(item, hasActiveDraftForView(item));
}

function avatarBadgeLabel(item: SettlementView): string {
  const status = avatarBadgeStatus(item);
  if (status === 'draft') return '草稿';
  if (status === 'reviewed') return '已锐评';
  if (status === 'starred') return '已打星';
  return '待评';
}

function avatarTooltip(item: SettlementView): string {
  const name = item.skin?.name || item.championName || '未知皮肤';
  const status = avatarBadgeStatus(item);
  const statusText =
    status === 'draft'
      ? '有未提交草稿'
      : status === 'reviewed'
        ? '已评分且已有评价'
        : status === 'starred'
          ? '已打星（待补文字锐评）'
          : '待评分';
  return `${name} · ${statusText}`;
}

function selectSettlement(key: string): void {
  activeSettlementKey.value = key;
  if (queuedKey.value === key) {
    queuedKey.value = '';
  }
}

async function fetchSettlement(options: { preferKeepDraft?: boolean } = {}): Promise<void> {
  loading.value = true;
  try {
    const next = await window.api.getSettlement();
    if (next) {
      const editingOtherDraft =
        options.preferKeepDraft === true &&
        view.value !== null &&
        view.value.key !== next.key &&
        hasActiveDraftForView(view.value);

      settlementHistory.value = upsertSettlementHistory(settlementHistory.value, next);

      if (editingOtherDraft) {
        queuedKey.value = next.key;
      } else {
        activeSettlementKey.value = next.key;
        if (queuedKey.value === next.key) {
          queuedKey.value = '';
        }
      }
    } else if (!activeSettlementKey.value && settlementHistory.value.length > 0) {
      activeSettlementKey.value = settlementHistory.value[0].key;
    }
  } catch (e: unknown) {
    console.warn('get settlement failed', e);
  } finally {
    loading.value = false;
  }
}

async function loadLatestSettlement(): Promise<void> {
  const targetKey = queuedKey.value;
  queuedKey.value = '';
  if (targetKey && settlementHistory.value.some((item) => item.key === targetKey)) {
    activeSettlementKey.value = targetKey;
    return;
  }
  await fetchSettlement({ preferKeepDraft: false });
}

async function handleIncomingSettlement(_local: LocalSettlement): Promise<void> {
  await fetchSettlement({ preferKeepDraft: true });
}

// ---- 选人选皮推荐状态 -------------------------------------------------------
const pickerSnapshot = shallowRef<SkinPickerSnapshot>(emptySkinPickerSnapshot());
const pickerPrefs = ref<SkinPickerPrefs>({ autoEquipBest: false });

async function loadPickerInit(): Promise<void> {
  try {
    const [state, prefs] = await Promise.all([
      window.api.getSkinPickerState(),
      window.api.getSkinPickerPrefs()
    ]);
    pickerSnapshot.value = state;
    pickerPrefs.value = prefs;
  } catch (e: unknown) {
    console.warn('load skin picker failed', e);
  }
}

async function onRefreshPicker(): Promise<void> {
  try {
    pickerSnapshot.value = await window.api.refreshSkinPicker();
  } catch (e: unknown) {
    console.warn('refresh skin picker failed', e);
  }
}

// ---- 窗口控制与 Mini 悬浮球交互 ---------------------------------------------
const orbStatus = computed<'gold' | 'cyan' | 'idle'>(() => {
  if (
    inChampSelect.value ||
    inLoadingPhase.value ||
    inGamePhase.value ||
    hasQueuedNext.value ||
    (activeTab.value === 'settlement' && view.value !== null)
  ) {
    return 'gold';
  }
  if (autoAcceptEnabled.value) return 'cyan';
  return 'idle';
});

const orbTooltip = computed<string>(() => {
  if (inLoadingPhase.value) return '加载期十人战力就绪 · 点击查看「对局」';
  if (inGamePhase.value) return '对局进行中 · 点击查看「对局」与闪现计时';
  if (inChampSelect.value) return '选人阶段待处理 · 点击展开';
  if (hasQueuedNext.value || (activeTab.value === 'settlement' && view.value !== null)) {
    return '局末打分待处理 · 点击展开';
  }
  if (autoAcceptEnabled.value) return '自动接局已开启 · 拖拽贴边 / 点击展开';
  return 'LOL 皮肤助手 · 拖拽贴边 / 点击展开';
});

async function togglePin(): Promise<void> {
  try {
    const next = await window.api.setSettlementWindowPinned(!pinned.value);
    pinned.value = next.pinned;
  } catch (e: unknown) {
    console.warn('toggle settlement pin failed', e);
  }
}

async function collapseToOrb(): Promise<void> {
  ElMessage.closeAll();
  ElNotification.closeAll();
  try {
    const next = await window.api.setSettlementWindowCollapsed(true);
    collapsed.value = next.collapsed === true;
  } catch (e: unknown) {
    console.warn('collapse settlement window failed', e);
  }
}

async function expandFromOrb(): Promise<void> {
  try {
    const next = await window.api.setSettlementWindowCollapsed(false);
    collapsed.value = next.collapsed === true;
  } catch (e: unknown) {
    console.warn('expand settlement window failed', e);
  }
}

// Mini 悬浮球拖拽 + 松手自动贴边 + 轻点展开
let dragStartX = 0;
let dragStartY = 0;
let dragOriginWinX = 0;
let dragOriginWinY = 0;
let orbDragged = false;
let dragRafId: number | null = null;
let pendingOrbPos: { x: number; y: number } | null = null;

function flushOrbMove(): void {
  dragRafId = null;
  if (!pendingOrbPos) return;
  const { x, y } = pendingOrbPos;
  pendingOrbPos = null;
  void window.api.moveSettlementOrb(x, y);
}

function onOrbMouseMove(event: MouseEvent): void {
  const dx = event.screenX - dragStartX;
  const dy = event.screenY - dragStartY;
  if (!orbDragged && Math.hypot(dx, dy) > 4) {
    orbDragged = true;
  }
  if (!orbDragged) return;
  pendingOrbPos = { x: dragOriginWinX + dx, y: dragOriginWinY + dy };
  if (dragRafId === null) {
    dragRafId = window.requestAnimationFrame(flushOrbMove);
  }
}

function cleanupOrbDrag(): void {
  window.removeEventListener('mousemove', onOrbMouseMove);
  window.removeEventListener('mouseup', onOrbMouseUp);
  if (dragRafId !== null) {
    window.cancelAnimationFrame(dragRafId);
    dragRafId = null;
  }
  pendingOrbPos = null;
}

function onOrbMouseUp(): void {
  const wasDragged = orbDragged;
  cleanupOrbDrag();
  if (wasDragged) {
    void window.api.snapSettlementOrb();
  } else {
    void expandFromOrb();
  }
}

function onOrbMouseDown(event: MouseEvent): void {
  if (event.button !== 0) return;
  dragStartX = event.screenX;
  dragStartY = event.screenY;
  dragOriginWinX = window.screenX;
  dragOriginWinY = window.screenY;
  orbDragged = false;
  window.addEventListener('mousemove', onOrbMouseMove);
  window.addEventListener('mouseup', onOrbMouseUp);
}

function closeWindow(): void {
  void window.api.closeSettlementWindow();
}

async function onDismiss(): Promise<void> {
  if (hasQueuedNext.value) {
    await loadLatestSettlement();
    return;
  }
  // 稍后再评回到「大厅」继续备战下一把（如需彻底关闭浮窗，点右上角 × 或按 Esc）
  selectTab('lobby-prep');
}

let closeAfterSubmitTimer: ReturnType<typeof setTimeout> | null = null;

async function onSubmitted(payload: {
  skinId: number;
  myRating: MyRating;
  stats: SkinRatingStats | null;
  curatedBonus: boolean;
}): Promise<void> {
  settlementHistory.value = updateHistoryRating(
    settlementHistory.value,
    payload.skinId,
    payload.myRating,
    payload.stats
  );
  draftVersion.value += 1;
  const curatedBonus = payload.curatedBonus === true;
  ElMessage.success(
    curatedBonus ? '锐评已同步至小程序精选区 · 鉴赏经验 +50 EXP' : '评分已提交'
  );
  if (hasQueuedNext.value) {
    await loadLatestSettlement();
    return;
  }
  // 留在本页让顶部头像即时切换为「已锐评 / 已打星」，方便继续查看或切回其他已完成对局
  if (closeAfterSubmitTimer) {
    clearTimeout(closeAfterSubmitTimer);
    closeAfterSubmitTimer = null;
  }
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    closeWindow();
  }
}

let unsubMatch: (() => void) | null = null;
let unsubSettlement: (() => void) | null = null;
let unsubPicker: (() => void) | null = null;
let unsubTab: (() => void) | null = null;
let unsubCollapsed: (() => void) | null = null;

onMounted(async () => {
  window.addEventListener('keydown', onKeydown);
  try {
    const winState = await window.api.getSettlementWindowState();
    pinned.value = winState.pinned;
    activeTab.value = winState.activeTab;
    collapsed.value = winState.collapsed === true;
  } catch (e: unknown) {
    console.warn('get settlement window state failed', e);
  }

  await Promise.all([
    window.api
      .getMatchState()
      .then((snap) => {
        matchSnapshot.value = snap;
      })
      .catch(() => {
        matchSnapshot.value = null;
      }),
    fetchSettlement(),
    loadPickerInit()
  ]);

  unsubMatch = window.api.onMatchState((snap) => {
    matchSnapshot.value = snap;
  });
  unsubSettlement = window.api.onSettlement((local) => {
    void handleIncomingSettlement(local);
  });
  unsubPicker = window.api.onSkinPickerState((snapshot) => {
    pickerSnapshot.value = snapshot;
  });
  unsubTab = window.api.onSecondaryWindowTab((tab) => {
    activeTab.value = tab;
  });
  unsubCollapsed = window.api.onSecondaryWindowCollapsed((next) => {
    collapsed.value = next;
  });
});

onBeforeUnmount(() => {
  cleanupOrbDrag();
  applyOrbTransparency(false);
  if (closeAfterSubmitTimer) {
    clearTimeout(closeAfterSubmitTimer);
    closeAfterSubmitTimer = null;
  }
  window.removeEventListener('keydown', onKeydown);
  unsubMatch?.();
  unsubSettlement?.();
  unsubPicker?.();
  unsubTab?.();
  unsubCollapsed?.();
});
</script>

<style scoped>
/* ---- 56×56 边缘贴靠海克斯鎏金圆形悬浮球 ---- */
.mini-orb-shell {
  width: 100vw;
  height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  background: transparent !important;
  border: none !important;
  box-shadow: none !important;
  overflow: hidden;
  user-select: none;
}

.mini-orb {
  position: relative;
  width: 50px;
  height: 50px;
  padding: 0;
  border-radius: 50%;
  border: 2px solid var(--hx-gold-bright);
  background: radial-gradient(circle at 32% 28%, #1f2c3c 0%, #091018 72%, #05070a 100%);
  box-shadow:
    0 0 10px var(--hx-gold-glow),
    inset 0 0 8px rgba(245, 211, 117, 0.25);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: grab;
  transition:
    transform 0.14s,
    box-shadow 0.14s;
}

.mini-orb:hover {
  transform: scale(1.04);
}

.mini-orb:active {
  cursor: grabbing;
  transform: scale(0.97);
}

.mini-orb.is-cyan {
  border-color: var(--hx-blue-bright);
  box-shadow:
    0 0 12px var(--hx-blue-glow),
    inset 0 0 10px rgba(53, 184, 232, 0.3);
  animation: orb-breath-cyan 2s ease-in-out infinite;
}

.mini-orb.is-gold {
  border-color: var(--hx-gold-bright);
  box-shadow:
    0 0 14px var(--hx-gold-glow),
    inset 0 0 10px rgba(245, 211, 117, 0.35);
  animation: orb-breath-gold 1.6s ease-in-out infinite;
}

@keyframes orb-breath-cyan {
  0%,
  100% {
    box-shadow:
      0 0 8px var(--hx-blue-glow),
      inset 0 0 8px rgba(53, 184, 232, 0.25);
  }
  50% {
    box-shadow:
      0 0 16px var(--hx-blue-glow),
      inset 0 0 12px rgba(110, 211, 246, 0.45);
  }
}

@keyframes orb-breath-gold {
  0%,
  100% {
    box-shadow:
      0 0 8px var(--hx-gold-glow),
      inset 0 0 8px rgba(245, 211, 117, 0.25);
  }
  50% {
    box-shadow:
      0 0 16px var(--hx-gold-glow),
      inset 0 0 12px rgba(245, 211, 117, 0.5);
  }
}

.orb-ring {
  position: absolute;
  inset: 4px;
  border-radius: 50%;
  border: 1px solid rgba(200, 170, 110, 0.4);
  pointer-events: none;
}

.orb-core {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(245, 211, 117, 0.22), transparent 72%);
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
}

.orb-emblem {
  width: 11px;
  height: 11px;
  transform: rotate(45deg);
  border: 1.5px solid var(--hx-gold-bright);
  background: linear-gradient(135deg, var(--hx-gold-bright), var(--hx-gold-deep));
  box-shadow: 0 0 6px var(--hx-gold-glow);
}

.mini-orb.is-cyan .orb-emblem {
  border-color: var(--hx-blue-bright);
  background: linear-gradient(135deg, var(--hx-blue-bright), var(--hx-blue-deep));
  box-shadow: 0 0 8px var(--hx-blue-glow);
}

.orb-indicator {
  position: absolute;
  top: 2px;
  right: 2px;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  border: 1.5px solid #070b11;
  background: var(--hx-text-faint);
  pointer-events: none;
}

.orb-indicator.is-cyan {
  background: var(--hx-blue-bright);
  box-shadow: 0 0 6px var(--hx-blue-glow);
}

.orb-indicator.is-gold {
  background: var(--hx-gold-bright);
  box-shadow: 0 0 6px var(--hx-gold-glow);
}

.settlement-window {
  height: 100vh;
  display: flex;
  flex-direction: column;
  background: var(--hx-panel);
  border: 1px solid var(--hx-line-strong);
  box-sizing: border-box;
  overflow: hidden;
}

.titlebar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  height: 40px;
  padding: 0 8px 0 10px;
  background: linear-gradient(180deg, var(--hx-shell-top), var(--hx-shell-bottom));
  border-bottom: 1px solid var(--hx-line);
  flex-shrink: 0;
  -webkit-app-region: drag;
  user-select: none;
}

.titlebar-left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.tabs {
  display: flex;
  align-items: center;
  gap: 2px;
  -webkit-app-region: no-drag;
}

.tab-btn {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 26px;
  padding: 0 5px;
  background: transparent;
  border: 1px solid transparent;
  color: var(--hx-text-dim);
  font-size: 11px;
  letter-spacing: 0.02em;
  white-space: nowrap;
  cursor: pointer;
  transition:
    color 0.12s,
    border-color 0.12s,
    background 0.12s;
}

.tab-btn:hover {
  color: var(--hx-gold);
  background: var(--hx-tint-gold-faint);
}

.tab-btn.is-active {
  color: var(--hx-gold);
  border-color: var(--hx-line-strong);
  background: var(--hx-tint-gold-soft);
}

.tab-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  flex-shrink: 0;
}

.tab-dot--blue {
  background: var(--hx-blue);
  box-shadow: 0 0 6px var(--hx-blue-glow);
}

.tab-dot--gold {
  background: var(--hx-gold);
}

.titlebar-actions {
  display: flex;
  align-items: center;
  gap: 3px;
  flex-shrink: 0;
  -webkit-app-region: no-drag;
}

.win-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 7px;
  background: transparent;
  border: 1px solid transparent;
  color: var(--hx-text-dim);
  font-size: 11px;
  letter-spacing: 0.04em;
  white-space: nowrap;
  cursor: pointer;
  transition:
    color 0.12s,
    border-color 0.12s,
    background 0.12s;
}

.win-btn:hover {
  color: var(--hx-gold);
  border-color: var(--hx-line);
  background: var(--hx-tint-gold-faint);
}

.win-btn.is-pinned {
  color: var(--hx-blue);
  border-color: var(--hx-tint-blue-mid);
  background: var(--hx-tint-blue-faint);
}

.pin-dot {
  width: 5px;
  height: 5px;
  transform: rotate(45deg);
  background: currentColor;
  flex-shrink: 0;
}

.win-btn--collapse {
  width: 24px;
  justify-content: center;
  padding: 0;
  font-size: 13px;
  line-height: 1;
}

.win-btn--close {
  width: 26px;
  justify-content: center;
  padding: 0;
  font-size: 16px;
  line-height: 1;
}

.win-btn--close:hover {
  color: var(--hx-danger);
  border-color: var(--hx-line-danger);
  background: var(--hx-tint-danger-soft);
}

.queued-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 14px;
  background: var(--hx-tint-blue-faint);
  border-bottom: 1px solid var(--hx-tint-blue-mid);
  font-size: 12px;
  color: var(--hx-blue);
  flex-shrink: 0;
}

.queued-btn {
  color: var(--hx-blue-bright);
  padding: 2px 6px;
}

.body {
  flex: 1;
  overflow-y: auto;
  padding: 12px 14px 16px;
}

.state-box {
  height: 100%;
  min-height: 260px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  gap: 10px;
  padding: 24px 16px;
}

.state-title {
  margin: 4px 0 0;
  font-size: 14px;
  color: var(--hx-gold);
  letter-spacing: 0.08em;
}

.state-desc {
  margin: 0;
  max-width: 280px;
  font-size: 12px;
  line-height: 1.7;
  color: var(--hx-text-faint);
}

.state-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 8px;
}

/* ---- 结算顶部：已完成对局头像队列 ---- */
.settled-strip {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-bottom: 10px;
  padding: 7px 10px;
  background: var(--hx-panel-2);
  border: 1px solid var(--hx-line);
}

.settled-strip-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.settled-strip-label {
  font-size: 11px;
  color: var(--hx-text-dim);
  letter-spacing: 0.06em;
}

.settled-strip-stat {
  font-size: 10.5px;
  font-family: monospace;
  color: var(--hx-gold);
}

.settled-avatars {
  display: flex;
  align-items: center;
  gap: 8px;
  overflow-x: auto;
  padding-bottom: 2px;
}

.settled-avatar-btn {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  padding: 2px;
  border: 1px solid transparent;
  background: transparent;
  cursor: pointer;
  flex-shrink: 0;
  transition:
    border-color 0.14s,
    transform 0.14s;
}

.settled-avatar-btn:hover {
  transform: translateY(-1px);
}

.settled-avatar-btn.is-active .settled-avatar-thumb {
  border-color: var(--hx-gold-bright);
  box-shadow: 0 0 8px var(--hx-gold-glow);
}

.settled-avatar-thumb {
  width: 38px;
  height: 38px;
  border: 1px solid var(--hx-line-strong);
  background: var(--hx-panel-3);
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
}

.settled-avatar-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.settled-avatar-fallback {
  font-size: 13px;
  color: var(--hx-gold);
}

.settled-avatar-tag {
  font-size: 9.5px;
  line-height: 1.25;
  padding: 0 4px;
  white-space: nowrap;
  border: 1px solid var(--hx-line);
  background: var(--hx-inset);
  color: var(--hx-text-faint);
}

.settled-avatar-tag.is-reviewed {
  color: #5ce6a0;
  border-color: rgba(92, 230, 160, 0.55);
  background: rgba(92, 230, 160, 0.12);
}

.settled-avatar-tag.is-starred {
  color: var(--hx-gold-bright);
  border-color: var(--hx-line-strong);
  background: var(--hx-tint-gold-faint);
}

.settled-avatar-tag.is-draft {
  color: var(--hx-blue-bright);
  border-color: var(--hx-tint-blue-mid);
  background: var(--hx-tint-blue-faint);
}
</style>
