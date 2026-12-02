/**
 * 对局助手「团队战绩透视板」的纯展示/聚合辅助函数。
 *
 * 放在 shared 且不引用 Node/Electron 模块,供渲染进程组件与单元测试共用。
 */

import { isAramGame, isHextechAramGame, mapIdLabel, queueIdLabel } from './gameLabels';
import type { PlayerGame, RankedEntry } from './match';
import { isRankedGame } from './scoring';

/** 5 分钟以内的对局视作重开(Remake),卡片灰显且不计入胜负与 KDA。 */
export const REMAKE_MAX_DURATION_S = 300;

export function isRemakeGame(game: Pick<PlayerGame, 'durationS'>): boolean {
  return game.durationS > 0 && game.durationS <= REMAKE_MAX_DURATION_S;
}

/** 战绩格顶部用的短队列名 —— 明确区分海克斯大乱斗与极地大乱斗。 */
export function compactQueueLabel(
  game: Pick<PlayerGame, 'queueId' | 'mapId' | 'gameMode'>
): string {
  if (game.queueId === 420) return '单排/双排';
  if (game.queueId === 440 || game.queueId === 400) return '灵活排位';
  if (isHextechAramGame(game)) return '海克斯大乱斗';
  if (isAramGame(game)) return '极地大乱斗';
  if (game.queueId === 2400) return '匹配模式';
  return queueIdLabel(game.queueId) || mapIdLabel(game.mapId) || '对局';
}

