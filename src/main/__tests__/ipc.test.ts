import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AxiosInstance } from 'axios';
import type { DevLogLine } from '../../shared/dev';
import * as auth from '../auth';
import { syncOwnedSkins } from '../backend';
import { registerIpcHandlers } from '../ipc';

const mocks = vi.hoisted(() => {
  class MockLcuNotRunningError extends Error {
    readonly details: string[];

    constructor(message = 'League client is not running', details: string[] = []) {
      super(message);
      this.name = 'LcuNotRunningError';
      this.details = details;
    }
  }

  class MockLcuUnreachableError extends Error {
    constructor(message = 'League client is not reachable') {
      super(message);
      this.name = 'LcuUnreachableError';
    }
  }

  return {
    ipcMainHandle: vi.fn(),
    ipcRendererInvoke: vi.fn(),
    exposeInMainWorld: vi.fn(),
    getFocusedWindow: vi.fn(),
    getAllWindows: vi.fn(() => []),
    clipboardWriteText: vi.fn(),
    resolveLcuAuth: vi.fn(),
    detectLcu: vi.fn(),
    detectLcuDeep: vi.fn(),
    createLcuClient: vi.fn(),
    getCurrentSummoner: vi.fn(),
    fetchAreaId: vi.fn(),
    getInventoryOwnedSkinIds: vi.fn(),
    getStoreOwnedSkinIds: vi.fn(),
    resolveOwnedSkinIds: vi.fn(),
    LcuNotRunningError: MockLcuNotRunningError,
    LcuUnreachableError: MockLcuUnreachableError,
    redeemSyncCode: vi.fn(),
    saveToken: vi.fn(),
    getAuthStatus: vi.fn(),
    clearStoredToken: vi.fn(),
    getStoredToken: vi.fn(),
    syncOwnedSkins: vi.fn(),
    fetchCatalog: vi.fn(),
    fetchMyOwned: vi.fn(),
    fetchSkinPools: vi.fn(),
    fetchPoolSkins: vi.fn(),
    readSyncState: vi.fn(),
    writeSyncState: vi.fn(),
    matchPollerStart: vi.fn(),
    matchPollerGetSnapshot: vi.fn(),
    matchPollerRefreshNow: vi.fn(),
    matchPollerSubscribe: vi.fn(),
    matchPollerLookupPlayer: vi.fn(),
    matchPollerFetchPlayerGames: vi.fn(),
    matchPollerFetchOpponents: vi.fn(),
    matchPollerGetChampionIndex: vi.fn(),
    matchPollerGetItemIndex: vi.fn(),
    matchPollerSubscribeSettlement: vi.fn(),
    matchPollerGetSettlement: vi.fn(),
    getStoredUserId: vi.fn(),
    submitSkinRating: vi.fn(),
    fetchMyRatings: vi.fn(),
    fetchSkinRatingStats: vi.fn(),
    buildSettlementView: vi.fn(),
    fetchCatalogSkinBySkinId: vi.fn(),
    getAiStatus: vi.fn(),
    getRecommendationState: vi.fn(),
    requestRecommendation: vi.fn(),
    getLlmStatus: vi.fn(),
    saveLlmApiKey: vi.fn(),
    clearLlmApiKey: vi.fn(),
    devLoggerAttach: vi.fn(),
    devLoggerDetach: vi.fn(),
    devLoggerTakeBacklog: vi.fn((_afterSeq: number): DevLogLine[] => []),
    autoAcceptGetState: vi.fn(),
    autoAcceptSetEnabled: vi.fn(),
    autoAcceptSetDelay: vi.fn(),
    writeAutoAcceptPrefs: vi.fn(),
    fetchRegionUsers: vi.fn(),
    fetchMatchProfile: vi.fn(),
    lobbyOnLogin: vi.fn(),
    lobbyOnLogout: vi.fn(),
    settlementWindowOpen: vi.fn(),
    settlementWindowClose: vi.fn(),
    settlementWindowGetState: vi.fn(() => ({ pinned: true, activeTab: 'settlement' })),
    settlementWindowSetActiveTab: vi.fn((tab: string) => ({ pinned: true, activeTab: tab })),
    settlementWindowSetPinned: vi.fn((pinned: boolean) => ({ pinned, activeTab: 'settlement' })),
    settlementWindowSetCollapsed: vi.fn((collapsed: boolean) => ({
      pinned: true,
      activeTab: 'lobby-prep',
      collapsed
    })),
    settlementWindowMoveOrb: vi.fn(),
    settlementWindowSnapOrb: vi.fn(),
    settlementWindowHandle: vi.fn(),
    settlementWindowHandleChampionLocked: vi.fn(),
    settlementWindowHandleMatchState: vi.fn(),
    settlementWindowHandleMatchSnapshot: vi.fn(),
    settlementWindowIsWindow: vi.fn((_w?: unknown) => false),
    skinPickerGetState: vi.fn(() => ({ active: false, skins: [] })),
    skinPickerRefresh: vi.fn(),
    skinPickerEquip: vi.fn(),
    skinPickerGetPrefs: vi.fn(() => ({ autoEquipBest: false })),
    skinPickerSetPrefs: vi.fn((p: { autoEquipBest?: boolean }) => ({
      autoEquipBest: Boolean(p.autoEquipBest)
    })),
    skinPickerSubscribe: vi.fn(() => () => undefined),
    skinPickerSubscribeChampionLocked: vi.fn(() => () => undefined),
    skinPickerHandleMatchSnapshot: vi.fn(),
    skinPickerInvalidateMyRatings: vi.fn()
  };
});

vi.mock('electron', () => ({
  ipcMain: { handle: mocks.ipcMainHandle },
  // preload 的 onSettlement / onDevLog 要用 on / removeListener
  ipcRenderer: {
    invoke: mocks.ipcRendererInvoke,
    on: vi.fn(),
    removeListener: vi.fn()
  },
  contextBridge: { exposeInMainWorld: mocks.exposeInMainWorld },
  BrowserWindow: {
    getFocusedWindow: mocks.getFocusedWindow,
    getAllWindows: mocks.getAllWindows
  },
  clipboard: { writeText: mocks.clipboardWriteText },
  // 系统通知 —— isSupported 返回 false,测试里不发通知
  Notification: { isSupported: vi.fn(() => false) },
  // 大厅的本地设置要读 userData
  app: { getPath: vi.fn(() => process.cwd()) }
}));

vi.mock('../lcu', () => ({
  resolveLcuAuth: mocks.resolveLcuAuth,
  detectLcu: mocks.detectLcu,
  detectLcuDeep: mocks.detectLcuDeep,
  createLcuClient: mocks.createLcuClient,
  getCurrentSummoner: mocks.getCurrentSummoner,
  fetchAreaId: mocks.fetchAreaId,
  getInventoryOwnedSkinIds: mocks.getInventoryOwnedSkinIds,
  getStoreOwnedSkinIds: mocks.getStoreOwnedSkinIds,
  LcuNotRunningError: mocks.LcuNotRunningError,
  LcuUnreachableError: mocks.LcuUnreachableError
}));

vi.mock('../owned', () => ({
  resolveOwnedSkinIds: mocks.resolveOwnedSkinIds
}));

vi.mock('../auth', () => ({
  redeemSyncCode: mocks.redeemSyncCode,
  saveToken: mocks.saveToken,
  getAuthStatus: mocks.getAuthStatus,
  clearStoredToken: mocks.clearStoredToken,
  getStoredToken: mocks.getStoredToken,
  getStoredUserId: mocks.getStoredUserId
}));

// 只替换真正打网络的 syncOwnedSkins；shouldSkipSync / minIntervalFor 是纯函数，
// 必须留真实实现，否则节流逻辑等于没被测到。
vi.mock('../backend', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../backend')>();
  return { ...actual, syncOwnedSkins: mocks.syncOwnedSkins };
});

vi.mock('../catalog', () => ({
  fetchCatalog: mocks.fetchCatalog,
  fetchMyOwned: mocks.fetchMyOwned,
  fetchSkinPools: mocks.fetchSkinPools,
  fetchPoolSkins: mocks.fetchPoolSkins,
  fetchCatalogSkinBySkinId: mocks.fetchCatalogSkinBySkinId
}));

vi.mock('../regionUsers', () => ({
  fetchRegionUsers: mocks.fetchRegionUsers
}));

// 读段位/位置要连游戏客户端,单测里换掉。
vi.mock('../match/positionStats', () => ({
  fetchMatchProfile: mocks.fetchMatchProfile
}));

vi.mock('../rating', () => ({
  submitSkinRating: mocks.submitSkinRating,
  fetchMyRatings: mocks.fetchMyRatings,
  fetchSkinRatingStats: mocks.fetchSkinRatingStats
}));

vi.mock('../match/settlement', () => ({
  buildSettlementView: mocks.buildSettlementView
}));

vi.mock('../syncState', () => ({
  readSyncState: mocks.readSyncState,
  writeSyncState: mocks.writeSyncState
}));

// 轮询器会去真的连 LCU / 拉 DDragon,单测里必须换掉。
vi.mock('../match/poller', () => ({
  matchPoller: {
    start: mocks.matchPollerStart,
    stop: vi.fn(),
    getSnapshot: mocks.matchPollerGetSnapshot,
    refreshNow: mocks.matchPollerRefreshNow,
    subscribe: mocks.matchPollerSubscribe,
    lookupPlayer: mocks.matchPollerLookupPlayer,
    fetchPlayerGames: mocks.matchPollerFetchPlayerGames,
    fetchOpponents: mocks.matchPollerFetchOpponents,
    getChampionIndex: mocks.matchPollerGetChampionIndex,
    getItemIndex: mocks.matchPollerGetItemIndex,
    subscribeSettlement: mocks.matchPollerSubscribeSettlement,
    getSettlement: mocks.matchPollerGetSettlement
  }
}));

