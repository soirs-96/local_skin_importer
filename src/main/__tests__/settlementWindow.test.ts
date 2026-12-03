import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SETTLEMENT_CHANNEL } from '../../shared/settlement';
import type { LocalSettlement } from '../../shared/settlement';
import {
  SECONDARY_WINDOW_COLLAPSED_CHANNEL,
  SECONDARY_WINDOW_TAB_CHANNEL
} from '../../shared/skinPicker';

type Listener = (...args: unknown[]) => void;

interface MockWinInstance {
  options: Record<string, unknown>;
  bounds: { x: number; y: number; width: number; height: number };
  destroyed: boolean;
  minimized: boolean;
  onceListeners: Map<string, Listener[]>;
  listeners: Map<string, Listener[]>;
  isDestroyed: ReturnType<typeof vi.fn>;
  isMinimized: ReturnType<typeof vi.fn>;
  restore: ReturnType<typeof vi.fn>;
  show: ReturnType<typeof vi.fn>;
  showInactive: ReturnType<typeof vi.fn>;
  focus: ReturnType<typeof vi.fn>;
  close: ReturnType<typeof vi.fn>;
  destroy: ReturnType<typeof vi.fn>;
  setAlwaysOnTop: ReturnType<typeof vi.fn>;
  getBounds: ReturnType<typeof vi.fn>;
  setBounds: ReturnType<typeof vi.fn>;
  setMinimumSize: ReturnType<typeof vi.fn>;
  setResizable: ReturnType<typeof vi.fn>;
  loadURL: ReturnType<typeof vi.fn>;
  loadFile: ReturnType<typeof vi.fn>;
  once: ReturnType<typeof vi.fn>;
  on: ReturnType<typeof vi.fn>;
  emit: (event: string, ...args: unknown[]) => void;
  webContents: {
    send: ReturnType<typeof vi.fn>;
    setWindowOpenHandler: ReturnType<typeof vi.fn>;
    on: ReturnType<typeof vi.fn>;
  };
}

const mocks = vi.hoisted(() => {
  const created: MockWinInstance[] = [];
  const workArea = { x: 0, y: 0, width: 1920, height: 1040 };

  class MockBrowserWindow {
    options: Record<string, unknown>;
    bounds: { x: number; y: number; width: number; height: number };
    destroyed = false;
    minimized = false;
    onceListeners = new Map<string, Listener[]>();
    listeners = new Map<string, Listener[]>();
    isDestroyed = vi.fn(() => this.destroyed);
    isMinimized = vi.fn(() => this.minimized);
    restore = vi.fn(() => {
      this.minimized = false;
    });
    show = vi.fn();
    showInactive = vi.fn();
    focus = vi.fn();
    close = vi.fn(() => {
      this.destroyed = true;
      this.emit('closed');
    });
    destroy = vi.fn(() => {
      this.destroyed = true;
      this.emit('closed');
    });
    setAlwaysOnTop = vi.fn();
    getBounds = vi.fn(() => ({ ...this.bounds }));
    setBounds = vi.fn((next: { x: number; y: number; width: number; height: number }) => {
      this.bounds = { ...next };
    });
    setMinimumSize = vi.fn();
    setResizable = vi.fn();
    loadURL = vi.fn();
    loadFile = vi.fn();
    once = vi.fn((event: string, cb: Listener) => {
      const list = this.onceListeners.get(event) ?? [];
      list.push(cb);
      this.onceListeners.set(event, list);
    });
    on = vi.fn((event: string, cb: Listener) => {
      const list = this.listeners.get(event) ?? [];
      list.push(cb);
      this.listeners.set(event, list);
    });
    webContents = {
      send: vi.fn(),
      setWindowOpenHandler: vi.fn(),
      on: vi.fn()
    };

    constructor(options: Record<string, unknown>) {
      this.options = options;
      this.bounds = {
        x: Number(options.x ?? 0),
        y: Number(options.y ?? 0),
        width: Number(options.width ?? 460),
        height: Number(options.height ?? 620)
      };
      created.push(this as unknown as MockWinInstance);
    }

    emit(event: string, ...args: unknown[]): void {
      const onceList = this.onceListeners.get(event) ?? [];
      this.onceListeners.delete(event);
      for (const fn of onceList) fn(...args);
      for (const fn of this.listeners.get(event) ?? []) fn(...args);
    }
  }

  return {
    created,
    workArea,
    MockBrowserWindow,
    getPrimaryDisplay: vi.fn(() => ({ workArea }))
  };
});

