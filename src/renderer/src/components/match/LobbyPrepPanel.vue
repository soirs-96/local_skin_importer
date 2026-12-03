<template>
  <div class="lobby-prep">
    <!-- 匹配成功 ReadyCheck 海克斯青光倒计时横条 -->
    <div
      v-if="readyCheckBannerVisible"
      class="ready-banner"
      :class="{ 'is-acting': autoState?.status === 'acting' }"
    >
      <div class="ready-banner-top">
        <span class="ready-pulse" />
        <span class="ready-title">{{ readyCheckTitle }}</span>
        <span v-if="countdownActive" class="ready-timer">{{ countdownText }}</span>
      </div>
      <div class="ready-progress-track">
        <div class="ready-progress-fill" :style="{ width: `${readyCheckProgress}%` }" />
      </div>
    </div>

    <!-- 1. 召唤师战前档案：账号 + 排位段位 + 近10局状态 + 本命快捷查攻略 -->
    <section class="prep-card profile-card">
      <div class="profile-head">
        <div class="profile-ident">
          <img
            v-if="summonerAvatarUrl && !isBroken(summonerAvatarUrl)"
            class="profile-avatar"
            :src="summonerAvatarUrl"
            :alt="summonerDisplayName"
            @error="markBroken(summonerAvatarUrl)"
          />
          <span v-else class="profile-avatar profile-avatar--empty">
            {{ summonerDisplayName.slice(0, 1) || 'L' }}
          </span>
          <div class="profile-names">
            <span class="profile-name">{{ summonerDisplayName || '等待连接客户端' }}</span>
            <span v-if="summonerTagText" class="profile-tag">{{ summonerTagText }}</span>
          </div>
        </div>
        <div class="profile-pills">
          <span v-if="myZoneLabel && myZoneLabel !== '同大区'" class="zone-chip">
            {{ myZoneLabel }}
          </span>
          <span class="phase-pill" :class="phasePillClass">{{ displayPhaseText }}</span>
        </div>
      </div>

      <!-- 单双排 / 灵活排位紧凑双列 -->
      <div v-if="rankedCards.length > 0" class="rank-grid">
        <div v-for="item in rankedCards" :key="item.queueType" class="rank-tile">
          <img v-if="item.iconUrl" class="rank-shield" :src="item.iconUrl" :alt="item.rankText" />
          <div class="rank-info">
            <span class="rank-queue">{{ item.queueName }}</span>
            <span class="rank-tier">{{ item.rankText }}</span>
          </div>
          <div class="rank-right">
            <span class="rank-wr" :class="item.winrate >= 50 ? 'is-good' : 'is-bad'">
              {{ item.winrate }}%
            </span>
            <span class="rank-record">{{ item.wins }}/{{ item.losses }}</span>
          </div>
        </div>
      </div>

      <!-- 近期状态点阵 + 本命英雄直达攻略 -->
      <div v-if="recentForm.length > 0 || topMains.length > 0" class="profile-foot">
        <div v-if="recentForm.length > 0" class="form-block" :title="recentFormTitle">
          <span class="foot-label">近{{ recentForm.length }}局</span>
          <div class="form-dots">
            <span
              v-for="(win, idx) in recentForm"
              :key="idx"
              class="form-dot"
              :class="win ? 'is-win' : 'is-loss'"
            />
          </div>
          <span class="form-stat">{{ recentWins }}胜{{ recentForm.length - recentWins }}负</span>
        </div>

        <div v-if="topMains.length > 0" class="mains-block">
          <span class="foot-label">本命</span>
          <div class="mains-row">
            <button
              v-for="m in topMains"
              :key="m.championId"
              type="button"
              class="main-chip"
              :title="`${m.championName} · Lv.${m.championLevel} · 点击直达 BP 教练攻略`"
              @click="emit('go-guide', m.championId)"
            >
              <img
                v-if="m.championIconUrl && !isBroken(m.championIconUrl)"
                class="main-icon"
                :src="m.championIconUrl"
                :alt="m.championName"
                @error="markBroken(m.championIconUrl)"
              />
              <span class="main-pts">{{ formatMasteryShort(m.championPoints) }}</span>
            </button>
          </div>
        </div>
      </div>
    </section>

    <!-- 2. 自动接受对局（紧凑双行：去掉冗余的接受次数与重复阶段） -->
    <section class="prep-card">
      <div class="card-head">
        <div class="card-title-group">
          <span class="hx-diamond hx-diamond--blue" />
          <span class="hx-label">自动接受对局</span>
        </div>
        <div class="auto-head-right">
          <span class="auto-status" :class="autoStatusClass">{{ statusText }}</span>
          <el-switch :model-value="autoEnabled" size="small" @change="onToggleAutoAccept" />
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

      <p
        v-if="
          autoState?.enabled &&
          autoState?.lastError &&
          (autoState.status === 'error' || !autoState.clientConnected)
        "
        class="sync-feedback is-error"
      >
        {{ autoState.lastError }}
      </p>
    </section>

    <!-- 3. 皮肤资产快捷同步（紧凑双行：内联统计 + 双按钮操作） -->
    <section class="prep-card">
      <div class="card-head">
        <div class="card-title-group">
          <span class="hx-diamond" />
          <span class="hx-label">皮肤资产</span>
          <span class="inline-metric">
            <strong class="metric-gold">{{ syncedCountText }}</strong>
            <span class="metric-sep">·</span>
            <span>{{ lastSyncText }}</span>
          </span>
        </div>
        <span class="mini-pill" :class="loggedIn ? 'is-online' : 'is-warn'">
          {{ loggedIn ? '已连接' : '未登录' }}
        </span>
      </div>

      <div class="sync-actions">
        <button
          type="button"
          class="sync-cta"
          :class="{ 'is-busy': syncing }"
          :disabled="syncing"
          @click="onQuickSync"
        >
          <span class="cta-diamond" />
          <span>{{ syncing ? syncStepText : '一键同步至小程序' }}</span>
        </button>
        <button type="button" class="review-cta" @click="onOpenSkinReview">
          <span>写锐评 +50 EXP</span>
        </button>
      </div>

      <p v-if="syncFeedback" class="sync-feedback" :class="`is-${syncFeedbackType}`">
        {{ syncFeedback }}
      </p>
    </section>

    <!-- 4. 同大区开黑速览 -->
    <section class="prep-card">
      <div class="card-head">
        <div class="card-title-group">
          <span class="hx-diamond hx-diamond--blue" />
          <span class="hx-label">同大区开黑</span>
          <span class="zone-chip">{{ myZoneLabel }}</span>
        </div>
        <button type="button" class="lobby-link-btn" @click="onOpenMainLobby">
          前往大厅 ›
        </button>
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
          <span
            class="player-dot"
            :class="lobbyStatusOf(p.phase) === 'idle' ? 'is-idle' : 'is-busy'"
          />
          <span class="player-name">{{ lobbyPlayerName(p) }}</span>
          <span v-if="p.rankLabel" class="player-rank">{{ p.rankLabel }}</span>
        </span>
      </div>
      <p v-else class="lobby-empty">
        {{ lobbyEmptyText }}
      </p>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import { ElMessage } from 'element-plus';
