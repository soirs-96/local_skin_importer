<template>
  <el-card class="opponents-card" shadow="never">
    <template #header>
      <div class="card-header">
        <div class="header-left">
          <span class="hx-diamond" :class="{ 'hx-diamond--blue': activeSide === 'ally' }" />
          <span class="hx-label">{{ cardTitle }}</span>
          <span v-if="queueLabel" class="queue-label hx-label">{{ queueLabel }}</span>
          <span v-if="phaseLabel" class="phase-tag hx-label">{{ phaseLabel }}</span>
        </div>

        <div class="header-right">
          <!-- 阵营切换移入顶栏，释放左侧 244px 宽度让 5 名玩家一次完整铺开 -->
          <div v-if="roster.length > 0" class="side-switch" role="tablist" aria-label="阵营切换">
            <button
              type="button"
              role="tab"
              class="side-btn"
              :class="{ 'is-active': activeSide === 'ally' }"
              :aria-selected="activeSide === 'ally'"
              @click="switchSide('ally')"
            >
              <span>友方</span>
              <span v-if="allyCount > 0" class="side-count">{{ allyCount }}</span>
            </button>
            <button
              type="button"
              role="tab"
              class="side-btn side-btn--enemy"
              :class="{
                'is-active': activeSide === 'enemy',
                'is-disabled': !enemyKnown,
                'has-ready-dot': enemyKnown && activeSide !== 'enemy'
              }"
              :aria-selected="activeSide === 'enemy'"
              :disabled="!enemyKnown"
              :title="enemyKnown ? '查看敌方近期排位战绩' : '选人阶段隐藏敌方身份，进入游戏后可查看'"
              @click="switchSide('enemy')"
            >
              <span>敌方</span>
              <span v-if="enemyKnown" class="side-count">{{ enemyCount }}</span>
              <span v-else class="side-lock">进局可见</span>
            </button>
          </div>

          <div v-if="roster.length > 0" class="mode-switch" role="group" aria-label="对局筛选">
            <button
              type="button"
              class="mode-btn"
              :class="{ 'is-active': !rankedOnly }"
              @click="setRankedOnly(false)"
            >
              全部对局
            </button>
            <button
              type="button"
              class="mode-btn"
              :class="{ 'is-active': rankedOnly }"
              @click="setRankedOnly(true)"
            >
              仅看排位
            </button>
          </div>

          <el-button
            class="refresh-btn"
            size="small"
            text
            :loading="loading"
            @click="onRefresh"
          >
            刷新
          </el-button>
        </div>
      </div>
    </template>

    <div v-if="roster.length === 0" class="empty-state">
      <div class="empty-title">等待进入选人或对局</div>
      <div class="empty-desc">
        进入<strong>选人阶段</strong>后将自动列出我方 5 名队友的近期战绩；
        <strong>进入游戏</strong>后可切换查看敌方 5 人的近期排位战绩。
      </div>
    </div>

    <template v-else>
      <!-- 5 列一体化战绩板：每人顶部合并个人资料卡 + 下方近 10 局战绩，无横向滚动条，窄屏自动换行 -->
      <div
        class="team-grid"
        :style="{ '--col-count': Math.max(activePlayers.length, 1) }"
      >
        <div
          v-for="player in activePlayers"
          :key="player.key"
          class="player-col"
          :class="[
            { 'is-self': player.isSelf },
            player.premadeGroup === 1 ? 'is-premade-1' : '',
            player.premadeGroup >= 2 ? 'is-premade-2' : ''
          ]"
        >
          <!-- 玩家摘要头部（点击直达战绩查询） -->
          <div
            class="player-head"
            :class="{ 'is-clickable': canLookup(player) }"
            :title="playerCardTitle(player)"
            @click="onSelectPlayer(player)"
          >
            <div class="head-identity">
              <div class="avatar-wrap">
                <div class="avatar-ring" :class="{ 'avatar-ring--self': player.isSelf }">
                  <img
                    v-if="player.displayAvatarUrl && !isBroken(player.displayAvatarUrl)"
                    class="avatar-img"
                    :src="player.displayAvatarUrl"
                    :alt="player.name"
                    @error="markBroken(player.displayAvatarUrl)"
                  />
                  <span v-else class="avatar-fallback">{{ avatarInitial(player) }}</span>
                </div>
                <img
                  v-if="
                    player.championIconUrl &&
                    player.displayAvatarUrl !== player.championIconUrl &&
                    !isBroken(player.championIconUrl)
                  "
                  class="champ-mini"
                  :src="player.championIconUrl"
                  :alt="player.championName"
                  :title="player.championName"
                  @error="markBroken(player.championIconUrl)"
                />
                <span v-if="player.displayLevel > 0" class="level-pill">
                  {{ player.displayLevel }}
                </span>
              </div>

              <div class="identity-text">
                <div class="name-text">{{ player.name || '未知召唤师' }}</div>
                <div class="identity-tags">
                  <span v-if="player.isSelf" class="micro-tag micro-tag--self">我</span>
                  <span v-else-if="player.premadeGroup > 0" class="micro-tag micro-tag--premade">
                    开黑
                  </span>
                  <span v-if="player.championName" class="champ-name">{{ player.championName }}</span>
                </div>
              </div>
            </div>

            <div class="head-metrics">
              <span class="kda-text">KDA {{ player.kdaText }}</span>
              <span v-if="player.recordText" class="record-text">{{ player.recordText }}</span>
              <span
                v-if="player.scoreState === 'value'"
                class="score-pill"
                :title="player.scoreTitle"
              >
                {{ player.scoreValue }}分
              </span>
              <span v-else-if="player.scoreState === 'loading'" class="score-loading">…</span>
            </div>

            <div class="head-ranks">
              <div class="rank-line" :title="`单双排：${player.soloRankText}`">
                <img
                  v-if="player.soloIconUrl"
                  class="rank-icon"
                  :src="player.soloIconUrl"
                  alt=""
                />
                <span v-else class="rank-label-tag">单双</span>
                <span class="rank-val" :class="{ 'is-unranked': !player.soloEntry }">
                  {{ player.soloRankText }}
                </span>
              </div>
              <div class="rank-line" :title="`灵活排位：${player.flexRankText}`">
                <img
                  v-if="player.flexIconUrl"
                  class="rank-icon"
                  :src="player.flexIconUrl"
                  alt=""
                />
                <span v-else class="rank-label-tag">灵活</span>
                <span class="rank-val" :class="{ 'is-unranked': !player.flexEntry }">
                  {{ player.flexRankText }}
                </span>
              </div>
            </div>
          </div>

          <!-- 近期对局列表 -->
          <div class="col-games">
            <template v-if="player.isGamesLoading && player.filteredGames.length === 0">
              <div v-for="n in 6" :key="n" class="game-skeleton" />
            </template>

            <div
              v-else-if="player.isGamesFailed && player.filteredGames.length === 0"
              class="col-empty"
            >
              <span>战绩拉取失败</span>
            </div>

            <div v-else-if="player.filteredGames.length === 0" class="col-empty">
              <template v-if="rankedOnly && player.rawGames.length > 0">
                <span>近 {{ player.rawGames.length }} 局无排位</span>
                <button type="button" class="inline-link" @click="setRankedOnly(false)">
                  查看全部
                </button>
              </template>
              <span v-else-if="!player.puuid">暂无玩家 ID</span>
              <span v-else>暂无近期战绩</span>
            </div>

            <template v-else>
              <div
                v-for="game in player.filteredGames"
                :key="game.gameId"
                class="game-tile"
                :class="gameTileClass(game)"
                :title="gameTooltip(game)"
              >
                <img
                  v-if="game.championIconUrl && !isBroken(game.championIconUrl)"
                  class="game-champ-icon"
                  :src="game.championIconUrl"
                  :alt="game.championName"
                  @error="markBroken(game.championIconUrl)"
                />
                <span v-else class="game-champ-icon game-champ-icon--empty">
                  {{ game.championName.slice(0, 1) || '?' }}
                </span>

                <div class="game-info">
                  <div class="game-top">
                    <span class="game-queue">{{ compactQueueLabel(game) }}</span>
                    <span v-if="formatMonthDay(game.timestampMs)" class="game-date">
                      {{ formatMonthDay(game.timestampMs) }}
                    </span>
                  </div>
                  <div class="game-bottom">
                    <span class="game-kda">
                      {{ game.kills }}/{{ game.deaths }}/{{ game.assists }}
                    </span>
                    <span
                      class="outcome-tag"
                      :class="
                        isRemakeGame(game)
                          ? 'is-remake'
                          : game.win
                            ? 'is-win'
                            : 'is-loss'
                      "
                    >
                      {{ isRemakeGame(game) ? '重开' : game.win ? '胜' : '负' }}
                    </span>
                  </div>
                </div>
              </div>
            </template>
          </div>
        </div>
      </div>

      <p class="hint">
        <template v-if="!enemyKnown">
          选人阶段仅展示<strong>我方队友</strong>近期战绩（客户端隐藏敌方身份），<strong>进入游戏</strong>后可点击右上角「敌方」切换查看对方近期排位战绩。
        </template>
        <template v-else-if="activeSide === 'enemy'">
          当前正在查看<strong>敌方</strong>近期{{ rankedOnly ? '排位' : '' }}战绩；点击任意玩家卡片可跳至<strong>战绩查询</strong>查看完整 20 局明细。
        </template>
        <template v-else>
          战绩数据来自腾讯对局服务（近 10 局），同队近期共游 ≥ 2 场会自动高亮为<strong>开黑</strong>；点击任意玩家可跳转查看完整战绩。
        </template>
      </p>
    </template>
  </el-card>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import type {
  ChampSelectSession,
  OpponentsSnapshot,
  PlayerGame,
  RankedEntry
} from '../../../../shared/match';
import { lcuIconUrl } from '../../../../shared/icons';
import { buildRoster, type RosterPlayer } from '../../../../shared/roster';
import { queueLabel as formatQueueLabel } from '../../../../shared/rankLabels';
import { lcuPhaseLabel } from '../../../../shared/gameLabels';
import { tierIconDataUrl } from '../../../../shared/tierIcon';
import {
  compactQueueLabel,
  detectPremadeGroups,
  filterBoardGames,
  formatMonthDay,
  formatShortRank,
  isRemakeGame,
  pickQueueRank,
  summarizeRecentKda
} from '../../../../shared/teamBoard';
import { useBrokenIcons } from '../../composables/useBrokenIcons';
import {
  describeRosterScore,
  useRosterScores,
  type RosterScoreState
} from '../../composables/useRosterScores';
import { profileKeyOf, useRosterProfiles } from '../../composables/useRosterProfiles';

