import { describe, expect, it } from 'vitest';
import type { PlayerGame, RankedEntry } from '../match';
import {
  compactQueueLabel,
  detectPremadeGroups,
  filterBoardGames,
  formatMonthDay,
  formatShortRank,
  isRemakeGame,
  pickQueueRank,
  summarizeRecentKda
} from '../teamBoard';

function makeGame(overrides: Partial<PlayerGame> = {}): PlayerGame {
  return {
    gameId: 'g1',
    timestampMs: new Date(2026, 10, 29, 12, 0, 0).getTime(),
    durationS: 1800,
    queueId: 420,
    gameMode: 'CLASSIC',
    mapId: 11,
    championId: 103,
    championName: '阿狸',
    championIconUrl: 'lcuicon://champion/103.png',
    kills: 6,
    deaths: 3,
    assists: 9,
    kda: '6/3/9',
    win: true,
    lane: 'MIDDLE',
    role: 'SOLO',
    goldEarned: 12000,
    damageToChampions: 20000,
    minionKills: 180,
    gameMaxMinionKills: 210,
    items: [],
    peers: [],
    ...overrides
  };
}

describe('teamBoard helpers', () => {
  it('5 分钟及以内的对局判为重开', () => {
    expect(isRemakeGame({ durationS: 180 })).toBe(true);
    expect(isRemakeGame({ durationS: 300 })).toBe(true);
    expect(isRemakeGame({ durationS: 301 })).toBe(false);
    expect(isRemakeGame({ durationS: 0 })).toBe(false);
  });

  it('按队列和地图返回紧凑队列标签（区分极地大乱斗与海克斯大乱斗）', () => {
    expect(compactQueueLabel({ queueId: 420, mapId: 11, gameMode: 'CLASSIC' })).toBe('单排/双排');
    expect(compactQueueLabel({ queueId: 440, mapId: 11, gameMode: 'CLASSIC' })).toBe('灵活排位');
    expect(compactQueueLabel({ queueId: 450, mapId: 12, gameMode: 'ARAM' })).toBe('极地大乱斗');
    expect(compactQueueLabel({ queueId: 2400, mapId: 12, gameMode: 'KIWI' })).toBe('海克斯大乱斗');
    expect(compactQueueLabel({ queueId: 2400, mapId: 11, gameMode: 'CLASSIC' })).toBe('匹配模式');
  });

  it('日期格式化成 MM/DD，非法时间戳返回空串', () => {
    const ts = new Date(2026, 10, 5, 10, 0, 0).getTime();
    expect(formatMonthDay(ts)).toBe('11/05');
    expect(formatMonthDay(0)).toBe('');
  });

  it('单双排与灵活排位识别及紧凑段位格式', () => {
    const entries: RankedEntry[] = [
      {
        queueType: 'RANKED_SOLO_5x5',
        tier: 'EMERALD',
        division: 'III',
        leaguePoints: 38,
        wins: 20,
        losses: 15,
        display: '流光翡翠 III',
        winrate: 20 / 35
      },
      {
        queueType: 'RANKED_FLEX_SR',
        tier: 'MASTER',
        division: 'I',
        leaguePoints: 215,
        wins: 30,
        losses: 20,
        display: '超凡大师 I',
        winrate: 0.6
      }
    ];

    const solo = pickQueueRank(entries, 'solo');
    const flex = pickQueueRank(entries, 'flex');
    expect(formatShortRank(solo)).toBe('翡翠 III 38');
    expect(formatShortRank(flex)).toBe('大师 215');
    expect(formatShortRank(null)).toBe('未定级 --');
  });

  it('汇总 KDA 与胜负时自动剔除重开局', () => {
    const games = [
      makeGame({ kills: 6, deaths: 2, assists: 4, win: true, durationS: 1600 }),
      makeGame({ kills: 2, deaths: 2, assists: 6, win: false, durationS: 1900 }),
      makeGame({ kills: 0, deaths: 0, assists: 0, win: false, durationS: 180 }) // 重开
    ];
    expect(summarizeRecentKda(games)).toEqual({
      kdaText: '4.5',
      wins: 1,
      losses: 1,
      total: 2
    });
    expect(summarizeRecentKda([])).toEqual({ kdaText: '--', wins: 0, losses: 0, total: 0 });
  });

  it('识别近 10 局中至少 2 场同队共游的开黑组', () => {
    const peer = (puuid: string, teamId: number) => ({
      puuid,
      displayName: puuid,
      championId: 1,
      championName: '甲',
      championIconUrl: null,
      kills: 1,
      deaths: 1,
      assists: 1,
      kda: '1/1/1',
      win: true,
      teamId,
      isTarget: false,
      goldEarned: 1000,
      damageToChampions: 1000,
      minionKills: 10,
      lane: 'MIDDLE',
      role: 'SOLO'
    });

    const g1 = makeGame({
      gameId: 'shared-1',
      peers: [peer('a', 100), peer('c', 100), peer('b', 200)]
    });
    const g2 = makeGame({
      gameId: 'shared-2',
      peers: [peer('a', 100), peer('c', 100)]
    });
    // 仅 1 场同队，不构成开黑
    const g3 = makeGame({
      gameId: 'once-1',
      peers: [peer('d', 100), peer('e', 100)]
    });

    const groups = detectPremadeGroups(['a', 'b', 'c', 'd', 'e'], {
      a: [g1, g2],
      b: [g1],
      c: [g1, g2],
      d: [g3],
      e: [g3]
    });

    expect(groups.a).toBe(1);
    expect(groups.c).toBe(1);
    expect(groups.b).toBeUndefined();
    expect(groups.d).toBeUndefined();
    expect(groups.e).toBeUndefined();
  });

  it('仅看排位筛选保留召唤师峡谷排位对局', () => {
    const games = [
      makeGame({ gameId: 'r1', queueId: 420, mapId: 11 }),
      makeGame({ gameId: 'a1', queueId: 450, mapId: 12 }),
      makeGame({ gameId: 'n1', queueId: 2400, mapId: 11 }),
      makeGame({ gameId: 'f1', queueId: 440, mapId: 11 })
    ];
    expect(filterBoardGames(games, false)).toHaveLength(4);
    expect(filterBoardGames(games, true).map((g) => g.gameId)).toEqual(['r1', 'f1']);
  });
});
