<template>
  <div class="games">
    <div class="games-head">
      <div class="head-left">
        <span class="hx-diamond" />
        <span class="hx-label">近期对局</span>
        <span class="head-count">{{ visibleGames.length }} 场</span>
        <span v-if="summary" class="head-summary">{{ summary }}</span>
      </div>

      <div class="head-right">
        <div v-if="champions.length > 0" class="champ-strip">
          <template v-for="champ in champions" :key="champ.championId">
            <img
              v-if="champ.iconUrl && !isBroken(champ.iconUrl)"
              class="champ-strip-icon"
              :src="champ.iconUrl"
              :alt="champ.name"
              :title="`${champ.name} × ${champ.count}`"
              @error="markBroken(champ.iconUrl)"
            />
            <span v-else class="champ-strip-icon champ-strip-icon--empty" :title="champ.name" />
          </template>
        </div>

        <el-select v-model="filter" class="filter" size="small">
          <el-option label="全部" value="all" />
          <el-option label="只看胜利" value="win" />
          <el-option label="只看失败" value="lose" />
        </el-select>
      </div>
    </div>

    <!-- 一键模式快捷胶囊切换 -->
    <div class="mode-pills">
      <button
        v-for="pill in modePills"
        :key="pill.key"
        type="button"
        class="mode-pill"
        :class="{ 'is-active': mode === pill.key, 'is-empty': pill.count === 0 && pill.key !== ALL_MODES }"
        @click="mode = pill.key"
      >
        <span>{{ pill.label }}</span>
        <span v-if="pill.count !== null" class="pill-count">{{ pill.count }}</span>
      </button>
    </div>

    <div v-if="loading" class="state hx-label">正在从腾讯拉取对局…</div>
    <div v-else-if="error" class="state state--error">{{ error }}</div>
    <div v-else-if="visibleGames.length === 0" class="state">{{ emptyText }}</div>

    <div v-else class="game-list">
      <div v-for="game in visibleGames" :key="game.gameId" class="game">
        <div class="game-row" :class="game.win ? 'is-win' : 'is-lose'" @click="toggle(game.gameId)">
          <span class="result-bar" />

          <img
            v-if="game.championIconUrl && !isBroken(game.championIconUrl)"
            class="champ-icon"
            :src="game.championIconUrl"
            :alt="game.championName"
            @error="markBroken(game.championIconUrl)"
          />
          <span v-else class="champ-icon champ-icon--empty">?</span>

          <div class="game-info">
            <span class="game-title">
              <span class="champ-name">{{ game.championName }}</span>
              <span class="result-tag">{{ game.win ? '胜利' : '失败' }}</span>
              <span v-if="positionText(game)" class="lane-tag">{{ positionText(game) }}</span>
            </span>
            <span class="game-mode">{{ modeText(game) }}</span>
          </div>

          <div class="game-kda">
            <span class="kda-main">{{ game.kills }} / {{ game.deaths }} / {{ game.assists }}</span>
            <span class="kda-sub">补刀 {{ game.minionKills }}</span>
          </div>

          <div class="game-items">
            <template v-for="item in game.items" :key="item.itemId">
              <img
                v-if="item.iconUrl && !isBroken(item.iconUrl)"
                class="item-icon"
                :src="item.iconUrl"
                :alt="item.name"
                :title="item.name"
                @error="markBroken(item.iconUrl)"
              />
              <span v-else class="item-icon item-icon--empty" :title="item.name" />
            </template>
          </div>

          <div class="game-gold">
            <span class="gold-main">{{ formatGold(game.goldEarned) }}</span>
            <span class="gold-sub">金币</span>
          </div>

          <div class="game-time">
            <span class="time-main">{{ formatDuration(game.durationS) }}</span>
            <span class="time-sub">{{ formatTime(game.timestampMs) }}</span>
          </div>

          <div class="game-score">
            <span v-if="targetScores.get(game.gameId)" class="score-num">
              {{ targetScores.get(game.gameId)?.score.toFixed(1) }}
            </span>
            <span v-if="targetScores.get(game.gameId)" class="score-rank">
              {{ targetScores.get(game.gameId)?.rank }}/{{ game.peers.length }}
            </span>
          </div>

          <span class="chevron" :class="{ 'is-open': expandedId === game.gameId }">›</span>
        </div>

        <GamePeersPanel
          v-if="expandedId === game.gameId"
          :game="game"
          :score="scores?.[game.gameId]"
          @select="$emit('select-peer', $event)"
        />
      </div>
    </div>

    <div v-if="canLoadMore" class="games-more">
      <el-button size="small" text :loading="loadingMore" @click="$emit('load-more')">
        再看 20 局
      </el-button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { PlayerGame, PlayerPeer } from '../../../../shared/match';
