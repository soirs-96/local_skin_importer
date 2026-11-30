import { describe, expect, it } from 'vitest';
import type { ChampionMastery, MatchSnapshot, Opponent, PlayerGame } from '../../../../shared/match';
import type { RosterScore } from '../../../../shared/scoring';
import {
  buildLoadingScoutBoard,
  computeChampionProficiency,
  computeStreak,
  isLoadingPhase
} from '../loadingScoutLogic';

function makeGame(overrides: Partial<PlayerGame> = {}): PlayerGame {
  return {
    gameId: 'g-1',
    timestampMs: 1_700_000_000_000,
    durationS: 1800,
    queueId: 420,
    gameMode: 'CLASSIC',
    mapId: 11,
    championId: 103,
    championName: '阿狸',
    championIconUrl: null,
    kills: 8,
    deaths: 2,
    assists: 7,
    kda: '8/2/7',
    win: true,
    lane: 'MIDDLE',
    role: 'SOLO',
    goldEarned: 13000,
    damageToChampions: 28000,
    minionKills: 190,
    gameMaxMinionKills: 210,
    items: [],
    peers: [],
    ...overrides
  };
}

function makeOpponent(overrides: Partial<Opponent> & { puuid: string }): Opponent {
  return {
    summonerId: 1000,
    summonerName: 'Player',
    championId: 103,
    championName: '阿狸',
    championIconUrl: 'lcuicon://champion/103.png',
    profileIconId: 1,
    side: 'ally',
    isSelf: false,
    ...overrides
  };
}

function makeScore(score: number, games = 6, wins = 4): RosterScore {
  return {
    score,
    games,
    wins,
    positionLabel: '中单'
  };
}

describe('loadingScoutLogic', () => {
  it('identifies loading phase during GameStart / 0s frames and exits once gameTime > 0', () => {
    const base: MatchSnapshot = {
      state: 'lobby',
      summoner: null,
      live: null,
      champSelect: null,
      ranked: [],
      recent: null,
      mastery: [],
      rankedSource: null,
      wsStatus: 'connected',
      gameflowPhase: 'Lobby',
      lastError: null,
      updatedAt: 1
    };

    expect(isLoadingPhase(null)).toBe(false);
    expect(isLoadingPhase(base)).toBe(false);
    expect(isLoadingPhase({ ...base, gameflowPhase: 'GameStart' })).toBe(true);
    expect(isLoadingPhase({ ...base, gameflowPhase: 'InProgress', live: null })).toBe(true);
    expect(
      isLoadingPhase({
        ...base,
        state: 'in_game',
        gameflowPhase: 'InProgress',
        live: { summonerName: 'Me', currentGold: 500, gameTime: 0, gameMode: 'CLASSIC' }
      })
    ).toBe(true);
    expect(
      isLoadingPhase({
        ...base,
        state: 'in_game',
        gameflowPhase: 'InProgress',
        live: { summonerName: 'Me', currentGold: 500, gameTime: 1.2, gameMode: 'CLASSIC' }
      })
    ).toBe(false);
  });

  it('detects 3+ win streaks and 3+ loss streaks from newest games', () => {
    expect(computeStreak([])).toBeNull();
    expect(computeStreak([makeGame({ win: true }), makeGame({ win: true })])).toBeNull();
    expect(
      computeStreak([
        makeGame({ win: true }),
        makeGame({ win: true }),
        makeGame({ win: true }),
        makeGame({ win: false })
      ])
    ).toEqual({ kind: 'win', count: 3, label: '3连胜' });

    expect(
      computeStreak([
        makeGame({ win: false }),
        makeGame({ win: false }),
        makeGame({ win: false }),
        makeGame({ win: false })
      ])
    ).toEqual({ kind: 'loss', count: 4, label: '4连败' });
  });

  it('formats official mastery for self and recent champion frequency for other players', () => {
    const mastery: ChampionMastery[] = [
      {
        championId: 103,
        championName: '阿狸',
        championIconUrl: null,
        championLevel: 7,
        championPoints: 124_000,
        highestGrade: 'S+',
        lastPlayTime: 1,
        tokensEarned: 0
      }
    ];

    expect(
      computeChampionProficiency({ championId: 103, isSelf: true, mastery, games: [] })
    ).toBe('Lv.7 · 12.4万');

    expect(
      computeChampionProficiency({
        championId: 238,
        isSelf: false,
        mastery,
        games: [
          makeGame({ championId: 238, win: true }),
          makeGame({ championId: 238, win: true }),
          makeGame({ championId: 238, win: false }),
          makeGame({ championId: 238, win: true })
        ]
      })
    ).toBe('熟练 4场 75%');
  });

  it('builds ally/enemy scout board with carry highlight and team averages', () => {
    const opponents: Opponent[] = [
      makeOpponent({ puuid: 'a1', side: 'ally', isSelf: true, summonerName: '我', championId: 103 }),
      makeOpponent({ puuid: 'a2', side: 'ally', summonerName: '队友大腿', championId: 64 }),
      makeOpponent({ puuid: 'e1', side: 'enemy', summonerName: '敌方大腿', championId: 238 }),
      makeOpponent({ puuid: 'e2', side: 'enemy', summonerName: '敌方连败', championId: 222 })
    ];

    const scores: Record<string, RosterScore> = {
      a1: makeScore(6.2, 6, 3),
      a2: makeScore(7.8, 8, 6),
      e1: makeScore(6.8, 5, 4),
      e2: makeScore(4.2, 6, 1)
    };

    const games: Record<string, PlayerGame[]> = {
      a2: [makeGame({ win: true }), makeGame({ win: true }), makeGame({ win: true })],
      e2: [makeGame({ win: false }), makeGame({ win: false }), makeGame({ win: false })]
    };

    const board = buildLoadingScoutBoard(opponents, scores, games, {}, []);
    expect(board.allyAvg).toBe(7.0);
    expect(board.enemyAvg).toBe(5.5);

    expect(board.allies.find((r) => r.puuid === 'a2')?.isCarry).toBe(true);
    expect(board.allies.find((r) => r.puuid === 'a2')?.streak?.label).toBe('3连胜');
    expect(board.allies.find((r) => r.puuid === 'a1')?.isCarry).toBe(false);

    // 敌方无人到 7.0，但 e1 达到 6.8(>=6.5) 被标为队内大腿
    expect(board.enemies.find((r) => r.puuid === 'e1')?.isCarry).toBe(true);
    expect(board.enemies.find((r) => r.puuid === 'e2')?.streak?.label).toBe('3连败');
  });
});
