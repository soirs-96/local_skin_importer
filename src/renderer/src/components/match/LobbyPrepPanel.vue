<template>
  <div class="lobby-prep">
    <!-- 匹配成功 ReadyCheck 海克斯青光倒计时横条 -->
    <div v-if="readyCheckBannerVisible" class="ready-banner" :class="{ 'is-acting': autoState?.status === 'acting' }">
      <div class="ready-banner-top">
        <span class="ready-pulse" />
        <span class="ready-title">
          {{ readyCheckTitle }}
        </span>
        <span v-if="countdownActive" class="ready-timer">{{ countdownText }}</span>
      </div>
      <div class="ready-progress-track">
        <div class="ready-progress-fill" :style="{ width: `${readyCheckProgress}%` }" />
      </div>
    </div>

    <!-- 1. 快捷同步卡片 -->
    <section class="prep-card">
      <div class="card-head">
        <div class="card-title-group">
          <span class="hx-diamond" />
          <span class="hx-label">皮肤资产快捷同步</span>
        </div>
        <span class="mini-pill" :class="loggedIn ? 'is-online' : 'is-warn'">
          {{ loggedIn ? '小程序已连接' : '未登录' }}
        </span>
      </div>

      <div class="sync-metrics">
        <div class="metric-tile">
          <span class="metric-label">已同步皮肤</span>
          <span class="metric-value metric-value--gold">{{ syncedCountText }}</span>
        </div>
        <div class="metric-tile">
          <span class="metric-label">上次同步</span>
          <span class="metric-value metric-value--mono">{{ lastSyncText }}</span>
        </div>
      </div>

      <button
        type="button"
        class="sync-cta"
        :class="{ 'is-busy': syncing }"
        :disabled="syncing"
        @click="onQuickSync"
      >
        <span class="cta-diamond" />
        <span>{{ syncing ? syncStepText : '一键同步皮肤至小程序' }}</span>
      </button>

      <p v-if="syncFeedback" class="sync-feedback" :class="`is-${syncFeedbackType}`">
        {{ syncFeedback }}
      </p>
    </section>

    <!-- 2. 自动接受对局控制台 -->
    <section class="prep-card">
      <div class="card-head">
        <div class="card-title-group">
          <span class="hx-diamond hx-diamond--blue" />
          <span class="hx-label">自动接受对局</span>
        </div>
        <div class="auto-head-right">
          <span class="auto-status" :class="autoStatusClass">{{ statusText }}</span>
          <el-switch
            :model-value="autoEnabled"
            size="small"
            @change="onToggleAutoAccept"
          />
        </div>
      </div>

      <div class="delay-block">
        <span class="delay-label">接受延时</span>
        <div class="delay-pills">
          <button
            v-for="sec in ACCEPT_DELAY_OPTIONS"
            :key="sec"
            type="button"
            class="delay-pill"
            :class="{ 'is-active': currentDelay === sec }"
            @click="onSelectDelay(sec)"
          >
            {{ sec === 0 ? '即时' : `${sec}s` }}
          </button>
        </div>
      </div>

      <div class="auto-foot">
        <span class="auto-meta">客户端阶段：<strong>{{ phaseText }}</strong></span>
        <span class="auto-meta">本次已接受：<strong>{{ autoState?.acceptedCount ?? 0 }}</strong> 次</span>
      </div>

      <p v-if="autoState?.lastError" class="sync-feedback is-error">
        {{ autoState.lastError }}
      </p>
    </section>

    <!-- 3. 同大区开黑速览 -->
    <section class="prep-card">
      <div class="card-head">
        <div class="card-title-group">
          <span class="hx-diamond hx-diamond--blue" />
          <span class="hx-label">同大区开黑速览</span>
        </div>
        <span class="zone-chip">{{ myZoneLabel }}</span>
      </div>

      <div class="lobby-stats">
        <div class="lobby-stat">
          <span class="lobby-num lobby-num--blue">{{ sameZoneOnlineCount }}</span>
          <span class="lobby-sub">同大区在线</span>
        </div>
        <div class="lobby-stat">
          <span class="lobby-num">{{ invitableCount }}</span>
          <span class="lobby-sub">空闲可拉</span>
        </div>
        <div class="lobby-stat">
          <span class="lobby-num">{{ totalOnlineCount }}</span>
          <span class="lobby-sub">全站在线</span>
        </div>
      </div>

      <div v-if="previewPlayers.length > 0" class="player-preview">
        <span
          v-for="p in previewPlayers"
          :key="p.userId"
          class="player-chip"
          :title="`${lobbyPlayerName(p)}${p.rankLabel ? ' · ' + p.rankLabel : ''}`"
        >
          <span class="player-dot" :class="lobbyStatusOf(p.phase) === 'idle' ? 'is-idle' : 'is-busy'" />
          <span class="player-name">{{ lobbyPlayerName(p) }}</span>
          <span v-if="p.rankLabel" class="player-rank">{{ p.rankLabel }}</span>
        </span>
      </div>
      <p v-else class="lobby-empty">
        {{ lobbyEmptyText }}
      </p>

      <div class="lobby-actions">
        <el-button type="primary" size="small" class="lobby-cta" @click="onOpenMainLobby">
          前往开黑大厅 ›
        </el-button>
        <button type="button" class="review-cta" @click="onOpenSkinReview">
          <span class="review-cta-diamond" />
          <span>写皮肤锐评 (+50 EXP)</span>
        </button>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import { ElMessage } from 'element-plus';
