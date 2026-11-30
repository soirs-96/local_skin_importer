import { describe, expect, it, vi, beforeEach } from 'vitest';
import { MatchPoller } from '../poller';
import { getAllGameData, getPlayerStats } from '../liveClient';
import { getMatchSummoner } from '../summoner';
import { getChampSelectSession } from '../champSelect';
import { getRankedEntries } from '../ranked';
import { getRecentMatches } from '../recentMatches';
import { getGameflowSession } from '../opponents';
import { resolveLcuAuthAsync } from '../../lcu';
import type { LcuWsEvent } from '../lcuWs';
import type { LcuWsStatus } from '../../../shared/match';
import type { LocalSettlement } from '../../../shared/settlement';

vi.mock('../../lcu', () => {
  // 错误类要带上裁决层给的 code / summary —— 轮询器优先显示 summary。
  class LcuNotRunningError extends Error {
    readonly code = 'client-not-running';
    readonly summary = '未检测到游戏客户端,请先启动它。';
    readonly details: string[] = [];
  }
  class LcuUnreachableError extends Error {
    readonly code = 'stale-credentials';
    readonly summary = '游戏客户端端口已失效(客户端重启过),请重新启动客户端。';
  }
  return {
    LcuNotRunningError,
    LcuUnreachableError,
    resolveLcuAuthAsync: vi.fn(),
    createLcuClient: vi.fn(() => ({ get: vi.fn() })),
    setSharedLcuAuth: vi.fn(),
    getSharedLcuAuth: vi.fn(() => null),
    invalidateSharedLcuAuth: vi.fn()
  };
});

vi.mock('../liveClient', () => ({ getAllGameData: vi.fn(), getPlayerStats: vi.fn() }));
vi.mock('../summoner', () => ({ getMatchSummoner: vi.fn() }));
vi.mock('../champSelect', () => ({ getChampSelectSession: vi.fn() }));
// ranked 的解析函数要留真的 —— lcuWs 靠它从事件载荷里刨段位
vi.mock('../ranked', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../ranked')>();
  return { ...actual, getRankedEntries: vi.fn() };
});
// recentMatches 只拦「最近对局」那个入口 —— 局末补齐用的 findJustFinishedMatch
// 留真的,不然 poller 里的 import 会拿到 undefined。
vi.mock('../recentMatches', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../recentMatches')>();
  return { ...actual, getRecentMatches: vi.fn() };
});
// opponents 里的 gameflow 会话 —— 局中补皮肤那条路要读它
vi.mock('../opponents', () => ({
  getGameflowPhase: vi.fn(async () => ''),
  getGameflowSession: vi.fn(async () => null),
  getOpponents: vi.fn(async () => ({ phase: '', queueType: '', inGame: false, opponents: [] }))
}));
vi.mock('../staticData', () => ({
  loadStaticData: vi.fn(async () => ({
    version: '14.1.1',
    // 英雄 64 = 盲僧。局末的 Live Client 英雄名是占位符,
    // 结算卡上的名字要靠这张表。
    champions: new Map([[64, { name: '盲僧', iconUrl: null }]]),
    items: new Map(),
    runes: new Map(),
    // 德莱文(119)的皮肤 id 空间 —— **含炫彩**:客户端把炫彩排在同一个
    // id 空间里(英雄编号 × 1000 + 序号),序号连续。
    // 119067 =「最高清算 德莱文 至强」炫彩(底图是 119058)。
    skinsByChampion: new Map([[119, [119000, 119058, 119067]]]),
    skins: new Map(),
    chromaBaseSkinIds: new Map([[119067, 119058]]),
    chromaNames: new Map([[119067, '最高清算 德莱文 至强']])
  })),
  emptyStaticData: vi.fn(() => ({
    version: null,
    champions: new Map(),
    items: new Map(),
    runes: new Map(),
    skinsByChampion: new Map(),
    skins: new Map(),
    chromaBaseSkinIds: new Map(),
    chromaNames: new Map()
  }))
}));

// 假的 WebSocket 客户端:不连真客户端,只把事件转给轮询器。
// 用 vi.hoisted 是因为 vi.mock 的工厂函数会被提到文件顶部执行,
// 那时普通 const 还没初始化,访问会踩到 TDZ。
const wsClients = vi.hoisted<{ fire: (event: LcuWsEvent) => void }[]>(() => []);