vi.mock('../match/recommendationService', () => ({
  getAiStatus: mocks.getAiStatus,
  getRecommendationState: mocks.getRecommendationState,
  requestRecommendation: mocks.requestRecommendation
}));

vi.mock('../llm', () => ({
  getLlmStatus: mocks.getLlmStatus,
  saveLlmApiKey: mocks.saveLlmApiKey,
  clearLlmApiKey: mocks.clearLlmApiKey
}));

vi.mock('../devLogger', () => ({
  attachConsole: mocks.devLoggerAttach,
  detachConsole: mocks.devLoggerDetach,
  takeConsoleBacklog: mocks.devLoggerTakeBacklog
}));

// 自动接受服务会真的去连 LCU,单测里换掉。
vi.mock('../match/autoAccept', () => ({
  autoAcceptService: {
    getState: mocks.autoAcceptGetState,
    setEnabled: mocks.autoAcceptSetEnabled,
    setDelay: mocks.autoAcceptSetDelay
  }
}));

vi.mock('../autoAcceptState', () => ({
  writeAutoAcceptPrefs: mocks.writeAutoAcceptPrefs
}));

// 大厅服务会真的去连后端,单测里必须换掉。
vi.mock('../lobby/service', () => ({
  lobbyService: {
    start: vi.fn(),
    stop: vi.fn(),
    getState: vi.fn(() => ({
      status: 'disconnected',
      degraded: false,
      publicVisible: true,
      snapshot: null,
      messages: [],
      error: null
    })),
    setPublicVisible: vi.fn(),
    say: vi.fn(() => ({ ok: true })),
    deleteMessage: vi.fn(async () => ({ ok: true })),
    invite: vi.fn(),
    playerProfile: vi.fn(),
    onLogin: mocks.lobbyOnLogin,
    onLogout: mocks.lobbyOnLogout
  }
}));

// 局末结算副窗口会真的 new BrowserWindow,单测里换掉。
vi.mock('../settlementWindow', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../settlementWindow')>();
  return {
    hasChampSelectPicks: actual.hasChampSelectPicks,
    isLoadingPhaseSnapshot: actual.isLoadingPhaseSnapshot,
    settlementWindow: {
      open: mocks.settlementWindowOpen,
      close: mocks.settlementWindowClose,
      getState: mocks.settlementWindowGetState,
      setActiveTab: mocks.settlementWindowSetActiveTab,
      setPinned: mocks.settlementWindowSetPinned,
      setCollapsed: mocks.settlementWindowSetCollapsed,
      moveOrb: mocks.settlementWindowMoveOrb,
      snapOrbToEdge: mocks.settlementWindowSnapOrb,
      handleSettlement: mocks.settlementWindowHandle,
      handleChampionLocked: mocks.settlementWindowHandleChampionLocked,
      handleMatchState: mocks.settlementWindowHandleMatchState,
      handleMatchSnapshot: mocks.settlementWindowHandleMatchSnapshot,
      isWindow: mocks.settlementWindowIsWindow
    }
  };
});

vi.mock('../match/skinPicker', () => ({
  skinPickerService: {
    getState: mocks.skinPickerGetState,
    refresh: mocks.skinPickerRefresh,
    equipSkin: mocks.skinPickerEquip,
    getPrefs: mocks.skinPickerGetPrefs,
    setPrefs: mocks.skinPickerSetPrefs,
    subscribe: mocks.skinPickerSubscribe,
    subscribeChampionLocked: mocks.skinPickerSubscribeChampionLocked,
    handleMatchSnapshot: mocks.skinPickerHandleMatchSnapshot,
    invalidateMyRatingsCache: mocks.skinPickerInvalidateMyRatings
  }
}));

// Importing the preload module is itself the behavior under test: it exposes the bridge.
await import('../../preload/index');

type Handler = (...args: unknown[]) => Promise<unknown>;

type ExposedApi = {
  checkLcu: () => unknown;
  fetchSkins: () => unknown;
  redeemCode: (code: string) => unknown;
  logout: () => unknown;
  getAuthStatus: () => unknown;
  sync: (payload: { puuid: string; summonerName: string; ownedSkinIds: number[] }) => unknown;
  fetchCatalog: () => unknown;
  fetchMyOwned: () => unknown;
  fetchSkinPools: () => unknown;
  fetchPoolSkins: (poolCode: string) => unknown;
  openDevTools: () => unknown;
  copyText: (text: string) => unknown;
  attachConsole: (afterSeq?: number) => unknown;
  detachConsole: () => unknown;
  getAutoAccept: () => unknown;
  setAutoAccept: (enabled: boolean) => unknown;
  setAutoAcceptDelay: (delaySeconds: number) => unknown;
  fetchMyRatings: () => unknown;
  fetchSkinRatingStats: (skinId: number) => unknown;
  getLobbyState: () => unknown;
  setLobbyPublic: (publicVisible: boolean) => unknown;
  sendLobbyMessage: (text: string) => unknown;
  inviteLobbyPlayer: (nickname: string, gameId: string) => unknown;
  getLobbyPlayerProfile: (query: { nickname: string; gameId: string }) => unknown;
  openSettlementWindow: () => unknown;
  closeSettlementWindow: () => unknown;
  getSettlementWindowState: () => unknown;
  setSettlementWindowPinned: (pinned: boolean) => unknown;
  setSettlementWindowCollapsed: (collapsed: boolean) => unknown;
  moveSettlementOrb: (x: number, y: number) => unknown;
  snapSettlementOrb: () => unknown;
  getSkinPickerState: () => unknown;
  refreshSkinPicker: () => unknown;
  equipSkin: (riotSkinId: number) => unknown;
  getSkinPickerPrefs: () => unknown;
  setSkinPickerPrefs: (prefs: { autoEquipBest?: boolean }) => unknown;
  getItemIndex: () => unknown;
  getAiStatus: () => unknown;
  openLlmConfig: () => unknown;
  openMainLobby: () => unknown;
  openMainSkinReview: () => unknown;
};

function handlerFor(channel: string): Handler {
  const call = mocks.ipcMainHandle.mock.calls.find(([registeredChannel]) => registeredChannel === channel);
  if (!call) throw new Error(`No handler registered for ${channel}`);
  return call[1] as Handler;
}

async function invoke(channel: string, ...args: unknown[]): Promise<unknown> {
  return handlerFor(channel)(...args);
}