import {
  ACCEPT_DELAY_OPTIONS,
  DEFAULT_ACCEPT_DELAY_SECONDS,
  countdownRemaining
} from '../../../../shared/autoAccept';
import {
  lobbyPlayerName,
  lobbyStatusOf,
  type LobbyPlayer,
  type LobbyState
} from '../../../../shared/lobby';
import { parseSyncError } from '../../../../shared/syncErrors';
import { parseServerTime } from '../../composables/skinCatalogLogic';
import { useAutoAccept } from '../../composables/useAutoAccept';

const {
  state: autoState,
  enabled: autoEnabled,
  statusText,
  phaseText,
  countdownText,
  countdownActive,
  toggle: toggleAutoAccept,
  setDelay: setAutoAcceptDelay
} = useAutoAccept();

// ---- ReadyCheck 青光倒计时条 ------------------------------------------------
const nowMs = ref(Date.now());
let barTimer: ReturnType<typeof setInterval> | null = null;

const readyCheckBannerVisible = computed<boolean>(() => {
  const s = autoState.value;
  if (!s || !s.enabled) return false;
  if (s.phase !== 'ReadyCheck') return false;
  return s.status === 'countdown' || s.status === 'acting' || countdownActive.value;
});

const readyCheckTitle = computed<string>(() => {
  if (autoState.value?.status === 'acting') {
    return '匹配成功 · 正在自动接受对局…';
  }
  return '匹配成功 · 自动接受倒计时';
});

const readyCheckProgress = computed<number>(() => {
  const s = autoState.value;
  if (!s) return 0;
  if (s.status === 'acting' || s.delaySeconds <= 0) return 100;
  if (!s.pendingAt) return 100;
  const remaining = countdownRemaining(s.pendingAt, s.delaySeconds, nowMs.value);
  const ratio = Math.max(0, Math.min(1, remaining / s.delaySeconds));
  return Math.round(ratio * 100);
});

const currentDelay = computed<number>(
  () => autoState.value?.delaySeconds ?? DEFAULT_ACCEPT_DELAY_SECONDS
);

const autoStatusClass = computed<string>(() => {
  const s = autoState.value;
  if (!s || !s.enabled) return 'is-off';
  if (s.status === 'error') return 'is-error';
  if (s.status === 'countdown' || s.status === 'acting' || s.status === 'accepted') return 'is-hot';
  return 'is-on';
});

