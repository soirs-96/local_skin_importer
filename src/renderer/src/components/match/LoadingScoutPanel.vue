<template>
  <div class="scout-panel">
    <!-- 顶部状态条：常驻战绩OB十人战力透视 -->
    <div class="scout-head">
      <div class="scout-head-left">
        <span class="scout-pulse" />
        <span class="scout-title">本局战力透视</span>
        <span class="scout-badge">{{ stageBadge }}</span>
      </div>
      <div class="scout-head-actions">
        <el-button
          size="small"
          text
          class="hx-gold action-btn"
          :loading="fetchingOpponents"
          @click="onRefresh"
        >
          刷新
        </el-button>
      </div>
    </div>

    <!-- AI 双方阵容与前中后期胜率波动分析（置顶常驻，按需触发，同局缓存复用） -->
    <MatchCompAnalysisCard
      :game-mode="resolvedGameMode"
      :ally-champions="allyChampionNames"
      :enemy-champions="enemyChampionNames"
      :my-champion="myChampionName"
      :roster-highlights="rosterHighlights"
    />

    <div v-if="fetchingOpponents && opponents.length === 0" class="scout-empty">
      <span class="hx-diamond hx-diamond--blue" />
      <p class="empty-title">正在读取敌我十人阵容与战力…</p>
    </div>

    <template v-else-if="opponents.length === 0">
      <div class="scout-empty">
        <span class="hx-diamond" />
        <p class="empty-title">等待进入加载或对局</p>
        <p class="empty-desc">
          进入读条与正式对局后，这里将常驻展示敌我十人战力透视，下方闪现计时与快捷话术热键也会自动生效。
        </p>
      </div>
      <!-- 空闲时可随时查看/开关敌方闪现计时(Alt+1~5)与局内快捷话术 -->
      <InGameQuickChatBar />
    </template>

    <div v-else class="teams-stack">
      <!-- 我方阵容 -->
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
            <div class="champ-wrap">
              <img
                v-if="row.championIconUrl && !isBroken(row.championIconUrl)"
                :src="row.championIconUrl"
                :alt="row.championName"
                class="champ-icon"
                @error="markBroken(row.championIconUrl)"
              />
              <span v-else class="champ-icon champ-icon--empty">
                {{ row.championName.slice(0, 1) || '?' }}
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
                <span class="champ-label">{{ row.championName || '—' }}</span>
                <span v-if="row.proficiency" class="prof-tag">{{ row.proficiency }}</span>
                <span v-else-if="row.scoreMeta" class="meta-tag">{{ row.scoreMeta }}</span>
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

      <!-- 敌方阵容 -->
      <section class="team-box team-box--enemy">
        <div class="team-bar">
          <span class="team-name team-name--enemy">敌方阵营</span>
          <span class="team-avg">
            均分 <strong>{{ board.enemyAvg !== null ? board.enemyAvg.toFixed(1) : '—' }}</strong>
          </span>
        </div>
        <div class="player-rows">
          <div
            v-for="row in board.enemies"
            :key="row.key"
            class="player-row"
            :class="{
              'is-carry': row.isCarry,
              'is-premade-1': row.premadeGroup === 1,
              'is-premade-2': row.premadeGroup >= 2
            }"
            :title="row.scoreTitle"
          >
            <div class="champ-wrap">
              <img
                v-if="row.championIconUrl && !isBroken(row.championIconUrl)"
                :src="row.championIconUrl"
                :alt="row.championName"
                class="champ-icon"
                @error="markBroken(row.championIconUrl)"
              />
              <span v-else class="champ-icon champ-icon--empty">
                {{ row.championName.slice(0, 1) || '?' }}
              </span>
            </div>

            <div class="player-info">
              <div class="name-line">
                <span class="player-name">{{ row.name }}</span>
                <span
                  v-if="row.premadeGroup > 0"
                  class="pill"
                  :class="row.premadeGroup === 1 ? 'pill--premade-1' : 'pill--premade-2'"
                >
                  开黑
                </span>
                <span v-if="row.isCarry" class="pill pill--carry">重点盯防</span>
                <span
                  v-if="row.streak"
                  class="pill"
                  :class="row.streak.kind === 'win' ? 'pill--win' : 'pill--loss'"
                >
                  {{ row.streak.label }}
                </span>
              </div>
              <div class="sub-line">
                <span class="champ-label">{{ row.championName || '—' }}</span>
                <span v-if="row.proficiency" class="prof-tag">{{ row.proficiency }}</span>
                <span v-else-if="row.scoreMeta" class="meta-tag">{{ row.scoreMeta }}</span>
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

      <!-- 局内零风险快捷复制条：点按或按热键写入剪贴板，手动回车粘贴 -->
      <InGameQuickChatBar />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import type { ChampionMastery, MatchState, Opponent } from '../../../../shared/match';