const props = defineProps<{
  snapshot: OpponentsSnapshot | null;
  /** 选人会话 —— 有它就说明在选人阶段,那时候只有我方拿得到 */
  champSelect?: ChampSelectSession | null;
  /** 当前登录玩家自身的段位列表，用于立刻填充「我」的段位而不必等待 lookupPlayer */
  selfRanked?: RankedEntry[];
  loading?: boolean;
}>();

const emit = defineEmits<{ refresh: [] }>();

const router = useRouter();
const { isBroken, markBroken } = useBrokenIcons();

const activeSide = ref<'ally' | 'enemy'>('ally');
/** 友方默认展示全部近 10 局；切到敌方默认优先展示近期排位战绩，且允许用户随时切换。 */
const rankedOnlyBySide = ref<Record<'ally' | 'enemy', boolean>>({
  ally: false,
  enemy: true
});

const rankedOnly = computed<boolean>(() => rankedOnlyBySide.value[activeSide.value]);

function setRankedOnly(value: boolean): void {
  rankedOnlyBySide.value = {
    ...rankedOnlyBySide.value,
    [activeSide.value]: value
  };
}

const queueLabel = computed<string>(() =>
  props.snapshot?.queueType ? formatQueueLabel(props.snapshot.queueType) : ''
);

const phaseLabel = computed<string>(() => {
  const phase = props.snapshot?.phase ?? '';
  if (phase) return lcuPhaseLabel(phase);
  return props.champSelect ? lcuPhaseLabel('ChampSelect') : '';
});

