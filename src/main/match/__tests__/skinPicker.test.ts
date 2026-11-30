import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AxiosInstance } from 'axios';
import type { MatchSnapshot } from '../../../shared/match';
import {
  pickBestSkinItem,
  sortAndMarkSkinPickerItems,
  type SkinPickerItem
} from '../../../shared/skinPicker';

const mocks = vi.hoisted(() => ({
  resolveLcuAuth: vi.fn(),
  createLcuClient: vi.fn(),
  getInventoryOwnedSkinIds: vi.fn(),
  getStoredUserId: vi.fn(),
  fetchCatalogSkinsByChampion: vi.fn(),
  fetchMyRatings: vi.fn(),
  fetchSkinRatingStatsBatch: vi.fn(),
  fetchSkinTopComment: vi.fn(),
  readSkinPickerPrefs: vi.fn(() => ({ autoEquipBest: false })),
  writeSkinPickerPrefs: vi.fn((p: { autoEquipBest?: boolean }) => ({
    autoEquipBest: Boolean(p.autoEquipBest)
  }))
}));

vi.mock('../../lcu', () => ({
  resolveLcuAuth: mocks.resolveLcuAuth,
  createLcuClient: mocks.createLcuClient,
  getInventoryOwnedSkinIds: mocks.getInventoryOwnedSkinIds
}));

vi.mock('../../auth', () => ({
  getStoredUserId: mocks.getStoredUserId
}));

vi.mock('../../catalog', () => ({
  fetchCatalogSkinsByChampion: mocks.fetchCatalogSkinsByChampion
}));

vi.mock('../../rating', () => ({
  fetchMyRatings: mocks.fetchMyRatings,
  fetchSkinRatingStatsBatch: mocks.fetchSkinRatingStatsBatch,
  fetchSkinTopComment: mocks.fetchSkinTopComment
}));

vi.mock('../../skinPickerState', () => ({
  readSkinPickerPrefs: mocks.readSkinPickerPrefs,
  writeSkinPickerPrefs: mocks.writeSkinPickerPrefs
}));

import {
  buildSkinPickerItems,
  parseCarouselOwnedSkins,
  resolveCurrentSelectedSkinId,
  skinPickerService
} from '../skinPicker';

function makeItem(overrides: Partial<SkinPickerItem> & { riotSkinId: number }): SkinPickerItem {
  return {
    catalogId: null,
    name: `Skin ${overrides.riotSkinId}`,
    rarity: null,
    iconUrl: null,
    splashUrl: null,
    isDefault: overrides.riotSkinId % 1000 === 0,
    selected: false,
    recommended: false,
    avgScore: null,
    totalCount: 0,
    avgHandFeel: null,
    avgArtwork: null,
    avgModel: null,
    avgMockery: null,
    myAvgScore: null,
    ...overrides
  };
}

function makeChampSelectSnapshot(opts: {
  championId: number;
  locked: boolean;
  selectedSkinId?: number;
  state?: MatchSnapshot['state'];
}): MatchSnapshot {
  return {
    state: opts.state ?? 'champ_select',
    summoner: null,
    live: null,
    champSelect:
      (opts.state ?? 'champ_select') === 'champ_select'
        ? {
            myTeam: [
              {
                championId: opts.championId,
                championName: '阿狸',
                championIconUrl: 'lcuicon://champion/103.png',
                assignedPosition: 'MIDDLE',
                cellId: 1,
                skinId: opts.selectedSkinId ?? 0,
                selectedSkinId: opts.selectedSkinId ?? -1,
                summonerId: 100,
                puuid: 'p1',
                displayName: 'Me',
                tagLine: '1234',
                summonerLevel: 100,
                profileIconId: 1,
                rankedDisplay: ''
              }
            ],
            theirTeam: [],
            myRole: 'MIDDLE',
            myChampionId: opts.championId,
            myChampionLocked: opts.locked,
            mySkinId: opts.selectedSkinId ?? 0,
            mySelectedSkinId: opts.selectedSkinId ?? -1,
            myCellId: 1,
            bannedChampions: []
          }
        : null,
    ranked: [],
    recent: null,
    mastery: [],
    rankedSource: null,
    wsStatus: 'connected',
    lastError: null,
    updatedAt: Date.now()
  };
}

