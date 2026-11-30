import { BrowserWindow, screen } from 'electron';
import { join } from 'node:path';
import type { MatchSnapshot, MatchState } from '../shared/match';
import { SETTLEMENT_CHANNEL } from '../shared/settlement';
import type { LocalSettlement, SettlementWindowState } from '../shared/settlement';
import {
  SECONDARY_WINDOW_TAB_CHANNEL,
  type SecondaryWindowTab
} from '../shared/skinPicker';

/**
 * 对局伴侣副窗口(集成「AI 推荐」「选皮推荐」「局末打分」3 个时间线标签页)。
 *
 * 独立于主窗口的轻量无边框卡片窗:
 * - 进入选人阶段且尚未锁定英雄:不抢焦点(`showInactive`)自动弹出并激活「AI 推荐」;
 * - 选人阶段锁定英雄:无缝切换至「选皮推荐」(仍可随时手动切回「AI 推荐」看天赋/出装);
 * - 离开选人进入加载或正式进入对局(`in_game`):自动关闭释放进程,不遮挡游戏画面;
 * - 对局结束:自动弹出并切到「局末打分」(含 30s 局末保护期防 2999 残留误关)。
 * - 主窗口关闭或应用退出时一并销毁,避免残留孤立副窗口阻止进程退出。
 */

export const SETTLEMENT_WINDOW_WIDTH = 460;
export const SETTLEMENT_WINDOW_HEIGHT = 620;
export const SETTLEMENT_WINDOW_MARGIN = 24;
/** 局末结算刚弹出后的保护窗口(ms):避免水晶爆炸时残留的 2999 端口把刚弹出的打分窗误关。 */
const POST_SETTLEMENT_GRACE_MS = 30_000;

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * 计算副窗口默认的右下角位置(落在工作区内,不被任务栏遮挡)。
 */
export function computeSettlementWindowPosition(
  workArea: Rect,
  width = SETTLEMENT_WINDOW_WIDTH,
  height = SETTLEMENT_WINDOW_HEIGHT,
  margin = SETTLEMENT_WINDOW_MARGIN
): { x: number; y: number } {
  const x = Math.max(workArea.x, Math.round(workArea.x + workArea.width - width - margin));
  const y = Math.max(workArea.y, Math.round(workArea.y + workArea.height - height - margin));
  return { x, y };
}

class SettlementWindowManager {
  private win: BrowserWindow | null = null;
  private pinned = true;
  private activeTab: SecondaryWindowTab = 'settlement';
  /** 最近一次主动弹出过的对局键 —— 同一局补齐段不再把关掉的窗口顶出来 */
  private lastOpenedKey = '';
  /** 上一次收到的对局状态,用于边沿检测(只在进入对局 / 离开选人时自动收起) */
  private lastMatchState: MatchState | null = null;
  /** 最近一次弹出局末打分窗的时间戳 */
  private lastSettlementOpenedAt = 0;
  /** 本次选人阶段是否已自动弹出过「AI 推荐」 —— 避免玩家关掉后每 2 秒又顶出来 */
  private poppedAiForChampSelect = false;

  /** 判断某个 BrowserWindow 实例是不是当前副窗口(用于主窗口聚焦查找)。 */
  isWindow(candidate: BrowserWindow): boolean {
    return this.win !== null && this.win === candidate;
  }

  getState(): SettlementWindowState {
    return { pinned: this.pinned, activeTab: this.activeTab };
  }

  /**
   * 切换置顶状态。窗口开着时立即生效,关着时记住偏好供下次打开沿用。
   */
  setPinned(pinned: boolean): SettlementWindowState {
    this.pinned = pinned;
    if (this.win && !this.win.isDestroyed()) {
      this.win.setAlwaysOnTop(pinned);
    }
    return this.getState();
  }

  /**
   * 打开(或唤起)副窗口,可选指定目标标签页。
   */
  open(options: { focus?: boolean; tab?: SecondaryWindowTab } = {}): BrowserWindow {
    const focus = options.focus ?? true;
    if (options.tab) {
      this.activeTab = options.tab;
    }

    if (this.win && !this.win.isDestroyed()) {
      if (this.win.isMinimized()) this.win.restore();
      this.win.setAlwaysOnTop(this.pinned);
      if (options.tab) {
        this.win.webContents.send(SECONDARY_WINDOW_TAB_CHANNEL, options.tab);
      }
      if (focus) {
        this.win.show();
        this.win.focus();
      } else {
        this.win.showInactive();
      }
      return this.win;
    }

    const workArea = screen.getPrimaryDisplay().workArea;
    const { x, y } = computeSettlementWindowPosition(workArea);

    const win = new BrowserWindow({
      width: SETTLEMENT_WINDOW_WIDTH,
      height: SETTLEMENT_WINDOW_HEIGHT,
      minWidth: 400,
      minHeight: 460,
      x,
      y,
      title: '对局浮窗 · LOL 皮肤助手',
      frame: false,
      resizable: true,
      maximizable: false,
      fullscreenable: false,
      alwaysOnTop: this.pinned,
      show: false,
      autoHideMenuBar: true,
      backgroundColor: '#070b11',
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true
      }
    });

    this.win = win;