/** 卡上该显示的人:选人阶段是我方,其余时候是两队人。 */
const roster = computed<RosterPlayer[]>(() =>
  buildRoster(props.snapshot?.opponents ?? [], props.champSelect ?? null)
);

const allyCount = computed<number>(() => roster.value.filter((p) => p.side === 'ally').length);
const enemyCount = computed<number>(() => roster.value.filter((p) => p.side === 'enemy').length);

/** 对面看得见吗?选人阶段看不见。 */
const enemyKnown = computed<boolean>(() => !props.champSelect && enemyCount.value > 0);

// 回到选人阶段或敌方不可见时，自动切回友方
watch(enemyKnown, (known) => {
  if (!known && activeSide.value === 'enemy') {
    activeSide.value = 'ally';
  }
});

function switchSide(side: 'ally' | 'enemy'): void {
  if (side === 'enemy' && !enemyKnown.value) return;
  activeSide.value = side;
}

const cardTitle = computed<string>(() =>
  roster.value.length > 0 && !enemyKnown.value ? '我方队友战绩' : '对局战绩透视'
);

/** 拉取每位玩家近 10 局战绩与表现分（带并发限流与 10 分钟缓存）。 */
const {
  scores,
  games: gamesByPuuid,
  loading: gamesPending,
  failed: gamesFailed,
  refresh: refreshScores
} = useRosterScores(() => roster.value);

