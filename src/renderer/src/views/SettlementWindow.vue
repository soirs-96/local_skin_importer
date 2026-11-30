<template>
  <div class="settlement-window">
    <header class="titlebar">
      <div class="titlebar-left">
        <span class="hx-diamond" />
        <nav class="tabs">
          <button
            type="button"
            class="tab-btn"
            :class="{ 'is-active': activeTab === 'ai-recommend' }"
            @click="activeTab = 'ai-recommend'"
          >
            <span>BP 教练</span>
            <span v-if="inChampSelect" class="tab-dot tab-dot--blue" />
          </button>
          <button
            type="button"
            class="tab-btn"
            :class="{ 'is-active': activeTab === 'skin-picker' }"
            @click="activeTab = 'skin-picker'"
          >
            <span>选皮推荐</span>
            <span v-if="pickerSnapshot.active" class="tab-dot tab-dot--blue" />
          </button>
          <button
            type="button"
            class="tab-btn"
            :class="{ 'is-active': activeTab === 'settlement' }"
            @click="activeTab = 'settlement'"
          >
            <span>局末打分</span>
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
      <AiRecommendPanel
        v-if="activeTab === 'ai-recommend'"
        :champ-select="matchSnapshot?.champSelect ?? null"
      />

      <SkinPickerPanel
        v-else-if="activeTab === 'skin-picker'"
        :snapshot="pickerSnapshot"
        :prefs="pickerPrefs"
        @update:prefs="(next) => (pickerPrefs = next)"
        @refresh="onRefreshPicker"
      />

      <template v-else>
        <div v-if="loading && !view" class="state-box">
          <span class="hx-diamond hx-diamond--blue" />
          <p class="state-title">正在读取本局结算…</p>
        </div>

        <SkinRatingPanel
          v-else-if="view"
          :view="view"
          @close="onDismiss"
          @submitted="onSubmitted"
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
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import { ElMessage } from 'element-plus';
import AiRecommendPanel from '../components/match/AiRecommendPanel.vue';
import SkinPickerPanel from '../components/match/SkinPickerPanel.vue';
import SkinRatingPanel from '../components/match/SkinRatingPanel.vue';
import { useTheme } from '../composables/useTheme';
import type { MatchSnapshot } from '../../../shared/match';
import type { LocalSettlement, SettlementView } from '../../../shared/settlement';
import {
  emptySkinPickerSnapshot,
  type SecondaryWindowTab,
  type SkinPickerPrefs,
  type SkinPickerSnapshot
} from '../../../shared/skinPicker';

// 确保副窗口激活主题响应式与跨窗口 storage 同步
useTheme();

const activeTab = ref<SecondaryWindowTab>('settlement');
const pinned = ref(true);

// ---- 对局状态(供 AI 推荐标签页显示当前位置与选人进度) -----------------------
const matchSnapshot = shallowRef<MatchSnapshot | null>(null);
const inChampSelect = computed<boolean>(() => matchSnapshot.value?.state === 'champ_select');

// ---- 局末结算状态 -----------------------------------------------------------
const view = shallowRef<SettlementView | null>(null);
const loading = ref(true);
let currentKey = '';
const queuedKey = ref('');

const hasQueuedNext = computed<boolean>(
  () => queuedKey.value !== '' && queuedKey.value !== currentKey
);

async function fetchSettlement(): Promise<void> {
  loading.value = true;
  try {
    const next = await window.api.getSettlement();
    view.value = next;
    if (next) {
      currentKey = next.key;
      if (queuedKey.value === next.key) {
        queuedKey.value = '';
      }
    }
  } catch (e: unknown) {
    console.warn('get settlement failed', e);
  } finally {
    loading.value = false;
  }
}

async function loadLatestSettlement(): Promise<void> {
  queuedKey.value = '';
  await fetchSettlement();
}

async function handleIncomingSettlement(local: LocalSettlement): Promise<void> {
  if (!view.value || !currentKey || local.key === currentKey) {
    await fetchSettlement();
    return;
  }
  queuedKey.value = local.key;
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

// ---- 窗口控制 ---------------------------------------------------------------
async function togglePin(): Promise<void> {
  try {
    const next = await window.api.setSettlementWindowPinned(!pinned.value);
    pinned.value = next.pinned;
  } catch (e: unknown) {
    console.warn('toggle settlement pin failed', e);
  }
}

function closeWindow(): void {
  void window.api.closeSettlementWindow();
}

async function onDismiss(): Promise<void> {
  if (hasQueuedNext.value) {
    await loadLatestSettlement();
    return;
  }
  closeWindow();
}

async function onSubmitted(): Promise<void> {
  ElMessage.success('评分已提交');
  if (hasQueuedNext.value) {
    await loadLatestSettlement();
    return;
  }
  window.setTimeout(() => {
    closeWindow();
  }, 450);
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

onMounted(async () => {
  window.addEventListener('keydown', onKeydown);
  try {
    const winState = await window.api.getSettlementWindowState();
    pinned.value = winState.pinned;
    activeTab.value = winState.activeTab;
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
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown);
  unsubMatch?.();
  unsubSettlement?.();
  unsubPicker?.();
  unsubTab?.();
});
</script>

<style scoped>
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
  gap: 3px;
  -webkit-app-region: no-drag;
}

.tab-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 8px;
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
</style>
