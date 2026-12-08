<template>
  <div class="ally-scout-panel">
    <!-- 顶部状态条：选人/禁用阶段队友战力透视 + 快速切去 AI 推荐 -->
    <div class="scout-head">
      <div class="scout-head-left">
        <span class="scout-pulse" />
        <span class="scout-title">队友战力透视</span>
        <span class="scout-badge">{{ phaseBadgeText }}</span>
      </div>
      <div class="scout-head-actions">
        <el-button
          size="small"
          text
          class="hx-gold action-btn"
          :disabled="board.allies.length === 0"
          @click="onRefresh"
        >
          刷新
        </el-button>
        <button
          type="button"
          class="go-ai-btn"
          title="前往 AI 阵容推荐"
          @click="emit('go-ai')"
        >
          AI 推荐 ›
        </button>
      </div>
    </div>

    <!-- 不在选人阶段时的空态引导 + 提前自定义各位置自主发言 -->
    <template v-if="board.allies.length === 0">
      <div class="scout-empty">
        <span class="hx-diamond hx-diamond--blue" />
        <p class="empty-title">等待进入禁用 / 选人阶段</p>
        <p class="empty-desc">
          进入选人后将自动透视我方 5 名队友战绩并生成战前思路；空闲时可先在下方预设各位置快捷发言。
        </p>
      </div>
      <RoleQuickChatCard :can-send="false" />
    </template>

    <!-- 我方五人透视卡片 -->
    <template v-else>
      <section class="team-box team-box--ally">
        <div class="team-bar">
          <span class="team-name team-name--ally">我方阵营</span>
          <span class="team-avg">
            均分 <strong>{{ board.allyAvg !== null ? board.allyAvg.toFixed(1) : '—' }}</strong>
          </span>
        </div>

        <div class="player-rows">
          <div
            v-for="row in board.allies"
            :key="row.key"
            class="player-row"
            :class="{
              'is-carry': row.isCarry,
              'is-self': row.isSelf,
              'is-premade-1': row.premadeGroup === 1,
              'is-premade-2': row.premadeGroup >= 2
            }"
            :title="row.scoreTitle"
          >
            <div class="avatar-wrap">
              <img
                v-if="iconOf(row) && !isBroken(iconOf(row)!)"
                :src="iconOf(row)!"
                :alt="row.championName || row.name"
                class="avatar-icon"
                @error="markBroken(iconOf(row)!)"
              />
              <span v-else class="avatar-icon avatar-icon--empty">
                {{ (row.championName || row.name).slice(0, 1) || '?' }}
              </span>
            </div>

            <div class="player-info">
              <div class="name-line">
                <span class="player-name">{{ row.name }}</span>
                <span v-if="row.isSelf" class="pill pill--self">我</span>
                <span
                  v-if="row.premadeGroup > 0"
                  class="pill"
                  :class="row.premadeGroup === 1 ? 'pill--premade-1' : 'pill--premade-2'"
                >
                  开黑
                </span>
                <span v-if="row.isCarry" class="pill pill--carry">大腿</span>
                <span
                  v-if="row.streak"
                  class="pill"
                  :class="row.streak.kind === 'win' ? 'pill--win' : 'pill--loss'"
                >
                  {{ row.streak.label }}
                </span>
              </div>
              <div class="sub-line">
                <span v-if="row.roleLabel" class="role-tag">{{ row.roleLabel }}</span>
                <span v-if="row.championName" class="champ-label">{{ row.championName }}</span>
                <span v-else-if="row.rankText" class="rank-label">{{ row.rankText }}</span>
                <span v-if="row.proficiency" class="prof-tag">{{ row.proficiency }}</span>
                <span v-else-if="row.scoreMeta" class="meta-tag">{{ row.scoreMeta }}</span>
                <span v-else-if="!row.championName && !row.rankText" class="meta-tag">
                  {{ row.scoreState === 'loading' ? '查询近期战绩…' : '暂无近期排位' }}
                </span>
              </div>
            </div>

            <div class="score-cell">
              <span
                v-if="row.scoreState === 'value'"
                class="score-val"
                :class="scoreClass(row.scoreNumeric)"
              >
                {{ row.scoreValue }}
              </span>
              <span v-else-if="row.scoreState === 'loading'" class="score-loading">…</span>
              <span v-else class="score-dash">—</span>
            </div>
          </div>
        </div>
      </section>

      <!-- 战前赢法思路 + 一键发送到选人房队聊 -->
      <section class="strategy-box">
        <div class="strategy-head">
          <div class="strategy-title-wrap">
            <span class="hx-diamond" />
            <span class="strategy-title">战前赢法思路</span>
            <span class="strategy-chip">{{ strategy.headline }}</span>
          </div>
          <label class="auto-send-toggle" title="查完本局队友战绩后，每局自动向选人房队聊发送一次">
            <input v-model="autoSend" type="checkbox" />
            <span>查完自动发</span>
          </label>
        </div>

        <textarea
          v-model="draftMessage"
          class="strategy-input"
          rows="3"
          maxlength="260"
          placeholder="正在结合队友战绩生成赢法建议…"
          @input="manualEdited = true"
        />

        <div class="strategy-foot">
          <span class="strategy-hint">
            <template v-if="anyScoreLoading">正在拉取队友战绩，查完会自动更新建议…</template>
            <template v-else-if="sentRoomKey && sentRoomKey === roomKey">已发送到当前选人房队聊</template>
            <template v-else>按分路给建设性战术建议，不点名嘲讽队友</template>
          </span>
          <div class="strategy-actions">
            <button
              v-if="manualEdited"
              type="button"
              class="reset-draft-btn"
              @click="resetDraft"
            >
              还原建议
            </button>
            <button
              type="button"
              class="send-chat-btn"
              :disabled="sendingChat || !draftMessage.trim()"
              @click="onSendChat"
            >
              {{ sendingChat ? '发送中…' : sentRoomKey === roomKey ? '再次发送' : '发送到队聊' }}
            </button>
          </div>
        </div>
      </section>

      <!-- 各位置自主快捷发言（自动切到本局分配位置，支持自定义） -->
      <RoleQuickChatCard :my-role="myStrategyRole" :can-send="true" />

      <p class="scout-foot-tip">
        {{ footTipText }}
      </p>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { ElMessage } from 'element-plus';
