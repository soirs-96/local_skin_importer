import type {
  ChampionMastery,
  ChampSelectSession,
  MatchSnapshot,
  Opponent,
  PlayerGame
} from '../../../shared/match';
import { champSelectRoleLabel } from '../../../shared/gameLabels';
import { lcuIconUrl } from '../../../shared/icons';
import type { RosterScore } from '../../../shared/scoring';
import { detectPremadeGroups } from '../../../shared/teamBoard';
import { describeRosterScore, type RosterScoreState } from './useRosterScores';

export interface StreakBadge {
  kind: 'win' | 'loss';
  count: number;
  label: string;
}

export interface ScoutPlayerRow {
  key: string;
  side: 'ally' | 'enemy';
  isSelf: boolean;
  name: string;
  championId: number;
  championName: string;
  championIconUrl: string | null;
  /** 召唤师头像 URL（未选英雄时兜底显示，选人阶段队友透视用） */
  avatarUrl?: string | null;
  /** 分配位置中文标签（上单 / 打野 / 中单 / 射手 / 辅助） */
  roleLabel?: string;
  /** 排位段位展示串（如「荣耀黄金 III」） */
  rankText?: string;
  puuid: string;
  scoreState: RosterScoreState;
  scoreValue: string;
  scoreNumeric: number | null;
  scoreMeta: string;
  scoreTitle: string;
  isCarry: boolean;
  /** 开黑小队编号（0 = 单排，1 = 第一组开黑金色，2+ = 第二组开黑蓝色；与主应用 OpponentsCard 保持一致） */
  premadeGroup: number;
  streak: StreakBadge | null;
  proficiency: string;
}

export interface AllyScoutBoard {
  allies: ScoutPlayerRow[];
  allyAvg: number | null;
}

export interface LoadingScoutBoard {
  allies: ScoutPlayerRow[];
  enemies: ScoutPlayerRow[];
  allyAvg: number | null;
  enemyAvg: number | null;
}

/**
 * 与主进程 `isLoadingPhaseSnapshot` 一致的读条加载期判定:
 * - 收到 2999 `gameTime > 0` 立即退出加载期;
 * - gameflow 处于 `GameStart` / `InProgress` 且尚无 2999 有效对局时间,或 `in_game` 初始 0s 帧。
 */
export function isLoadingPhase(snapshot: MatchSnapshot | null): boolean {
  if (!snapshot) return false;
  const hasLiveFrames = snapshot.live !== null && snapshot.live.gameTime > 0;
  if (hasLiveFrames) return false;
  const phase = snapshot.gameflowPhase ?? '';
  if (phase === 'GameStart' || phase === 'InProgress') return true;
  if (snapshot.state === 'in_game' && snapshot.live !== null && snapshot.live.gameTime <= 0) {
    return true;
  }
  return false;
}

/**
 * 从近期对局(按最新在前)识别 ≥3 连胜 / ≥3 连败。
 */
export function computeStreak(games: PlayerGame[] | undefined): StreakBadge | null {
  if (!games || games.length < 3) return null;
  const firstWin = games[0].win;
  let count = 1;
  for (let i = 1; i < games.length; i += 1) {
    if (games[i].win !== firstWin) break;
    count += 1;
  }
  if (count < 3) return null;
  return firstWin
    ? { kind: 'win', count, label: `${count}连胜` }
    : { kind: 'loss', count, label: `${count}连败` };
}

function formatMasteryPoints(points: number): string {
  if (points >= 100_000) return `${(points / 10_000).toFixed(1)}万`;
  if (points >= 10_000) return `${(points / 10_000).toFixed(1)}万`;
  return String(points);
}

/**
 * 计算本局所选英雄的熟练度/近期场次标签:
 * - 自己优先展示官方英雄熟练度(等级 + 点数);
 * - 其他玩家基于近 10 局该英雄出场次数给出真实熟练度参考。
 */
export function computeChampionProficiency(opts: {
  championId: number;
  isSelf: boolean;
  mastery: ChampionMastery[];
  games?: PlayerGame[];
}): string {
  const { championId, isSelf, mastery, games } = opts;
  if (championId <= 0) return '';

  if (isSelf) {
    const hit = mastery.find((m) => m.championId === championId);
    if (hit && hit.championPoints > 0) {
      return `Lv.${hit.championLevel} · ${formatMasteryPoints(hit.championPoints)}`;
    }
  }

  if (games && games.length > 0) {
    const matched = games.filter((g) => g.championId === championId);
    if (matched.length >= 3) {
      const wins = matched.filter((g) => g.win).length;
      const pct = Math.round((wins / matched.length) * 100);
      return `熟练 ${matched.length}场 ${pct}%`;
    }
    if (matched.length >= 1) {
      return `近10局 ${matched.length}场`;
    }
  }

  return '';
}