    win.once('ready-to-show', () => {
      if (win.isDestroyed()) return;
      win.setAlwaysOnTop(this.pinned);
      if (focus) {
        win.show();
        win.focus();
      } else {
        win.showInactive();
      }
    });

    win.on('closed', () => {
      if (this.win === win) {
        this.win = null;
      }
    });

    // 与主窗口一致的导航加固:禁止 window.open 和跳离本地页面
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (event, url) => {
      const parsed = new URL(url);
      if (parsed.origin !== 'http://localhost:5173' && parsed.origin !== 'file://') {
        event.preventDefault();
      }
    });

    const devUrl = process.env['ELECTRON_RENDERER_URL'];
    if (devUrl) {
      const normalized = devUrl.replace(/\/$/, '');
      void win.loadURL(`${normalized}/#/settlement`);
    } else {
      void win.loadFile(join(__dirname, '../renderer/index.html'), { hash: '/settlement' });
    }

    return win;
  }

  /**
   * 选人阶段锁定英雄:以不抢焦点方式弹出并切到「选皮推荐」标签页,
   * 不打断玩家在英雄联盟客户端里配符文、换召唤师技能。
   */
  handleChampionLocked(): void {
    this.open({ focus: false, tab: 'skin-picker' });
  }

  /**
   * 关闭副窗口(用户点关闭 / 稍后再评 / 提交成功)。
   */
  close(): void {
    if (this.win && !this.win.isDestroyed()) {
      this.win.close();
    }
  }

  /**
   * 销毁副窗口(主窗口关闭或应用退出时调用)。
   */
  destroy(): void {
    if (this.win && !this.win.isDestroyed()) {
      this.win.destroy();
    }
    this.win = null;
  }

  /**
   * 跟随完整对局快照自动编排副窗口时间线:
   * - 选人未锁定英雄 → 首次进入本轮选人时以不抢焦点方式弹出「AI 推荐」;
   * - 离开选人 / 进入对局 → 自动收起(保留局末 30s 保护期)。
   */
  handleMatchSnapshot(snapshot: MatchSnapshot): void {
    this.handleMatchState(snapshot.state);

    if (snapshot.state === 'champ_select') {
      const locked = snapshot.champSelect?.myChampionLocked === true;
      if (!locked && !this.poppedAiForChampSelect) {
        this.poppedAiForChampSelect = true;
        this.open({ focus: false, tab: 'ai-recommend' });
      }
      return;
    }

    this.poppedAiForChampSelect = false;
  }

  /**
   * 跟随对局阶段自动隐藏(关闭)副窗口,让浮窗只在「选英雄阶段」和「游戏结束后」出现:
   * - 进入对局(`!in_game → in_game`):自动关闭副窗口(既不遮挡画面,也释放对局期间的渲染进程内存);
   *   使用边沿检测 + 局末保护期,避免水晶爆炸那几秒残留的 2999 端口把刚弹出的打分窗误关。
   * - 离开选人(`champ_select → 非 champ_select`):若当前停在「AI 推荐」或「选皮推荐」标签
   *   (进入加载界面或有人秒退回到大厅),立刻收起副窗口。
   */
  handleMatchState(state: MatchState): void {
    const prev = this.lastMatchState;
    this.lastMatchState = state;

    if (state !== 'champ_select') {
      this.poppedAiForChampSelect = false;
    }

    if (prev !== 'in_game' && state === 'in_game') {
      if (
        this.activeTab === 'settlement' &&
        Date.now() - this.lastSettlementOpenedAt < POST_SETTLEMENT_GRACE_MS
      ) {
        return;
      }
      this.close();
      return;
    }

    if (
      prev === 'champ_select' &&
      state !== 'champ_select' &&
      (this.activeTab === 'skin-picker' || this.activeTab === 'ai-recommend')
    ) {
      this.close();
    }
  }

  /**
   * 主进程收到一条局末结算事件时的统一入口:
   * - 新的一局(key 变化):自动弹出副窗口并切到「局末打分」推送事件;
   * - 同一局补齐段(key 未变):仅在副窗口仍打开时推送更新,不再把已关掉的窗口重新弹出来。
   */
  handleSettlement(local: LocalSettlement): void {
    const isNewMatch = local.key !== this.lastOpenedKey;

    if (isNewMatch) {
      this.lastOpenedKey = local.key;
      this.lastSettlementOpenedAt = Date.now();
      const win = this.open({ focus: true, tab: 'settlement' });
      win.webContents.send(SETTLEMENT_CHANNEL, local);
      // 如果窗口刚创建尚未挂载监听器,挂载后 SettlementWindow.vue 也会主动调 getSettlement() 拿完整数据
      return;
    }

    // 同一局的补齐段:只在副窗口还开着时推送就地刷新
    if (this.win && !this.win.isDestroyed()) {
      this.win.webContents.send(SETTLEMENT_CHANNEL, local);
    }
  }

  /** 测试用:重置内部状态 */
  _resetForTest(): void {
    this.win = null;
    this.pinned = true;
    this.activeTab = 'settlement';
    this.lastOpenedKey = '';
    this.lastMatchState = null;
    this.lastSettlementOpenedAt = 0;
    this.poppedAiForChampSelect = false;
  }
}

export const settlementWindow = new SettlementWindowManager();