import type { GameScore, PlayerScoreDetail } from '../../../../shared/scoring';
import { gameMapId, gameTitle, positionLabel } from '../../../../shared/gameLabels';
import { ALL_MODES, filterByMatchMode, matchModeOptions } from '../../../../shared/matchModes';
import { useBrokenIcons } from '../../composables/useBrokenIcons';
import GamePeersPanel from './GamePeersPanel.vue';

const props = defineProps<{
  games: PlayerGame[];
  loading?: boolean;
  error?: string | null;
  loadingMore?: boolean;
  canLoadMore?: boolean;
  /** 每一局的评分 —— 对局号 → 评分 */
  scores?: Record<string, GameScore>;
}>();

defineEmits<{ 'load-more': []; 'select-peer': [peer: PlayerPeer] }>();

/** 每一局里「我」的分数和名次。 */
const targetScores = computed<Map<string, PlayerScoreDetail>>(() => {
  const map = new Map<string, PlayerScoreDetail>();
  for (const [gameId, result] of Object.entries(props.scores ?? {})) {
    const target = result.players.find((p) => p.isTarget);
    if (target) map.set(gameId, target);
  }
  return map;
});

const { isBroken, markBroken } = useBrokenIcons();

type Filter = 'all' | 'win' | 'lose';

const filter = ref<Filter>('all');
/** 模式筛选:默认全要。 */
const mode = ref<string>(ALL_MODES);
const expandedId = ref<string | null>(null);

const modeOptions = computed(() => matchModeOptions(props.games));

interface ModePill {
  key: string;
  label: string;
  count: number | null;
}

const PRIMARY_MODE_PILLS: readonly { key: string; label: string }[] = [
  { key: ALL_MODES, label: '全部' },
  { key: 'solo', label: '单双排' },
  { key: 'flex', label: '灵活组排' },
  { key: 'aram', label: '极地大乱斗' },
  { key: 'hextech_aram', label: '海克斯大乱斗' }
];

/**
 * 快捷胶囊标签:常驻 4 个核心模式(全部 / 单双排 / 灵活组排 / 大乱斗),
 * 若已加载对局里还存在匹配/闪击等其他模式则顺带追加在后面。
 */
const modePills = computed<ModePill[]>(() => {
  const counts = new Map(modeOptions.value.map((opt) => [opt.key, opt.count]));
  const primaryKeys = new Set<string>(PRIMARY_MODE_PILLS.map((p) => p.key));
  const pills: ModePill[] = PRIMARY_MODE_PILLS.map((p) => ({
    key: p.key,
    label: p.label,
    count: p.key === ALL_MODES ? props.games.length : (counts.get(p.key) ?? 0)
  }));
  for (const opt of modeOptions.value) {
    if (primaryKeys.has(opt.key)) continue;
    pills.push({ key: opt.key, label: opt.label, count: opt.count });
  }
  return pills;
});

// 换人之后若选中的是动态追加的冷门模式且新玩家没有,退回「全部」
watch(modePills, (pills) => {
  if (mode.value !== ALL_MODES && !pills.some((pill) => pill.key === mode.value)) {
    mode.value = ALL_MODES;
  }
});

const visibleGames = computed<PlayerGame[]>(() => {
  const list = filterByMatchMode(props.games, mode.value);
  if (filter.value === 'win') return list.filter((game) => game.win);
  if (filter.value === 'lose') return list.filter((game) => !game.win);
  return list;
});