/** 串行按需补齐每位玩家的完整段位（单双排/灵活排位 + 胜点）、等级与头像。 */
const { profiles, refresh: refreshProfiles } = useRosterProfiles(() => roster.value);

function onRefresh(): void {
  refreshScores();
  refreshProfiles();
  emit('refresh');
}

interface BoardPlayer extends RosterPlayer {
  displayAvatarUrl: string | null;
  displayLevel: number;
  soloEntry: RankedEntry | null;
  flexEntry: RankedEntry | null;
  soloRankText: string;
  flexRankText: string;
  soloIconUrl: string | null;
  flexIconUrl: string | null;
  kdaText: string;
  recordText: string;
  scoreState: RosterScoreState;
  scoreValue: string;
  scoreMeta: string;
  scoreTitle: string;
  premadeGroup: number;
  rawGames: PlayerGame[];
  filteredGames: PlayerGame[];
  isGamesLoading: boolean;
  isGamesFailed: boolean;
}

const currentSideRawPlayers = computed<RosterPlayer[]>(() => {
  const target = enemyKnown.value ? activeSide.value : 'ally';
  return roster.value.filter((p) => p.side === target);
});

const premadeGroups = computed<Record<string, number>>(() =>
  detectPremadeGroups(
    currentSideRawPlayers.value.map((p) => p.puuid),
    gamesByPuuid.value
  )
);