describe('sortAndMarkSkinPickerItems', () => {
  it('sorts owned skins by community avgScore desc, then count desc, and marks top skin recommended', () => {
    const sorted = sortAndMarkSkinPickerItems([
      makeItem({ riotSkinId: 103000, isDefault: true, avgScore: 3.0, totalCount: 5 }),
      makeItem({ riotSkinId: 103001, avgScore: 4.2, totalCount: 10 }),
      makeItem({ riotSkinId: 103002, avgScore: 4.8, totalCount: 4 }),
      makeItem({ riotSkinId: 103003, avgScore: 4.2, totalCount: 30 }),
      makeItem({ riotSkinId: 103004, avgScore: null, totalCount: 0 })
    ]);

    expect(sorted.map((s) => s.riotSkinId)).toEqual([103002, 103003, 103001, 103000, 103004]);
    expect(sorted[0].recommended).toBe(true);
    expect(sorted.slice(1).every((s) => !s.recommended)).toBe(true);
  });

  it('does not recommend when user only owns the unrated default skin', () => {
    const sorted = sortAndMarkSkinPickerItems([makeItem({ riotSkinId: 103000, isDefault: true })]);
    expect(sorted[0].recommended).toBe(false);
    expect(pickBestSkinItem(sorted)).toBeNull();
  });

  it('recommends first non-default owned skin when no skin has community ratings', () => {
    const sorted = sortAndMarkSkinPickerItems([
      makeItem({ riotSkinId: 103000, isDefault: true }),
      makeItem({ riotSkinId: 103005, myAvgScore: 4.5 }),
      makeItem({ riotSkinId: 103002 })
    ]);
    expect(sorted.map((s) => s.riotSkinId)).toEqual([103005, 103002, 103000]);
    expect(sorted[0].recommended).toBe(true);
  });
});

describe('parseCarouselOwnedSkins & helpers', () => {
  it('filters disabled, unowned, and chroma entries while keeping owned and base skins', () => {
    const parsed = parseCarouselOwnedSkins(
      [
        { id: 103000, name: '九尾妖狐', isBase: true, ownership: { owned: true } },
        { id: 103001, name: '高丽风情', isBase: false, unlocked: true, ownership: { owned: true } },
        { id: 103002, name: '未拥有', isBase: false, unlocked: false, ownership: { owned: false } },
        { id: 103003, name: '禁用款', disabled: true, unlocked: true, ownership: { owned: true } },
        { id: 103004, name: '炫彩', parentSkinId: 103001, unlocked: true },
        { id: 103005, name: '大乱斗骰子', unlocked: true, ownership: { owned: false } }
      ],
      103
    );

    expect(parsed.map((p) => p.riotSkinId)).toEqual([103000, 103001, 103005]);
  });

  it('resolves both full riotSkinId and CN skin index in champ select session', () => {
    const owned = new Set([103000, 103001, 103007]);
    const baseSession = makeChampSelectSnapshot({ championId: 103, locked: true }).champSelect!;

    expect(
      resolveCurrentSelectedSkinId({ ...baseSession, mySkinId: 103007, mySelectedSkinId: -1 }, owned)
    ).toBe(103007);
    expect(
      resolveCurrentSelectedSkinId({ ...baseSession, mySkinId: 0, mySelectedSkinId: 7 }, owned)
    ).toBe(103007);
    expect(
      resolveCurrentSelectedSkinId({ ...baseSession, mySkinId: 0, mySelectedSkinId: 103001 }, owned)
    ).toBe(103001);
  });

  it('merges catalog, stats, and personal rating averages cleanly', () => {
    const items = buildSkinPickerItems(
      [
        { riotSkinId: 103000, name: '默认', isDefault: true },
        { riotSkinId: 103007, name: '星之守护者', isDefault: false }
      ],
      [
        {
          id: 501,
          skinId: 103007,
          heroId: 10,
          heroName: '阿狸',
          name: '星之守护者 阿狸',
          nameEn: 'Star Guardian Ahri',
          rarity: '传说',
          priceRp: 9900,
          splashUrl: 'https://img/s.jpg',
          iconUrl: 'https://img/i.jpg'
        }
      ],
      new Map([
        [
          501,
          {
            skinId: 501,
            skinName: '星之守护者 阿狸',
            iconUrl: null,
            splashUrl: null,
            rarity: '传说',
            totalCount: 40,
            avgScore: 4.7,
            avgHandFeel: 4.8,
            avgArtwork: 4.9,
            avgModel: 4.6,
            avgMockery: 4.2
          }
        ]
      ]),
      new Map([[501, { skinId: 501, handFeel: 5, artwork: 5, model: 4, mockery: 4, content: null }]]),
      103007
    );

    expect(items[0].riotSkinId).toBe(103007);
    expect(items[0].recommended).toBe(true);
    expect(items[0].selected).toBe(true);
    expect(items[0].myAvgScore).toBe(4.5);
    expect(items[0].avgScore).toBe(4.7);
  });
});

