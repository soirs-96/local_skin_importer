import type { AxiosInstance } from 'axios';
import type { RankedEntry } from '../../shared/match';
import { formatRankDisplay, queueLabel } from '../../shared/rankLabels';

/**
 * 排位段位。
 *
 * 麻烦在于**同一个客户端版本里,ranked 数据可能藏在好几个端点下**,而
 * 新版客户端又会把其中几个直接删掉。所以这里按「已知端点依次探测,
 * 第一个给出可用数据的就赢」来找,全都不行再退到召唤师档案里的
 * `regalia.highestRankedEntry`(只剩段位,没有胜场/胜点)。
 */

// 中文标签表在 src/shared/rankLabels.ts —— 渲染进程显示队列名时也要用。
export { formatRankDisplay, queueLabel };

const PROFILE_PATH = '/lol-summoner/v1/current-summoner/summoner-profile';

export interface RankedResult {
  entries: RankedEntry[];
  /** 命中的端点;null = 全都没数据 */
  source: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

function num(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

function isValidTier(tier: string): boolean {
  const upper = tier.trim().toUpperCase();
  return Boolean(upper) && upper !== 'NONE' && upper !== 'NA' && upper !== 'UNRANKED';
}

function formatOptionalTier(tier: string, division: string): string {
  if (!isValidTier(tier)) return '';
  const div = division.trim().toUpperCase();
  const cleanDiv = div === 'NA' || div === 'NONE' ? '' : div;
  return formatRankDisplay(tier, cleanDiv);
}

export function parseRankedEntries(raw: unknown): RankedEntry[] {
  let queues: unknown[];
  if (Array.isArray(raw)) {
    queues = raw;
  } else if (isRecord(raw)) {
    if (Array.isArray(raw.queues)) {
      queues = raw.queues;
    } else if (isRecord(raw.queueMap)) {
      queues = Object.values(raw.queueMap);
    } else {
      queues = [];
    }
  } else {
    queues = [];
  }

  const out: RankedEntry[] = [];
  for (const q of queues) {
    if (!isRecord(q)) continue;
    const tier = str(q.tier);
    if (!isValidTier(tier)) continue;
    // 新客户端用 division,老客户端用 rank
    const rawDiv = str(q.division) || str(q.rank);
    const division = rawDiv.toUpperCase() === 'NA' || rawDiv.toUpperCase() === 'NONE' ? '' : rawDiv;
    const wins = num(q.wins);
    const losses = num(q.losses);
    const total = wins + losses;
    const highestDisplay = formatOptionalTier(str(q.highestTier), str(q.highestDivision));
    const previousSeasonDisplay = formatOptionalTier(
      str(q.previousSeasonEndTier),
      str(q.previousSeasonEndDivision)
    );
    out.push({
      queueType: str(q.queueType),
      tier,
      division,
      leaguePoints: num(q.leaguePoints),
      wins,
      losses,
      display: formatRankDisplay(tier, division),
      winrate: total > 0 ? wins / total : 0,
      ...(highestDisplay ? { highestDisplay } : {}),
      ...(previousSeasonDisplay ? { previousSeasonDisplay } : {})
    });
  }
  return out;
}

/** 从召唤师档案里刨 ranked 形状的数据(不同客户端版本塞的 key 不一样)。 */
export function extractRankedFromProfile(profile: unknown): RankedEntry[] {
  if (!isRecord(profile)) return [];

  const directKeys = ['rankedQueues', 'rankedStats', 'ranked', 'queues', 'rankedQueueStats'];
  for (const key of directKeys) {
    const value = profile[key];
    if (Array.isArray(value) && value.length > 0) {
      return parseRankedEntries(value);
    }
    if (isRecord(value) && Array.isArray(value.queues) && value.queues.length > 0) {
      return parseRankedEntries(value.queues);
    }
  }

  // 嵌套一层:profile.xxx.queues
  for (const value of Object.values(profile)) {
    if (!isRecord(value)) continue;
    for (const key of ['queues', 'rankedQueues', 'ranked']) {
      const inner = value[key];
      if (!Array.isArray(inner) || inner.length === 0) continue;
      const hasRankField = inner.some(
        (e) => isRecord(e) && (e.tier || e.queueType || e.leaguePoints !== undefined)
      );
      if (!hasRankField) {
        continue;
      }
      return parseRankedEntries(inner);
    }
  }

  // 新客户端只剩横幅徽章:regalia.highestRankedEntry
  const regalia = profile.regalia;
  if (isRecord(regalia)) {
    const highest = regalia.highestRankedEntry;
    if (isRecord(highest) && str(highest.tier)) {
      return parseRankedEntries([
        {
          queueType: str(highest.queue) || 'RANKED_SOLO_5x5',
          tier: str(highest.tier),
          division: str(highest.division),
          leaguePoints: 0,
          wins: 0,
          losses: 0
        }
      ]);
    }
  }

  return [];
}

/**
 * 查**某个玩家**的排位明细(不是当前召唤师)。
 *
 * 跟 {@link getRankedEntries} 分开是有原因的:那条路的第一个候选端点是
 * `current-ranked-stats` —— 那是**当前召唤师**的段位。拿它去查别人,
 * 页面上就会出现别人的段位顶着这个人的名字。
 */
export async function getRankedEntriesByPuuid(
  client: AxiosInstance,
  puuid: string
): Promise<RankedEntry[]> {
  if (!puuid) return [];

  // Riot LCU 官方按 puuid 查排位明细的真实路径是 `/lol-ranked/v1/ranked-stats/{puuid}`（无 by-puuid 段），
  // 放在第一位保证秒命中；旧/衍生路径保留兜底。
  const rankedPaths = [
    `/lol-ranked/v1/ranked-stats/${puuid}`,
    `/lol-ranked/v1/ranked-stats/by-puuid/${puuid}`,
    `/lol-ranked/v2/ranked-stats/by-puuid/${puuid}`,
    `/lol-ranked/v5/ranked-stats/by-puuid/${puuid}`,
    `/lol-ranked/v6/ranked-stats/by-puuid/${puuid}`
  ];
  for (const path of rankedPaths) {
    try {
      const { data } = await client.get(path, { timeout: 5000 });
      const entries = parseRankedEntries(data);
      if (entries.length > 0) return entries;
    } catch {
      // 这个端点不存在 / 被删了,试下一个
    }
  }

  // 召唤师档案里也可能塞着段位
  const profilePaths = [
    `/lol-summoner/v1/summoners/by-puuid/${puuid}`,
    `/lol-summoner/v2/summoners/by-puuid/${puuid}`
  ];
  for (const path of profilePaths) {
    try {
      const { data } = await client.get(path, { timeout: 5000 });
      const entries = extractRankedFromProfile(data);
      if (entries.length > 0) return entries;
    } catch {
      // 同上
    }
  }

  return [];
}

export async function getRankedEntries(
  client: AxiosInstance,
  puuid: string
): Promise<RankedResult> {
  const candidates: string[] = ['/lol-ranked/v1/current-ranked-stats'];
  if (puuid) {
    candidates.push(
      `/lol-ranked/v1/ranked-stats/${puuid}`,
      `/lol-ranked/v1/ranked-stats/by-puuid/${puuid}`,
      `/lol-ranked/v2/ranked-stats/by-puuid/${puuid}`,
      `/lol-ranked/v5/ranked-stats/by-puuid/${puuid}`,
      `/lol-ranked/v6/ranked-stats/by-puuid/${puuid}`
    );
  }
  candidates.push('/lol-ranked/v5/ranked-stats');

  for (const path of candidates) {
    try {
      const { data } = await client.get(path, { timeout: 5000 });
      const entries = parseRankedEntries(data);
      if (entries.length > 0) return { entries, source: path };
    } catch {
      // 这个端点不存在 / 被删了,试下一个
    }
  }

  // 兜底:召唤师档案
  try {
    const { data } = await client.get(PROFILE_PATH, { timeout: 5000 });
    const entries = extractRankedFromProfile(data);
    if (entries.length > 0) return { entries, source: 'summoner-profile' };
  } catch {
    // 档案也读不到就真的没有了
  }

  return { entries: [], source: null };
}
