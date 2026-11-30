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

    <!-- 不在选人阶段时的空态引导 -->
    <div v-if="board.allies.length === 0" class="scout-empty">
      <span class="hx-diamond hx-diamond--blue" />
      <p class="empty-title">等待进入禁用 / 选人阶段</p>
      <p class="empty-desc">
        进入选人后将立即透视我方 5 名队友的近期战绩、连胜/连败与表现分，帮你提前判断队友状态与禁选方向。
      </p>
    </div>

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
            :class="{ 'is-carry': row.isCarry, 'is-self': row.isSelf }"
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

      <p class="scout-foot-tip">
        {{ footTipText }}
      </p>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { ChampionMastery, ChampSelectSession } from '../../../../shared/match';
import { buildRoster, type RosterPlayer } from '../../../../shared/roster';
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
  const { ally, enemy } = pickedCount.value;
  if (enemy === 0 && ally < 2) {
    return '双方开始选人后将自动切换至「AI 推荐」；敌方身份在进图读条时完整展示。';
  }
  return '敌方身份仅在进图读条时可见 · 可随时点右上角前往「AI 推荐」查看阵容建议。';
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
  min-height: 240px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  gap: 8px;
  padding: 20px;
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