import {
  ACCEPT_DELAY_OPTIONS,
  DEFAULT_ACCEPT_DELAY_SECONDS,
  countdownRemaining,
  phaseLabel
} from '../../../../shared/autoAccept';
import { lcuIconUrl } from '../../../../shared/icons';
import {
  lobbyPlayerName,
  lobbyStatusOf,
  type LobbyPlayer,
  type LobbyState
} from '../../../../shared/lobby';
import type { ChampionMastery, MatchSnapshot } from '../../../../shared/match';
import { queueLabel } from '../../../../shared/rankLabels';
import { parseSyncError } from '../../../../shared/syncErrors';
import { formatShortRank, pickQueueRank } from '../../../../shared/teamBoard';
import { tierIconDataUrl } from '../../../../shared/tierIcon';
import { parseServerTime } from '../../composables/skinCatalogLogic';
import { useAutoAccept } from '../../composables/useAutoAccept';
import { useBrokenIcons } from '../../composables/useBrokenIcons';

const props = defineProps<{
  snapshot?: MatchSnapshot | null;
}>();

const emit = defineEmits<{
  (e: 'go-guide', championId: number): void;
}>();

const { isBroken, markBroken } = useBrokenIcons();

const {
  state: autoState,
  enabled: autoEnabled,
  statusText,
  countdownText,
  countdownActive,
  toggle: toggleAutoAccept,
  setDelay: setAutoAcceptDelay
} = useAutoAccept();