/** 空列表时把原因说清楚 —— 「没数据」和「这个模式还没加载出来」是两回事。 */
const emptyText = computed<string>(() => {
  if (mode.value === ALL_MODES) return '没有符合条件的对局';
  return '这个模式在已加载的对局里没有 —— 点「再看 20 局」继续加载';
});

/** 汇总行:胜负场次 + 三个数加起来 + KDA 比(按当前筛选后的对局算)。 */
const summary = computed<string>(() => {
  const list = visibleGames.value;
  if (list.length === 0) return '';
  const wins = list.filter((game) => game.win).length;
  const kills = list.reduce((sum, game) => sum + game.kills, 0);
  const deaths = list.reduce((sum, game) => sum + game.deaths, 0);
  const assists = list.reduce((sum, game) => sum + game.assists, 0);
  const ratio = deaths > 0 ? ((kills + assists) / deaths).toFixed(1) : '—';
  return `胜: ${wins}  负: ${list.length - wins}  KDA: ${kills}/${deaths}/${assists} (${ratio})`;
});

interface ChampCount {
  championId: number;
  name: string;
  iconUrl: string | null;
  count: number;
}

/** 最近用得最多的英雄,横向排一条。 */
const champions = computed<ChampCount[]>(() => {
  const counts = new Map<number, ChampCount>();
  for (const game of props.games) {
    const entry = counts.get(game.championId);
    if (entry) entry.count += 1;
    else
      counts.set(game.championId, {
        championId: game.championId,
        name: game.championName,
        iconUrl: game.championIconUrl,
        count: 1
      });
  }
  return [...counts.values()].sort((a, b) => b.count - a.count).slice(0, 12);
});

function toggle(gameId: string): void {
  expandedId.value = expandedId.value === gameId ? null : gameId;
}

function modeText(game: PlayerGame): string {
  return gameTitle(game.mapId, game.queueId);
}

/**
 * 这一局打的是什么位置。
 *
 * 角色任务道具(`roleBoundItemName`)最优先 —— 名字里直接写着位置;
 * 没有任务道具才退回 lane / role(那两个字段实测会写错)。
 */
function positionText(game: PlayerGame): string {
  return positionLabel(
    gameMapId(game),
    game.lane,
    game.role,
    game.roleBoundItemName,
    {
      kills: game.kills,
      assists: game.assists,
      deaths: game.deaths,
      minionKills: game.minionKills,
      gameMaxMinionKills: game.gameMaxMinionKills
    },
    game.teamPosition
  );
}

function formatGold(gold: number): string {
  return gold > 0 ? gold.toLocaleString('en-US') : '—';
}

function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function formatTime(timestampMs: number): string {
  if (!timestampMs) return '时间未知';
  const d = new Date(timestampMs);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
</script>

<style scoped>
.games {
  border: 1px solid var(--hx-line);
  background: var(--hx-panel);
}
.games-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 16px;
  padding: 12px 14px;
  background: var(--hx-panel-2);
  border-bottom: 1px solid var(--hx-line);
}
.head-left {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 10px;
  min-width: 0;
}
/* 标题不许被挤成竖排 —— 一行放不下就整块换行。 */
.head-left .hx-label {
  white-space: nowrap;
}
.head-count {
  font-size: 12px;
  color: var(--hx-text-dim);
}
.head-summary {
  font-size: 12px;
  color: var(--hx-gold);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.head-right {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 14px;
}
.champ-strip {
  display: flex;
  gap: 3px;
}
.champ-strip-icon {
  width: 22px;
  height: 22px;
  object-fit: cover;
  opacity: 0.85;
}
.champ-strip-icon--empty {
  background: var(--hx-panel-3);
}
.filter {
  width: 102px;
}
.mode-pills {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  padding: 8px 14px;
  background: var(--hx-panel);
  border-bottom: 1px solid var(--hx-line);
}
.mode-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 11px;
  border-radius: 999px;
  border: 1px solid var(--hx-line);
  background: var(--hx-panel-2);
  color: var(--hx-text-dim);
  font-family: inherit;
  font-size: 12px;
  cursor: pointer;
  transition:
    color 0.12s,
    border-color 0.12s,
    background 0.12s;
}
.mode-pill:hover {
  color: var(--hx-gold);
  border-color: var(--hx-line-strong);
}
.mode-pill.is-active {
  color: var(--hx-blue-bright);
  border-color: var(--hx-blue);
  background: var(--hx-tint-blue-soft);
}
.mode-pill.is-empty:not(.is-active) {
  opacity: 0.58;
}
.pill-count {
  font-family: monospace;
  font-size: 10px;
  opacity: 0.8;
}
.state {
  padding: 22px 14px;
  font-size: 13px;
  color: var(--hx-text-faint);
  text-align: center;
}
.state--error {
  color: var(--hx-danger);
}
.game-list {
  display: flex;
  flex-direction: column;
}
.game {
  border-bottom: 1px solid var(--hx-line);
}
.game:last-child {
  border-bottom: none;
}
/*
 * 一行的九列加起来必须塞得进默认窗口(920px 减去 212px 侧边栏和 40px 页边距
 * ≈ 668px),否则最右边的日期会被挤出可视区 —— 这里固定列的宽度是按 668px 算的。
 */