const activePlayers = computed<BoardPlayer[]>(() =>
  currentSideRawPlayers.value.map((player) => {
    const pKey = profileKeyOf(player);
    const lookup = pKey ? profiles.value[pKey] : undefined;

    const rankedList: RankedEntry[] =
      lookup?.ranked && lookup.ranked.length > 0
        ? lookup.ranked
        : player.isSelf && props.selfRanked && props.selfRanked.length > 0
          ? props.selfRanked
          : [];

    const soloEntry = pickQueueRank(rankedList, 'solo');
    const flexEntry = pickQueueRank(rankedList, 'flex');

    const fallbackBadge = lookup?.rankedDisplay || player.rankText;
    const soloRankText = soloEntry
      ? formatShortRank(soloEntry)
      : fallbackBadge || '未定级 --';
    const flexRankText = flexEntry ? formatShortRank(flexEntry) : '未定级 --';

    const soloIconUrl = soloEntry
      ? tierIconDataUrl(soloEntry.tier, soloEntry.division)
      : lookup?.rankedTier
        ? tierIconDataUrl(lookup.rankedTier, lookup.rankedDivision)
        : null;
    const flexIconUrl = flexEntry ? tierIconDataUrl(flexEntry.tier, flexEntry.division) : null;

    const lookupAvatar =
      lookup && lookup.profileIconId > 0 ? lcuIconUrl('profile', lookup.profileIconId) : null;
    const displayAvatarUrl = player.avatarUrl || lookupAvatar || player.championIconUrl;
    const displayLevel = player.level || lookup?.summonerLevel || 0;

    const rawGames = player.puuid ? gamesByPuuid.value[player.puuid] ?? [] : [];
    const filteredGames = filterBoardGames(rawGames, rankedOnly.value);
    const kdaSummary = summarizeRecentKda(filteredGames.length > 0 ? filteredGames : rawGames);
    const scoreDisplay = describeRosterScore(player.puuid, scores.value, gamesPending.value);

    return {
      ...player,
      name: player.name || lookup?.displayName || '',
      displayAvatarUrl,
      displayLevel,
      soloEntry,
      flexEntry,
      soloRankText,
      flexRankText,
      soloIconUrl,
      flexIconUrl,
      kdaText: kdaSummary.kdaText,
      recordText: kdaSummary.total > 0 ? `${kdaSummary.wins}胜${kdaSummary.losses}负` : '',
      scoreState: scoreDisplay.state,
      scoreValue: scoreDisplay.value,
      scoreMeta: scoreDisplay.meta,
      scoreTitle: scoreDisplay.title,
      premadeGroup: player.puuid ? premadeGroups.value[player.puuid] ?? 0 : 0,
      rawGames,
      filteredGames,
      isGamesLoading: Boolean(player.puuid && gamesPending.value[player.puuid]),
      isGamesFailed: Boolean(player.puuid && gamesFailed.value[player.puuid])
    };
  })
);

function canLookup(player: RosterPlayer): boolean {
  return player.summonerId > 0 || Boolean(player.puuid);
}

function onSelectPlayer(player: RosterPlayer): void {
  if (!canLookup(player)) return;
  void router.push({
    path: '/players',
    query: {
      ...(player.summonerId > 0 ? { sid: String(player.summonerId) } : {}),
      ...(player.puuid ? { puuid: player.puuid } : {})
    }
  });
}

function avatarInitial(player: RosterPlayer): string {
  const source = player.name || player.championName;
  return source ? source.slice(0, 1).toUpperCase() : '?';
}

function playerCardTitle(player: BoardPlayer): string {
  const parts = [player.name || '未知召唤师'];
  if (player.championName) parts.push(`当前英雄：${player.championName}`);
  if (player.scoreState === 'value') parts.push(`排位评分：${player.scoreValue}`);
  if (canLookup(player)) parts.push('点击查看完整战绩');
  return parts.join(' · ');
}

function gameTileClass(game: PlayerGame): string {
  if (isRemakeGame(game)) return 'game-tile--remake';
  return game.win ? 'game-tile--win' : 'game-tile--loss';
}

function gameTooltip(game: PlayerGame): string {
  const outcome = isRemakeGame(game) ? '重开' : game.win ? '胜利' : '失败';
  const mins = game.durationS > 0 ? `${Math.round(game.durationS / 60)}分钟` : '';
  const date = formatMonthDay(game.timestampMs);
  return [
    game.championName,
    compactQueueLabel(game),
    outcome,
    `${game.kills}/${game.deaths}/${game.assists}`,
    mins,
    date
  ]
    .filter(Boolean)
    .join(' · ');
}
</script>

