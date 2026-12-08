import { describe, expect, it } from 'vitest';
import type { ChampionMastery, MatchSnapshot, Opponent, PlayerGame } from '../../../../shared/match';
import type { RosterScore } from '../../../../shared/scoring';
import {
  buildAllyScoutBoard,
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

  it('builds ally scout board during ban/champ-select with role labels, avatars, streaks and carry highlight', () => {
    expect(buildAllyScoutBoard(null, {}, {}, {}, [])).toEqual({ allies: [], allyAvg: null });

    const board = buildAllyScoutBoard(
      {
        myTeam: [
          {
            cellId: 0,
            championId: 0,
            championName: '#0',
            championIconUrl: null,
            assignedPosition: 'utility',
            skinId: 0,
            selectedSkinId: -1,
            summonerId: 1001,
            puuid: 'p-self',
            displayName: '林俊杰',
            tagLine: '18557',
            summonerLevel: 300,
            profileIconId: 588,
            rankedDisplay: '璀璨钻石 IV'
          },
          {
            cellId: 1,
            championId: 266,
            championName: '亚托克斯',
            championIconUrl: 'lcuicon://champion/266.png',
            assignedPosition: 'top',
            skinId: 0,
            selectedSkinId: -1,
            summonerId: 1002,
            puuid: 'p-carry',
            displayName: '很高掉',
            tagLine: '46708',
            summonerLevel: 210,
            profileIconId: 777,
            rankedDisplay: '超凡大师'
          }
        ],
        theirTeam: [],
        myRole: 'utility',
        myChampionId: 0,
        myChampionLocked: false,
        mySkinId: 0,
        mySelectedSkinId: -1,
        myCellId: 0,
        bannedChampions: []
      },
      {
        'p-self': makeScore(5.0, 8, 4),
        'p-carry': makeScore(7.6, 10, 8)
      },
      {
        'p-self': [
          makeGame({ win: false }),
          makeGame({ win: false }),
          makeGame({ win: false }),
          makeGame({ win: false })
        ],
        'p-carry': [makeGame({ championId: 266, win: true })]
      },
      {},
      []
    );

    expect(board.allyAvg).toBe(6.3);
    expect(board.allies).toHaveLength(2);

    const selfRow = board.allies[0];
    expect(selfRow.isSelf).toBe(true);
    expect(selfRow.roleLabel).toBe('辅助');
    expect(selfRow.championName).toBe('');
    expect(selfRow.championIconUrl).toBeNull();
    expect(selfRow.avatarUrl).toContain('588');
    expect(selfRow.rankText).toBe('璀璨钻石 IV');
    expect(selfRow.streak?.label).toBe('4连败');

    const carryRow = board.allies[1];
    expect(carryRow.isCarry).toBe(true);
    expect(carryRow.roleLabel).toBe('上单');
    expect(carryRow.championName).toBe('亚托克斯');
    expect(carryRow.championIconUrl).toBe('lcuicon://champion/266.png');
    expect(carryRow.proficiency).toBe('近10局 1场');
  });

  it('marks premade groups per side matching main app detectPremadeGroups', () => {
    const sharedPeers = (a: string, b: string) =>
      [
        { puuid: a, teamId: 100, displayName: a, championId: 103, championName: '阿狸' },
        { puuid: b, teamId: 100, displayName: b, championId: 266, championName: '亚托克斯' }
      ] as unknown as PlayerGame['peers'];

    const opponents: Opponent[] = [
      makeOpponent({ puuid: 'a1', side: 'ally', summonerName: 'A1' }),
      makeOpponent({ puuid: 'a2', side: 'ally', summonerName: 'A2' }),
      makeOpponent({ puuid: 'a3', side: 'ally', summonerName: 'A3' }),
      makeOpponent({ puuid: 'a4', side: 'ally', summonerName: 'A4' }),
      makeOpponent({ puuid: 'a5', side: 'ally', summonerName: 'A5' }),
      makeOpponent({ puuid: 'e1', side: 'enemy', summonerName: 'E1' }),
      makeOpponent({ puuid: 'e2', side: 'enemy', summonerName: 'E2' }),
      makeOpponent({ puuid: 'e3', side: 'enemy', summonerName: 'E3' })
    ];

    const games: Record<string, PlayerGame[]> = {
      a1: [
        makeGame({ gameId: 'g1', peers: sharedPeers('a1', 'a2') }),
        makeGame({ gameId: 'g2', peers: sharedPeers('a1', 'a2') })
      ],
      a2: [
        makeGame({ gameId: 'g1', peers: sharedPeers('a1', 'a2') }),
        makeGame({ gameId: 'g2', peers: sharedPeers('a1', 'a2') })
      ],
      a3: [
        makeGame({ gameId: 'g3', peers: sharedPeers('a3', 'a4') }),
        makeGame({ gameId: 'g4', peers: sharedPeers('a3', 'a4') })
      ],
      a4: [
        makeGame({ gameId: 'g3', peers: sharedPeers('a3', 'a4') }),
        makeGame({ gameId: 'g4', peers: sharedPeers('a3', 'a4') })
      ],
      e1: [
        makeGame({ gameId: 'g5', peers: sharedPeers('e1', 'e2') }),
        makeGame({ gameId: 'g6', peers: sharedPeers('e1', 'e2') })
      ],
      e2: [
        makeGame({ gameId: 'g5', peers: sharedPeers('e1', 'e2') }),
        makeGame({ gameId: 'g6', peers: sharedPeers('e1', 'e2') })
      ]
    };

    const board = buildLoadingScoutBoard(opponents, {}, games, {}, []);
    expect(board.allies.map((r) => r.premadeGroup)).toEqual([1, 1, 2, 2, 0]);
    expect(board.enemies.map((r) => r.premadeGroup)).toEqual([1, 1, 0]);
  });
});