import type { ChampionMastery, ChampSelectSession } from '../../../../shared/match';
import { buildRoster, type RosterPlayer } from '../../../../shared/roster';
import {
  buildPregameStrategy,
  normalizeStrategyRole,
  type StrategyRole
} from '../../../../shared/pregameStrategy';
import RoleQuickChatCard from './RoleQuickChatCard.vue';
import { useBrokenIcons } from '../../composables/useBrokenIcons';
import { useRosterScores } from '../../composables/useRosterScores';
import { buildAllyScoutBoard, type ScoutPlayerRow } from '../../composables/loadingScoutLogic';

const props = defineProps<{
  champSelect: ChampSelectSession | null;
  mastery: ChampionMastery[];
}>();

const emit = defineEmits<{
  (e: 'go-ai'): void;
}>();

const { isBroken, markBroken } = useBrokenIcons();

const rosterPlayers = computed<RosterPlayer[]>(() =>
  props.champSelect ? buildRoster([], props.champSelect) : []
);

const { scores, games, loading: scoreLoading, refresh: refreshScores } = useRosterScores(
  () => rosterPlayers.value
);

const board = computed(() =>
  buildAllyScoutBoard(
    props.champSelect,
    scores.value,
    games.value,
    scoreLoading.value,
    props.mastery
  )
);

const pickedCount = computed(() => {
  const cs = props.champSelect;
  if (!cs) return { ally: 0, enemy: 0 };
  return {
    ally: cs.myTeam.filter((m) => m.championId > 0).length,
    enemy: cs.theirTeam.filter((m) => m.championId > 0).length
  };
});

const phaseBadgeText = computed<string>(() => {
  if (!props.champSelect) return '未在选人';
  const { ally, enemy } = pickedCount.value;
  if (ally === 0 && enemy === 0) return '禁用 / 预选阶段';
  return `我方 ${ally}/5 · 敌方 ${enemy}/5`;
});

const footTipText = computed<string>(() => {
  return '敌我亮英雄后可随时点顶部「攻略」配符文出装；进入游戏后将自动切换至「对局」查看十人战力与闪现计时。';
});

function iconOf(row: ScoutPlayerRow): string | null {
  return row.championIconUrl || row.avatarUrl || null;
}