vi.mock('../lcuWs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lcuWs')>();
  class FakeLcuWsClient {
    private readonly handlers: {
      onEvent?: (event: LcuWsEvent) => void;
      onStatus?: (status: LcuWsStatus) => void;
    };

    constructor(options: {
      onEvent?: (event: LcuWsEvent) => void;
      onStatus?: (status: LcuWsStatus) => void;
    }) {
      this.handlers = options;
      wsClients.push({
        fire: (event: LcuWsEvent) => {
          this.handlers.onEvent?.(event);
        }
      });
    }

    start(): void {
      // 假客户端一上来就是「已连接」
      this.handlers.onStatus?.('connected');
    }

    stop(): void {}

    getStatus(): LcuWsStatus {
      return 'connected';
    }
  }
  return { ...actual, LcuWsClient: FakeLcuWsClient };
});

const liveMock = vi.mocked(getAllGameData);
const summonerMock = vi.mocked(getMatchSummoner);
const champSelectMock = vi.mocked(getChampSelectSession);
const rankedMock = vi.mocked(getRankedEntries);
const recentMock = vi.mocked(getRecentMatches);
const gameflowMock = vi.mocked(getGameflowSession);
const authMock = vi.mocked(resolveLcuAuthAsync);

const summoner = {
  displayName: '测试召唤师',
  tagLine: 'CN1',
  puuid: 'puuid-1',
  summonerId: 42,
  profileIconId: 588
};

const flush = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, 0));
};

function wsFire(event: LcuWsEvent): void {
  wsClients[wsClients.length - 1]?.fire(event);
}

beforeEach(() => {
  vi.clearAllMocks();
  wsClients.length = 0;
  liveMock.mockResolvedValue(null);
  vi.mocked(getPlayerStats).mockResolvedValue(null);
  authMock.mockResolvedValue({ port: 1234, token: 'tok', protocol: 'https', host: '127.0.0.1' });
  summonerMock.mockResolvedValue(summoner);
  champSelectMock.mockResolvedValue(null);
  rankedMock.mockResolvedValue({ entries: [], source: '/lol-ranked/v1/current-ranked-stats' });
  recentMock.mockResolvedValue({ total: 0, wins: 0, winrate: 0, matches: [] });
  gameflowMock.mockResolvedValue(null);
});

describe('MatchPoller', () => {
  it('客户端没开时是 idle,并把原因写在 lastError 上', async () => {
    authMock.mockRejectedValue(new Error('没开'));
    const poller = new MatchPoller();
    const snapshot = await poller.refreshNow();
    expect(snapshot.state).toBe('idle');
    expect(snapshot.lastError).toBeTruthy();
  });

  it('不在局里也不在选人时是大厅', async () => {
    const poller = new MatchPoller();
    const snapshot = await poller.refreshNow();
    expect(snapshot.state).toBe('lobby');
    expect(snapshot.summoner?.displayName).toBe('测试召唤师');
  });

  it('选人阶段能拿到选人会话', async () => {
    champSelectMock.mockResolvedValue({
      myTeam: [],
      theirTeam: [],
      myRole: 'MIDDLE',
      myChampionId: 1,
      myChampionLocked: true,
      mySkinId: 0,
      mySelectedSkinId: -1,
      myCellId: -1,
      bannedChampions: []
    });
    const poller = new MatchPoller();
    const snapshot = await poller.refreshNow();
    expect(snapshot.state).toBe('champ_select');
    expect(snapshot.champSelect?.myRole).toBe('MIDDLE');
  });

  it('对局中以 Live Client 为准', async () => {
    liveMock.mockResolvedValue({
      summonerName: '测试召唤师',
      currentGold: 500,
      gameTime: 300,
      gameMode: 'CLASSIC'
    });
    const poller = new MatchPoller();
    const snapshot = await poller.refreshNow();
    expect(snapshot.state).toBe('in_game');
    expect(snapshot.live?.currentGold).toBe(500);
    // 对局里不去拉 LCU 的快照数据(段位/最近对局)
    expect(rankedMock).not.toHaveBeenCalled();
    expect(recentMock).not.toHaveBeenCalled();
    // 只多问了一次凭据 —— 「记这局用的皮肤」得读 gameflow 会话,
    // 那是**唯一**能在局中拿到皮肤序号的地方(结算那一刻客户端已经清掉了)。
    expect(authMock).toHaveBeenCalledTimes(1);
  });

  it('大厅里才去拉段位和最近对局', async () => {
    const poller = new MatchPoller();
    await poller.refreshNow();
    expect(rankedMock).toHaveBeenCalled();
    expect(recentMock).toHaveBeenCalled();
  });

  it('凭据解析失败会退避,不每 2 秒重试', async () => {
    authMock.mockRejectedValue(new Error('没开'));
    const poller = new MatchPoller();
    await poller.refreshNow();
    await poller.refreshNow();
    expect(authMock).toHaveBeenCalledTimes(1);
  });

  it('错误优先显示裁决层给的中文结论', async () => {
    const err = new Error('raw');
    (err as unknown as { summary: string; code: string }).summary =
      '装的是国际服客户端 —— 本工具只支持国服,请装国服客户端。';
    (err as unknown as { summary: string; code: string }).code = 'not-cn-client';
    authMock.mockRejectedValue(err);
    const poller = new MatchPoller();
    const snapshot = await poller.refreshNow();
    expect(snapshot.lastError).toContain('国际服');
  });
});