function decorateSide(
  list: Opponent[],
  scores: Record<string, RosterScore>,
  games: Record<string, PlayerGame[]>,
  loading: Record<string, boolean>,
  mastery: ChampionMastery[]
): { rows: ScoutPlayerRow[]; avg: number | null } {
  const premadeGroups = detectPremadeGroups(
    list.map((op) => op.puuid),
    games
  );

  const rows: ScoutPlayerRow[] = list.map((op) => {
    const scoreDisp = describeRosterScore(op.puuid, scores, loading);
    const rawScore = op.puuid ? scores[op.puuid] : undefined;
    const numeric =
      scoreDisp.state === 'value' && rawScore && rawScore.games > 0 ? rawScore.score : null;
    const playerGames = op.puuid ? games[op.puuid] : undefined;

    return {
      key: `${op.side}-${op.puuid || op.summonerId || op.championId}`,
      side: op.side,
      isSelf: op.isSelf,
      name: op.summonerName || op.championName || '未知召唤师',
      championId: op.championId,
      championName: op.championName,
      championIconUrl: op.championIconUrl,
      puuid: op.puuid,
      scoreState: scoreDisp.state,
      scoreValue: scoreDisp.value,
      scoreNumeric: numeric,
      scoreMeta: scoreDisp.meta,
      scoreTitle: scoreDisp.title,
      isCarry: false,
      premadeGroup: op.puuid ? premadeGroups[op.puuid] ?? 0 : 0,
      streak: computeStreak(playerGames),
      proficiency: computeChampionProficiency({
        championId: op.championId,
        isSelf: op.isSelf,
        mastery,
        games: playerGames
      })
    };
  });

  // 高表现分大腿判定: 有效排位 >= 2 场且 >= 7.0 分标为大腿;
  // 若全队没人到 7.0 分,则把队内最高分(>= 6.5)标为大腿。
  let anyHighCarry = false;
  for (const row of rows) {
    const raw = row.puuid ? scores[row.puuid] : undefined;
    if (row.scoreNumeric !== null && raw && raw.games >= 2 && row.scoreNumeric >= 7.0) {
      row.isCarry = true;
      anyHighCarry = true;
    }
  }
  if (!anyHighCarry) {
    let bestRow: ScoutPlayerRow | null = null;
    for (const row of rows) {
      const raw = row.puuid ? scores[row.puuid] : undefined;
      if (row.scoreNumeric !== null && raw && raw.games >= 2 && row.scoreNumeric >= 6.5) {
        if (!bestRow || row.scoreNumeric > (bestRow.scoreNumeric ?? 0)) {
          bestRow = row;
        }
      }
    }
    if (bestRow) bestRow.isCarry = true;
  }

  const scored = rows.filter((r) => r.scoreNumeric !== null);
  const avg =
    scored.length > 0
      ? Math.round(
          (scored.reduce((sum, r) => sum + (r.scoreNumeric ?? 0), 0) / scored.length) * 10
        ) / 10
      : null;

  return { rows, avg };
}

/**
 * 构建读条加载期「敌我十人战力透视」双方榜单。
 */
export function buildLoadingScoutBoard(
  opponents: Opponent[],
  scores: Record<string, RosterScore>,
  games: Record<string, PlayerGame[]>,
  loading: Record<string, boolean>,
  mastery: ChampionMastery[]
): LoadingScoutBoard {
  const allyOps = opponents.filter((o) => o.side === 'ally');
  const enemyOps = opponents.filter((o) => o.side === 'enemy');

  const ally = decorateSide(allyOps, scores, games, loading, mastery);
  const enemy = decorateSide(enemyOps, scores, games, loading, mastery);

  return {
    allies: ally.rows,
    enemies: enemy.rows,
    allyAvg: ally.avg,
    enemyAvg: enemy.avg
  };
}

/**
 * 构建选人/禁用阶段「队友战力透视」榜单（此时仅我方 5 人身份可见）。
 *
 * 复用与读条透视一致的大腿判定、连胜/连败识别与均分算法，
 * 并在未选英雄前自动展示召唤师头像、分配分路与段位信息。
 */
export function buildAllyScoutBoard(
  champSelect: ChampSelectSession | null,
  scores: Record<string, RosterScore>,
  games: Record<string, PlayerGame[]>,
  loading: Record<string, boolean>,
  mastery: ChampionMastery[]
): AllyScoutBoard {
  if (!champSelect || champSelect.myTeam.length === 0) {
    return { allies: [], allyAvg: null };
  }

  const myCellId = champSelect.myCellId;
  const memberMeta = new Map<
    string,
    { avatarUrl: string | null; roleLabel: string; rankText: string }
  >();

  const allyOps: Opponent[] = champSelect.myTeam.map((m) => {
    const isSelf = myCellId >= 0 && m.cellId === myCellId;
    const key = `ally-${m.puuid || m.summonerId || m.cellId}`;
    memberMeta.set(key, {
      avatarUrl: m.profileIconId > 0 ? lcuIconUrl('profile', m.profileIconId) : null,
      roleLabel: champSelectRoleLabel(m.assignedPosition),
      rankText: m.rankedDisplay
    });
    return {
      summonerId: m.summonerId || m.cellId,
      summonerName: m.displayName || '召唤师加载中…',
      puuid: m.puuid,
      championId: m.championId,
      championName: m.championId > 0 ? m.championName : '',
      championIconUrl: m.championId > 0 ? m.championIconUrl : null,
      profileIconId: m.profileIconId,
      side: 'ally',
      isSelf
    };
  });

  const ally = decorateSide(allyOps, scores, games, loading, mastery);
  const rows = ally.rows.map((row, idx) => {
    const m = champSelect.myTeam[idx];
    const metaKey = `ally-${m.puuid || m.summonerId || m.cellId}`;
    const extra = memberMeta.get(metaKey);
    return {
      ...row,
      key: `ally-cell-${m.cellId}`,
      avatarUrl: extra?.avatarUrl ?? null,
      roleLabel: extra?.roleLabel ?? '',
      rankText: extra?.rankText ?? ''
    };
  });

  return {
    allies: rows,
    allyAvg: ally.avg
  };
}
