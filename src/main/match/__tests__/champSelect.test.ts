import { describe, expect, it } from 'vitest';
import type { AxiosInstance } from 'axios';
import {
  getChampSelectSession,
  parseChampSelectMembers,
  parseChampSelectSession
} from '../champSelect';
import type { StaticData } from '../staticData';

const staticData: StaticData = {
  version: '14.1.1',
  champions: new Map([
    [1, { name: '安妮', iconUrl: 'https://cdn/annie.png' }],
    [64, { name: '李青', iconUrl: 'https://cdn/lee.png' }]
  ]),
  items: new Map(),
  runes: new Map(),
  skinsByChampion: new Map(),
  skins: new Map(),
  chromaBaseSkinIds: new Map(),
  chromaNames: new Map()
};

describe('parseChampSelectMembers', () => {
  it('中文名取静态数据,头像地址按 id 拼', () => {
    const members = parseChampSelectMembers(
      [{ championId: 1, assignedPosition: 'MIDDLE', cellId: 3, summonerId: 111 }],
      staticData
    );
    expect(members).toEqual([
      {
        championId: 1,
        championName: '安妮',
        championIconUrl: 'lcuicon://champion/1.png',
        assignedPosition: 'MIDDLE',
        cellId: 3,
        skinId: 0,
        selectedSkinId: -1,
        summonerId: 111,
        puuid: '',
        displayName: '',
        tagLine: '',
        summonerLevel: 0,
        profileIconId: 0,
        rankedDisplay: ''
      }
    ]);
  });

  it('国服选人会话的 selectedSkinId 也认 —— 缺字段是 -1,不是 0', () => {
    const members = parseChampSelectMembers(
      [{ championId: 1, cellId: 1, selectedSkinId: 5 }, { championId: 64, cellId: 2 }],
      staticData
    );
    expect(members[0].selectedSkinId).toBe(5);
    // 0 是有意义的值(默认皮肤),所以「没给」必须跟 0 分开
    expect(members[1].selectedSkinId).toBe(-1);
  });

  it('puuid 和 playerId 都认 —— 老客户端用 playerId 当召唤师 ID', () => {
    const members = parseChampSelectMembers(
      [{ puuid: 'puuid-1', playerId: 222, cellId: 1 }],
      staticData
    );
    expect(members[0].puuid).toBe('puuid-1');
    expect(members[0].summonerId).toBe(222);
  });

  it('静态数据里没有的英雄退回 #id,头像地址照样按 id 拼', () => {
    const members = parseChampSelectMembers([{ championId: 999 }], staticData);
    expect(members[0].championName).toBe('#999');
    expect(members[0].championIconUrl).toBe('lcuicon://champion/999.png');
  });

  it('非数组输入返回空数组', () => {
    expect(parseChampSelectMembers({}, staticData)).toEqual([]);
  });
});

describe('parseChampSelectSession', () => {
  const raw = {
    localPlayerCellId: 4,
    myTeam: [
      { championId: 64, assignedPosition: 'JUNGLE', cellId: 4, summonerId: 222 },
      { championId: 1, assignedPosition: 'MIDDLE', cellId: 5, summonerId: 333 }
    ],
    theirTeam: [{ championId: 1, assignedPosition: 'TOP', cellId: 0, summonerId: 999 }],
    bans: { myTeamBans: [64, 0], theirTeamBans: [1] }
  };

  it('通过 summonerId 认出「我」', () => {
    const session = parseChampSelectSession(raw, staticData, 222);
    expect(session?.myChampionId).toBe(64);
    expect(session?.myRole).toBe('JUNGLE');
    expect(session?.myCellId).toBe(4);
  });

  it('summonerId 对不上时退回 localPlayerCellId', () => {
    const session = parseChampSelectSession(raw, staticData, -1);
    expect(session?.myChampionId).toBe(64);
    expect(session?.myCellId).toBe(4);
  });

  it('禁用英雄带出名字,并过滤掉 0', () => {
    const session = parseChampSelectSession(raw, staticData, 222);
    expect(session?.bannedChampions.map((c) => c.championId)).toEqual([64, 1]);
    expect(session?.bannedChampions[0].championName).toBe('李青');
  });

  it('两边都没人时返回 null', () => {
    expect(parseChampSelectSession({ myTeam: [], theirTeam: [] }, staticData, 1)).toBeNull();
  });

  it('非对象输入返回 null', () => {
    expect(parseChampSelectSession(null, staticData, 1)).toBeNull();
  });

  it('puuid 对上就是「我」', () => {
    const withPuuid = {
      localPlayerCellId: -1,
      myTeam: [{ puuid: 'puuid-mine', cellId: 2, championId: 1 }],
      theirTeam: []
    };
    const session = parseChampSelectSession(withPuuid, staticData, -1, 'puuid-mine');
    expect(session?.myCellId).toBe(2);
    expect(session?.myChampionId).toBe(1);
    // 无 actions(如大乱斗)时选出英雄即视为已锁定
    expect(session?.myChampionLocked).toBe(true);
  });

  it('征召模式按 actions 里的 pick completed 判断英雄是否已锁定', () => {
    const hovering = {
      localPlayerCellId: 2,
      myTeam: [{ cellId: 2, championId: 1 }],
      theirTeam: [],
      actions: [[{ actorCellId: 2, type: 'pick', completed: false }]]
    };
    expect(parseChampSelectSession(hovering, staticData, -1)?.myChampionLocked).toBe(false);

    const locked = {
      localPlayerCellId: 2,
      myTeam: [{ cellId: 2, championId: 1 }],
      theirTeam: [],
      actions: [[{ actorCellId: 2, type: 'pick', completed: true }]]
    };
    expect(parseChampSelectSession(locked, staticData, -1)?.myChampionLocked).toBe(true);
  });
});

describe('getChampSelectSession', () => {
  function fakeClient(handlers: Record<string, unknown>): AxiosInstance {
    return {
      get: (url: string) => {
        if (!(url in handlers)) {
          const error = new Error(`404 ${url}`) as Error & { response?: { status: number } };
          error.response = { status: 404 };
          return Promise.reject(error);
        }
        return Promise.resolve({ data: handlers[url] });
      }
    } as unknown as AxiosInstance;
  }

  it('选人会话里没有 puuid 时,用资料接口查到的补上', async () => {
    const client = fakeClient({
      '/lol-champ-select/v1/session': {
        localPlayerCellId: -1,
        myTeam: [{ championId: 1, cellId: 0, summonerId: 17785561676 }],
        theirTeam: []
      },
      '/lol-summoner/v1/summoners/17785561676': {
        gameName: '甲',
        summonerLevel: 100,
        puuid: 'puuid-from-profile'
      }
    });

    const session = await getChampSelectSession(client, staticData, -1, '');

    expect(session?.myTeam[0].puuid).toBe('puuid-from-profile');
    expect(session?.myTeam[0].displayName).toBe('甲');
  });
});