describe('MatchPoller 的 WebSocket 通道', () => {
  it('状态类事件会立刻唤醒一轮采集', async () => {
    const poller = new MatchPoller();
    let emissions = 0;
    poller.subscribe(() => {
      emissions += 1;
    });
    poller.start();
    await flush();
    const before = emissions;

    wsFire({
      uri: '/lol-gameflow/v1/session',
      eventType: 'Update',
      data: { phase: 'ChampSelect' }
    });
    await flush();

    expect(emissions).toBeGreaterThan(before);
    poller.stop();
  });

  it('HTTP 段位取不到时用事件流兜底,并标出来源', async () => {
    rankedMock.mockResolvedValue({ entries: [], source: null });
    const poller = new MatchPoller();
    poller.start();
    await flush();
    expect(poller.getSnapshot().ranked).toEqual([]);

    wsFire({
      uri: '/lol-ranked/v1/current-ranked-stats',
      eventType: 'Update',
      data: {
        queues: [{ queueType: 'RANKED_SOLO_5x5', tier: 'GOLD', division: 'II', wins: 3, losses: 1 }]
      }
    });
    await flush();

    const snapshot = poller.getSnapshot();
    expect(snapshot.rankedSource).toBe('ws');
    expect(snapshot.ranked).toHaveLength(1);
    expect(snapshot.ranked[0].tier).toBe('GOLD');
    expect(snapshot.ranked[0].display).toBe('荣耀黄金 II');

    poller.stop();
  });

  it('HTTP 有段位时不改用事件流', async () => {
    rankedMock.mockResolvedValue({
      entries: [
        {
          queueType: 'RANKED_SOLO_5x5',
          tier: 'DIAMOND',
          division: 'I',
          leaguePoints: 12,
          wins: 5,
          losses: 5,
          display: '璀璨钻石 I',
          winrate: 0.5
        }
      ],
      source: '/lol-ranked/v1/current-ranked-stats'
    });
    const poller = new MatchPoller();
    poller.start();
    await flush();

    wsFire({
      uri: '/lol-ranked/v1/current-ranked-stats',
      eventType: 'Update',
      data: { queues: [{ queueType: 'RANKED_SOLO_5x5', tier: 'GOLD' }] }
    });
    await flush();

    const snapshot = poller.getSnapshot();
    expect(snapshot.rankedSource).toBe('/lol-ranked/v1/current-ranked-stats');
    expect(snapshot.ranked[0].tier).toBe('DIAMOND');

    poller.stop();
  });

  it('快照里带上事件加速通道的状态', async () => {
    const poller = new MatchPoller();
    poller.start();
    await flush();
    expect(poller.getSnapshot().wsStatus).toBe('connected');
    poller.stop();
  });
});