import { rosterFromOpponent, type RosterPlayer } from '../../../../shared/roster';
import { useBrokenIcons } from '../../composables/useBrokenIcons';
import { useRosterScores } from '../../composables/useRosterScores';
import { buildLoadingScoutBoard } from '../../composables/loadingScoutLogic';
import InGameQuickChatBar from './InGameQuickChatBar.vue';
import MatchCompAnalysisCard from './MatchCompAnalysisCard.vue';

const props = defineProps<{
  mastery: ChampionMastery[];
  matchState?: MatchState;
  gameflowPhase?: string;
  gameMode?: string;
}>();

const opponents = shallowRef<Opponent[]>([]);
const queueType = ref<string>('');
const fetchingOpponents = ref(false);
let retryTimer: ReturnType<typeof setTimeout> | null = null;
const { isBroken, markBroken } = useBrokenIcons();

const stageBadge = computed<string>(() => {
  if (props.gameflowPhase === 'GameStart') return '加载中 · 敌我十人';
  if (props.matchState === 'in_game' || props.gameflowPhase === 'InProgress') {
    return '对局中 · 常驻保留';
  }
  if (opponents.value.length > 0) return '上局十人回顾';
  return '敌我十人战力';
});

const rosterPlayers = computed<RosterPlayer[]>(() => opponents.value.map(rosterFromOpponent));
const { scores, games, loading: scoreLoading, refresh: refreshScores } = useRosterScores(
  () => rosterPlayers.value
);

const board = computed(() =>
  buildLoadingScoutBoard(
    opponents.value,
    scores.value,
    games.value,
    scoreLoading.value,
    props.mastery
  )
);

const resolvedGameMode = computed<string>(() => {
  const raw = (props.gameMode || queueType.value || '').toUpperCase();
  if (raw.includes('ARAM') || raw.includes('KIWI')) return '极地大乱斗';
  if (raw.includes('URF')) return '无限火力';
  if (raw.includes('CHERRY') || raw.includes('ARENA')) return '斗魂竞技场';
  if (raw.includes('FLEX')) return '5v5 灵活排位';
  if (raw.includes('SOLO') || raw.includes('RANKED')) return '5v5 单双排';
  return '5v5 召唤师峡谷';
});

const allyChampionNames = computed<string[]>(() =>
  board.value.allies.map((r) => r.championName).filter(Boolean)
);

const enemyChampionNames = computed<string[]>(() =>
  board.value.enemies.map((r) => r.championName).filter(Boolean)
);

const myChampionName = computed<string>(
  () => board.value.allies.find((r) => r.isSelf)?.championName ?? ''
);

/** 从十人战力榜提炼最多 2 条精简亮点给 AI 参考，控制 Token 增量在 25 字内。 */
const rosterHighlights = computed<string[]>(() => {
  const items: string[] = [];
  const allyHot =
    board.value.allies.find((r) => r.isCarry) ??
    board.value.allies.find((r) => r.streak?.kind === 'win');
  if (allyHot?.championName) {
    const tags = [
      allyHot.isCarry ? '大腿' : '',
      allyHot.streak?.kind === 'win' ? allyHot.streak.label : ''
    ].filter(Boolean);
    if (tags.length > 0) {
      items.push(`我方${allyHot.championName}(${tags.join('/')})`);
    }
  }
  const enemyHot =
    board.value.enemies.find((r) => r.isCarry) ??
    board.value.enemies.find((r) => r.streak?.kind === 'win');
  if (enemyHot?.championName) {
    const tags = [
      enemyHot.isCarry ? '重点盯防' : '',
      enemyHot.streak?.kind === 'win' ? enemyHot.streak.label : ''
    ].filter(Boolean);
    if (tags.length > 0) {
      items.push(`敌方${enemyHot.championName}(${tags.join('/')})`);
    }
  }
  return items.slice(0, 2);
});