vi.mock('electron', () => ({
  BrowserWindow: mocks.MockBrowserWindow,
  screen: { getPrimaryDisplay: mocks.getPrimaryDisplay }
}));

import {
  MINI_ORB_EDGE_MARGIN,
  MINI_ORB_SIZE,
  SETTLEMENT_WINDOW_HEIGHT,
  SETTLEMENT_WINDOW_MARGIN,
  SETTLEMENT_WINDOW_WIDTH,
  computeCollapsedOrbBounds,
  computeExpandedBounds,
  computeSettlementWindowPosition,
  computeSnapToEdgeBounds,
  hasChampSelectPicks,
  isLiveInGameSnapshot,
  isLoadingPhaseSnapshot,
  settlementWindow
} from '../settlementWindow';

function makeSettlement(key: string): LocalSettlement {
  return {
    key,
    championId: 103,
    championVerified: true,
    championName: '阿狸',
    usedSkin: { riotSkinId: 103001, displayName: null, source: 'gameflow-selection' },
    live: null,
    match: null,
    endedAt: 1_700_000_000_000
  };
}

describe('settlementWindow', () => {
  beforeEach(() => {
    mocks.created.length = 0;
    delete process.env['ELECTRON_RENDERER_URL'];
    settlementWindow._resetForTest();
  });

  it('computes default position anchored to the bottom-right of workArea', () => {
    const pos = computeSettlementWindowPosition({ x: 100, y: 40, width: 1920, height: 1040 });
    expect(pos).toEqual({
      x: 100 + 1920 - SETTLEMENT_WINDOW_WIDTH - SETTLEMENT_WINDOW_MARGIN,
      y: 40 + 1040 - SETTLEMENT_WINDOW_HEIGHT - SETTLEMENT_WINDOW_MARGIN
    });
  });

  it('clamps position to workArea origin on small displays', () => {
    const pos = computeSettlementWindowPosition({ x: 20, y: 10, width: 320, height: 300 });
    expect(pos).toEqual({ x: 20, y: 10 });
  });

  it('creates a frameless transparent always-on-top window loading /settlement hash route', () => {
    settlementWindow.open();
    expect(mocks.created).toHaveLength(1);
    const win = mocks.created[0];
    expect(win.options.frame).toBe(false);
    expect(win.options.transparent).toBe(true);
    expect(win.options.backgroundColor).toBe('#00000000');
    expect(win.options.hasShadow).toBe(false);
    expect(win.options.thickFrame).toBe(false);
    expect(win.options.resizable).toBe(false);
    expect(win.options.alwaysOnTop).toBe(true);
    expect(win.loadFile).toHaveBeenCalledWith(expect.stringContaining('index.html'), {
      hash: '/settlement'
    });

    win.emit('ready-to-show');
    expect(win.show).toHaveBeenCalledTimes(1);
    expect(win.focus).toHaveBeenCalledTimes(1);
  });

  it('loads dev URL with /#/settlement when ELECTRON_RENDERER_URL is set', () => {
    process.env['ELECTRON_RENDERER_URL'] = 'http://localhost:5173/';
    settlementWindow.open();
    expect(mocks.created[0].loadURL).toHaveBeenCalledWith('http://localhost:5173/#/settlement');
  });

  it('reuses existing open window instead of spawning a second one', () => {
    settlementWindow.open();
    const win = mocks.created[0];
    win.minimized = true;

    settlementWindow.open();
    expect(mocks.created).toHaveLength(1);
    expect(win.restore).toHaveBeenCalledTimes(1);
    expect(win.show).toHaveBeenCalledTimes(1);
    expect(win.focus).toHaveBeenCalledTimes(1);
  });

  it('toggles alwaysOnTop state and persists it across re-opens', () => {
    expect(settlementWindow.getState()).toEqual({
      pinned: true,
      activeTab: 'lobby-prep',
      collapsed: false
    });
    settlementWindow.open();
    const first = mocks.created[0];

    expect(settlementWindow.setPinned(false)).toEqual({
      pinned: false,
      activeTab: 'lobby-prep',
      collapsed: false
    });
    expect(first.setAlwaysOnTop).toHaveBeenCalledWith(false);

    settlementWindow.close();
    settlementWindow.open();
    expect(mocks.created).toHaveLength(2);
    expect(mocks.created[1].options.alwaysOnTop).toBe(false);
  });

  it('opens inactive on skin-picker tab when champion is locked in champ select', () => {
    settlementWindow.handleChampionLocked();
    expect(mocks.created).toHaveLength(1);
    const win = mocks.created[0];
    expect(settlementWindow.getState().activeTab).toBe('skin-picker');

    win.emit('ready-to-show');
    expect(win.showInactive).toHaveBeenCalledTimes(1);
    expect(win.focus).not.toHaveBeenCalled();

    // 窗口已开着时切到局末打分 → 通知渲染进程切标签
    settlementWindow.open({ focus: true, tab: 'settlement' });
    expect(win.webContents.send).toHaveBeenCalledWith(SECONDARY_WINDOW_TAB_CHANNEL, 'settlement');
  });

  it('opens on new match settlement, updates in place while open, and stays closed after dismiss', () => {
    const first = makeSettlement('game-1');
    settlementWindow.handleSettlement(first);

    expect(mocks.created).toHaveLength(1);
    const win = mocks.created[0];
    expect(win.webContents.send).toHaveBeenCalledWith(SETTLEMENT_CHANNEL, first);

    // 同一局补齐段到来且窗口仍开着 → 就地推送更新,不再新建窗口
    const enriched = { ...first, endedAt: first.endedAt + 5000 };
    settlementWindow.handleSettlement(enriched);
    expect(mocks.created).toHaveLength(1);
    expect(win.webContents.send).toHaveBeenCalledTimes(2);
    expect(win.webContents.send).toHaveBeenLastCalledWith(SETTLEMENT_CHANNEL, enriched);

    // 用户关掉窗口后同一局再补齐 → 不再重新弹出
    settlementWindow.close();
    settlementWindow.handleSettlement(enriched);
    expect(mocks.created).toHaveLength(1);

    // 下一局结束(新 key) → 自动重新弹出
    const nextMatch = makeSettlement('game-2');
    settlementWindow.handleSettlement(nextMatch);
    expect(mocks.created).toHaveLength(2);
    expect(mocks.created[1].webContents.send).toHaveBeenCalledWith(SETTLEMENT_CHANNEL, nextMatch);
  });

  it('destroys open secondary window when destroy() is called', () => {
    settlementWindow.open();
    const win = mocks.created[0];
    settlementWindow.destroy();
    expect(win.destroy).toHaveBeenCalledTimes(1);
  });

  it('switches gently back to lobby-prep on dodge and switches to in-game without closing on in_game', () => {
    // 选人阶段锁定弹出选皮窗
    settlementWindow.handleMatchState('champ_select');
    settlementWindow.handleChampionLocked();
    const win = mocks.created[0];
    expect(win.close).not.toHaveBeenCalled();

    // 选人秒退回到大厅 → 平滑切回「大厅」Tab，不突然关闭浮窗
    settlementWindow.handleMatchState('lobby');
    expect(win.close).not.toHaveBeenCalled();
    expect(settlementWindow.getState().activeTab).toBe('lobby-prep');
    expect(win.webContents.send).toHaveBeenCalledWith(SECONDARY_WINDOW_TAB_CHANNEL, 'lobby-prep');

    // 进对局时不再自动关闭副窗口，自动切至「对局」Tab
    settlementWindow.open({ focus: true, tab: 'ally-scout' });
    settlementWindow.handleMatchState('in_game');
    expect(win.close).not.toHaveBeenCalled();
    expect(settlementWindow.getState().activeTab).toBe('in-game');

    // 对局结束切至「结算」Tab → 随后残留的 in_game 轮询不会误关它
    settlementWindow.handleSettlement(makeSettlement('game-end-1'));
    settlementWindow.handleMatchState('in_game');
    expect(win.close).not.toHaveBeenCalled();
    expect(settlementWindow.getState().activeTab).toBe('settlement');

    // 退回大厅后保持打开,让玩家安心打完分
    settlementWindow.handleMatchState('lobby');
    expect(win.close).not.toHaveBeenCalled();
    expect(settlementWindow.getState().activeTab).toBe('settlement');
  });

  it('keeps fresh settlement window open even if a late first in_game poll arrives during Victory linger', () => {
    // 应用刚启动就在局末,之前还没见过 in_game
    settlementWindow.handleSettlement(makeSettlement('game-late-1'));
    const endWin = mocks.created[0];
    settlementWindow.handleMatchState('in_game');
    expect(endWin.close).not.toHaveBeenCalled();
  });

  it('follows smooth 6-tab lifecycle: ally-scout on champ_select without forced jump to ai-recommend, skin-picker on Rift lock, lobby-prep on dodge, and in-game tab on match start', () => {
    const makeMember = (cellId: number, championId: number) => ({
      cellId,
      championId,
      championName: championId > 0 ? `Hero#${championId}` : '',
      championIconUrl: null,
      assignedPosition: 'middle',
      skinId: 0,
      selectedSkinId: -1,
      summonerId: 1000 + cellId,
      puuid: `p-${cellId}`,
      displayName: `Player${cellId}`,
      tagLine: '',
      summonerLevel: 100,
      profileIconId: 1,
      rankedDisplay: ''
    });

    const makeSnap = (
      state: 'idle' | 'champ_select' | 'lobby' | 'in_game',
      opts: { locked?: boolean; allyPicked?: number; enemyPicked?: number } = {}
    ) => {
      const locked = opts.locked ?? false;
      const allyPicked = opts.allyPicked ?? 0;
      const enemyPicked = opts.enemyPicked ?? 0;
      return {
        state,
        summoner: null,
        live: null,
        champSelect:
          state === 'champ_select'
            ? {
                myTeam: Array.from({ length: 5 }, (_, i) =>
                  makeMember(i, i < allyPicked ? 100 + i : 0)
                ),
                theirTeam: Array.from({ length: 5 }, (_, i) =>
                  makeMember(5 + i, i < enemyPicked ? 200 + i : 0)
                ),
                myRole: 'utility',
                myChampionId: locked ? 103 : 0,
                myChampionLocked: locked,
                mySkinId: 0,
                mySelectedSkinId: -1,
                myCellId: 0,
                bannedChampions: []
              }
            : null,
        ranked: [],
        recent: null,
        mastery: [],
        rankedSource: null,
        wsStatus: 'connected' as const,
        lastError: null,
        updatedAt: 1
      };
    };

    expect(hasChampSelectPicks(makeSnap('champ_select', { allyPicked: 0, enemyPicked: 0 }))).toBe(
      false
    );
    expect(hasChampSelectPicks(makeSnap('champ_select', { allyPicked: 1, enemyPicked: 0 }))).toBe(
      false
    );
    expect(hasChampSelectPicks(makeSnap('champ_select', { allyPicked: 0, enemyPicked: 1 }))).toBe(
      true
    );
    expect(hasChampSelectPicks(makeSnap('champ_select', { allyPicked: 2, enemyPicked: 0 }))).toBe(
      true
    );

    // 客户端刚连上(idle → lobby) → 默认停留在「大厅」
    settlementWindow.handleMatchSnapshot(makeSnap('idle'));
    settlementWindow.handleMatchSnapshot(makeSnap('lobby'));
    expect(settlementWindow.getState().activeTab).toBe('lobby-prep');
    expect(mocks.created).toHaveLength(0);

    // 进入选人 → 不抢焦点自动弹出「选人」
    settlementWindow.handleMatchSnapshot(makeSnap('champ_select', { allyPicked: 0, enemyPicked: 0 }));
    expect(mocks.created).toHaveLength(1);
    const win = mocks.created[0];
    expect(settlementWindow.getState().activeTab).toBe('ally-scout');
    expect(settlementWindow.isWindow(win as unknown as Electron.BrowserWindow)).toBe(true);
    win.emit('ready-to-show');
    expect(win.showInactive).toHaveBeenCalledTimes(1);

    // 敌方开始亮/选英雄 → 不强行抢走用户正在看的「选人」页（避免打断发战前思路/自主发言）
    win.webContents.send.mockClear();
    settlementWindow.handleMatchSnapshot(makeSnap('champ_select', { allyPicked: 1, enemyPicked: 1 }));
    expect(settlementWindow.getState().activeTab).toBe('ally-scout');
    expect(win.webContents.send).not.toHaveBeenCalled();

    // 峡谷从「未锁定 → 锁定英雄」→ 顺畅切到「选皮」
    settlementWindow.handleMatchSnapshot(makeSnap('champ_select', { locked: true, allyPicked: 3, enemyPicked: 2 }));
    expect(settlementWindow.getState().activeTab).toBe('skin-picker');
    expect(win.webContents.send).toHaveBeenCalledWith(SECONDARY_WINDOW_TAB_CHANNEL, 'skin-picker');

    // 同一锁定英雄重复轮询 / 回调不再强切，保证玩家可手动切去「攻略」抄符文出装
    win.webContents.send.mockClear();
    settlementWindow.handleMatchSnapshot(makeSnap('champ_select', { locked: true, allyPicked: 3, enemyPicked: 2 }));
    settlementWindow.handleChampionLocked(103);
    expect(win.webContents.send).not.toHaveBeenCalled();

    // 选人秒退回到大厅 → 不再粗暴关闭窗口，而是温和切回「大厅」继续备战下一把
    settlementWindow.handleMatchSnapshot(makeSnap('lobby'));
    expect(win.close).not.toHaveBeenCalled();
    expect(settlementWindow.getState().activeTab).toBe('lobby-prep');
    expect(win.webContents.send).toHaveBeenCalledWith(SECONDARY_WINDOW_TAB_CHANNEL, 'lobby-prep');

    // 大乱斗进房即自动锁定 → 优先落位「选人」看队友，不直接跳过「选人」抢到「选皮」
    win.webContents.send.mockClear();
    settlementWindow.handleMatchSnapshot(makeSnap('champ_select', { locked: true, allyPicked: 5, enemyPicked: 0 }));
    expect(settlementWindow.getState().activeTab).toBe('ally-scout');

    // 离开选人进入对局 → 不自动关闭，直接切至独立「对局」(in-game) Tab 常驻保留十人战力与闪现计时
    settlementWindow.handleMatchSnapshot(makeSnap('in_game'));
    expect(win.close).not.toHaveBeenCalled();
    expect(settlementWindow.getState().activeTab).toBe('in-game');
    expect(win.webContents.send).toHaveBeenCalledWith(SECONDARY_WINDOW_TAB_CHANNEL, 'in-game');
  });

  it('respects manual switch to ai-recommend when champion locks', () => {
    const baseSnap = {
      state: 'champ_select' as const,
      summoner: null,
      live: null,
      champSelect: {
        myTeam: [],
        theirTeam: [],
        myRole: 'MIDDLE',
        myChampionId: 103,
        myChampionLocked: false,
        mySkinId: 0,
        mySelectedSkinId: -1,
        myCellId: 1,
        bannedChampions: []
      },
      ranked: [],
      recent: null,
      mastery: [],
      rankedSource: null,
      wsStatus: 'connected' as const,
      lastError: null,
      updatedAt: 1
    };

    settlementWindow.handleMatchSnapshot(baseSnap);
    expect(settlementWindow.getState().activeTab).toBe('ally-scout');

    // 玩家主动点去「攻略」配符文出装，锁定英雄时不强行切走
    settlementWindow.setActiveTab('ai-recommend');
    settlementWindow.handleMatchSnapshot({
      ...baseSnap,
      champSelect: { ...baseSnap.champSelect, myChampionLocked: true }
    });
    expect(settlementWindow.getState().activeTab).toBe('ai-recommend');
  });

  it('switches to in-game tab on GameStart / loading and keeps it open without auto-hiding when gameTime > 0', () => {
    const base = {
      summoner: null,
      champSelect: null,
      ranked: [],
      recent: null,
      mastery: [],
      rankedSource: null,
      wsStatus: 'connected' as const,
      lastError: null,
      updatedAt: 1
    };

    const champUnlockedSnap = {
      ...base,
      state: 'champ_select' as const,
      live: null,
      gameflowPhase: 'ChampSelect',
      champSelect: {
        myTeam: [],
        theirTeam: [],
        myRole: 'MIDDLE',
        myChampionId: 103,
        myChampionLocked: false,
        mySkinId: 0,
        mySelectedSkinId: -1,
        myCellId: 1,
        bannedChampions: []
      }
    };
    const champLockedSnap = {
      ...champUnlockedSnap,
      champSelect: { ...champUnlockedSnap.champSelect, myChampionLocked: true }
    };
    const loadingGameStartSnap = {
      ...base,
      state: 'lobby' as const,
      live: null,
      gameflowPhase: 'GameStart'
    };
    const loadingZeroFrameSnap = {
      ...base,
      state: 'in_game' as const,
      live: { summonerName: 'Me', currentGold: 500, gameTime: 0, gameMode: 'CLASSIC' },
      gameflowPhase: 'InProgress'
    };
    const liveRiftSnap = {
      ...base,
      state: 'in_game' as const,
      live: { summonerName: 'Me', currentGold: 500, gameTime: 4.5, gameMode: 'CLASSIC' },
      gameflowPhase: 'InProgress'
    };

    expect(isLoadingPhaseSnapshot(loadingGameStartSnap)).toBe(true);
    expect(isLoadingPhaseSnapshot(loadingZeroFrameSnap)).toBe(true);
    expect(isLoadingPhaseSnapshot(liveRiftSnap)).toBe(false);
    expect(isLiveInGameSnapshot(loadingZeroFrameSnap)).toBe(false);
    expect(isLiveInGameSnapshot(liveRiftSnap)).toBe(true);

    // 选人未锁定 → 锁定英雄 → 顺畅切至选皮
    settlementWindow.handleMatchSnapshot(champUnlockedSnap);
    settlementWindow.handleMatchSnapshot(champLockedSnap);
    expect(mocks.created).toHaveLength(1);
    const win = mocks.created[0];
    expect(settlementWindow.getState().activeTab).toBe('skin-picker');

    // 切入 GameStart 读条加载期 → 自动切至独立「对局」(in-game) Tab
    settlementWindow.handleMatchSnapshot(loadingGameStartSnap);
    expect(win.close).not.toHaveBeenCalled();
    expect(settlementWindow.getState().activeTab).toBe('in-game');
    expect(win.webContents.send).toHaveBeenCalledWith(SECONDARY_WINDOW_TAB_CHANNEL, 'in-game');

    // 刚进入 InProgress 但 2999 仍为 gameTime = 0 → 继续保持打开
    settlementWindow.handleMatchSnapshot(loadingZeroFrameSnap);
    expect(win.close).not.toHaveBeenCalled();

    // 检测到 2999 返回 gameTime > 0（正式进入召唤师峡谷）→ 保持打开不自动隐藏
    settlementWindow.handleMatchSnapshot(liveRiftSnap);
    expect(win.close).not.toHaveBeenCalled();
    expect(settlementWindow.getState().activeTab).toBe('in-game');

    // 玩家手动关闭后，同局后续轮询不会反复再把窗口顶出来
    settlementWindow.close();
    settlementWindow.handleMatchSnapshot(liveRiftSnap);
    expect(mocks.created).toHaveLength(1);
  });

  it('collapses to 56x56 edge-snapped Mini Orb, drags/snaps cleanly, and auto-expands on lock or settlement', () => {
    const workArea = { x: 0, y: 0, width: 1920, height: 1040 };
    const collapsedLeft = computeCollapsedOrbBounds(
      { x: 100, y: 200, width: 460, height: 620 },
      workArea
    );
    expect(collapsedLeft.x).toBe(MINI_ORB_EDGE_MARGIN);
    expect(collapsedLeft.width).toBe(MINI_ORB_SIZE);
    expect(collapsedLeft.height).toBe(MINI_ORB_SIZE);

    const snappedRight = computeSnapToEdgeBounds(
      { x: 1400, y: 500, width: MINI_ORB_SIZE, height: MINI_ORB_SIZE },
      workArea
    );
    expect(snappedRight.x).toBe(1920 - MINI_ORB_SIZE - MINI_ORB_EDGE_MARGIN);

    const expanded = computeExpandedBounds(null, snappedRight, workArea);
    expect(expanded.width).toBe(SETTLEMENT_WINDOW_WIDTH);
    expect(expanded.height).toBe(SETTLEMENT_WINDOW_HEIGHT);

    // 打开完整副窗口并折叠为 56×56 悬浮球
    settlementWindow.open({ focus: true, tab: 'lobby-prep' });
    const win = mocks.created[0];
    const collapsedState = settlementWindow.setCollapsed(true);
    expect(collapsedState.collapsed).toBe(true);
    expect(win.setResizable).toHaveBeenCalledWith(false);
    expect(win.setMinimumSize).toHaveBeenCalledWith(MINI_ORB_SIZE, MINI_ORB_SIZE);
    expect(win.bounds.width).toBe(MINI_ORB_SIZE);
    expect(win.bounds.height).toBe(MINI_ORB_SIZE);
    expect(win.webContents.send).toHaveBeenCalledWith(SECONDARY_WINDOW_COLLAPSED_CHANNEL, true);

    // 拖拽到左侧附近并贴边
    settlementWindow.moveOrb(120, 300);
    expect(win.bounds).toEqual({ x: 120, y: 300, width: MINI_ORB_SIZE, height: MINI_ORB_SIZE });
    settlementWindow.snapOrbToEdge();
    expect(win.bounds.x).toBe(MINI_ORB_EDGE_MARGIN);

    // 选人锁定英雄 → 自动恢复为 460×620 完整伴侣卡片并切到「选皮推荐」
    settlementWindow.handleChampionLocked(103);
    expect(settlementWindow.getState().collapsed).toBe(false);
    expect(settlementWindow.getState().activeTab).toBe('skin-picker');
    expect(win.bounds.width).toBe(SETTLEMENT_WINDOW_WIDTH);
    expect(win.bounds.height).toBe(SETTLEMENT_WINDOW_HEIGHT);
    expect(win.webContents.send).toHaveBeenCalledWith(SECONDARY_WINDOW_COLLAPSED_CHANNEL, false);

    // 再次折叠后触发局末结算 → 也自动恢复为完整卡片并切到「局末打分」
    settlementWindow.setCollapsed(true);
    expect(settlementWindow.getState().collapsed).toBe(true);
    settlementWindow.handleSettlement(makeSettlement('game-orb-end'));
    expect(settlementWindow.getState().collapsed).toBe(false);
    expect(settlementWindow.getState().activeTab).toBe('settlement');
    expect(win.bounds.width).toBe(SETTLEMENT_WINDOW_WIDTH);
  });
});