/**
 * 顶部大区右侧的「客户端当前状态」徽标：
 * 优先取自动接受服务或对局轮询的实时 gameflowPhase（大厅/匹配中/英雄选择/对局中），
 * 停留在客户端首页（gameflow/session 404 或 None）时兜底显示「大厅空闲」，不再出现空白「—」。
 */
const displayPhaseText = computed<string>(() => {
  const rawPhase = (autoState.value?.phase || props.snapshot?.gameflowPhase || '').trim();
  if (rawPhase) {
    if (rawPhase === 'None') return '大厅空闲';
    return phaseLabel(rawPhase);
  }
  const s = props.snapshot?.state;
  if (s === 'in_game') return '对局进行中';
  if (s === 'champ_select') return '英雄选择';
  if (s === 'lobby') return '大厅空闲';
  return summoner.value ? '大厅空闲' : '未连接';
});

// ---- 召唤师战前档案 ---------------------------------------------------------
const summoner = computed(() => props.snapshot?.summoner ?? null);
const summonerDisplayName = computed<string>(() => summoner.value?.displayName ?? '');
const summonerTagText = computed<string>(() =>
  summoner.value?.tagLine ? `#${summoner.value.tagLine}` : ''
);
const summonerAvatarUrl = computed<string | null>(() =>
  summoner.value && summoner.value.profileIconId > 0
    ? lcuIconUrl('profile', summoner.value.profileIconId)
    : null
);

const phasePillClass = computed<string>(() => {
  const s = props.snapshot?.state;
  if (s === 'in_game' || s === 'champ_select') return 'is-active';
  if (s === 'lobby') return 'is-online';
  return 'is-idle';
});

const rankedCards = computed(() => {
  const list = props.snapshot?.ranked ?? [];
  if (list.length === 0) return [];
  const solo = pickQueueRank(list, 'solo');
  const flex = pickQueueRank(list, 'flex');
  const ordered = [solo, flex].filter((e): e is NonNullable<typeof e> => e !== null);
  const picks = ordered.length > 0 ? ordered : list.slice(0, 2);
  return picks.map((entry) => ({
    queueType: entry.queueType,
    queueName: queueLabel(entry.queueType),
    rankText: formatShortRank(entry),
    iconUrl: tierIconDataUrl(entry.tier, entry.division),
    wins: entry.wins,
    losses: entry.losses,
    winrate: Math.round(entry.winrate * 100)
  }));
});

const recentForm = computed<boolean[]>(() => {
  const matches = props.snapshot?.recent?.matches ?? [];
  return matches.slice(0, 10).map((m) => m.win);
});

const recentWins = computed<number>(() => recentForm.value.filter(Boolean).length);
const recentFormTitle = computed<string>(() => {
  const total = recentForm.value.length;
  if (total === 0) return '';
  const pct = Math.round((recentWins.value / total) * 100);
  return `最近 ${total} 局：${recentWins.value} 胜 ${total - recentWins.value} 负（胜率 ${pct}%）`;
});

const topMains = computed<ChampionMastery[]>(() => (props.snapshot?.mastery ?? []).slice(0, 3));