<style scoped>
.card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.header-left {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.queue-label {
  font-size: 10px;
  color: var(--hx-text-faint);
}

.phase-tag {
  font-size: 10px;
  color: var(--hx-gold);
  padding: 0 6px;
  border: 1px solid var(--hx-line);
}

.header-right {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

/* 顶栏阵营切换（友方 / 敌方） */
.side-switch {
  display: inline-flex;
  border: 1px solid var(--hx-line-strong);
  background: var(--hx-panel-2);
}

.side-btn {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 10px;
  border: none;
  background: transparent;
  color: var(--hx-text-dim);
  font-family: inherit;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.04em;
  cursor: pointer;
  transition:
    background 0.14s,
    color 0.14s;
}

.side-btn + .side-btn {
  border-left: 1px solid var(--hx-line);
}

.side-btn:hover:not(:disabled) {
  color: var(--hx-text);
  background: var(--hx-panel-3);
}

.side-btn.is-active {
  background: linear-gradient(180deg, var(--hx-blue) 0%, var(--hx-blue-deep) 100%);
  color: #ffffff;
}

.side-btn--enemy.is-active {
  background: linear-gradient(180deg, #c94c54 0%, #8e2e36 100%);
  color: #ffffff;
}

.side-btn.is-disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.side-btn.has-ready-dot::after {
  content: '';
  position: absolute;
  top: 3px;
  right: 3px;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--hx-gold-bright);
  box-shadow: 0 0 5px var(--hx-gold-glow);
}

.side-count {
  font-size: 10px;
  font-family: monospace;
  opacity: 0.9;
}

.side-lock {
  font-size: 9px;
  font-weight: 400;
  opacity: 0.85;
}

.mode-switch {
  display: inline-flex;
  border: 1px solid var(--hx-line);
  background: var(--hx-panel-2);
}

.mode-btn {
  padding: 3px 9px;
  border: none;
  background: transparent;
  color: var(--hx-text-dim);
  font-family: inherit;
  font-size: 11px;
  letter-spacing: 0.03em;
  cursor: pointer;
  transition:
    background 0.12s,
    color 0.12s;
}

.mode-btn + .mode-btn {
  border-left: 1px solid var(--hx-line);
}

.mode-btn:hover {
  color: var(--hx-text);
}

.mode-btn.is-active {
  background: var(--hx-tint-blue);
  color: var(--hx-blue-bright);
  font-weight: 600;
}

.refresh-btn {
  color: var(--hx-blue);
}

.empty-state {
  padding: 28px 16px;
  text-align: center;
  background: var(--hx-panel-2);
  border: 1px dashed var(--hx-line);
}

.empty-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--hx-text);
  margin-bottom: 6px;
}

.empty-desc {
  font-size: 12px;
  line-height: 1.7;
  color: var(--hx-text-faint);
}

.empty-desc strong {
  color: var(--hx-gold);
}

/* ==================== 5 列一体化战绩板（零横向滚动条） ==================== */
.team-grid {
  display: grid;
  grid-template-columns: repeat(var(--col-count, 5), minmax(0, 1fr));
  gap: 8px;
  align-items: stretch;
}

.player-col {
  display: flex;
  flex-direction: column;
  background: var(--hx-panel-2);
  border: 1px solid var(--hx-line);
  min-width: 0;
}

.player-col.is-self {
  border-color: var(--hx-tint-blue-mid);
  border-top: 2px solid var(--hx-blue-bright);
}

.player-col.is-premade-1 {
  border-color: color-mix(in srgb, var(--hx-gold) 48%, transparent);
  border-top: 2px solid var(--hx-gold-bright);
}

.player-col.is-premade-2 {
  border-color: color-mix(in srgb, var(--hx-blue) 45%, transparent);
  border-top: 2px solid var(--hx-blue);
}

/* 顶部玩家摘要区 */
.player-head {
  padding: 8px 8px 7px;
  background: var(--hx-panel-3);
  border-bottom: 1px solid var(--hx-line);
  display: flex;
  flex-direction: column;
  gap: 6px;
  transition: background 0.14s;
}

.player-col.is-premade-1 .player-head {
  background: color-mix(in srgb, var(--hx-gold) 15%, var(--hx-panel-3));
}