function scoreClass(val: number | null): string {
  if (val === null) return '';
  if (val >= 7.2) return 'is-high';
  if (val <= 4.5) return 'is-low';
  return '';
}

const AUTO_SEND_STORAGE_KEY = 'lol-skin-helper:auto-send-pregame-strategy';

function loadAutoSendPref(): boolean {
  try {
    return localStorage.getItem(AUTO_SEND_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

const autoSend = ref<boolean>(loadAutoSendPref());
const draftMessage = ref<string>('');
const manualEdited = ref<boolean>(false);
const sendingChat = ref<boolean>(false);
const sentRoomKey = ref<string>('');

watch(autoSend, (val) => {
  try {
    localStorage.setItem(AUTO_SEND_STORAGE_KEY, val ? '1' : '0');
  } catch {
    /* ignore storage errors */
  }
});

const roomKey = computed<string>(() => {
  if (board.value.allies.length === 0) return '';
  return board.value.allies
    .map((r) => r.puuid || r.key)
    .sort()
    .join('|');
});

const anyScoreLoading = computed<boolean>(() =>
  board.value.allies.some((r) => r.scoreState === 'loading')
);

const myStrategyRole = computed<StrategyRole>(() => {
  const selfRow = board.value.allies.find((r) => r.isSelf);
  return normalizeStrategyRole(selfRow?.roleLabel || props.champSelect?.myRole);
});

const strategy = computed(() =>
  buildPregameStrategy(
    board.value.allies.map((r) => ({
      name: r.name,
      roleLabel: r.roleLabel,
      scoreNumeric: r.scoreNumeric,
      isCarry: r.isCarry,
      isSelf: r.isSelf,
      winStreak: r.streak?.kind === 'win' ? r.streak.count : 0,
      lossStreak: r.streak?.kind === 'loss' ? r.streak.count : 0
    })),
    board.value.allyAvg
  )
);

watch(roomKey, (next, prev) => {
  if (next !== prev) {
    manualEdited.value = false;
    sentRoomKey.value = '';
    draftMessage.value = strategy.value.message;
  }
});

watch(
  () => strategy.value.message,
  (nextMsg) => {
    if (!manualEdited.value) {
      draftMessage.value = nextMsg;
    }
  },
  { immediate: true }
);

// 若用户开启了「查完自动发」，等本房队友战绩全部落定后自动发送一次（每房去重）
watch(
  [autoSend, roomKey, anyScoreLoading, () => strategy.value.hasData],
  ([enabled, key, loadingNow, hasData]) => {
    if (!enabled || !key || loadingNow || !hasData) return;
    if (sentRoomKey.value === key || sendingChat.value) return;
    void sendStrategyMessage(true);
  }
);

function resetDraft(): void {
  manualEdited.value = false;
  draftMessage.value = strategy.value.message;
}

async function sendStrategyMessage(isAuto: boolean): Promise<void> {
  const text = draftMessage.value.trim();
  if (!text || sendingChat.value) return;
  const currentKey = roomKey.value;
  if (isAuto && currentKey) {
    // 提前占位防并发重发
    sentRoomKey.value = currentKey;
  }
  sendingChat.value = true;
  try {
    const res = await window.api.sendChampSelectChat(text);
    if (res.ok) {
      if (currentKey) sentRoomKey.value = currentKey;
      ElMessage.success(isAuto ? '已自动发送战前思路到选人房队聊' : '已发送到选人房队聊');
    } else {
      if (isAuto && sentRoomKey.value === currentKey) sentRoomKey.value = '';
      if (!isAuto) ElMessage.warning(res.error ?? '发送到选人房失败');
    }
  } catch (e: unknown) {
    if (isAuto && sentRoomKey.value === currentKey) sentRoomKey.value = '';
    if (!isAuto) {
      ElMessage.error((e as { message?: string })?.message ?? '发送到选人房失败');
    }
  } finally {
    sendingChat.value = false;
  }
}

function onSendChat(): void {
  void sendStrategyMessage(false);
}

function onRefresh(): void {
  refreshScores();
}
</script>

<style scoped>
.ally-scout-panel {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.scout-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 10px;
  background: linear-gradient(90deg, var(--hx-tint-blue-faint), var(--hx-panel-2));
  border: 1px solid var(--hx-tint-blue-mid);
}

.scout-head-left {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.scout-pulse {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--hx-blue-bright);
  box-shadow: 0 0 8px var(--hx-blue-glow);
  flex-shrink: 0;
  animation: scout-blink 1.4s ease-in-out infinite;
}

@keyframes scout-blink {
  0%,
  100% {
    opacity: 1;
  }
  50% {
    opacity: 0.4;
  }
}

.scout-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--hx-gold-bright);
  letter-spacing: 0.06em;
  white-space: nowrap;
}

.scout-badge {
  padding: 1px 6px;
  font-size: 10px;
  color: var(--hx-blue-bright);
  border: 1px solid var(--hx-tint-blue-mid);
  background: var(--hx-inset);
  white-space: nowrap;
}

.scout-head-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.action-btn {
  padding: 2px 5px;
  font-size: 11px;
}

.go-ai-btn {
  padding: 2px 7px;
  border: 1px solid var(--hx-line-strong);
  background: var(--hx-tint-gold-faint);
  color: var(--hx-gold-bright);
  font-family: inherit;
  font-size: 10px;
  cursor: pointer;
  white-space: nowrap;
  transition:
    border-color 0.12s,
    background 0.12s;
}
.go-ai-btn:hover {
  border-color: var(--hx-gold);
  background: var(--hx-tint-gold-soft);
}

.scout-empty {
  min-height: 112px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  gap: 6px;
  padding: 14px 16px;
  border: 1px dashed var(--hx-line);
  background: var(--hx-inset);
}

.empty-title {
  margin: 0;
  font-size: 13px;
  color: var(--hx-gold);
}

.empty-desc {
  margin: 0;
  font-size: 11px;
  line-height: 1.65;
  color: var(--hx-text-faint);
  max-width: 290px;
}

.team-box {
  background: var(--hx-panel-2);
  border: 1px solid var(--hx-line);
  padding: 7px 9px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.team-box--ally {
  border-top: 2px solid var(--hx-blue);
}

.team-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 2px 4px;
  border-bottom: 1px solid var(--hx-line-soft);
}

.team-name {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.08em;
}
.team-name--ally {
  color: var(--hx-blue-bright);
}

.team-avg {
  font-size: 11px;
  color: var(--hx-text-faint);
}
.team-avg strong {
  color: var(--hx-gold-bright);
  font-family: monospace;
}

.player-rows {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.player-row {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 6px 8px;
  background: var(--hx-inset);
  border: 1px solid transparent;
  min-width: 0;
}

.player-row.is-self {
  border-color: var(--hx-tint-blue-mid);
  background: var(--hx-tint-blue-faint);
}

.player-row.is-carry {
  border-color: var(--hx-line-strong);
  background: linear-gradient(90deg, var(--hx-tint-gold-faint), var(--hx-inset) 70%);
}

/* 开黑小队同色高亮（与主应用 OpponentsCard 保持一致：1组金色、2组蓝色） */
.player-row.is-premade-1 {
  border-color: color-mix(in srgb, var(--hx-gold) 48%, transparent);
  border-left: 3px solid var(--hx-gold-bright);
  background: color-mix(in srgb, var(--hx-gold) 14%, var(--hx-inset));
}

.player-row.is-premade-2 {
  border-color: color-mix(in srgb, var(--hx-blue) 48%, transparent);
  border-left: 3px solid var(--hx-blue-bright);
  background: color-mix(in srgb, var(--hx-blue) 14%, var(--hx-inset));
}

.avatar-wrap {
  width: 32px;
  height: 32px;
  flex-shrink: 0;
  border: 1px solid var(--hx-line-strong);
  background: var(--hx-panel-3);
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
}

.avatar-icon {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.avatar-icon--empty {
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  color: var(--hx-gold);
}

.player-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.name-line {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}

.player-name {
  font-size: 12px;
  font-weight: 600;
  color: var(--hx-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pill {
  padding: 0 5px;
  font-size: 10px;
  line-height: 15px;
  border: 1px solid transparent;
  flex-shrink: 0;
  white-space: nowrap;
}

.pill--self {
  color: var(--hx-blue-bright);
  border-color: var(--hx-tint-blue-mid);
  background: var(--hx-tint-blue-faint);
}

.pill--premade-1 {
  color: var(--hx-gold-bright);
  border-color: var(--hx-gold-deep);
  background: var(--hx-tint-gold);
}

.pill--premade-2 {
  color: var(--hx-blue-bright);
  border-color: var(--hx-blue);
  background: var(--hx-tint-blue);
}

.pill--carry {
  color: var(--hx-gold-bright);
  border-color: var(--hx-gold);
  background: var(--hx-tint-gold-soft);
  font-weight: 600;
}

.pill--win {
  color: #5eead4;
  border-color: rgba(45, 212, 191, 0.45);
  background: rgba(20, 184, 166, 0.14);
}

.pill--loss {
  color: #fca5a5;
  border-color: rgba(248, 113, 113, 0.45);
  background: rgba(239, 68, 68, 0.14);
}

.sub-line {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  font-size: 11px;
  color: var(--hx-text-faint);
}

.role-tag {
  padding: 0 4px;
  font-size: 10px;
  line-height: 15px;
  color: var(--hx-blue-bright);
  border: 1px solid var(--hx-tint-blue-mid);
  background: var(--hx-tint-blue-faint);
  flex-shrink: 0;
}

.champ-label {
  color: var(--hx-text-dim);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.rank-label {
  color: var(--hx-gold);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.prof-tag {
  color: var(--hx-gold);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.meta-tag {
  color: var(--hx-text-faint);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.score-cell {
  flex-shrink: 0;
  min-width: 34px;
  text-align: right;
}

.score-val {
  font-family: monospace;
  font-size: 14px;
  font-weight: 700;
  color: var(--hx-gold-bright);
}
.score-val.is-high {
  color: #5eead4;
}
.score-val.is-low {
  color: #f87171;
}

.score-loading {
  font-size: 12px;
  color: var(--hx-text-faint);
}

.score-dash {
  font-size: 13px;
  color: var(--hx-text-faint);
}

.strategy-box {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 10px;
  background: var(--hx-panel-2);
  border: 1px solid var(--hx-line-strong);
}

.strategy-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.strategy-title-wrap {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.strategy-title {
  font-size: 12px;
  font-weight: 700;
  color: var(--hx-text);
  white-space: nowrap;
}

.strategy-chip {
  padding: 1px 6px;
  font-size: 10px;
  font-weight: 600;
  color: var(--hx-gold-bright);
  background: var(--hx-tint-gold-soft);
  border: 1px solid var(--hx-gold);
  white-space: nowrap;
}

.auto-send-toggle {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  color: var(--hx-text-dim);
  cursor: pointer;
  user-select: none;
  white-space: nowrap;
}

.auto-send-toggle input {
  accent-color: #22d3ee;
  cursor: pointer;
}

.strategy-input {
  width: 100%;
  box-sizing: border-box;
  resize: none;
  padding: 6px 8px;
  font-size: 11px;
  line-height: 1.5;
  font-family: inherit;
  color: var(--hx-text);
  background: var(--hx-inset);
  border: 1px solid var(--hx-line);
  outline: none;
}

.strategy-input:focus {
  border-color: var(--hx-gold);
}

.strategy-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.strategy-hint {
  font-size: 10px;
  color: var(--hx-text-faint);
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.strategy-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.reset-draft-btn {
  padding: 3px 7px;
  font-size: 10px;
  font-family: inherit;
  color: var(--hx-text-dim);
  background: transparent;
  border: 1px solid var(--hx-line);
  cursor: pointer;
}

.reset-draft-btn:hover {
  color: var(--hx-text);
  border-color: var(--hx-line-strong);
}

.send-chat-btn {
  padding: 4px 11px;
  font-size: 11px;
  font-weight: 700;
  font-family: inherit;
  color: #06131c;
  background: linear-gradient(180deg, #38bdf8, #0ea5e9);
  border: 1px solid #7dd3fc;
  cursor: pointer;
  transition: filter 0.14s ease, opacity 0.14s ease;
}

.send-chat-btn:hover:not(:disabled) {
  filter: brightness(1.08);
}

.send-chat-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.scout-foot-tip {
  margin: 0;
  padding: 6px 9px;
  font-size: 11px;
  line-height: 1.5;
  color: var(--hx-text-faint);
  background: var(--hx-inset);
  border: 1px solid var(--hx-line);
}
</style>