function formatMasteryShort(points: number): string {
  if (points >= 10_000) return `${(points / 10_000).toFixed(1)}万`;
  return String(points);
}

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
  if (diffMin < 1) return '刚刚同步';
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
  const myGroup = snap.me?.zoneGroup || snap.me?.canonicalZone || null;
  const myId = snap.me?.userId ?? -1;
  const candidates = snap.online.filter((p) => p.userId !== myId);
  const sameZone = myGroup
    ? candidates.filter((p) => (p.zoneGroup || p.canonicalZone) === myGroup)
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
  gap: 8px;
}

/* ReadyCheck 海克斯青光倒计时横条 */
.ready-banner {
  padding: 8px 10px;
  border: 1px solid var(--hx-blue);
  background: linear-gradient(
    90deg,
    color-mix(in srgb, var(--hx-blue) 22%, var(--hx-panel-2)),
    var(--hx-tint-blue-faint)
  );
  box-shadow: 0 0 12px var(--hx-blue-glow);
  display: flex;
  flex-direction: column;
  gap: 6px;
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
  width: 7px;
  height: 7px;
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
}

.ready-timer {
  font-family: monospace;
  font-size: 13px;
  font-weight: 700;
  color: var(--hx-gold-bright);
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
  transition: width 0.22s linear;
}

/* 通用紧凑备战卡片 */
.prep-card {
  padding: 9px 11px;
  background: var(--hx-panel-2);
  border: 1px solid var(--hx-line);
  display: flex;
  flex-direction: column;
  gap: 8px;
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
  gap: 6px;
  min-width: 0;
}

/* 1. 召唤师战前档案 */
.profile-card {
  border-top: 2px solid var(--hx-gold-deep);
}

.profile-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.profile-ident {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.profile-avatar {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  object-fit: cover;
  border: 1px solid var(--hx-gold-deep);
  background: var(--hx-panel-3);
  flex-shrink: 0;
}

.profile-avatar--empty {
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  font-weight: 700;
  color: var(--hx-gold);
}

.profile-names {
  display: flex;
  align-items: baseline;
  gap: 4px;
  min-width: 0;
}

.profile-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--hx-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.profile-tag {
  font-size: 11px;
  font-family: monospace;
  color: var(--hx-text-faint);
  flex-shrink: 0;
}

.profile-pills {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-shrink: 0;
}

.phase-pill {
  padding: 1px 6px;
  font-size: 10px;
  border: 1px solid var(--hx-line);
  color: var(--hx-text-dim);
  background: var(--hx-inset);
}

.phase-pill.is-online {
  color: var(--hx-gold);
  border-color: var(--hx-line-strong);
  background: var(--hx-tint-gold-faint);
}

.phase-pill.is-active {
  color: var(--hx-blue-bright);
  border-color: var(--hx-tint-blue-mid);
  background: var(--hx-tint-blue-faint);
}

.rank-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 7px;
}

.rank-tile {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 6px 8px;
  background: var(--hx-inset);
  border: 1px solid var(--hx-line-soft);
  min-width: 0;
}

.rank-shield {
  width: 24px;
  height: 24px;
  object-fit: contain;
  flex-shrink: 0;
}

.rank-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.rank-queue {
  font-size: 10px;
  color: var(--hx-text-faint);
}

.rank-tier {
  font-size: 12px;
  font-weight: 600;
  color: var(--hx-gold-bright);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rank-right {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 1px;
  font-family: monospace;
  flex-shrink: 0;
}

.rank-wr {
  font-size: 11px;
  font-weight: 700;
}

.rank-wr.is-good {
  color: #4ade80;
}

.rank-wr.is-bad {
  color: #f87171;
}

.rank-record {
  font-size: 9px;
  color: var(--hx-text-faint);
}

.profile-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 6px;
  border-top: 1px solid var(--hx-line-soft);
  flex-wrap: wrap;
}

.foot-label {
  font-size: 10px;
  color: var(--hx-text-faint);
  flex-shrink: 0;
}

.form-block {
  display: flex;
  align-items: center;
  gap: 6px;
}

.form-dots {
  display: flex;
  align-items: center;
  gap: 3px;
}

.form-dot {
  width: 7px;
  height: 7px;
  border-radius: 1px;
}

