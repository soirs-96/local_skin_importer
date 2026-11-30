import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SETTLEMENT_CHANNEL } from '../../shared/settlement';
import type { LocalSettlement } from '../../shared/settlement';
import { SECONDARY_WINDOW_TAB_CHANNEL } from '../../shared/skinPicker';

type Listener = (...args: unknown[]) => void;

interface MockWinInstance {
  options: Record<string, unknown>;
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
  SETTLEMENT_WINDOW_HEIGHT,
  SETTLEMENT_WINDOW_MARGIN,
  SETTLEMENT_WINDOW_WIDTH,
  computeSettlementWindowPosition,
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

  it('creates a frameless always-on-top window loading /settlement hash route', () => {
    settlementWindow.open();
    expect(mocks.created).toHaveLength(1);
    const win = mocks.created[0];
    expect(win.options.frame).toBe(false);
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
    expect(settlementWindow.getState()).toEqual({ pinned: true, activeTab: 'settlement' });
    settlementWindow.open();
    const first = mocks.created[0];

    expect(settlementWindow.setPinned(false)).toEqual({ pinned: false, activeTab: 'settlement' });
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

  it('auto-hides when entering in_game or leaving champ_select, without closing fresh post-game settlement', () => {
    // 选人阶段锁定弹出选皮窗
    settlementWindow.handleMatchState('champ_select');
    settlementWindow.handleChampionLocked();
    const pickerWin = mocks.created[0];
    expect(pickerWin.close).not.toHaveBeenCalled();

    // 离开选人(进加载页/大厅) → 立刻收起选皮窗
    settlementWindow.handleMatchState('lobby');
    expect(pickerWin.close).toHaveBeenCalledTimes(1);

    // 进对局时即便切在局末打分标签也会自动收起
    settlementWindow.open({ focus: true, tab: 'settlement' });
    const oldSettlementWin = mocks.created[1];
    settlementWindow.handleMatchState('in_game');
    expect(oldSettlementWin.close).toHaveBeenCalledTimes(1);

    // 对局结束弹出局末打分窗 → 随后残留的 in_game 轮询不会误关它
    settlementWindow.handleSettlement(makeSettlement('game-end-1'));
    const endWin = mocks.created[2];
    settlementWindow.handleMatchState('in_game');
    expect(endWin.close).not.toHaveBeenCalled();

    // 退回大厅后保持打开,让玩家安心打完分
    settlementWindow.handleMatchState('lobby');
    expect(endWin.close).not.toHaveBeenCalled();
  });

  it('keeps fresh settlement window open even if a late first in_game poll arrives during Victory linger', () => {
    // 应用刚启动就在局末,之前还没见过 in_game
    settlementWindow.handleSettlement(makeSettlement('game-late-1'));
    const endWin = mocks.created[0];
    settlementWindow.handleMatchState('in_game');
    expect(endWin.close).not.toHaveBeenCalled();
  });

  it('auto-pops ai-recommend on unlocked champ_select, switches to skin-picker on lock, and hides on leave', () => {
    const makeSnap = (state: 'champ_select' | 'lobby' | 'in_game', locked = false) => ({
      state,
      summoner: null,
      live: null,
      champSelect:
        state === 'champ_select'
          ? {
              myTeam: [],
              theirTeam: [],
              myRole: 'MIDDLE',
              myChampionId: locked ? 103 : 0,
              myChampionLocked: locked,
              mySkinId: 0,
              mySelectedSkinId: -1,
              myCellId: 1,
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
    });

    // 进入选人且未锁英雄 → 不抢焦点自动弹出「AI 推荐」
    settlementWindow.handleMatchSnapshot(makeSnap('champ_select', false));
    expect(mocks.created).toHaveLength(1);
    const win = mocks.created[0];
    expect(settlementWindow.getState().activeTab).toBe('ai-recommend');
    expect(settlementWindow.isWindow(win as unknown as Electron.BrowserWindow)).toBe(true);
    win.emit('ready-to-show');
    expect(win.showInactive).toHaveBeenCalledTimes(1);

    // 同一轮选人继续轮询不会重复新建窗口
    settlementWindow.handleMatchSnapshot(makeSnap('champ_select', false));
    expect(mocks.created).toHaveLength(1);

    // 锁定英雄 → 无缝切到「选皮推荐」
    settlementWindow.handleChampionLocked();
    expect(settlementWindow.getState().activeTab).toBe('skin-picker');
    expect(win.webContents.send).toHaveBeenCalledWith(SECONDARY_WINDOW_TAB_CHANNEL, 'skin-picker');

    // 离开选人回到大厅 → 自动收起
    settlementWindow.handleMatchSnapshot(makeSnap('lobby', false));
    expect(win.close).toHaveBeenCalledTimes(1);

    // 下一轮选人未锁英雄 → 再次弹出「AI 推荐」
    settlementWindow.handleMatchSnapshot(makeSnap('champ_select', false));
    expect(mocks.created).toHaveLength(2);
    expect(settlementWindow.getState().activeTab).toBe('ai-recommend');

    // 离开选人时即便停在「AI 推荐」也会自动收起
    settlementWindow.handleMatchSnapshot(makeSnap('lobby', false));
    expect(mocks.created[1].close).toHaveBeenCalledTimes(1);
  });
});