.player-col.is-premade-2 .player-head {
  background: color-mix(in srgb, var(--hx-blue) 12%, var(--hx-panel-3));
}

.player-head.is-clickable {
  cursor: pointer;
}

.player-head.is-clickable:hover {
  background: color-mix(in srgb, var(--hx-gold) 10%, var(--hx-panel-3));
}

.head-identity {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.avatar-wrap {
  position: relative;
  width: 38px;
  height: 43px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
}

.avatar-ring {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  padding: 2px;
  background: linear-gradient(135deg, var(--hx-blue), var(--hx-gold-deep));
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 0 6px var(--hx-blue-glow);
}

.avatar-ring--self {
  background: linear-gradient(135deg, var(--hx-blue-bright), var(--hx-gold-bright));
}

.avatar-img {
  width: 100%;
  height: 100%;
  border-radius: 50%;
  object-fit: cover;
  background: var(--hx-panel);
}

.avatar-fallback {
  width: 100%;
  height: 100%;
  border-radius: 50%;
  background: var(--hx-panel-2);
  color: var(--hx-gold);
  font-size: 13px;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
}

.champ-mini {
  position: absolute;
  top: 0;
  right: -3px;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  object-fit: cover;
  border: 1px solid var(--hx-gold);
  background: var(--hx-panel);
}

.level-pill {
  position: absolute;
  bottom: 0;
  left: 50%;
  transform: translateX(-50%);
  padding: 0 4px;
  min-width: 22px;
  text-align: center;
  font-size: 9px;
  line-height: 13px;
  font-family: monospace;
  font-weight: 700;
  color: var(--hx-blue-bright);
  background: var(--hx-panel);
  border: 1px solid var(--hx-line-strong);
  border-radius: 6px;
}

.identity-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.name-text {
  font-size: 12px;
  font-weight: 600;
  line-height: 1.25;
  color: var(--hx-text);
  word-break: break-all;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.identity-tags {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
}

.micro-tag {
  flex-shrink: 0;
  font-size: 9px;
  line-height: 13px;
  padding: 0 4px;
  letter-spacing: 0.04em;
  border: 1px solid transparent;
}

.micro-tag--self {
  color: var(--hx-blue-bright);
  border-color: var(--hx-blue);
  background: var(--hx-tint-blue);
}

.micro-tag--premade {
  color: var(--hx-gold-bright);
  border-color: var(--hx-gold-deep);
  background: var(--hx-tint-gold);
}

.champ-name {
  font-size: 10px;
  color: var(--hx-gold);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.head-metrics {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  flex-wrap: wrap;
  font-size: 10px;
}

.kda-text {
  color: var(--hx-text-dim);
  font-family: monospace;
  white-space: nowrap;
}

.record-text {
  color: var(--hx-text-faint);
  font-family: monospace;
  white-space: nowrap;
}

.score-pill {
  font-size: 10px;
  font-weight: 700;
  color: var(--hx-gold-bright);
  padding: 0 5px;
  background: var(--hx-tint-gold);
  border: 1px solid var(--hx-line);
  white-space: nowrap;
}

.score-loading {
  font-size: 10px;
  color: var(--hx-text-faint);
}

.head-ranks {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.rank-line {
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 10px;
  line-height: 1.3;
  min-width: 0;
}

.rank-icon {
  width: 13px;
  height: 13px;
  object-fit: contain;
  flex-shrink: 0;
}

.rank-label-tag {
  flex-shrink: 0;
  font-size: 9px;
  color: var(--hx-text-faint);
  padding: 0 3px;
  border: 1px solid var(--hx-line-soft);
}

.rank-val {
  color: var(--hx-text-regular);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.rank-val.is-unranked {
  color: var(--hx-text-faint);
}

/* 近期对局列表 */
.col-games {
  flex: 1;
  padding: 6px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.game-tile {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 6px;
  min-height: 40px;
  border-radius: 2px;
  border: 1px solid transparent;
  min-width: 0;
  transition: filter 0.12s;
}

.game-tile:hover {
  filter: brightness(1.1);
}

.game-tile--win {
  background: rgba(46, 138, 86, 0.22);
  border-color: rgba(66, 178, 112, 0.32);
  border-left: 3px solid #48b878;
}

.game-tile--loss {
  background: rgba(176, 56, 66, 0.22);
  border-color: rgba(206, 82, 92, 0.32);
  border-left: 3px solid #d95b66;
}

.game-tile--remake {
  background: rgba(120, 128, 140, 0.2);
  border-color: rgba(145, 155, 168, 0.28);
  border-left: 3px solid #8a94a6;
}

:global(html.dark) .game-tile--win {
  background: rgba(52, 116, 76, 0.42);
  border-color: rgba(82, 166, 112, 0.34);
}

:global(html.dark) .game-tile--loss {
  background: rgba(126, 48, 54, 0.44);
  border-color: rgba(186, 82, 90, 0.34);
}

:global(html.dark) .game-tile--remake {
  background: rgba(94, 102, 114, 0.36);
  border-color: rgba(140, 148, 160, 0.3);
}

.game-champ-icon {
  width: 26px;
  height: 26px;
  border-radius: 50%;
  object-fit: cover;
  flex-shrink: 0;
  border: 1px solid rgba(255, 255, 255, 0.18);
  background: var(--hx-panel);
}

.game-champ-icon--empty {
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 10px;
  color: var(--hx-text-dim);
}

.game-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.game-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  min-width: 0;
}

.game-queue {
  font-size: 10px;
  font-weight: 500;
  color: var(--hx-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.game-date {
  font-size: 10px;
  color: var(--hx-text-dim);
  flex-shrink: 0;
  font-variant-numeric: tabular-nums;
}

.game-bottom {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  min-width: 0;
}

.game-kda {
  font-family: monospace;
  font-size: 11px;
  font-weight: 700;
  color: var(--hx-text);
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.outcome-tag {
  flex-shrink: 0;
  font-size: 9px;
  line-height: 13px;
  padding: 0 3px;
  border-radius: 2px;
  font-weight: 600;
}

.outcome-tag.is-win {
  color: #7ee2a8;
  background: rgba(34, 130, 76, 0.35);
}

.outcome-tag.is-loss {
  color: #ff9da6;
  background: rgba(160, 42, 52, 0.35);
}

.outcome-tag.is-remake {
  color: var(--hx-text-dim);
  background: rgba(0, 0, 0, 0.22);
}

.game-skeleton {
  height: 40px;
  border-radius: 2px;
  background: linear-gradient(
    90deg,
    var(--hx-panel-3) 25%,
    color-mix(in srgb, var(--hx-gold) 10%, var(--hx-panel-3)) 50%,
    var(--hx-panel-3) 75%
  );
  background-size: 200% 100%;
  animation: shimmer 1.4s infinite;
}

@keyframes shimmer {
  0% {
    background-position: 200% 0;
  }
  100% {
    background-position: -200% 0;
  }
}

.col-empty {
  flex: 1;
  min-height: 110px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  font-size: 11px;
  color: var(--hx-text-faint);
  text-align: center;
  padding: 12px 6px;
}

.inline-link {
  border: 1px solid var(--hx-line);
  background: var(--hx-panel);
  color: var(--hx-blue);
  font-family: inherit;
  font-size: 10px;
  padding: 2px 8px;
  cursor: pointer;
}

.inline-link:hover {
  border-color: var(--hx-blue);
}

.hint {
  margin: 10px 0 0;
  font-size: 11px;
  line-height: 1.6;
  color: var(--hx-text-faint);
}

.hint strong {
  color: var(--hx-text-dim);
}

/* 极窄窗口（如拉到 880px 最小宽度）自动换行成多行卡片，绝不出现横向滚动条 */
@media (max-width: 980px) {
  .team-grid {
    grid-template-columns: repeat(auto-fit, minmax(175px, 1fr));
  }
}
</style>