describe('skinPickerService', () => {
  let mockClient: { get: ReturnType<typeof vi.fn>; patch: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    vi.clearAllMocks();
    skinPickerService._resetForTest();
    mockClient = {
      get: vi.fn().mockResolvedValue({
        data: [
          { id: 103000, name: '九尾妖狐', isBase: true, ownership: { owned: true } },
          { id: 103001, name: '高丽风情', isBase: false, ownership: { owned: true } },
          { id: 103007, name: '星之守护者', isBase: false, ownership: { owned: true } }
        ]
      }),
      patch: vi.fn().mockResolvedValue({ data: {} })
    };
    mocks.resolveLcuAuth.mockResolvedValue({ port: 1234, token: 't', protocol: 'https', host: '127.0.0.1' });
    mocks.createLcuClient.mockReturnValue(mockClient as unknown as AxiosInstance);
    mocks.getStoredUserId.mockReturnValue(7);
    mocks.fetchCatalogSkinsByChampion.mockResolvedValue([
      {
        id: 501,
        skinId: 103007,
        heroId: 10,
        heroName: '阿狸',
        name: '星之守护者 阿狸',
        nameEn: null,
        rarity: '传说',
        priceRp: 9900,
        splashUrl: null,
        iconUrl: null
      },
      {
        id: 502,
        skinId: 103001,
        heroId: 10,
        heroName: '阿狸',
        name: '高丽风情 阿狸',
        nameEn: null,
        rarity: null,
        priceRp: 4500,
        splashUrl: null,
        iconUrl: null
      }
    ]);
    mocks.fetchSkinRatingStatsBatch.mockResolvedValue(
      new Map([
        [
          501,
          {
            skinId: 501,
            skinName: '星之守护者 阿狸',
            iconUrl: null,
            splashUrl: null,
            rarity: '传说',
            totalCount: 30,
            avgScore: 4.8,
            avgHandFeel: 4.9,
            avgArtwork: 4.8,
            avgModel: 4.7,
            avgMockery: 4.5
          }
        ],
        [
          502,
          {
            skinId: 502,
            skinName: '高丽风情 阿狸',
            iconUrl: null,
            splashUrl: null,
            rarity: null,
            totalCount: 10,
            avgScore: 3.5,
            avgHandFeel: 3.5,
            avgArtwork: 3.5,
            avgModel: 3.5,
            avgMockery: 3.5
          }
        ]
      ])
    );
    mocks.fetchMyRatings.mockResolvedValue([]);
    mocks.fetchSkinTopComment.mockResolvedValue('平A和Q弹道丝滑无比，手感稳居阿狸T0');
    mocks.readSkinPickerPrefs.mockReturnValue({ autoEquipBest: false });
  });

  it('loads skins on hover without popping, then pops and auto-equips best skin on lock when enabled', async () => {
    mocks.readSkinPickerPrefs.mockReturnValue({ autoEquipBest: true });
    const onLocked = vi.fn();
    skinPickerService.subscribeChampionLocked(onLocked);

    // 预选(未锁定) → 加载列表,不触发弹窗与自动装备
    skinPickerService.handleMatchSnapshot(
      makeChampSelectSnapshot({ championId: 103, locked: false, selectedSkinId: 103000 })
    );
    await vi.waitFor(() => expect(skinPickerService.getState().loading).toBe(false));

    expect(skinPickerService.getState().skins.map((s) => s.riotSkinId)).toEqual([
      103007, 103001, 103000
    ]);
    expect(onLocked).not.toHaveBeenCalled();
    expect(mockClient.patch).not.toHaveBeenCalled();

    // 锁定英雄 → 触发弹窗 + 自动装备最高分 103007(只执行一次)
    skinPickerService.handleMatchSnapshot(
      makeChampSelectSnapshot({ championId: 103, locked: true, selectedSkinId: 103000 })
    );
    await vi.waitFor(() => expect(mockClient.patch).toHaveBeenCalledTimes(1));

    expect(onLocked).toHaveBeenCalledTimes(1);
    expect(onLocked).toHaveBeenCalledWith(103);
    expect(mockClient.patch).toHaveBeenCalledWith(
      '/lol-champ-select/v1/session/my-selection',
      { selectedSkinId: 103007 },
      { timeout: 5000 }
    );
    expect(skinPickerService.getState().autoEquippedSkinId).toBe(103007);

    // 用户之后手动换了另一款皮肤,轮询再推过来不会覆盖用户手动选择
    skinPickerService.handleMatchSnapshot(
      makeChampSelectSnapshot({ championId: 103, locked: true, selectedSkinId: 103001 })
    );
    expect(onLocked).toHaveBeenCalledTimes(1);
    expect(mockClient.patch).toHaveBeenCalledTimes(1);
    expect(skinPickerService.getState().selectedSkinId).toBe(103001);
  });

  it('resets state when leaving champ select so next match triggers again', async () => {
    const onLocked = vi.fn();
    skinPickerService.subscribeChampionLocked(onLocked);

    skinPickerService.handleMatchSnapshot(makeChampSelectSnapshot({ championId: 103, locked: true }));
    await vi.waitFor(() => expect(skinPickerService.getState().loading).toBe(false));
    expect(onLocked).toHaveBeenCalledTimes(1);

    skinPickerService.handleMatchSnapshot(
      makeChampSelectSnapshot({ championId: 0, locked: false, state: 'lobby' })
    );
    expect(skinPickerService.getState().active).toBe(false);

    // 下一局选同一个英雄,照样再次弹出
    skinPickerService.handleMatchSnapshot(makeChampSelectSnapshot({ championId: 103, locked: true }));
    expect(onLocked).toHaveBeenCalledTimes(2);
  });

  it('attaches community topComment excerpt onto the #1 recommended skin only', async () => {
    skinPickerService.handleMatchSnapshot(
      makeChampSelectSnapshot({ championId: 103, locked: true, selectedSkinId: 103000 })
    );
    await vi.waitFor(() => expect(skinPickerService.getState().loading).toBe(false));

    const skins = skinPickerService.getState().skins;
    expect(mocks.fetchSkinTopComment).toHaveBeenCalledWith(501);
    expect(skins[0].riotSkinId).toBe(103007);
    expect(skins[0].topComment).toBe('平A和Q弹道丝滑无比，手感稳居阿狸T0');
    expect(skins[1].topComment).toBeUndefined();
  });

  it('equipSkin patches LCU and updates local selected state', async () => {
    skinPickerService.handleMatchSnapshot(makeChampSelectSnapshot({ championId: 103, locked: true }));
    await vi.waitFor(() => expect(skinPickerService.getState().loading).toBe(false));

    const res = await skinPickerService.equipSkin(103001);
    expect(res).toEqual({ ok: true, riotSkinId: 103001 });
    expect(skinPickerService.getState().selectedSkinId).toBe(103001);
    expect(skinPickerService.getState().skins.find((s) => s.riotSkinId === 103001)?.selected).toBe(
      true
    );
  });
});