.game-row {
  display: grid;
  grid-template-columns:
    3px 36px minmax(90px, 1.3fr) 92px minmax(60px, 1fr) 76px 104px 44px 14px;
  align-items: center;
  gap: 10px;
  padding: 8px 12px 8px 0;
  cursor: pointer;
  transition: background 0.12s;
}
.game-row:hover {
  background: var(--hx-panel-2);
}
.result-bar {
  align-self: stretch;
  background: var(--hx-text-faint);
}
.game-row.is-win .result-bar {
  background: var(--hx-blue);
}
.game-row.is-lose .result-bar {
  background: var(--hx-danger);
}
.champ-icon {
  width: 36px;
  height: 36px;
  object-fit: cover;
}
.champ-icon--empty {
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--hx-panel-3);
  color: var(--hx-text-faint);
}
.game-info {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}
.game-title {
  display: flex;
  align-items: center;
  gap: 8px;
}
.champ-name {
  font-size: 14px;
  color: var(--hx-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.result-tag {
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  flex-shrink: 0;
}
.game-row.is-win .result-tag {
  color: var(--hx-blue);
}
.game-row.is-lose .result-tag {
  color: var(--hx-danger);
}
.lane-tag {
  flex-shrink: 0;
  white-space: nowrap;
  font-size: 10px;
  padding: 0 5px;
  border: 1px solid var(--hx-line);
  color: var(--hx-text-faint);
}
.game-mode {
  font-size: 11px;
  color: var(--hx-text-faint);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.game-kda {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.kda-main {
  font-family: monospace;
  font-size: 14px;
  color: var(--hx-text);
}
.kda-sub {
  font-size: 10px;
  color: var(--hx-text-faint);
}
.game-items {
  display: flex;
  gap: 3px;
  flex-wrap: wrap;
}
.item-icon {
  width: 22px;
  height: 22px;
  object-fit: cover;
}
.item-icon--empty {
  background: var(--hx-panel-3);
}
.game-gold,
.game-time {
  display: flex;
  flex-direction: column;
  gap: 2px;
  text-align: right;
}
.gold-main {
  font-family: monospace;
  font-size: 13px;
  color: var(--hx-gold);
}
.gold-sub,
.time-sub {
  font-size: 10px;
  color: var(--hx-text-faint);
}
.time-main,
.time-sub {
  white-space: nowrap;
}
.time-main {
  font-family: monospace;
  font-size: 13px;
  color: var(--hx-text-dim);
}
.chevron {
  color: var(--hx-text-faint);
  font-size: 16px;
  transform: rotate(90deg);
  transition: transform 0.15s;
}
.game-score {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 2px;
}
.score-num {
  font-family: monospace;
  font-size: 15px;
  color: var(--hx-gold);
}
.score-rank {
  font-size: 10px;
  color: var(--hx-text-faint);
}
.chevron.is-open {
  transform: rotate(-90deg);
}
.games-more {
  display: flex;
  justify-content: center;
  padding: 10px 0;
  border-top: 1px solid var(--hx-line);
}
</style>