describe('IPC wiring', () => {
  beforeEach(() => {
    mocks.ipcMainHandle.mockReset();
    mocks.ipcRendererInvoke.mockReset();
    mocks.resolveLcuAuth.mockReset();
    mocks.detectLcu.mockReset();
    mocks.detectLcuDeep.mockReset();
    mocks.createLcuClient.mockReset();
    mocks.getCurrentSummoner.mockReset();
    mocks.fetchAreaId.mockReset();
    mocks.getInventoryOwnedSkinIds.mockReset();
    mocks.getStoreOwnedSkinIds.mockReset();
    mocks.resolveOwnedSkinIds.mockReset();
    mocks.redeemSyncCode.mockReset();
    mocks.saveToken.mockReset();
    mocks.lobbyOnLogin.mockReset();
    mocks.lobbyOnLogout.mockReset();
    mocks.settlementWindowOpen.mockReset();
    mocks.settlementWindowClose.mockReset();
    mocks.settlementWindowGetState.mockReset();
    mocks.settlementWindowGetState.mockReturnValue({ pinned: true, activeTab: 'settlement' });
    mocks.settlementWindowSetPinned.mockReset();
    mocks.settlementWindowSetPinned.mockImplementation((pinned: boolean) => ({
      pinned,
      activeTab: 'settlement'
    }));
    mocks.settlementWindowSetCollapsed.mockReset();
    mocks.settlementWindowSetCollapsed.mockImplementation((collapsed: boolean) => ({
      pinned: true,
      activeTab: 'lobby-prep',
      collapsed
    }));
    mocks.settlementWindowMoveOrb.mockReset();
    mocks.settlementWindowSnapOrb.mockReset();
    mocks.settlementWindowHandle.mockReset();
    mocks.settlementWindowHandleChampionLocked.mockReset();
    mocks.settlementWindowHandleMatchState.mockReset();
    mocks.settlementWindowHandleMatchSnapshot.mockReset();
    mocks.settlementWindowIsWindow.mockReset();
    mocks.settlementWindowIsWindow.mockReturnValue(false);
    mocks.skinPickerGetState.mockReset();
    mocks.skinPickerGetState.mockReturnValue({ active: false, skins: [] });
    mocks.skinPickerRefresh.mockReset();
    mocks.skinPickerEquip.mockReset();
    mocks.skinPickerGetPrefs.mockReset();
    mocks.skinPickerGetPrefs.mockReturnValue({ autoEquipBest: false });
    mocks.skinPickerSetPrefs.mockReset();
    mocks.skinPickerSetPrefs.mockImplementation((p: { autoEquipBest?: boolean }) => ({
      autoEquipBest: Boolean(p.autoEquipBest)
    }));
    mocks.skinPickerSubscribe.mockReset();
    mocks.skinPickerSubscribe.mockReturnValue(() => undefined);
    mocks.skinPickerSubscribeChampionLocked.mockReset();
    mocks.skinPickerSubscribeChampionLocked.mockReturnValue(() => undefined);
    mocks.skinPickerHandleMatchSnapshot.mockReset();
    mocks.skinPickerInvalidateMyRatings.mockReset();
    mocks.getAuthStatus.mockReset();
    mocks.clearStoredToken.mockReset();
    mocks.getStoredToken.mockReset();
    mocks.syncOwnedSkins.mockReset();
    mocks.fetchCatalog.mockReset();
    mocks.fetchMyOwned.mockReset();
    mocks.fetchSkinPools.mockReset();
    mocks.fetchPoolSkins.mockReset();
    mocks.readSyncState.mockReset();
    mocks.writeSyncState.mockReset();
    mocks.matchPollerStart.mockReset();
    mocks.matchPollerGetSnapshot.mockReset();
    mocks.matchPollerRefreshNow.mockReset();
    mocks.matchPollerSubscribe.mockReset();
    mocks.matchPollerLookupPlayer.mockReset();
    mocks.matchPollerFetchPlayerGames.mockReset();
    mocks.matchPollerFetchOpponents.mockReset();
    mocks.matchPollerGetChampionIndex.mockReset();
    mocks.matchPollerGetItemIndex.mockReset();
    mocks.matchPollerSubscribeSettlement.mockReset();
    mocks.matchPollerGetSettlement.mockReset();
    mocks.getStoredUserId.mockReset();
    mocks.submitSkinRating.mockReset();
    mocks.fetchMyRatings.mockReset();
    mocks.fetchSkinRatingStats.mockReset();
    mocks.buildSettlementView.mockReset();
    mocks.fetchCatalogSkinBySkinId.mockReset();
    mocks.matchPollerSubscribeSettlement.mockReturnValue(() => undefined);
    mocks.matchPollerGetSettlement.mockReturnValue(null);
    mocks.getAiStatus.mockReset();
    mocks.getRecommendationState.mockReset();
    mocks.requestRecommendation.mockReset();
    mocks.getLlmStatus.mockReset();
    mocks.saveLlmApiKey.mockReset();
    mocks.clearLlmApiKey.mockReset();
    mocks.devLoggerAttach.mockReset();
    mocks.devLoggerDetach.mockReset();
    mocks.devLoggerTakeBacklog.mockReset();
    mocks.devLoggerTakeBacklog.mockReturnValue([]);
    mocks.autoAcceptGetState.mockReset();
    mocks.autoAcceptSetEnabled.mockReset();
    mocks.autoAcceptSetDelay.mockReset();
    mocks.writeAutoAcceptPrefs.mockReset();
    mocks.fetchRegionUsers.mockReset();
    mocks.fetchRegionUsers.mockResolvedValue({
      myZone: '艾欧尼亚',
      myZoneKnown: true,
      totalInZone: 3,
      userCount: 0,
      users: []
    });
    mocks.fetchMatchProfile.mockReset();
    mocks.fetchMatchProfile.mockResolvedValue({ ranked: [], positions: [] });
    mocks.getFocusedWindow.mockReset();
    mocks.clipboardWriteText.mockReset();
    mocks.readSyncState.mockReturnValue({ lastSyncAt: null });
    mocks.fetchAreaId.mockResolvedValue(null);
    mocks.matchPollerSubscribe.mockReturnValue(() => undefined);
    registerIpcHandlers();
  });

  it('exposes all renderer methods through contextBridge', async () => {
    const exposeCall = mocks.exposeInMainWorld.mock.calls[0];
    expect(exposeCall?.[0]).toBe('api');
    const api = exposeCall?.[1] as ExposedApi;

    api.checkLcu();
    api.fetchSkins();
    api.redeemCode('482931');
    api.logout();
    api.getAuthStatus();
    api.sync({ puuid: 'p', summonerName: 'Alice', ownedSkinIds: [1, 2] });
    api.fetchCatalog();
    api.fetchMyOwned();
    api.fetchSkinPools();
    api.fetchPoolSkins('SANYHE');
    api.openDevTools();
    api.copyText('诊断信息');
    api.attachConsole(5);
    api.detachConsole();
    api.getAutoAccept();
    api.setAutoAccept(true);
    api.setAutoAcceptDelay(5);
    api.fetchMyRatings();
    api.fetchSkinRatingStats(42);
    api.getLobbyState();
    api.setLobbyPublic(true);
    api.sendLobbyMessage('来两把');
    api.inviteLobbyPlayer('林俊杰', '18557');
    api.getLobbyPlayerProfile({ nickname: '林俊杰', gameId: '18557' });
    api.openSettlementWindow();
    api.closeSettlementWindow();
    api.getSettlementWindowState();
    api.setSettlementWindowPinned(false);
    api.setSettlementWindowCollapsed(true);
    api.moveSettlementOrb(10, 20);
    api.snapSettlementOrb();
    api.getSkinPickerState();
    api.refreshSkinPicker();
    api.equipSkin(103007);
    api.getSkinPickerPrefs();
    api.setSkinPickerPrefs({ autoEquipBest: true });
    api.getItemIndex();
    api.getAiStatus();
    api.openLlmConfig();
    api.openMainLobby();
    api.openMainSkinReview();

    expect(mocks.ipcRendererInvoke.mock.calls).toEqual([
      ['lcu:check-status'],
      ['lcu:fetch-skins'],
      ['auth:login', { code: '482931' }],
      ['auth:logout'],
      ['auth:get-status'],
      ['backend:sync', { puuid: 'p', summonerName: 'Alice', ownedSkinIds: [1, 2] }],
      ['catalog:fetch-all'],
      ['catalog:fetch-owned'],
      ['catalog:fetch-pools'],
      ['catalog:fetch-pool-skins', 'SANYHE'],
      ['dev:open-devtools'],
      ['dev:copy-text', '诊断信息'],
      ['dev:console-attach', 5],
      ['dev:console-detach'],
      ['tools:get-auto-accept'],
      ['tools:set-auto-accept', { enabled: true }],
      ['tools:set-auto-accept-delay', { delaySeconds: 5 }],
      ['rating:my-list'],
      ['rating:skin-stats', 42],
      ['lobby:get-state'],
      ['lobby:set-public', { publicVisible: true }],
      ['lobby:send', { text: '来两把' }],
      ['lobby:invite', { nickname: '林俊杰', gameId: '18557' }],
      ['lobby:player-profile', { nickname: '林俊杰', gameId: '18557' }],
      ['settlement:open'],
      ['settlement:close'],
      ['settlement:get-window-state'],
      ['settlement:set-pinned', { pinned: false }],
      ['settlement:set-collapsed', { collapsed: true }],
      ['settlement:move-orb', { x: 10, y: 20 }],
      ['settlement:snap-orb'],
      ['skin-picker:get-state'],
      ['skin-picker:refresh'],
      ['skin-picker:equip', { riotSkinId: 103007 }],
      ['skin-picker:get-prefs'],
      ['skin-picker:set-prefs', { autoEquipBest: true }],
      ['match:get-item-index'],
      ['match:get-ai-status'],
      ['llm:open-config'],
      ['lobby:open-main'],
      ['sync:open-skin-review']
    ]);
  });

  it('registers all 64 ipc channels on call to registerIpcHandlers', () => {
    expect(mocks.ipcMainHandle.mock.calls.map(([channel]) => channel)).toEqual([
      'lcu:check-status',
      'lcu:fetch-skins',
      'auth:login',
      'auth:logout',
      'auth:get-status',
      'backend:sync',
      'backend:rebind',
      'backend:binding-info',
      'catalog:fetch-all',
      'catalog:fetch-owned',
      'catalog:fetch-pools',
      'catalog:fetch-pool-skins',
      'dev:open-devtools',
      'dev:copy-text',
      'dev:console-attach',
      'dev:console-detach',
      'match:get-state',
      'match:refresh',
      'match:get-top-champions',
      'match:get-profile',
      'match:lookup-player',
      'match:fetch-player-games',
      'match:get-opponents',
      'match:get-champion-index',
      'match:get-item-index',
      'match:get-ai-status',
      'match:get-recommendation',
      'match:recommend',
      'match:get-comp-analysis',
      'match:analyze-comp',
      'guide:get-champions',
      'guide:get-tier-list',
      'guide:get-rune-catalog',
      'guide:get-champion',
      'guide:apply-runes',
      'guide:apply-spells',
      'champ-select:send-chat',
      'match:get-settlement',
      'settlement:open',
      'settlement:set-tab',
      'settlement:close',
      'settlement:get-window-state',
      'settlement:set-pinned',
      'settlement:set-collapsed',
      'settlement:move-orb',
      'settlement:snap-orb',
      'skin-picker:get-state',
      'skin-picker:refresh',
      'skin-picker:equip',
      'skin-picker:get-prefs',
      'skin-picker:set-prefs',
      'rating:submit',
      'rating:my-list',
      'rating:skin-stats',
      'llm:get-status',
      'llm:set-key',
      'llm:clear-key',
      'llm:open-config',
      'lobby:open-main',
      'sync:open-skin-review',
      'tools:get-auto-accept',
      'tools:set-auto-accept',
      'tools:set-auto-accept-delay',
      'tools:fetch-region-users',
      'lobby:get-state',
      'lobby:set-public',
      'lobby:send',
      'lobby:delete-message',
      'lobby:invite',
      'lobby:player-profile',
      'in-game-quick-chat:get-state',
      'in-game-quick-chat:update-config',
      'in-game-quick-chat:reset',
      'in-game-quick-chat:copy-slot',
      'in-game-quick-chat:record-flash',
      'in-game-quick-chat:copy-all-flash',
      'in-game-quick-chat:clear-flash'
    ]);
  });

  it('match:get-profile 从游戏客户端读段位和主玩位置', async () => {
    const client = {} as AxiosInstance;
    mocks.resolveLcuAuth.mockResolvedValue({ port: 1234 });
    mocks.createLcuClient.mockReturnValue(client);
    mocks.getCurrentSummoner.mockResolvedValue({
      displayName: '林俊杰',
      puuid: 'puuid-1',
      tagLine: '18557'
    });
    const profile = {
      ranked: [
        {
          queueType: 'RANKED_SOLO_5x5',
          tier: 'GOLD',
          division: 'II',
          leaguePoints: 40,
          wins: 10,
          losses: 8
        }
      ],
      positions: [{ position: 'mid' as const, matchCount: 7 }]
    };
    mocks.fetchMatchProfile.mockResolvedValue(profile);

    await expect(invoke('match:get-profile')).resolves.toEqual(profile);
    expect(mocks.fetchMatchProfile).toHaveBeenCalledWith(client, 'puuid-1');
  });

  it('match:get-profile 拿不到 puuid 就空着 —— 不塞假段位', async () => {
    mocks.resolveLcuAuth.mockResolvedValue({ port: 1234 });
    mocks.createLcuClient.mockReturnValue({} as AxiosInstance);
    mocks.getCurrentSummoner.mockResolvedValue({
      displayName: '林俊杰',
      puuid: '',
      tagLine: '18557'
    });

    await expect(invoke('match:get-profile')).resolves.toEqual({
      ranked: [],
      positions: []
    });
    expect(mocks.fetchMatchProfile).not.toHaveBeenCalled();
  });

  it('tools:fetch-region-users 库里认出了大区,就不用客户端现场读的那次', async () => {
    await invoke('tools:fetch-region-users');

    // 只查一次 —— 库里已经有大区了
    expect(mocks.fetchRegionUsers).toHaveBeenCalledTimes(1);
    expect(mocks.fetchRegionUsers).toHaveBeenCalledWith('', undefined, {});
  });

  it('tools:fetch-region-users 库里没有大区,拿客户端读到的大区再查一次', async () => {
    mocks.fetchRegionUsers.mockResolvedValueOnce({
      myZone: null,
      myZoneKnown: false,
      totalInZone: 0,
      userCount: 0,
      users: []
    });
    mocks.resolveLcuAuth.mockResolvedValue({ port: 1234 });
    mocks.createLcuClient.mockReturnValue({});
    mocks.fetchAreaId.mockResolvedValue(1);

    await invoke('tools:fetch-region-users');

    expect(mocks.fetchRegionUsers).toHaveBeenCalledTimes(2);
    // 第二次带上客户端读到的大区编号
    expect(mocks.fetchRegionUsers).toHaveBeenLastCalledWith('1', undefined, {});
  });

  it('tools:fetch-region-users 把匹配条件原样交给后端', async () => {
    await invoke('tools:fetch-region-users', {}, {
      positions: ['mid', 'support'],
      tierGap: 2,
      includeHigher: true,
      higherTierGap: 3
    });

    expect(mocks.fetchRegionUsers).toHaveBeenLastCalledWith('', undefined, {
      positions: ['mid', 'support'],
      tierGap: 2,
      includeHigher: true,
      higherTierGap: 3
    });
  });

  it('tools:fetch-region-users 匹配条件类型不对时抛错', async () => {
    await expect(invoke('tools:fetch-region-users', {}, { tierGap: 'wide' })).rejects.toThrow();
    await expect(invoke('tools:fetch-region-users', {}, { higherTierGap: 'wide' })).rejects.toThrow();
  });

  it('match:get-settlement 没有结算时返回 null', async () => {
    await expect(invoke('match:get-settlement')).resolves.toBeNull();
  });

  it('settlement 副窗口控制通道正确转发给 settlementWindow', async () => {
    // 大厅/空闲阶段手动打开默认落位「大厅备战」并自动展开
    await expect(invoke('settlement:open')).resolves.toEqual({ ok: true });
    expect(mocks.settlementWindowOpen).toHaveBeenCalledWith({
      focus: true,
      tab: 'lobby-prep',
      expand: true
    });

    // 支持显式指定标签页
    await expect(invoke('settlement:open', {}, 'settlement')).resolves.toEqual({ ok: true });
    expect(mocks.settlementWindowOpen).toHaveBeenLastCalledWith({
      focus: true,
      tab: 'settlement',
      expand: true
    });

    // 选人阶段（0 选人禁用期）→ 默认落位「队友透视」
    mocks.matchPollerGetSnapshot.mockReturnValue({
      state: 'champ_select',
      champSelect: { myChampionLocked: false, myTeam: [], theirTeam: [] }
    });
    await expect(invoke('settlement:open')).resolves.toEqual({ ok: true });
    expect(mocks.settlementWindowOpen).toHaveBeenLastCalledWith({
      focus: true,
      tab: 'ally-scout',
      expand: true
    });

    // 选人阶段（敌方已开始选英雄且我方未锁）→ 仍保持落位「选人」(ally-scout) 不抢走页面
    mocks.matchPollerGetSnapshot.mockReturnValue({
      state: 'champ_select',
      champSelect: {
        myChampionLocked: false,
        myTeam: [],
        theirTeam: [{ championId: 104 }]
      }
    });
    await expect(invoke('settlement:open')).resolves.toEqual({ ok: true });
    expect(mocks.settlementWindowOpen).toHaveBeenLastCalledWith({
      focus: true,
      tab: 'ally-scout',
      expand: true
    });

    mocks.matchPollerGetSnapshot.mockReturnValue({
      state: 'champ_select',
      champSelect: { myChampionLocked: true }
    });
    await expect(invoke('settlement:open')).resolves.toEqual({ ok: true });
    expect(mocks.settlementWindowOpen).toHaveBeenLastCalledWith({
      focus: true,
      tab: 'skin-picker',
      expand: true
    });

    // 对局进行中手动打开副窗口 → 默认落位独立「对局」(in-game) Tab 查看十人战力与闪现计时
    mocks.matchPollerGetSnapshot.mockReturnValue({
      state: 'in_game',
      live: { summonerName: 'Me', currentGold: 500, gameTime: 120, gameMode: 'CLASSIC' }
    });
    await expect(invoke('settlement:open')).resolves.toEqual({ ok: true });
    expect(mocks.settlementWindowOpen).toHaveBeenLastCalledWith({
      focus: true,
      tab: 'in-game',
      expand: true
    });

    await expect(invoke('settlement:set-tab', {}, { tab: 'in-game' })).resolves.toEqual({
      pinned: true,
      activeTab: 'in-game'
    });
    expect(mocks.settlementWindowSetActiveTab).toHaveBeenCalledWith('in-game');

    await expect(invoke('settlement:close')).resolves.toEqual({ ok: true });
    expect(mocks.settlementWindowClose).toHaveBeenCalledTimes(1);

    await expect(invoke('settlement:get-window-state')).resolves.toEqual({
      pinned: true,
      activeTab: 'settlement'
    });

    await expect(invoke('settlement:set-pinned', {}, { pinned: false })).resolves.toEqual({
      pinned: false,
      activeTab: 'settlement'
    });
    expect(mocks.settlementWindowSetPinned).toHaveBeenCalledWith(false);

    await expect(invoke('settlement:set-pinned', {}, { pinned: 'yes' })).rejects.toThrow();

    // Mini 悬浮球折叠、拖拽与贴边通道
    await expect(invoke('settlement:set-collapsed', {}, { collapsed: true })).resolves.toEqual({
      pinned: true,
      activeTab: 'lobby-prep',
      collapsed: true
    });
    expect(mocks.settlementWindowSetCollapsed).toHaveBeenCalledWith(true);
    await expect(invoke('settlement:set-collapsed', {}, { collapsed: 'yes' })).rejects.toThrow();

    await expect(invoke('settlement:move-orb', {}, { x: 24, y: 180 })).resolves.toEqual({
      ok: true
    });
    expect(mocks.settlementWindowMoveOrb).toHaveBeenCalledWith(24, 180);
    await expect(invoke('settlement:move-orb', {}, { x: 'bad', y: 0 })).rejects.toThrow();

    await expect(invoke('settlement:snap-orb')).resolves.toEqual({ ok: true });
    expect(mocks.settlementWindowSnapOrb).toHaveBeenCalledTimes(1);
  });

  it('llm:open-config 会唤醒主窗口并通知打开 AI Key 配置弹窗', async () => {
    const fakeMainWin = {
      isDestroyed: () => false,
      isMinimized: () => true,
      restore: vi.fn(),
      show: vi.fn(),
      focus: vi.fn(),
      webContents: { send: vi.fn() }
    };
    const fakeSubWin = {
      isDestroyed: () => false,
      isMinimized: () => false,
      restore: vi.fn(),
      show: vi.fn(),
      focus: vi.fn(),
      webContents: { send: vi.fn() }
    };
    mocks.getAllWindows.mockReturnValueOnce([fakeSubWin, fakeMainWin] as never);
    mocks.settlementWindowIsWindow.mockImplementation((w) => w === fakeSubWin);

    await expect(invoke('llm:open-config')).resolves.toEqual({ ok: true });
    expect(fakeMainWin.restore).toHaveBeenCalledTimes(1);
    expect(fakeMainWin.show).toHaveBeenCalledTimes(1);
    expect(fakeMainWin.focus).toHaveBeenCalledTimes(1);
    expect(fakeMainWin.webContents.send).toHaveBeenCalledWith('llm:open-config-modal');
    expect(fakeSubWin.focus).not.toHaveBeenCalled();
  });

  it('lobby:open-main 会唤醒主窗口并通知跳转开黑大厅', async () => {
    const fakeMainWin = {
      isDestroyed: () => false,
      isMinimized: () => true,
      restore: vi.fn(),
      show: vi.fn(),
      focus: vi.fn(),
      webContents: { send: vi.fn() }
    };
    const fakeSubWin = {
      isDestroyed: () => false,
      isMinimized: () => false,
      restore: vi.fn(),
      show: vi.fn(),
      focus: vi.fn(),
      webContents: { send: vi.fn() }
    };
    mocks.getAllWindows.mockReturnValueOnce([fakeSubWin, fakeMainWin] as never);
    mocks.settlementWindowIsWindow.mockImplementation((w) => w === fakeSubWin);

    await expect(invoke('lobby:open-main')).resolves.toEqual({ ok: true });
    expect(fakeMainWin.restore).toHaveBeenCalledTimes(1);
    expect(fakeMainWin.show).toHaveBeenCalledTimes(1);
    expect(fakeMainWin.focus).toHaveBeenCalledTimes(1);
    expect(fakeMainWin.webContents.send).toHaveBeenCalledWith('lobby:open-main-window');
    expect(fakeSubWin.focus).not.toHaveBeenCalled();
  });

  it('sync:open-skin-review 会唤醒主窗口并通知打开皮肤图鉴/评分弹窗', async () => {
    const fakeMainWin = {
      isDestroyed: () => false,
      isMinimized: () => true,
      restore: vi.fn(),
      show: vi.fn(),
      focus: vi.fn(),
      webContents: { send: vi.fn() }
    };
    const fakeSubWin = {
      isDestroyed: () => false,
      isMinimized: () => false,
      restore: vi.fn(),
      show: vi.fn(),
      focus: vi.fn(),
      webContents: { send: vi.fn() }
    };
    mocks.getAllWindows.mockReturnValueOnce([fakeSubWin, fakeMainWin] as never);
    mocks.settlementWindowIsWindow.mockImplementation((w) => w === fakeSubWin);

    await expect(invoke('sync:open-skin-review')).resolves.toEqual({ ok: true });
    expect(fakeMainWin.restore).toHaveBeenCalledTimes(1);
    expect(fakeMainWin.show).toHaveBeenCalledTimes(1);
    expect(fakeMainWin.focus).toHaveBeenCalledTimes(1);
    expect(fakeMainWin.webContents.send).toHaveBeenCalledWith('sync:open-skin-review');
    expect(fakeSubWin.focus).not.toHaveBeenCalled();
  });

  it('skin-picker 通道正确转发给 skinPickerService', async () => {
    mocks.skinPickerEquip.mockResolvedValue({ ok: true, riotSkinId: 103007 });
    await expect(invoke('skin-picker:equip', {}, { riotSkinId: 103007 })).resolves.toEqual({
      ok: true,
      riotSkinId: 103007
    });
    expect(mocks.skinPickerEquip).toHaveBeenCalledWith(103007);
    await expect(invoke('skin-picker:equip', {}, { riotSkinId: 'bad' })).rejects.toThrow();

    await expect(invoke('skin-picker:set-prefs', {}, { autoEquipBest: true })).resolves.toEqual({
      autoEquipBest: true
    });
    await expect(invoke('skin-picker:set-prefs', {}, { autoEquipBest: 1 })).rejects.toThrow();
  });

  it('局末结算事件会转发给 settlementWindow.handleSettlement', () => {
    const listener = mocks.matchPollerSubscribeSettlement.mock.calls[0]?.[0] as
      | ((local: { key: string }) => void)
      | undefined;
    expect(listener).toBeTypeOf('function');
    const local = { key: 'game-99' };
    listener?.(local);
    expect(mocks.settlementWindowHandle).toHaveBeenCalledWith(local);
  });

  it('rating:submit 缺参数时抛错', async () => {
    await expect(invoke('rating:submit', {}, { skinId: 42 })).rejects.toThrow();
  });

  it('rating:submit 把评价文字一起交给主进程', async () => {
    mocks.submitSkinRating.mockResolvedValue({ stats: null, savedContent: '写上了' });

    await expect(
      invoke('rating:submit', {}, {
        skinId: 42,
        handFeel: 5,
        artwork: 4,
        model: 3,
        mockery: 2,
        content: '手感真好'
      })
    ).resolves.toEqual({ ok: true, stats: null, savedContent: '写上了' });

    expect(mocks.submitSkinRating).toHaveBeenCalledWith({
      skinId: 42,
      handFeel: 5,
      artwork: 4,
      model: 3,
      mockery: 2,
      content: '手感真好'
    });
  });

  it('rating:my-list 拿本地 token 里的 userId 去查', async () => {
    mocks.getStoredUserId.mockReturnValue(7);
    mocks.fetchMyRatings.mockResolvedValue([]);

    await expect(invoke('rating:my-list')).resolves.toEqual([]);

    expect(mocks.fetchMyRatings).toHaveBeenCalledWith(7);
  });

  it('rating:my-list 没登录时报错', async () => {
    mocks.getStoredUserId.mockReturnValue(null);

    await expect(invoke('rating:my-list')).rejects.toThrow();
  });

  it('rating:skin-stats 拿聚合评分', async () => {
    mocks.fetchSkinRatingStats.mockResolvedValue({ skinId: 42, totalCount: 3 });

    await expect(invoke('rating:skin-stats', {}, 42)).resolves.toEqual({ skinId: 42, totalCount: 3 });

    expect(mocks.fetchSkinRatingStats).toHaveBeenCalledWith(42);
  });

  it('lcu:check-status returns running true with the current summoner', async () => {
    const summoner = { displayName: 'Alice', puuid: 'puuid-1' };
    mocks.detectLcu.mockResolvedValue({
      ok: true,
      auth: { port: 1234, token: 'secret', protocol: 'https', host: '127.0.0.1' },
      summoner
    });

    await expect(invoke('lcu:check-status')).resolves.toEqual({
      running: true,
      port: 1234,
      summoner
    });
  });

  it('lcu:check-status reports the failure code and the plain-language summary', async () => {
    mocks.detectLcu.mockResolvedValue({
      ok: false,
      code: 'client-not-running',
      summary: '没检测到英雄联盟客户端 —— 先打开客户端(进到大厅)再点检测。',
      diagnosis: {
        code: 'client-not-running',
        summary: '没检测到英雄联盟客户端 —— 先打开客户端(进到大厅)再点检测。',
        channels: [],
        environment: { proxyVars: [], localAppData: null, electron: 'test', node: 'test' }
      }
    });

    const outcome = (await invoke('lcu:check-status')) as {
      running: boolean;
      code?: string;
      summary?: string;
    };
    expect(outcome.running).toBe(false);
    expect(outcome.code).toBe('client-not-running');
    expect(outcome.summary).toContain('没检测到');
  });

  it('lcu:check-status without the deep flag only runs the shallow detection', async () => {
    mocks.detectLcu.mockResolvedValue({
      ok: false,
      code: 'client-not-running',
      summary: 'x',
      diagnosis: {
        code: 'client-not-running',
        summary: 'x',
        channels: [],
        environment: { proxyVars: [], localAppData: null, electron: 'test', node: 'test' }
      }
    });

    await invoke('lcu:check-status', {});

    expect(mocks.detectLcu).toHaveBeenCalled();
    expect(mocks.detectLcuDeep).not.toHaveBeenCalled();
  });

  it('lcu:check-status with the deep flag runs the deep detection', async () => {
    mocks.detectLcuDeep.mockResolvedValue({
      ok: false,
      code: 'scan-timeout',
      summary: '没在常见位置找到客户端 —— 可能装在非标准位置。',
      diagnosis: {
        code: 'scan-timeout',
        summary: '没在常见位置找到客户端 —— 可能装在非标准位置。',
        channels: [],
        environment: { proxyVars: [], localAppData: null, electron: 'test', node: 'test' }
      }
    });

    const outcome = (await invoke('lcu:check-status', {}, true)) as { code?: string };
    expect(mocks.detectLcuDeep).toHaveBeenCalled();
    expect(mocks.detectLcu).not.toHaveBeenCalled();
    expect(outcome.code).toBe('scan-timeout');
  });

  it('lcu:check-status reports stale credentials in plain language', async () => {
    mocks.detectLcu.mockResolvedValue({
      ok: false,
      code: 'stale-credentials',
      summary: '客户端重启过、凭据失效 —— 点检测重试。',
      diagnosis: {
        code: 'stale-credentials',
        summary: '客户端重启过、凭据失效 —— 点检测重试。',
        channels: [],
        environment: { proxyVars: [], localAppData: null, electron: 'test', node: 'test' }
      }
    });

    const outcome = (await invoke('lcu:check-status')) as {
      running: boolean;
      code?: string;
      summary?: string;
    };
    expect(outcome.running).toBe(false);
    expect(outcome.code).toBe('stale-credentials');
    expect(outcome.summary).toBe('客户端重启过、凭据失效 —— 点检测重试。');
  });

  it('lcu:check-status reports not-cn-client for the international client', async () => {
    mocks.detectLcu.mockResolvedValue({
      ok: false,
      code: 'not-cn-client',
      summary: '装的是国际服客户端 —— 本工具只支持国服,请装国服客户端。',
      diagnosis: {
        code: 'not-cn-client',
        summary: '装的是国际服客户端 —— 本工具只支持国服,请装国服客户端。',
        channels: [],
        environment: { proxyVars: [], localAppData: null, electron: 'test', node: 'test' }
      }
    });

    const outcome = (await invoke('lcu:check-status')) as { code?: string; summary?: string };
    expect(outcome.code).toBe('not-cn-client');
    expect(outcome.summary).toContain('国际服');
  });

  it('lcu:fetch-skins returns the summoner and owned skin IDs', async () => {
    const client = {} as AxiosInstance;
    const summoner = { displayName: 'Alice', puuid: 'puuid-1' };
    mocks.resolveLcuAuth.mockResolvedValue({
      port: 1234,
      token: 'secret',
      protocol: 'https',
      host: '127.0.0.1'
    });
    mocks.createLcuClient.mockReturnValue(client);
    mocks.getCurrentSummoner.mockResolvedValue(summoner);
    mocks.resolveOwnedSkinIds.mockResolvedValue({
      ownedSkinIds: [1001, 2005],
      source: 'inventory',
      catalogFiltered: true,
      authoritative: true
    });

    await expect(invoke('lcu:fetch-skins')).resolves.toEqual({
      summoner,
      ownedSkinIds: [1001, 2005],
      source: 'inventory',
      catalogFiltered: true,
      authoritative: true,
      gameZone: ''
    });
    expect(mocks.resolveOwnedSkinIds).toHaveBeenCalledWith(client);
    expect(mocks.createLcuClient).toHaveBeenCalledWith(
      expect.objectContaining({ port: 1234, token: 'secret' })
    );
  });

  it('lcu:fetch-skins reports the game zone when the client knows it', async () => {
    mocks.resolveLcuAuth.mockResolvedValue({
      port: 1234,
      token: 'secret',
      protocol: 'https',
      host: '127.0.0.1'
    });
    mocks.createLcuClient.mockReturnValue({} as AxiosInstance);
    mocks.getCurrentSummoner.mockResolvedValue({
      displayName: '林俊杰',
      puuid: 'puuid-1',
      tagLine: '18557'
    });
    mocks.resolveOwnedSkinIds.mockResolvedValue({
      ownedSkinIds: [1001],
      source: 'inventory',
      catalogFiltered: true,
      authoritative: true
    });
    mocks.fetchAreaId.mockResolvedValue(1);

    const result = (await invoke('lcu:fetch-skins')) as { gameZone: string };
    expect(result.gameZone).toBe('1');
  });

  it('lcu:fetch-skins propagates LCU-not-detected error as a real Error', async () => {
    mocks.resolveLcuAuth.mockRejectedValue(new mocks.LcuNotRunningError());

    const err = await invoke('lcu:fetch-skins').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    // 界面直接弹给用户看,所以得是人话,不是英文原文
    expect((err as Error).message).toMatch(/游戏客户端/);
    expect((err as Error).name).toBe('LcuNotRunningError');
  });

  it('lcu:fetch-skins turns a refused connection into a readable message', async () => {
    mocks.resolveLcuAuth.mockResolvedValue({
      port: 1234,
      token: 'secret',
      protocol: 'https',
      host: '127.0.0.1'
    });
    mocks.createLcuClient.mockReturnValue({} as AxiosInstance);
    mocks.getCurrentSummoner.mockRejectedValue(
      Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:55102'), {
        isAxiosError: true,
        name: 'AxiosError',
        code: 'ECONNREFUSED'
      })
    );

    const err = await invoke('lcu:fetch-skins').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toMatch(/游戏客户端/);
    expect((err as Error).message).not.toMatch(/55102/);
    expect((err as Error & { code?: string }).code).toBe('ECONNREFUSED');
  });

  it('lcu:fetch-skins explains an unreachable client port in plain language', async () => {
    mocks.resolveLcuAuth.mockRejectedValue(new mocks.LcuUnreachableError());

    const err = await invoke('lcu:fetch-skins').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toMatch(/游戏客户端/);
    expect((err as Error).name).toBe('LcuUnreachableError');
    expect((err as Error & { code?: string }).code).toBe('LCU_UNREACHABLE');
  });

  it('lcu:fetch-skins throws a real Error (not a plain object) on axios failures', async () => {
    const axiosError = Object.assign(new Error('Request failed with status code 500'), {
      isAxiosError: true,
      name: 'AxiosError',
      response: { status: 500, data: { message: 'oops' } },
      code: 'ERR_BAD_RESPONSE'
    });
    mocks.resolveLcuAuth.mockResolvedValue({
      port: 1234,
      token: 'secret',
      protocol: 'https',
      host: '127.0.0.1'
    });
    mocks.createLcuClient.mockReturnValue({} as AxiosInstance);
    mocks.getCurrentSummoner.mockRejectedValue(axiosError);

    const err = await invoke('lcu:fetch-skins').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toBe('Request failed with status code 500');
    expect((err as Error & { status?: number }).status).toBe(500);
    expect((err as Error & { code?: string }).code).toBe('ERR_BAD_RESPONSE');
  });

  it('auth:login redeems the code, saves the token and returns the refreshed auth status', async () => {
    const status = { loggedIn: true, tokenPreview: 'jwt-preview...' };
    mocks.redeemSyncCode.mockResolvedValue('jwt-token');
    mocks.getAuthStatus.mockReturnValue(status);

    await expect(invoke('auth:login', {}, { code: '482931' })).resolves.toBe(status);
    expect(mocks.redeemSyncCode).toHaveBeenCalledWith('482931');
    expect(mocks.saveToken).toHaveBeenCalledWith('jwt-token');
    expect(mocks.getAuthStatus).toHaveBeenCalledOnce();
    // 登录完得让大厅立刻重连 —— 不然用户得干等退避计时器(最长 30 秒)。
    expect(mocks.lobbyOnLogin).toHaveBeenCalledOnce();
  });

  it('auth:logout clears the token and acknowledges success', async () => {
    await expect(invoke('auth:logout')).resolves.toEqual({ ok: true });
    expect(mocks.clearStoredToken).toHaveBeenCalledOnce();
    // 大厅连接也得跟着断 —— 不然人还挂在大厅在线名单里。
    expect(mocks.lobbyOnLogout).toHaveBeenCalledOnce();
  });

  it('auth:get-status delegates to getAuthStatus', async () => {
    const status = { loggedIn: false, tokenPreview: null };
    mocks.getAuthStatus.mockReturnValue(status);
    await expect(invoke('auth:get-status')).resolves.toBe(status);
  });

  it('backend:sync delegates the payload and returns its result', async () => {
    const result = { added: 2, updated: 1, totalOwned: 3 };
    mocks.syncOwnedSkins.mockResolvedValue(result);
    const payload = {
      puuid: 'p'.padEnd(32, 'x'),
      summonerName: 'Alice',
      ownedSkinIds: [1, 2, 3]
    };

    const outcome = await invoke('backend:sync', {}, payload);

    expect(outcome).toMatchObject({ skipped: false, result });
    expect(mocks.syncOwnedSkins).toHaveBeenCalledWith(
      payload.puuid,
      'Alice',
      [1, 2, 3],
      [],
      { summonerTag: '', gameZone: '', ranked: [], positions: [] },
      false
    );
    expect(mocks.writeSyncState).toHaveBeenCalledOnce();
  });

  it('backend:sync forwards the summoner tag and the game zone to the backend', async () => {
    mocks.syncOwnedSkins.mockResolvedValue({ added: 0, updated: 0, totalOwned: 0 });

    await invoke('backend:sync', {}, {
      puuid: 'p'.padEnd(32, 'x'),
      summonerName: '林俊杰',
      ownedSkinIds: [1],
      summonerTag: '18557',
      gameZone: '1'
    });

    expect(mocks.syncOwnedSkins).toHaveBeenCalledWith(
      'p'.padEnd(32, 'x'),
      '林俊杰',
      [1],
      [],
      { summonerTag: '18557', gameZone: '1', ranked: [], positions: [] },
      false
    );
  });

  it('backend:sync rejects a non-string summoner tag', async () => {
    await expect(
      invoke('backend:sync', {}, {
        puuid: 'p'.padEnd(32, 'x'),
        summonerName: 'Alice',
        ownedSkinIds: [1],
        summonerTag: 18557
      })
    ).rejects.toThrow(/summonerTag/);
    expect(mocks.syncOwnedSkins).not.toHaveBeenCalled();
  });

  it('backend:sync rejects a non-string game zone', async () => {
    await expect(
      invoke('backend:sync', {}, {
        puuid: 'p'.padEnd(32, 'x'),
        summonerName: 'Alice',
        ownedSkinIds: [1],
        gameZone: 1
      })
    ).rejects.toThrow(/gameZone/);
    expect(mocks.syncOwnedSkins).not.toHaveBeenCalled();
  });

  it('backend:sync forwards the top champions to the backend', async () => {
    mocks.syncOwnedSkins.mockResolvedValue({ added: 0, updated: 0, totalOwned: 0 });
    const topChampions = [
      { championId: 1, championName: '安妮', championNameEn: 'Annie', championPoints: 231381 }
    ];

    await invoke('backend:sync', {}, {
      puuid: 'p'.padEnd(32, 'x'),
      summonerName: 'Alice',
      ownedSkinIds: [1],
      topChampions
    });

    expect(mocks.syncOwnedSkins).toHaveBeenCalledWith(
      'p'.padEnd(32, 'x'),
      'Alice',
      [1],
      topChampions,
      { summonerTag: '', gameZone: '', ranked: [], positions: [] },
      false
    );
  });

  it('backend:sync forwards the rank and the positions to the backend', async () => {
    mocks.syncOwnedSkins.mockResolvedValue({ added: 0, updated: 0, totalOwned: 0 });
    const ranked = [
      {
        queueType: 'RANKED_SOLO_5x5',
        tier: 'GOLD',
        division: 'II',
        leaguePoints: 40,
        wins: 10,
        losses: 8
      }
    ];
    const positions = [{ position: 'mid' as const, matchCount: 7 }];

    await invoke('backend:sync', {}, {
      puuid: 'p'.padEnd(32, 'x'),
      summonerName: 'Alice',
      ownedSkinIds: [1],
      ranked,
      positions
    });

    expect(mocks.syncOwnedSkins).toHaveBeenCalledWith(
      'p'.padEnd(32, 'x'),
      'Alice',
      [1],
      [],
      { summonerTag: '', gameZone: '', ranked, positions },
      false
    );
  });

  it('backend:sync forwards the authoritative flag so the backend can reconcile', async () => {
    mocks.syncOwnedSkins.mockResolvedValue({ added: 0, updated: 0, totalOwned: 0 });

    await invoke('backend:sync', {}, {
      puuid: 'p'.padEnd(32, 'x'),
      summonerName: 'Alice',
      ownedSkinIds: [1],
      authoritative: true
    });

    expect(mocks.syncOwnedSkins).toHaveBeenCalledWith(
      'p'.padEnd(32, 'x'),
      'Alice',
      [1],
      [],
      { summonerTag: '', gameZone: '', ranked: [], positions: [] },
      true
    );
  });

  it('backend:sync rejects a non-boolean authoritative flag', async () => {
    await expect(
      invoke('backend:sync', {}, {
        puuid: 'p'.padEnd(32, 'x'),
        summonerName: 'Alice',
        ownedSkinIds: [1],
        authoritative: 'yes'
      })
    ).rejects.toThrow(/authoritative/);
    expect(mocks.syncOwnedSkins).not.toHaveBeenCalled();
  });

  it('backend:sync rejects a malformed ranked list', async () => {
    await expect(
      invoke('backend:sync', {}, {
        puuid: 'p'.padEnd(32, 'x'),
        summonerName: 'Alice',
        ownedSkinIds: [1],
        ranked: [{ tier: 3 }]
      })
    ).rejects.toThrow(/ranked/);
    expect(mocks.syncOwnedSkins).not.toHaveBeenCalled();
  });

  it('backend:sync rejects a malformed positions list', async () => {
    await expect(
      invoke('backend:sync', {}, {
        puuid: 'p'.padEnd(32, 'x'),
        summonerName: 'Alice',
        ownedSkinIds: [1],
        positions: [{ matchCount: 3 }]
      })
    ).rejects.toThrow(/positions/);
    expect(mocks.syncOwnedSkins).not.toHaveBeenCalled();
  });

  it('backend:sync rejects a malformed top champions list', async () => {
    await expect(
      invoke('backend:sync', {}, {
        puuid: 'p'.padEnd(32, 'x'),
        summonerName: 'Alice',
        ownedSkinIds: [1],
        topChampions: [{ championId: 'x' }]
      })
    ).rejects.toThrow(/topChampions/);
    expect(mocks.syncOwnedSkins).not.toHaveBeenCalled();
  });

  it('backend:sync skips the request when the throttle window has not elapsed', async () => {
    mocks.readSyncState.mockReturnValue({ lastSyncAt: Date.now() });

    const outcome = await invoke('backend:sync', {}, {
      puuid: 'p'.padEnd(32, 'x'),
      summonerName: 'Alice',
      ownedSkinIds: [1]
    });

    expect(outcome).toMatchObject({ skipped: true, result: null });
    expect(mocks.syncOwnedSkins).not.toHaveBeenCalled();
  });

  it('backend:sync does not record a timestamp when the request fails', async () => {
    mocks.syncOwnedSkins.mockRejectedValue(new Error('网络炸了'));

    await expect(
      invoke('backend:sync', {}, {
        puuid: 'p'.padEnd(32, 'x'),
        summonerName: 'Alice',
        ownedSkinIds: [1]
      })
    ).rejects.toThrow('网络炸了');

    expect(mocks.writeSyncState).not.toHaveBeenCalled();
  });

  it('backend:sync rejects an unknown mode', async () => {
    await expect(
      invoke('backend:sync', {}, {
        puuid: 'p'.padEnd(32, 'x'),
        summonerName: 'Alice',
        ownedSkinIds: [1],
        mode: 'weird'
      })
    ).rejects.toThrow('invalid mode');
    expect(mocks.syncOwnedSkins).not.toHaveBeenCalled();
  });

  it('backend:sync preserves axios error status code in thrown payload', async () => {
    const axiosError = Object.assign(new Error('Request failed with status code 500'), {
      isAxiosError: true,
      name: 'AxiosError',
      response: { status: 500, data: { message: 'oops' } },
      code: 'ERR_BAD_RESPONSE'
    });
    mocks.syncOwnedSkins.mockRejectedValue(axiosError);

    await expect(
      invoke('backend:sync', {}, {
        puuid: 'p'.padEnd(32, 'x'),
        summonerName: 'Alice',
        ownedSkinIds: [1, 2]
      })
    ).rejects.toMatchObject({
      status: 500,
      code: 'ERR_BAD_RESPONSE',
      name: 'AxiosError'
    });
  });

  it('backend:sync rejects invalid payload with TypeError', async () => {
    await expect(
      invoke('backend:sync', {}, { puuid: 'too-short', summonerName: 'Alice', ownedSkinIds: [1] })
    ).rejects.toMatchObject({ message: 'invalid puuid' });
    expect(mocks.syncOwnedSkins).not.toHaveBeenCalled();
  });

  it('auth:login rejects non-6-digit code', async () => {
    await expect(invoke('auth:login', {}, { code: 'abc' })).rejects.toMatchObject(
      { message: 'invalid code (must be 6 digits)' }
    );
    expect(mocks.redeemSyncCode).not.toHaveBeenCalled();
  });

  it('catalog:fetch-all delegates to fetchCatalog', async () => {
    const result = { total: 1, records: [], skinIdFieldPresent: true };
    mocks.fetchCatalog.mockResolvedValue(result);

    await expect(invoke('catalog:fetch-all')).resolves.toBe(result);
    expect(mocks.fetchCatalog).toHaveBeenCalledOnce();
  });

  it('catalog:fetch-owned delegates to fetchMyOwned', async () => {
    const result = { totalOwnedCount: 87, ownedSkinIds: [1, 2] };
    mocks.fetchMyOwned.mockResolvedValue(result);

    await expect(invoke('catalog:fetch-owned')).resolves.toBe(result);
    expect(mocks.fetchMyOwned).toHaveBeenCalledOnce();
  });

  it('catalog:fetch-all surfaces failures as a real Error', async () => {
    mocks.fetchCatalog.mockRejectedValue(new Error('服务端响应超时'));

    const err = await invoke('catalog:fetch-all').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toBe('服务端响应超时');
  });

  it('dev:open-devtools opens the devtools of the focused window', async () => {
    const openDevTools = vi.fn();
    mocks.getFocusedWindow.mockReturnValue({ webContents: { openDevTools } });

    await expect(invoke('dev:open-devtools')).resolves.toEqual({ ok: true });
    expect(openDevTools).toHaveBeenCalledOnce();
  });

  it('dev:copy-text writes the text to the system clipboard', async () => {
    await expect(invoke('dev:copy-text', {}, '诊断信息')).resolves.toEqual({ ok: true });
    expect(mocks.clipboardWriteText).toHaveBeenCalledWith('诊断信息');
  });

  it('dev:copy-text rejects a non-string payload', async () => {
    await expect(invoke('dev:copy-text', {}, 42)).rejects.toMatchObject({
      message: 'invalid text'
    });
    expect(mocks.clipboardWriteText).not.toHaveBeenCalled();
  });

  it('dev:console-attach hangs the listener on and hands back the backlog', async () => {
    const backlog: DevLogLine[] = [{ seq: 1, ts: 1000, level: 'INFO', src: 'main', msg: '启动完成' }];
    mocks.devLoggerTakeBacklog.mockReturnValue(backlog);

    await expect(invoke('dev:console-attach', {}, 7)).resolves.toEqual(backlog);
    expect(mocks.devLoggerAttach).toHaveBeenCalledOnce();
    expect(mocks.devLoggerTakeBacklog).toHaveBeenCalledWith(7);
  });

  it('dev:console-attach defaults to the whole backlog when no cursor is given', async () => {
    await invoke('dev:console-attach', {});
    expect(mocks.devLoggerTakeBacklog).toHaveBeenCalledWith(0);
  });

  it('dev:console-detach releases the listener', async () => {
    await expect(invoke('dev:console-detach', {})).resolves.toEqual({ ok: true });
    expect(mocks.devLoggerDetach).toHaveBeenCalledOnce();
  });

  it('match:get-state wakes the poller up and returns the current snapshot', async () => {
    const snapshot = { state: 'idle', summoner: null, live: null, champSelect: null, ranked: [], recent: null, lastError: null, updatedAt: 0 };
    mocks.matchPollerGetSnapshot.mockReturnValue(snapshot);

    expect(await invoke('match:get-state')).toEqual(snapshot);
    expect(mocks.matchPollerStart).toHaveBeenCalledOnce();
  });

  it('match:refresh re-collects and returns the fresh snapshot', async () => {
    const snapshot = { state: 'lobby', summoner: null, live: null, champSelect: null, ranked: [], recent: null, lastError: null, updatedAt: 1 };
    mocks.matchPollerRefreshNow.mockResolvedValue(snapshot);

    expect(await invoke('match:refresh')).toEqual(snapshot);
    expect(mocks.matchPollerStart).toHaveBeenCalledOnce();
  });

  it('match:get-ai-status returns the AI VIP and quota status from the service', async () => {
    const status = {
      enabled: true,
      isVip: true,
      vipSource: 'TIER_CHALLENGER',
      dailyLimit: 20,
      usedToday: 1,
      remainingToday: 19,
      progress: {
        currentTier: '王者 · 至臻大宗师',
        isMaxTier: true,
        currentExp: 18000,
        targetExp: 15000,
        currentReviewCount: 12,
        targetReviewCount: 50,
        requireMode: 'ANY'
      }
    };
    mocks.getAiStatus.mockResolvedValue(status);

    expect(await invoke('match:get-ai-status')).toEqual(status);
    expect(mocks.getAiStatus).toHaveBeenCalledOnce();
  });

  it('match:get-recommendation returns the recommendation kept in the main process', async () => {
    const state = { markdown: '## 主推英雄', usedFallback: false, error: null, inflight: false, generatedAt: 5 };
    mocks.getRecommendationState.mockReturnValue(state);

    expect(await invoke('match:get-recommendation')).toEqual(state);
  });

  it('match:recommend refuses to run outside champ select', async () => {
    mocks.matchPollerGetSnapshot.mockReturnValue({ champSelect: null });

    await expect(invoke('match:recommend')).rejects.toThrow(/英雄选择/);
    expect(mocks.requestRecommendation).not.toHaveBeenCalled();
  });

  it('match:recommend asks the service for the current session', async () => {
    const session = { myTeam: [], theirTeam: [], myRole: 'MIDDLE', myChampionId: 1, myChampionLocked: true, mySkinId: 0, mySelectedSkinId: -1, myCellId: 3, bannedChampions: [] };
    const state = { markdown: 'x', usedFallback: false, error: null, inflight: false, generatedAt: 1 };
    mocks.matchPollerGetSnapshot.mockReturnValue({ champSelect: session });
    mocks.requestRecommendation.mockResolvedValue(state);

    expect(await invoke('match:recommend')).toEqual(state);
    expect(mocks.requestRecommendation).toHaveBeenCalledWith(session, 'MIDDLE');
  });

  it('match:lookup-player forwards the query to the poller', async () => {
    const result = {
      query: '林俊杰#18557',
      found: true,
      riotId: '林俊杰#18557',
      displayName: '林俊杰',
      tagLine: '18557',
      summonerId: 17785561676,
      puuid: 'puuid-1',
      summonerLevel: 300,
      rankedDisplay: '荣耀黄金 III',
      rankedTier: 'GOLD',
      rankedDivision: 'III',
      ranked: [],
      isSelf: false,
      error: null
    };
    mocks.matchPollerLookupPlayer.mockResolvedValue(result);

    expect(await invoke('match:lookup-player', {}, { query: '林俊杰#18557' })).toEqual(result);
    expect(mocks.matchPollerLookupPlayer).toHaveBeenCalledWith('林俊杰#18557');
  });

  it('match:lookup-player rejects a payload without a string query', async () => {
    await expect(invoke('match:lookup-player', {}, { query: 42 })).rejects.toThrow('invalid query');
    expect(mocks.matchPollerLookupPlayer).not.toHaveBeenCalled();
  });

  it('match:fetch-player-games forwards the puuid and the page to the poller', async () => {
    const summary = { total: 1, wins: 1, winrate: 1, games: [] };
    mocks.matchPollerFetchPlayerGames.mockResolvedValue(summary);

    expect(await invoke('match:fetch-player-games', {}, { puuid: 'puuid-1' })).toEqual(summary);
    expect(mocks.matchPollerFetchPlayerGames).toHaveBeenCalledWith('puuid-1', undefined, undefined);
  });

  it('match:fetch-player-games rejects a payload without a puuid', async () => {
    await expect(invoke('match:fetch-player-games', {}, {})).rejects.toThrow('invalid puuid');
    expect(mocks.matchPollerFetchPlayerGames).not.toHaveBeenCalled();
  });

  it('match:get-opponents returns the two teams of the current game', async () => {
    const snapshot = {
      phase: 'InProgress',
      queueType: 'CLASSIC',
      inGame: true,
      opponents: [{ summonerId: 1, puuid: 'p1', summonerName: '对手甲', championId: 523, championName: '亚索', championIconUrl: null, profileIconId: 0, side: 'enemy', isSelf: false }]
    };
    mocks.matchPollerFetchOpponents.mockResolvedValue(snapshot);

    expect(await invoke('match:get-opponents')).toEqual(snapshot);
  });

  it('match:get-champion-index returns the champion name table', async () => {
    const entries = [{ id: 222, name: '千珏', nameEn: 'Kayn' }];
    mocks.matchPollerGetChampionIndex.mockResolvedValue(entries);

    expect(await invoke('match:get-champion-index')).toEqual(entries);
  });

  it('llm:set-key saves the key and returns the refreshed status', async () => {
    const status = { configured: true, baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat', persisted: true };
    mocks.getLlmStatus.mockReturnValue(status);

    expect(await invoke('llm:set-key', {}, { apiKey: 'sk-test' })).toEqual(status);
    expect(mocks.saveLlmApiKey).toHaveBeenCalledWith('sk-test');
  });

  it('llm:set-key rejects a payload without a string apiKey', async () => {
    await expect(invoke('llm:set-key', {}, { apiKey: 42 })).rejects.toThrow('invalid apiKey');
    expect(mocks.saveLlmApiKey).not.toHaveBeenCalled();
  });

  it('llm:clear-key wipes the stored key', async () => {
    const status = { configured: false, baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat', persisted: true };
    mocks.getLlmStatus.mockReturnValue(status);

    expect(await invoke('llm:clear-key')).toEqual(status);
    expect(mocks.clearLlmApiKey).toHaveBeenCalledOnce();
  });

  it('tools:set-auto-accept saves the switch and turns the service on', async () => {
    const state = { enabled: true, status: 'waiting' };
    mocks.autoAcceptSetEnabled.mockReturnValue(state);

    expect(await invoke('tools:set-auto-accept', {}, { enabled: true })).toEqual(state);
    expect(mocks.writeAutoAcceptPrefs).toHaveBeenCalledWith({ enabled: true });
    expect(mocks.autoAcceptSetEnabled).toHaveBeenCalledWith(true);
  });

  it('tools:set-auto-accept-delay saves the delay and applies it', async () => {
    const state = { enabled: true, status: 'waiting', delaySeconds: 10 };
    mocks.autoAcceptSetDelay.mockReturnValue(state);

    expect(await invoke('tools:set-auto-accept-delay', {}, { delaySeconds: 10 })).toEqual(state);
    expect(mocks.writeAutoAcceptPrefs).toHaveBeenCalledWith({ delaySeconds: 10 });
    expect(mocks.autoAcceptSetDelay).toHaveBeenCalledWith(10);
  });

  it('tools:set-auto-accept-delay rejects a non-numeric delay', async () => {
    await expect(
      invoke('tools:set-auto-accept-delay', {}, { delaySeconds: 'soon' })
    ).rejects.toThrow('invalid delaySeconds');
    expect(mocks.writeAutoAcceptPrefs).not.toHaveBeenCalled();
    expect(mocks.autoAcceptSetDelay).not.toHaveBeenCalled();
  });

  it('lobby:get-state 把大厅服务当前的状态原样返回', async () => {
    await expect(invoke('lobby:get-state')).resolves.toMatchObject({
      status: 'disconnected',
      degraded: false,
      publicVisible: true
    });
  });

  it('lobby:set-public 开关必须是布尔', async () => {
    await expect(invoke('lobby:set-public', {}, { publicVisible: 'yes' })).rejects.toThrow(
      'invalid publicVisible'
    );
  });

  it('lobby:send 把这句话交给大厅服务', async () => {
    await expect(invoke('lobby:send', {}, { text: '来两把大乱斗' })).resolves.toEqual({
      ok: true
    });
  });

  it('lobby:send 文本不是字符串就拒掉', async () => {
    await expect(invoke('lobby:send', {}, { text: 42 })).rejects.toThrow('invalid text');
  });

  it('lobby:invite 昵称和游戏ID都必须是字符串', async () => {
    await expect(invoke('lobby:invite', {}, { nickname: '林俊杰' })).rejects.toThrow(
      'invalid gameId'
    );
    await expect(invoke('lobby:invite', {}, { nickname: 1, gameId: '18557' })).rejects.toThrow(
      'invalid nickname'
    );
  });
});