describe('MatchPoller 的局末检测', () => {
  const myChampSelect = {
    myTeam: [],
    theirTeam: [],
    myRole: 'MIDDLE',
    myChampionId: 64,
    myChampionLocked: true,
    mySkinId: 161013,
    mySelectedSkinId: -1,
    myCellId: -1,
    bannedChampions: []
  };

  it('phase 进入 PreEndOfGame 时产生一次结算', async () => {
    champSelectMock.mockResolvedValue(myChampSelect);
    const poller = new MatchPoller();
    const settlements: LocalSettlement[] = [];
    poller.subscribeSettlement((s) => settlements.push(s));

    poller.start();
    await flush();
    settlements.length = 0;

    wsFire({
      uri: '/lol-gameflow/v1/session',
      eventType: 'Update',
      data: { phase: 'PreEndOfGame' }
    });
    await flush();

    expect(settlements).toHaveLength(1);
    expect(settlements[0].championId).toBe(64);
    expect(settlements[0].usedSkin.riotSkinId).toBe(161013);
    expect(settlements[0].usedSkin.source).toBe('champ-select');
    poller.stop();
  });

  it('同一局只触发一次 —— 后面再来两个结束阶段也不重复', async () => {
    champSelectMock.mockResolvedValue(myChampSelect);
    const poller = new MatchPoller();
    const settlements: LocalSettlement[] = [];
    poller.subscribeSettlement((s) => settlements.push(s));

    poller.start();
    await flush();

    for (const phase of ['PreEndOfGame', 'EndOfGame', 'PostGame']) {
      wsFire({
        uri: '/lol-gameflow/v1/session',
        eventType: 'Update',
        data: { phase }
      });
      await flush();
    }

    expect(settlements).toHaveLength(1);
    poller.stop();
  });

  it('打完一局、进下一局后会再触发一次', async () => {
    champSelectMock.mockResolvedValue(myChampSelect);
    const poller = new MatchPoller();
    const settlements: LocalSettlement[] = [];
    poller.subscribeSettlement((s) => settlements.push(s));

    poller.start();
    await flush();

    wsFire({ uri: '/lol-gameflow/v1/session', eventType: 'Update', data: { phase: 'PreEndOfGame' } });
    await flush();
    wsFire({ uri: '/lol-gameflow/v1/session', eventType: 'Update', data: { phase: 'None' } });
    await flush();
    // 下一局必然经过选人和对局中 —— 没有这一步就还是刚才那一局
    wsFire({ uri: '/lol-gameflow/v1/session', eventType: 'Update', data: { phase: 'InProgress' } });
    await flush();
    wsFire({ uri: '/lol-gameflow/v1/session', eventType: 'Update', data: { phase: 'PreEndOfGame' } });
    await flush();

    expect(settlements).toHaveLength(2);
    poller.stop();
  });

  it('阶段来回跳(PreEndOfGame → None → EndOfGame)只结算一次', async () => {
    champSelectMock.mockResolvedValue(myChampSelect);
    const poller = new MatchPoller();
    const settlements: LocalSettlement[] = [];
    poller.subscribeSettlement((s) => settlements.push(s));

    poller.start();
    await flush();
    settlements.length = 0;

    // 同一局的编号 —— 键靠它,阶段跳几次都是同一把键
    const gameId = 401197993047;
    for (const phase of ['PreEndOfGame', 'None', 'EndOfGame']) {
      wsFire({
        uri: '/lol-gameflow/v1/session',
        eventType: 'Update',
        data: { phase, gameData: { gameId } }
      });
      await flush();
    }

    expect(settlements).toHaveLength(1);
    expect(settlements[0].key).toBe(`g${gameId}`);
    // 第二次结算时皮肤候选已经清空 —— 跳回来不能把皮肤弄丢
    expect(settlements[0].usedSkin.riotSkinId).toBe(161013);
    poller.stop();
  });

  it('下一局(编号变了)会再结算一次', async () => {
    champSelectMock.mockResolvedValue(myChampSelect);
    const poller = new MatchPoller();
    const settlements: LocalSettlement[] = [];
    poller.subscribeSettlement((s) => settlements.push(s));

    poller.start();
    await flush();
    settlements.length = 0;

    const fire = async (phase: string, gameId: number): Promise<void> => {
      wsFire({
        uri: '/lol-gameflow/v1/session',
        eventType: 'Update',
        data: { phase, gameData: { gameId } }
      });
      await flush();
    };

    await fire('PreEndOfGame', 401197993047);
    await fire('None', 401197993047);
    await fire('InProgress', 401197993048);
    await fire('PreEndOfGame', 401197993048);

    expect(settlements).toHaveLength(2);
    expect(settlements[0].key).toBe('g401197993047');
    expect(settlements[1].key).toBe('g401197993048');
    poller.stop();
  });

  it('国服 gameflow 的选中记录里给皮肤序号时,按「英雄编号 × 1000 + 序号」换算', async () => {
    const poller = new MatchPoller();
    const settlements: LocalSettlement[] = [];
    poller.subscribeSettlement((s) => settlements.push(s));

    poller.start();
    // 快照里得有召唤师 —— 「我」靠 puuid 认(选中记录里没有 teamOwner 标记)
    await poller.refreshNow();
    await flush();
    settlements.length = 0;

    // 局中:队伍条目里的 lastSelectedSkinIndex 国服实测恒为 0(不可采信),
    // 真正给序号的是 playerChampionSelections 里「我」那条(靠 puuid 认)。
    wsFire({
      uri: '/lol-gameflow/v1/session',
      eventType: 'Update',
      data: {
        phase: 'InProgress',
        gameData: {
          teamOne: [
            { championId: 64, puuid: 'ally-puuid', lastSelectedSkinIndex: 0 },
            { championId: 64, puuid: 'puuid-1', teamOwner: true, lastSelectedSkinIndex: 0 }
          ],
          playerChampionSelections: [
            { championId: 64, puuid: 'ally-puuid', selectedSkinIndex: 3 },
            { championId: 64, puuid: 'puuid-1', selectedSkinIndex: 7 }
          ]
        }
      }
    });
    await flush();

    wsFire({
      uri: '/lol-gameflow/v1/session',
      eventType: 'Update',
      data: { phase: 'PreEndOfGame' }
    });
    await flush();

    expect(settlements).toHaveLength(1);
    expect(settlements[0].championId).toBe(64);
    expect(settlements[0].usedSkin.riotSkinId).toBe(64007);
    expect(settlements[0].usedSkin.source).toBe('gameflow-selection');
    // 英雄名按英雄编号从静态数据里取(局末 Live Client 给的是占位符)
    expect(settlements[0].championName).toBe('盲僧');
    poller.stop();
  });

  it('这局用的是炫彩 → 认出炫彩本身,底图另给(不是「没认出具体哪款皮肤」)', async () => {
    // 2026-11-24 实测踩的坑:客户端的皮肤序号把炫彩算在同一个 id 空间里,
    // 序号 67 → 119067 =「最高清算 德莱文 至强」炫彩。
    // 皮肤清单里**必须含炫彩的 id**,否则换算出来的 id 校验不过 →
    // 认不出来 → 只能退到英雄默认皮肤(弹窗上写着「没认出具体哪款皮肤」)。
    const poller = new MatchPoller();
    const settlements: LocalSettlement[] = [];
    poller.subscribeSettlement((s) => settlements.push(s));

    poller.start();
    // 先在大厅里问一次 —— 静态数据(皮肤清单)得先加载上
    await poller.refreshNow();
    await flush();
    settlements.length = 0;

    wsFire({
      uri: '/lol-gameflow/v1/session',
      eventType: 'Update',
      data: {
        phase: 'InProgress',
        gameData: {
          teamOne: [{ championId: 119, puuid: 'puuid-1', teamOwner: true }],
          playerChampionSelections: [{ championId: 119, puuid: 'puuid-1', selectedSkinIndex: 67 }]
        }
      }
    });
    await flush();

    wsFire({
      uri: '/lol-gameflow/v1/session',
      eventType: 'Update',
      data: { phase: 'PreEndOfGame' }
    });
    await flush();

    expect(settlements).toHaveLength(1);
    expect(settlements[0].usedSkin.riotSkinId).toBe(119067);
    expect(settlements[0].usedSkin.source).toBe('gameflow-selection');
    // 炫彩没有自己的立绘 → 底图另给,界面上显示「炫彩 · 至强」
    expect(settlements[0].usedSkin.baseRiotSkinId).toBe(119058);
    expect(settlements[0].usedSkin.chromaName).toBe('最高清算 德莱文 至强');
    poller.stop();
  });

  it('局中记下的皮肤不会被「又开一局」抹掉', async () => {
    const poller = new MatchPoller();
    const settlements: LocalSettlement[] = [];
    poller.subscribeSettlement((s) => settlements.push(s));

    poller.start();
    await poller.refreshNow();
    await flush();
    settlements.length = 0;

    // 局中:选中记录里的皮肤序号 7 —— 记进「这一局用的皮肤」的缓存
    wsFire({
      uri: '/lol-gameflow/v1/session',
      eventType: 'Update',
      data: {
        phase: 'InProgress',
        gameData: {
          teamOne: [{ championId: 64, puuid: 'puuid-1', teamOwner: true }],
          playerChampionSelections: [{ championId: 64, puuid: 'puuid-1', selectedSkinIndex: 7 }]
        }
      }
    });
    await flush();

    // 结算那一刻客户端报的序号不一样 —— 局中记下的那份才是这一局真用的皮肤
    wsFire({
      uri: '/lol-gameflow/v1/session',
      eventType: 'Update',
      data: {
        phase: 'PreEndOfGame',
        gameData: {
          playerChampionSelections: [{ championId: 64, puuid: 'puuid-1', selectedSkinIndex: 9 }]
        }
      }
    });
    await flush();

    expect(settlements).toHaveLength(1);
    expect(settlements[0].usedSkin.riotSkinId).toBe(64007);
    expect(settlements[0].usedSkin.source).toBe('gameflow-selection');
    poller.stop();
  });

  it('队伍条目里的 lastSelectedSkinIndex 不采信 —— 采信它会把默认皮肤当成本局皮肤', async () => {
    const poller = new MatchPoller();
    const settlements: LocalSettlement[] = [];
    poller.subscribeSettlement((s) => settlements.push(s));

    poller.start();
    await flush();
    settlements.length = 0;

    // 只有队伍条目、没有选中记录 —— 国服这时给的 lastSelectedSkinIndex 恒为 0,
    // 但即使写着 7 也不采信:认错皮肤比认不出来糟糕得多。
    wsFire({
      uri: '/lol-gameflow/v1/session',
      eventType: 'Update',
      data: {
        phase: 'InProgress',
        gameData: {
          teamOne: [
            { championId: 64, puuid: 'ally-puuid', lastSelectedSkinIndex: 0 },
            { championId: 64, puuid: 'puuid-1', teamOwner: true, lastSelectedSkinIndex: 7 }
          ]
        }
      }
    });
    await flush();

    wsFire({
      uri: '/lol-gameflow/v1/session',
      eventType: 'Update',
      data: { phase: 'PreEndOfGame' }
    });
    await flush();

    expect(settlements).toHaveLength(1);
    // 认不出具体哪款皮肤 → 退到这个英雄的默认皮肤(来源标清楚,界面上会说一句)
    expect(settlements[0].usedSkin.riotSkinId).toBe(64000);
    expect(settlements[0].usedSkin.source).toBe('champion-default');
    poller.stop();
  });

  it('英雄编号跟着「选中记录」走 —— 队伍里第一个人的编号可能是队友的', async () => {
    const poller = new MatchPoller();
    const settlements: LocalSettlement[] = [];
    poller.subscribeSettlement((s) => settlements.push(s));

    poller.start();
    await poller.refreshNow();
    await flush();
    settlements.length = 0;

    // 队伍条目里没有「我」(没有 teamOwner、puuid 也对不上)——
    // 宽松值是队伍里第一个人的编号 999,那是**队友**。
    // 真正能认出「我」的是选中记录里 puuid 对上那条:英雄 64、皮肤序号 7。
    wsFire({
      uri: '/lol-gameflow/v1/session',
      eventType: 'Update',
      data: {
        phase: 'InProgress',
        gameData: {
          teamOne: [{ championId: 999, puuid: 'ally-puuid', lastSelectedSkinIndex: 0 }],
          playerChampionSelections: [{ championId: 64, puuid: 'puuid-1', selectedSkinIndex: 7 }]
        }
      }
    });
    await flush();

    wsFire({
      uri: '/lol-gameflow/v1/session',
      eventType: 'Update',
      data: { phase: 'PreEndOfGame' }
    });
    await flush();

    expect(settlements).toHaveLength(1);
    expect(settlements[0].championId).toBe(64);
    expect(settlements[0].championVerified).toBe(true);
    expect(settlements[0].championName).toBe('盲僧');
    expect(settlements[0].usedSkin.riotSkinId).toBe(64007);
    poller.stop();
  });

  it('认不准「我」是谁 → 不写英雄名,也不拿队友的英雄去取默认皮肤', async () => {
    const poller = new MatchPoller();
    const settlements: LocalSettlement[] = [];
    poller.subscribeSettlement((s) => settlements.push(s));

    poller.start();
    await flush();
    settlements.length = 0;

    // 只有队友的条目,没有「我」—— 宽松值 999 是队友的英雄。
    wsFire({
      uri: '/lol-gameflow/v1/session',
      eventType: 'Update',
      data: {
        phase: 'InProgress',
        gameData: {
          teamOne: [{ championId: 999, puuid: 'ally-puuid', lastSelectedSkinIndex: 0 }]
        }
      }
    });
    await flush();

    wsFire({
      uri: '/lol-gameflow/v1/session',
      eventType: 'Update',
      data: { phase: 'PreEndOfGame' }
    });
    await flush();

    expect(settlements).toHaveLength(1);
    expect(settlements[0].championVerified).toBe(false);
    // 认不准就不写名字 —— 写上去就是把队友的英雄摆在这一局上
    expect(settlements[0].championName).toBe('');
    // 也不能拿队友的英雄去取默认皮肤
    expect(settlements[0].usedSkin.riotSkinId).toBe(0);
    poller.stop();
  });

  it('结算画面上 Live Client 还开着 → 局中就把皮肤问出来', async () => {
    const poller = new MatchPoller();
    const settlements: LocalSettlement[] = [];
    poller.subscribeSettlement((s) => settlements.push(s));

    poller.start();
    // 先问一次召唤师 —— 快照里得有 puuid,「我」全靠它认
    await poller.refreshNow();
    await flush();
    settlements.length = 0;

    // 局中:队伍条目里 puuid 对上 → 英雄编号认准了(893 = 阿萝拉)
    wsFire({
      uri: '/lol-gameflow/v1/session',
      eventType: 'Update',
      data: {
        phase: 'InProgress',
        gameData: {
          teamOne: [{ championId: 893, puuid: 'puuid-1', lastSelectedSkinIndex: 0 }]
        }
      }
    });
    await flush();

    // 结算:事件流里没有「选中记录」→ 皮肤停在「这个英雄的默认皮肤」
    wsFire({
      uri: '/lol-gameflow/v1/session',
      eventType: 'Update',
      data: { phase: 'PreEndOfGame' }
    });
    await flush();

    expect(settlements).toHaveLength(1);
    expect(settlements[0].usedSkin.riotSkinId).toBe(893000);
    expect(settlements[0].usedSkin.source).toBe('champion-default');

    // 结算画面上 2999 还开着 → 轮询走 in_game 分支,常规补齐段跑不到。
    // 但客户端的会话里带着「选中记录」—— 皮肤得在这儿问出来。
    gameflowMock.mockResolvedValue({
      phase: 'PreEndOfGame',
      gameData: {
        gameId: 401197993047,
        playerChampionSelections: [{ championId: 893, puuid: 'puuid-1', selectedSkinIndex: 1 }]
      }
    });
    liveMock.mockResolvedValue({
      summonerName: '测试召唤师',
      currentGold: 500,
      gameTime: 300,
      gameMode: 'CLASSIC'
    });

    await poller.refreshNow();
    await flush();

    expect(settlements.length).toBeGreaterThan(1);
    const latest = settlements[settlements.length - 1];
    expect(latest.usedSkin.riotSkinId).toBe(893001);
    expect(latest.usedSkin.source).toBe('gameflow-selection');
    poller.stop();
  });

  it('局中就把这局的皮肤记下来 → 结算那一刻会话没了也照样认得出来', async () => {
    const poller = new MatchPoller();
    const settlements: LocalSettlement[] = [];
    poller.subscribeSettlement((s) => settlements.push(s));

    poller.start();
    await poller.refreshNow();
    await flush();
    settlements.length = 0;

    // 局中:客户端的会话里带着「选中记录」—— 皮肤序号 1
    gameflowMock.mockResolvedValue({
      phase: 'InProgress',
      gameData: {
        gameId: 401197993047,
        playerChampionSelections: [{ championId: 893, puuid: 'puuid-1', selectedSkinIndex: 1 }]
      }
    });
    liveMock.mockResolvedValue({
      summonerName: '测试召唤师',
      currentGold: 500,
      gameTime: 300,
      gameMode: 'CLASSIC'
    });
    wsFire({
      uri: '/lol-gameflow/v1/session',
      eventType: 'Update',
      data: {
        phase: 'InProgress',
        gameData: { teamOne: [{ championId: 893, puuid: 'puuid-1', lastSelectedSkinIndex: 0 }] }
      }
    });
    await flush();
    await poller.refreshNow();
    await flush();

    // 结算那一刻客户端把会话清掉了 —— 皮肤靠**局中**记下来的那份
    gameflowMock.mockResolvedValue(null);
    wsFire({
      uri: '/lol-gameflow/v1/session',
      eventType: 'Update',
      data: { phase: 'PreEndOfGame' }
    });
    await flush();

    expect(settlements).toHaveLength(1);
    expect(settlements[0].usedSkin.riotSkinId).toBe(893001);
    expect(settlements[0].usedSkin.source).toBe('gameflow-selection');
    poller.stop();
  });

  it('选中记录到 EndOfGame 才冒出来 → 那一格也得抓到', async () => {
    const poller = new MatchPoller();
    const settlements: LocalSettlement[] = [];
    poller.subscribeSettlement((s) => settlements.push(s));

    poller.start();
    await poller.refreshNow();
    await flush();
    settlements.length = 0;

    // 局中:队伍条目认得出英雄,但客户端还没把「选中记录」端上来
    gameflowMock.mockResolvedValue({
      phase: 'InProgress',
      gameData: { gameId: 401197993047, teamOne: [{ championId: 893, puuid: 'puuid-1' }] }
    });
    liveMock.mockResolvedValue({
      summonerName: '测试召唤师',
      currentGold: 500,
      gameTime: 300,
      gameMode: 'CLASSIC'
    });
    wsFire({
      uri: '/lol-gameflow/v1/session',
      eventType: 'Update',
      data: {
        phase: 'InProgress',
        gameData: { teamOne: [{ championId: 893, puuid: 'puuid-1', lastSelectedSkinIndex: 0 }] }
      }
    });
    await flush();

    // 结算刚出来(PreEndOfGame):选中记录还读不到 → 先退到默认皮肤
    wsFire({
      uri: '/lol-gameflow/v1/session',
      eventType: 'Update',
      data: { phase: 'PreEndOfGame' }
    });
    await flush();
    expect(settlements).toHaveLength(1);
    expect(settlements[0].usedSkin.source).toBe('champion-default');

    // 到了 EndOfGame,客户端才把选中记录补上 —— 这一格必须抓到
    gameflowMock.mockResolvedValue({
      phase: 'EndOfGame',
      gameData: {
        gameId: 401197993047,
        playerChampionSelections: [{ championId: 893, puuid: 'puuid-1', selectedSkinIndex: 1 }]
      }
    });
    wsFire({
      uri: '/lol-gameflow/v1/session',
      eventType: 'Update',
      data: { phase: 'EndOfGame' }
    });
    await flush();
    await flush();

    const latest = settlements[settlements.length - 1];
    expect(latest.usedSkin.riotSkinId).toBe(893001);
    expect(latest.usedSkin.source).toBe('gameflow-selection');
    poller.stop();
  });

  it('应用刚启动、客户端停在结算画面上 → 不产生结算(没打过这一局)', async () => {
    // champSelectMock 默认就是 null,currentChampionId 拿不到,lastLive 也是 null
    const poller = new MatchPoller();
    const settlements: LocalSettlement[] = [];
    poller.subscribeSettlement((s) => settlements.push(s));

    poller.start();
    await flush();

    wsFire({ uri: '/lol-gameflow/v1/session', eventType: 'Update', data: { phase: 'PostGame' } });
    await flush();

    expect(settlements).toHaveLength(0);
    poller.stop();
  });
});