function scoreClass(val: number | null): string {
  if (val === null) return '';
  if (val >= 7.2) return 'is-high';
  if (val <= 4.5) return 'is-low';
  return '';
}

function clearRetry(): void {
  if (retryTimer !== null) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
}

async function loadOpponents(allowRetry = false): Promise<void> {
  clearRetry();
  fetchingOpponents.value = true;
  try {
    const snap = await window.api.getOpponents();
    opponents.value = snap?.opponents ?? [];
    queueType.value = snap?.queueType ?? '';
  } catch {
    opponents.value = [];
    queueType.value = '';
  } finally {
    fetchingOpponents.value = false;
  }

  // 刚切入 GameStart 时 gameflow 队伍名单偶尔延迟 1~2 秒才齐,自动补拉一次
  if (allowRetry && opponents.value.length < 10) {
    retryTimer = setTimeout(() => {
      retryTimer = null;
      void loadOpponents(false);
    }, 2000);
  }
}

async function onRefresh(): Promise<void> {
  await loadOpponents(false);
  refreshScores();
}

onMounted(() => {
  void loadOpponents(true);
});

watch(
  () => `${props.matchState ?? ''}:${props.gameflowPhase ?? ''}`,
  () => {
    if (
      props.matchState === 'in_game' ||
      props.gameflowPhase === 'GameStart' ||
      props.gameflowPhase === 'InProgress'
    ) {
      void loadOpponents(true);
    }
  }
);

onBeforeUnmount(() => {
  clearRetry();
});
</script>

<style scoped>
.scout-panel {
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
  animation: scout-blink 1.2s ease-in-out infinite;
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

.dismiss-btn {
  padding: 2px 6px;
  border: 1px solid var(--hx-line);
  background: transparent;
  color: var(--hx-text-faint);
  font-family: inherit;
  font-size: 10px;
  cursor: pointer;
}
.dismiss-btn:hover {
  color: var(--hx-gold);
  border-color: var(--hx-line-strong);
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
  line-height: 1.6;
  color: var(--hx-text-faint);
  max-width: 280px;
}

.teams-stack {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.team-box {
  background: var(--hx-panel-2);
  border: 1px solid var(--hx-line);
  padding: 6px 8px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.team-box--ally {
  border-top: 2px solid var(--hx-blue);
}

.team-box--enemy {
  border-top: 2px solid var(--hx-danger);
}

.team-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 2px 3px;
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
.team-name--enemy {
  color: var(--hx-danger);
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
  gap: 4px;
}

.player-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 6px;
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

.champ-wrap {
  width: 28px;
  height: 28px;
  flex-shrink: 0;
  border: 1px solid var(--hx-line-strong);
  background: var(--hx-panel-3);
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
}

.champ-icon {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.champ-icon--empty {
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  color: var(--hx-gold);
}

.player-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.name-line {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
}

.player-name {
  font-size: 12px;
  color: var(--hx-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pill {
  flex-shrink: 0;
  padding: 0 4px;
  font-size: 9px;
  line-height: 14px;
  border: 1px solid var(--hx-line);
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
  color: var(--hx-blue-bright);
  border-color: var(--hx-tint-blue-mid);
  background: var(--hx-tint-blue-faint);
}

.pill--loss {
  color: var(--hx-danger);
  border-color: var(--hx-line-danger);
  background: var(--hx-tint-danger-soft);
}

.sub-line {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  font-size: 10px;
  color: var(--hx-text-faint);
}

.champ-label {
  flex-shrink: 0;
  color: var(--hx-text-dim);
}

.prof-tag {
  color: var(--hx-gold);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.meta-tag {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.score-cell {
  width: 34px;
  flex-shrink: 0;
  text-align: right;
  font-family: monospace;
}

.score-val {
  font-size: 14px;
  font-weight: 700;
  color: var(--hx-text-regular);
}

.score-val.is-high {
  color: var(--hx-gold-bright);
}

.score-val.is-low {
  color: var(--hx-danger);
}

.score-loading {
  font-size: 12px;
  color: var(--hx-blue);
}

.score-dash {
  font-size: 12px;
  color: var(--hx-text-faint);
}
</style>