.form-dot.is-win {
  background: #48b878;
}

.form-dot.is-loss {
  background: #d95b66;
}

.form-stat {
  font-size: 10px;
  font-family: monospace;
  color: var(--hx-text-dim);
}

.mains-block {
  display: flex;
  align-items: center;
  gap: 5px;
}

.mains-row {
  display: flex;
  align-items: center;
  gap: 4px;
}

.main-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 5px 1px 1px;
  border: 1px solid var(--hx-line);
  background: var(--hx-inset);
  color: var(--hx-text-dim);
  font-family: monospace;
  font-size: 10px;
  cursor: pointer;
  transition: border-color 0.12s, color 0.12s;
}

.main-chip:hover {
  border-color: var(--hx-gold);
  color: var(--hx-gold-bright);
}

.main-icon {
  width: 18px;
  height: 18px;
  object-fit: cover;
  display: block;
}

.main-pts {
  line-height: 1;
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

/* 3. 皮肤资产快捷同步 */
.inline-metric {
  display: inline-flex;
  align-items: baseline;
  gap: 5px;
  font-size: 11px;
  color: var(--hx-text-faint);
  margin-left: 4px;
}

.metric-gold {
  color: var(--hx-gold-bright);
  font-family: monospace;
  font-size: 12px;
}

.metric-sep {
  opacity: 0.5;
}

.mini-pill {
  padding: 1px 6px;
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

.sync-actions {
  display: grid;
  grid-template-columns: 1.35fr 1fr;
  gap: 7px;
}

.sync-cta {
  height: 32px;
  padding: 0 10px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  cursor: pointer;
  border: 1px solid var(--hx-gold-bright);
  background: linear-gradient(
    180deg,
    color-mix(in srgb, var(--hx-gold-bright) 22%, var(--hx-panel-2)),
    color-mix(in srgb, var(--hx-gold) 12%, var(--hx-panel))
  );
  color: var(--hx-gold-bright);
  font-family: inherit;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.05em;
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
  width: 5px;
  height: 5px;
  transform: rotate(45deg);
  background: var(--hx-gold-bright);
  flex-shrink: 0;
}

.review-cta {
  height: 32px;
  padding: 0 8px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  border: 1px solid var(--hx-line-strong);
  background: var(--hx-inset);
  color: var(--hx-gold);
  font-family: inherit;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.03em;
  transition: border-color 0.12s, background 0.12s;
}

.review-cta:hover {
  border-color: var(--hx-gold-bright);
  background: var(--hx-tint-gold-faint);
}

.sync-feedback {
  margin: 0;
  font-size: 11px;
  line-height: 1.45;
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

/* 4. 同大区开黑 */
.zone-chip {
  padding: 1px 6px;
  font-size: 10px;
  color: var(--hx-gold);
  border: 1px solid var(--hx-line-strong);
  background: var(--hx-tint-gold-faint);
}

.lobby-link-btn {
  padding: 2px 8px;
  border: 1px solid var(--hx-tint-blue-mid);
  background: var(--hx-tint-blue-faint);
  color: var(--hx-blue-bright);
  font-family: inherit;
  font-size: 11px;
  cursor: pointer;
  transition: background 0.12s, border-color 0.12s;
}

.lobby-link-btn:hover {
  border-color: var(--hx-blue);
  background: var(--hx-tint-blue);
}

.lobby-stats {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}

.lobby-stat {
  padding: 5px 8px;
  background: var(--hx-inset);
  border: 1px solid var(--hx-line-soft);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1px;
}

.lobby-num {
  font-size: 15px;
  font-weight: 700;
  color: var(--hx-gold);
  font-family: monospace;
  line-height: 1.2;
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
  background: #48b878;
}

.player-dot.is-busy {
  background: var(--hx-gold);
}

.player-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.player-rank {
  font-size: 10px;
  color: var(--hx-gold);
  flex-shrink: 0;
}

.lobby-empty {
  margin: 0;
  font-size: 11px;
  color: var(--hx-text-faint);
}
</style>