/** 将 epoch ms 格式化成 `MM/DD`（如 `11/29`）；无效时间戳返回空串。 */
export function formatMonthDay(timestampMs: number): string {
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) return '';
  const date = new Date(timestampMs);
  if (Number.isNaN(date.getTime())) return '';
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${month}/${day}`;
}

const SHORT_TIER_LABELS: Record<string, string> = {
  IRON: '黑铁',
  BRONZE: '青铜',
  SILVER: '白银',
  GOLD: '黄金',
  PLATINUM: '铂金',
  EMERALD: '翡翠',
  DIAMOND: '钻石',
  MASTER: '大师',
  GRANDMASTER: '宗师',
  CHALLENGER: '王者',
  UNRANKED: '未定级'
};

const APEX_TIERS = new Set(['MASTER', 'GRANDMASTER', 'CHALLENGER']);

/** 按队列类型从段位列表里挑出单双排或灵活排位条目。 */
export function pickQueueRank(
  entries: RankedEntry[] | undefined,
  kind: 'solo' | 'flex'
): RankedEntry | null {
  if (!entries || entries.length === 0) return null;
  for (const entry of entries) {
    const q = entry.queueType.trim().toUpperCase();
    if (kind === 'solo' && (q === 'RANKED_SOLO_5X5' || q === 'RANKED_SOLO_5X5_QUEUE')) {
      return entry;
    }
    if (kind === 'flex' && (q === 'RANKED_FLEX_SR' || q === 'RANKED_FLEX_5X5')) {
      return entry;
    }
  }
  return null;
}

/** 左侧卡片用的紧凑段位串，如 `翡翠 III 38`、`大师 215`；无段位返回 `未定级 --`。 */
export function formatShortRank(entry: RankedEntry | null | undefined): string {
  if (!entry || !entry.tier) return '未定级 --';
  const tierKey = entry.tier.trim().toUpperCase();
  if (tierKey === 'UNRANKED' || tierKey === 'NONE') return '未定级 --';
  const tier = SHORT_TIER_LABELS[tierKey] ?? entry.display ?? entry.tier;
  const division = entry.division?.trim().toUpperCase() ?? '';
  const parts = [tier];
  if (division && !APEX_TIERS.has(tierKey)) {
    parts.push(division);
  }
  if (entry.leaguePoints > 0 || entry.wins + entry.losses > 0) {
    parts.push(String(Math.max(0, Math.round(entry.leaguePoints))));
  }
  return parts.join(' ');
}

export interface RecentKdaSummary {
  kdaText: string;
  wins: number;
  losses: number;
  total: number;
}

/** 汇总玩家近期有效对局（剔除重开）的 KDA 与胜负场次。 */
export function summarizeRecentKda(games: PlayerGame[] | undefined): RecentKdaSummary {
  if (!games || games.length === 0) {
    return { kdaText: '--', wins: 0, losses: 0, total: 0 };
  }
  let kills = 0;
  let deaths = 0;
  let assists = 0;
  let wins = 0;
  let losses = 0;
  for (const game of games) {
    if (isRemakeGame(game)) continue;
    kills += game.kills;
    deaths += game.deaths;
    assists += game.assists;
    if (game.win) wins += 1;
    else losses += 1;
  }
  const total = wins + losses;
  if (total === 0) {
    return { kdaText: '--', wins: 0, losses: 0, total: 0 };
  }
  const kda = (kills + assists) / Math.max(deaths, 1);
  return {
    kdaText: kda.toFixed(1),
    wins,
    losses,
    total
  };
}

/**
 * 识别当前同队玩家里的开黑小队（在近 10 局中至少同阵营共游 `minSharedGames` 场）。
 *
 * 返回 `puuid -> 小队编号(从 1 起)`；落单玩家不出现在结果中。
 */
export function detectPremadeGroups(
  puuids: string[],
  gamesByPuuid: Record<string, PlayerGame[]>,
  minSharedGames = 2
): Record<string, number> {
  const valid = [...new Set(puuids.filter((p) => Boolean(p)))];
  if (valid.length < 2) return {};
  const memberSet = new Set(valid);

  // pairKey -> Set<gameId>，防止同一场对局从两人视角各数一遍
  const pairGames = new Map<string, Set<string>>();

  for (const puuid of valid) {
    const games = gamesByPuuid[puuid];
    if (!games || games.length === 0) continue;
    for (const game of games) {
      if (!game.gameId || !game.peers || game.peers.length === 0) continue;
      const selfPeer = game.peers.find((peer) => peer.puuid === puuid);
      if (!selfPeer) continue;
      for (const peer of game.peers) {
        if (!peer.puuid || peer.puuid === puuid) continue;
        if (!memberSet.has(peer.puuid)) continue;
        if (peer.teamId !== selfPeer.teamId) continue;
        const [a, b] = puuid < peer.puuid ? [puuid, peer.puuid] : [peer.puuid, puuid];
        const key = `${a}|${b}`;
        let set = pairGames.get(key);
        if (!set) {
          set = new Set<string>();
          pairGames.set(key, set);
        }
        set.add(game.gameId);
      }
    }
  }

  // 邻接表 + BFS 划分开黑连通分量
  const adj = new Map<string, Set<string>>();
  for (const [key, gameIds] of pairGames.entries()) {
    if (gameIds.size < minSharedGames) continue;
    const [a, b] = key.split('|');
    if (!adj.has(a)) adj.set(a, new Set());
    if (!adj.has(b)) adj.set(b, new Set());
    adj.get(a)!.add(b);
    adj.get(b)!.add(a);
  }

  const groups: Record<string, number> = {};
  const visited = new Set<string>();
  let nextGroupId = 1;

  for (const puuid of valid) {
    if (visited.has(puuid) || !adj.has(puuid)) continue;
    const queue = [puuid];
    const component: string[] = [];
    visited.add(puuid);
    while (queue.length > 0) {
      const curr = queue.shift()!;
      component.push(curr);
      for (const neighbor of adj.get(curr) ?? []) {
        if (!visited.has(neighbor)) {
          visited.add(neighbor);
          queue.push(neighbor);
        }
      }
    }
    if (component.length >= 2) {
      for (const member of component) {
        groups[member] = nextGroupId;
      }
      nextGroupId += 1;
    }
  }

  return groups;
}

/** 按模式筛选当前展示的对局列表。 */
export function filterBoardGames(games: PlayerGame[] | undefined, rankedOnly: boolean): PlayerGame[] {
  if (!games || games.length === 0) return [];
  if (!rankedOnly) return games;
  return games.filter(isRankedGame);
}