function onToggleAutoAccept(val: string | number | boolean): void {
  void toggleAutoAccept(val === true);
}

function onSelectDelay(sec: number): void {
  if (sec === currentDelay.value) return;
  void setAutoAcceptDelay(sec);
}

// ---- 快捷皮肤同步 -----------------------------------------------------------
const loggedIn = ref(false);
const syncedCount = ref<number | null>(null);
const lastSyncAtMs = ref<number | null>(null);
const syncing = ref(false);
const syncStepText = ref('正在检测客户端…');
const syncFeedback = ref('');
const syncFeedbackType = ref<'info' | 'success' | 'warn' | 'error'>('info');

const syncedCountText = computed<string>(() =>
  syncedCount.value === null ? '—' : `${syncedCount.value} 款`
);

const lastSyncText = computed<string>(() => {
  const ts = lastSyncAtMs.value;
  if (ts === null) return '尚未同步';
  const diffMin = Math.floor((Date.now() - ts) / 60_000);
  if (diffMin < 1) return '刚刚';
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} 小时前`;
  const d = new Date(ts);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
});

async function loadSyncSummary(): Promise<void> {
  try {
    const authStatus = await window.api.getAuthStatus();
    loggedIn.value = authStatus.loggedIn;
    if (!authStatus.loggedIn) {
      syncedCount.value = null;
      lastSyncAtMs.value = null;
      return;
    }
    const owned = await window.api.fetchMyOwned();
    syncedCount.value = owned.totalOwnedCount;
    const parsed = parseServerTime(owned.lastSyncAt);
    if (parsed !== null) {
      lastSyncAtMs.value = parsed;
    }
  } catch {
    // 静默兜底,避免未登录/断网时弹出干扰提示
  }
}

async function onQuickSync(): Promise<void> {
  if (syncing.value) return;
  syncing.value = true;
  syncFeedback.value = '';
  syncStepText.value = '1/3 检测客户端…';

  try {
    const authStatus = await window.api.getAuthStatus();
    loggedIn.value = authStatus.loggedIn;
    if (!authStatus.loggedIn) {
      syncFeedback.value = '请先在主窗口使用小程序同步码登录';
      syncFeedbackType.value = 'warn';
      return;
    }

    const lcu = await window.api.checkLcu(true);
    if (!lcu.running) {
      syncFeedback.value = lcu.summary ?? lcu.error ?? '未检测到游戏客户端，请先启动客户端';
      syncFeedbackType.value = 'warn';
      return;
    }

    syncStepText.value = '2/3 读取库存皮肤…';
    const fetched = await window.api.fetchSkins();
    const [topRes, profileRes] = await Promise.allSettled([
      window.api.getTopChampions(),
      window.api.getMatchProfile()
    ]);

    syncStepText.value = '3/3 同步至小程序…';
    const outcome = await window.api.sync({
      puuid: fetched.summoner.puuid,
      summonerName: fetched.summoner.displayName,
      ownedSkinIds: fetched.ownedSkinIds,
      topChampions: topRes.status === 'fulfilled' ? topRes.value : [],
      ranked: profileRes.status === 'fulfilled' ? profileRes.value.ranked : [],
      positions: profileRes.status === 'fulfilled' ? profileRes.value.positions : [],
      mode: 'manual',
      summonerTag: fetched.summoner.tagLine,
      gameZone: fetched.gameZone
    });

    if (outcome.lastSyncAt) {
      lastSyncAtMs.value = outcome.lastSyncAt;
    }

    if (outcome.skipped) {
      syncFeedback.value = '刚刚已经同步过一次，皮肤数据已是最新';
      syncFeedbackType.value = 'info';
      return;
    }

    if (outcome.result) {
      syncedCount.value = outcome.result.totalOwned;
      const cleared = outcome.result.clearedManual ?? 0;
      const clearedText = cleared > 0 ? `（清理 ${cleared} 款手动点亮）` : '';
      syncFeedback.value = `同步完成：新增 +${outcome.result.added} · 共 ${outcome.result.totalOwned} 款${clearedText}`;
      syncFeedbackType.value = 'success';
      ElMessage.success('皮肤已同步至小程序');
    }
  } catch (e: unknown) {
    const { puidMismatch, message } = parseSyncError(e);
    syncFeedback.value = puidMismatch
      ? '客户端账号与已绑定账号不一致，请前往主窗口「皮肤同步」页换绑'
      : message;
    syncFeedbackType.value = puidMismatch ? 'warn' : 'error';
  } finally {
    syncing.value = false;
  }
}

// ---- 同大区开黑速览 ---------------------------------------------------------
const lobbyState = shallowRef<LobbyState | null>(null);
let unsubLobby: (() => void) | null = null;

const myZoneLabel = computed<string>(() => {
  const me = lobbyState.value?.snapshot?.me;
  return me?.canonicalZone || me?.zone || '同大区';
});

const sameZoneOnlineCount = computed<number>(
  () => lobbyState.value?.snapshot?.stats.sameZone ?? 0
);

const invitableCount = computed<number>(
  () => lobbyState.value?.snapshot?.stats.invitable ?? 0
);

const totalOnlineCount = computed<number>(
  () => lobbyState.value?.snapshot?.stats.online ?? 0
);

const previewPlayers = computed<LobbyPlayer[]>(() => {
  const snap = lobbyState.value?.snapshot;
  if (!snap) return [];
  const myZone = snap.me?.canonicalZone ?? null;
  const myId = snap.me?.userId ?? -1;
  const candidates = snap.online.filter((p) => p.userId !== myId);
  const sameZone = myZone
    ? candidates.filter((p) => p.canonicalZone === myZone)
    : candidates;
  const list = sameZone.length > 0 ? sameZone : candidates;
  return list.slice(0, 4);
});

const lobbyEmptyText = computed<string>(() => {
  const status = lobbyState.value?.status;
  if (status === 'unauthorized') return '登录后可查看同大区在线开黑玩家';
  if (status === 'connecting') return '正在连接同大区开黑大厅…';
  if (status === 'disconnected') return '开黑大厅暂未连接，可前往主窗口查看';
  return '当前暂无同大区其他在线玩家，去大厅喊一声找搭子吧';
});

function onOpenMainLobby(): void {
  void window.api.openMainLobby();
}

function onOpenSkinReview(): void {
  void window.api.openMainSkinReview();
}

onMounted(async () => {
  barTimer = setInterval(() => {
    nowMs.value = Date.now();
  }, 250);

  await Promise.all([
    loadSyncSummary(),
    window.api
      .getLobbyState()
      .then((s) => {
        lobbyState.value = s;
      })
      .catch(() => {
        lobbyState.value = null;
      })
  ]);

  unsubLobby = window.api.onLobbyState((next) => {
    lobbyState.value = next;
  });
});

onBeforeUnmount(() => {
  if (barTimer) {
    clearInterval(barTimer);
    barTimer = null;
  }
  unsubLobby?.();
  unsubLobby = null;
});
</script>

<style scoped>
.lobby-prep {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

/* ReadyCheck 海克斯青光倒计时横条 */
.ready-banner {
  padding: 9px 11px;
  border: 1px solid var(--hx-blue);
  background: linear-gradient(
    90deg,
    color-mix(in srgb, var(--hx-blue) 22%, var(--hx-panel-2)),
    var(--hx-tint-blue-faint)
  );
  box-shadow: 0 0 14px var(--hx-blue-glow);
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.ready-banner.is-acting {
  border-color: var(--hx-blue-bright);
}

.ready-banner-top {
  display: flex;
  align-items: center;
  gap: 8px;
}

.ready-pulse {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--hx-blue-bright);
  box-shadow: 0 0 8px var(--hx-blue-glow);
  flex-shrink: 0;
  animation: hx-pulse 1.1s ease-in-out infinite;
}

@keyframes hx-pulse {
  0%,
  100% {
    opacity: 1;
    transform: scale(1);
  }
  50% {
    opacity: 0.45;
    transform: scale(0.82);
  }
}

.ready-title {
  flex: 1;
  font-size: 12px;
  font-weight: 600;
  color: var(--hx-blue-bright);
  letter-spacing: 0.04em;
}

.ready-timer {
  font-family: monospace;
  font-size: 14px;
  font-weight: 700;
  color: var(--hx-gold-bright);
  letter-spacing: 0.04em;
}

.ready-progress-track {
  height: 4px;
  background: var(--hx-inset);
  border: 1px solid var(--hx-tint-blue-mid);
  overflow: hidden;
}

.ready-progress-fill {
  height: 100%;
  background: linear-gradient(90deg, var(--hx-blue), var(--hx-blue-bright));
  box-shadow: 0 0 8px var(--hx-blue-glow);
  transition: width 0.22s linear;
}

/* 通用备战卡片 */
.prep-card {
  padding: 11px 12px;
  background: var(--hx-panel-2);
  border: 1px solid var(--hx-line);
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.card-title-group {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.mini-pill {
  padding: 1px 7px;
  font-size: 10px;
  border: 1px solid var(--hx-line);
  color: var(--hx-text-dim);
  flex-shrink: 0;
}
.mini-pill.is-online {
  color: var(--hx-blue);
  border-color: var(--hx-tint-blue-mid);
  background: var(--hx-tint-blue-faint);
}
.mini-pill.is-warn {
  color: var(--hx-gold);
  border-color: var(--hx-line-strong);
  background: var(--hx-tint-gold-faint);
}

/* 1. 快捷同步 */
.sync-metrics {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.metric-tile {
  padding: 7px 9px;
  background: var(--hx-inset);
  border: 1px solid var(--hx-line-soft);
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.metric-label {
  font-size: 10px;
  letter-spacing: 0.08em;
  color: var(--hx-text-faint);
}

.metric-value {
  font-size: 15px;
  font-weight: 600;
  color: var(--hx-text);
}

.metric-value--gold {
  color: var(--hx-gold-bright);
}

.metric-value--mono {
  font-family: monospace;
  font-size: 12px;
  color: var(--hx-text-regular);
  line-height: 1.7;
}

.sync-cta {
  width: 100%;
  height: 36px;
  padding: 0 12px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  cursor: pointer;
  border: 1px solid var(--hx-gold-bright);
  background: linear-gradient(
    180deg,
    color-mix(in srgb, var(--hx-gold-bright) 24%, var(--hx-panel-2)),
    color-mix(in srgb, var(--hx-gold) 14%, var(--hx-panel))
  );
  color: var(--hx-gold-bright);
  font-family: inherit;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.08em;
  box-shadow: 0 0 12px var(--hx-gold-glow);
  transition: filter 0.12s;
}

.sync-cta:hover:not(:disabled) {
  filter: brightness(1.12);
}

.sync-cta:disabled {
  opacity: 0.72;
  cursor: wait;
}

.cta-diamond {
  width: 6px;
  height: 6px;
  transform: rotate(45deg);
  background: var(--hx-gold-bright);
  flex-shrink: 0;
}

.sync-cta.is-busy .cta-diamond {
  background: var(--hx-blue-bright);
  box-shadow: 0 0 6px var(--hx-blue-glow);
}

.sync-feedback {
  margin: 0;
  font-size: 11px;
  line-height: 1.5;
  color: var(--hx-text-dim);
}
.sync-feedback.is-success {
  color: var(--hx-blue-bright);
}
.sync-feedback.is-warn {
  color: var(--hx-gold);
}
.sync-feedback.is-error {
  color: var(--hx-danger);
}

/* 2. 自动接受 */
.auto-head-right {
  display: flex;
  align-items: center;
  gap: 8px;
}

.auto-status {
  font-size: 11px;
  color: var(--hx-text-faint);
}
.auto-status.is-on {
  color: var(--hx-gold);
}
.auto-status.is-hot {
  color: var(--hx-blue-bright);
  font-weight: 600;
}
.auto-status.is-error {
  color: var(--hx-danger);
}

.delay-block {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.delay-label {
  font-size: 11px;
  color: var(--hx-text-dim);
  flex-shrink: 0;
}

.delay-pills {
  display: flex;
  align-items: center;
  gap: 4px;
}

.delay-pill {
  padding: 2px 8px;
  font-family: inherit;
  font-size: 11px;
  border: 1px solid var(--hx-line);
  background: var(--hx-inset);
  color: var(--hx-text-dim);
  cursor: pointer;
  transition:
    border-color 0.12s,
    color 0.12s,
    background 0.12s;
}

.delay-pill:hover {
  border-color: var(--hx-gold);
  color: var(--hx-gold);
}

.delay-pill.is-active {
  border-color: var(--hx-blue);
  background: var(--hx-tint-blue-faint);
  color: var(--hx-blue-bright);
}

.auto-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-top: 6px;
  border-top: 1px solid var(--hx-line-soft);
  font-size: 11px;
  color: var(--hx-text-faint);
}

.auto-meta strong {
  color: var(--hx-text-regular);
  font-weight: 600;
}

/* 3. 同大区开黑速览 */
.zone-chip {
  padding: 1px 7px;
  font-size: 10px;
  color: var(--hx-gold);
  border: 1px solid var(--hx-line-strong);
  background: var(--hx-tint-gold-faint);
}

.lobby-stats {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}

.lobby-stat {
  padding: 6px 8px;
  background: var(--hx-inset);
  border: 1px solid var(--hx-line-soft);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
}

.lobby-num {
  font-size: 16px;
  font-weight: 600;
  color: var(--hx-gold);
  font-family: monospace;
}

.lobby-num--blue {
  color: var(--hx-blue-bright);
}

.lobby-sub {
  font-size: 10px;
  color: var(--hx-text-faint);
}

.player-preview {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.player-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 100%;
  padding: 2px 7px;
  font-size: 11px;
  background: var(--hx-inset);
  border: 1px solid var(--hx-line-soft);
  color: var(--hx-text-regular);
}

.player-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  flex-shrink: 0;
}
.player-dot.is-idle {
  background: var(--hx-blue);
  box-shadow: 0 0 5px var(--hx-blue-glow);
}
.player-dot.is-busy {
  background: var(--hx-gold);
}

.player-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 96px;
}

.player-rank {
  font-size: 10px;
  color: var(--hx-text-faint);
  flex-shrink: 0;
}

.lobby-empty {
  margin: 0;
  font-size: 11px;
  color: var(--hx-text-faint);
  line-height: 1.5;
}

.lobby-actions {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.lobby-cta {
  width: 100%;
  margin-left: 0;
  --el-button-bg-color: var(--hx-blue);
  --el-button-border-color: var(--hx-blue);
  --el-button-hover-bg-color: var(--hx-blue-bright);
  --el-button-hover-border-color: var(--hx-blue-bright);
}

.review-cta {
  width: 100%;
  height: 26px;
  padding: 0 8px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  cursor: pointer;
  border: 1px solid var(--hx-gold-bright);
  background: linear-gradient(
    180deg,
    color-mix(in srgb, var(--hx-gold-bright) 24%, var(--hx-panel-2)),
    color-mix(in srgb, var(--hx-gold) 14%, var(--hx-panel))
  );
  color: var(--hx-gold-bright);
  font-family: inherit;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.04em;
  white-space: nowrap;
  box-shadow: 0 0 10px var(--hx-gold-glow);
  transition:
    filter 0.12s,
    box-shadow 0.12s;
}

.review-cta:hover {
  filter: brightness(1.12);
  box-shadow: 0 0 14px var(--hx-gold-glow);
}

.review-cta-diamond {
  width: 5px;
  height: 5px;
  transform: rotate(45deg);
  background: var(--hx-gold-bright);
  flex-shrink: 0;
}
</style>
