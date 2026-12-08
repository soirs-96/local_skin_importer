import { BrowserWindow, screen } from 'electron';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { MatchSnapshot, MatchState } from '../shared/match';
import { SETTLEMENT_CHANNEL } from '../shared/settlement';
import type { LocalSettlement, SettlementWindowState } from '../shared/settlement';
import {
  SECONDARY_WINDOW_COLLAPSED_CHANNEL,
  SECONDARY_WINDOW_TAB_CHANNEL,
  type SecondaryWindowTab
} from '../shared/skinPicker';

/**
 * 对局伴侣副窗口 —— 严格按一局游戏从左到右的 6-Tab 线性全生命周期：
 *   「大厅」→「选人」→「攻略」→「选皮」→「对局」→「结算」→（回到）「大厅」
 *
 * 切换原则（温和、单向、绝不跟用户抢页面）：
 * - 大厅 / 空闲(`idle` / `lobby`):默认落位「大厅」;选人秒退回大厅时温和切回「大厅」,不再粗暴关窗;
 * - 进入选人阶段(`champ_select`):不抢焦点弹出「选人」(看我方5人/战前思路/位置自主发言);
 *   敌我亮英雄时仅在顶部「攻略」亮蓝点提醒,不再 2 秒后强行跳走打断发话;
 * - 峡谷锁定英雄(`champ_select` && `locked`):若玩家未手动切去别页,顺畅切至「选皮」(每个锁定英雄仅切一次);
 *   大乱斗一进来即自动锁定的模式优先落位「选人」,不直接跳过队友透视;
 * - 读条加载与正式对局(`GameStart` / `InProgress` / `in_game`):切至独立「对局」Tab,
 *   常驻展示敌我十人战力 + 敌方闪现计时(Alt+1~5) + 局内快捷话术,不再进图自动隐藏;
 * - 对局结束(`settlement`):自动展开(若处于悬浮球)并切到「结算」四维打分;
 * - 渲染进程手动点击任意 Tab 会同步回主进程,主进程在同阶段内绝不覆写用户选择。
 */

export const SETTLEMENT_WINDOW_WIDTH = 520;
export const SETTLEMENT_WINDOW_HEIGHT = 660;
export const SETTLEMENT_WINDOW_MIN_WIDTH = 440;
export const SETTLEMENT_WINDOW_MIN_HEIGHT = 480;
export const SETTLEMENT_WINDOW_MARGIN = 24;
export const MINI_ORB_SIZE = 56;
export const MINI_ORB_EDGE_MARGIN = 12;
/** 局末结算刚弹出后的保护窗口(ms):避免水晶爆炸时残留的 2999 端口把刚弹出的打分窗误关。 */
const POST_SETTLEMENT_GRACE_MS = 30_000;

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * 判断快照是否处于「读条加载期」:
 * - gameflow 处于 GameStart / InProgress 且尚未拿到 2999 局内 `gameTime > 0`;
 * - 或已进入 in_game 但 Live Client 仍处于 `gameTime <= 0` 初始加载帧。
 */
export function isLoadingPhaseSnapshot(snapshot: MatchSnapshot): boolean {
  const phase = snapshot.gameflowPhase ?? '';
  const hasLiveFrames = snapshot.live != null && snapshot.live.gameTime > 0;
  if (hasLiveFrames) return false;
  if (phase === 'GameStart' || phase === 'InProgress') return true;
  if (snapshot.state === 'in_game' && snapshot.live != null && snapshot.live.gameTime <= 0) {
    return true;
  }
  return false;
}

/**
 * 判断快照是否已进入「有选人阵容可分析」的阶段（而非禁用阶段 / 双方 0/5）：
 * 敌方至少亮/选出 1 名英雄，或我方至少选出 2 名英雄时，AI 推荐才有足够阵容上下文。
 */
export function hasChampSelectPicks(snapshot: MatchSnapshot): boolean {
  const cs = snapshot.champSelect;
  if (!cs) return false;
  const enemyPicked = cs.theirTeam.filter((m) => m.championId > 0).length;
  if (enemyPicked >= 1) return true;
  const allyPicked = cs.myTeam.filter((m) => m.championId > 0).length;
  return allyPicked >= 2;
}

/**
 * 判断快照是否已正式进入召唤师峡谷对局画面(严格零遮挡退出条件):
 * - 收到 2999 Live Client 返回且 `gameTime > 0`;
 * - 兼容不含 live 与 gameflowPhase 的旧式合成 `in_game` 快照。
 */
export function isLiveInGameSnapshot(snapshot: MatchSnapshot): boolean {
  if (snapshot.state !== 'in_game') return false;
  if (snapshot.live != null) return snapshot.live.gameTime > 0;
  const phase = snapshot.gameflowPhase ?? '';
  return phase !== 'GameStart' && phase !== 'InProgress';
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

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.max(min, Math.min(max, value));
}

/**
 * 计算从完整卡片折叠为 56×56 边缘贴靠 Mini 悬浮球的目标矩形(吸附至最近的左/右边缘)。
 */
export function computeCollapsedOrbBounds(
  currentBounds: Rect,
  workArea: Rect,
  orbSize = MINI_ORB_SIZE,
  margin = MINI_ORB_EDGE_MARGIN
): Rect {
  const centerX = currentBounds.x + currentBounds.width / 2;
  const workCenterX = workArea.x + workArea.width / 2;
  const snapLeft = centerX < workCenterX;
  const x = snapLeft
    ? workArea.x + margin
    : Math.max(workArea.x, workArea.x + workArea.width - orbSize - margin);
  const centerY = currentBounds.y + currentBounds.height / 2;
  const minY = workArea.y + margin;
  const maxY = workArea.y + workArea.height - orbSize - margin;
  const y = Math.round(clamp(centerY - orbSize / 2, minY, maxY));
  return { x: Math.round(x), y, width: orbSize, height: orbSize };
}

/**
 * 拖拽 Mini 悬浮球松手后,将其吸附到最近的左/右屏幕边缘并约束在工作区内。
 */
export function computeSnapToEdgeBounds(
  currentBounds: Rect,
  workArea: Rect,
  margin = MINI_ORB_EDGE_MARGIN
): Rect {
  const w = currentBounds.width;
  const h = currentBounds.height;
  const centerX = currentBounds.x + w / 2;
  const workCenterX = workArea.x + workArea.width / 2;
  const x =
    centerX < workCenterX
      ? workArea.x + margin
      : Math.max(workArea.x, workArea.x + workArea.width - w - margin);
  const minY = workArea.y + margin;
  const maxY = workArea.y + workArea.height - h - margin;
  const y = Math.round(clamp(currentBounds.y, minY, maxY));
  return { x: Math.round(x), y, width: w, height: h };
}

/**
 * 计算从 Mini 悬浮球恢复为完整伴侣卡片的目标矩形(优先恢复折叠前位置并确保完整落在工作区内)。
 */
export function computeExpandedBounds(
  savedBounds: Rect | null,
  orbBounds: Rect,
  workArea: Rect,
  width = SETTLEMENT_WINDOW_WIDTH,
  height = SETTLEMENT_WINDOW_HEIGHT,
  margin = SETTLEMENT_WINDOW_MARGIN
): Rect {
  const targetW = savedBounds ? Math.max(SETTLEMENT_WINDOW_MIN_WIDTH, savedBounds.width) : width;
  const targetH = savedBounds ? Math.max(SETTLEMENT_WINDOW_MIN_HEIGHT, savedBounds.height) : height;
  const minX = workArea.x;
  const maxX = workArea.x + workArea.width - targetW;
  const minY = workArea.y;
  const maxY = workArea.y + workArea.height - targetH;

  if (savedBounds) {
    return {
      x: Math.round(clamp(savedBounds.x, minX, maxX)),
      y: Math.round(clamp(savedBounds.y, minY, maxY)),
      width: targetW,
      height: targetH
    };
  }

  const orbCenterX = orbBounds.x + orbBounds.width / 2;
  const workCenterX = workArea.x + workArea.width / 2;
  const preferredX =
    orbCenterX < workCenterX
      ? workArea.x + margin
      : workArea.x + workArea.width - targetW - margin;
  const preferredY = orbBounds.y + orbBounds.height / 2 - targetH / 2;

  return {
    x: Math.round(clamp(preferredX, minX, maxX)),
    y: Math.round(clamp(preferredY, minY, maxY)),
    width: targetW,
    height: targetH
  };
}

class SettlementWindowManager {
  private win: BrowserWindow | null = null;
  private pinned = true;
  private collapsed = false;
  private expandedBounds: Rect | null = null;
  private activeTab: SecondaryWindowTab = 'lobby-prep';
  /** 最近一次主动弹出过的对局键 —— 同一局补齐段不再把关掉的窗口顶出来 */
  private lastOpenedKey = '';
  /** 上一次收到的对局状态,用于边沿检测(只在进入对局 / 离开选人 / 客户端刚连上时触发) */
  private lastMatchState: MatchState | null = null;
  /** 最近一次弹出局末打分窗的时间戳 */
  private lastSettlementOpenedAt = 0;
  /** 本次选人阶段是否已自动弹出过「选人」 —— 避免玩家关掉后每 2 秒又顶出来 */
  private poppedAllyScoutForChampSelect = false;
  /** 本次选人阶段是否经历过未锁定状态（用于区分正常峡谷 BP 锁定 vs 大乱斗进房即锁定） */
  private champSelectSawUnlocked = false;
  /** 本次选人阶段已自动切到「选皮」的锁定英雄 ID(0 = 尚未切过) */
  private poppedSkinPickerChampId = 0;
  /** 本局是否已触发过「对局」Tab 自动展示 */
  private poppedInGameTab = false;
  /** 当前阶段内用户是否手动切过 Tab（尊重用户主动切换，不在同阶段内强行抢走） */
  private userPickedTabInPhase = false;

  /** 判断某个 BrowserWindow 实例是不是当前副窗口(用于主窗口聚焦查找)。 */
  isWindow(candidate: BrowserWindow): boolean {
    return this.win !== null && this.win === candidate;
  }

  getState(): SettlementWindowState {
    return { pinned: this.pinned, activeTab: this.activeTab, collapsed: this.collapsed };
  }

  /**
   * 同步渲染进程手动点击的标签页：
   * 让主进程始终掌握真实 activeTab，并在当前阶段内尊重用户的手动选择。
   */
  setActiveTab(tab: SecondaryWindowTab): SettlementWindowState {
    this.activeTab = tab;
    this.userPickedTabInPhase = true;
    return this.getState();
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
   * 切换 Mini 悬浮球折叠态(56×56 边缘圆球 ↔ 460×620 完整伴侣卡片)。
   */
  setCollapsed(collapsed: boolean): SettlementWindowState {
    if (this.collapsed === collapsed) {
      return this.getState();
    }
    this.collapsed = collapsed;
    if (this.win && !this.win.isDestroyed()) {
      const workArea = screen.getPrimaryDisplay().workArea;
      const currentBounds = this.win.getBounds();
      if (collapsed) {
        if (currentBounds.width >= SETTLEMENT_WINDOW_MIN_WIDTH) {
          this.expandedBounds = { ...currentBounds };
        }
        const orbBounds = computeCollapsedOrbBounds(currentBounds, workArea);
        this.win.setResizable(false);
        this.win.setMinimumSize(MINI_ORB_SIZE, MINI_ORB_SIZE);
        if (typeof this.win.setBackgroundColor === 'function') {
          this.win.setBackgroundColor('#00000000');
        }
        this.win.setBounds(orbBounds, true);
      } else {
        const nextBounds = computeExpandedBounds(this.expandedBounds, currentBounds, workArea);
        this.win.setMinimumSize(SETTLEMENT_WINDOW_MIN_WIDTH, SETTLEMENT_WINDOW_MIN_HEIGHT);
        if (typeof this.win.setBackgroundColor === 'function') {
          this.win.setBackgroundColor('#00000000');
        }
        this.win.setBounds(nextBounds, true);
      }
      this.win.webContents.send(SECONDARY_WINDOW_COLLAPSED_CHANNEL, this.collapsed);
    }
    return this.getState();
  }

  /** 拖拽 Mini 悬浮球时实时更新窗口位置。 */
  moveOrb(x: number, y: number): void {
    if (!this.win || this.win.isDestroyed() || !this.collapsed) return;
    const workArea = screen.getPrimaryDisplay().workArea;
    const clampedX = Math.round(clamp(x, workArea.x, workArea.x + workArea.width - MINI_ORB_SIZE));
    const clampedY = Math.round(clamp(y, workArea.y, workArea.y + workArea.height - MINI_ORB_SIZE));
    this.win.setBounds(
      { x: clampedX, y: clampedY, width: MINI_ORB_SIZE, height: MINI_ORB_SIZE },
      false
    );
  }

  /** 拖拽 Mini 悬浮球松手后吸附到最近的左/右屏幕边缘。 */
  snapOrbToEdge(): void {
    if (!this.win || this.win.isDestroyed() || !this.collapsed) return;
    const workArea = screen.getPrimaryDisplay().workArea;
    const snapped = computeSnapToEdgeBounds(this.win.getBounds(), workArea);
    this.win.setBounds(snapped, true);
  }

  /**
   * 打开(或唤起)副窗口,可选指定目标标签页与是否从悬浮球自动展开。
   */
  open(
    options: { focus?: boolean; tab?: SecondaryWindowTab; expand?: boolean } = {}
  ): BrowserWindow {
    const focus = options.focus ?? true;
    if (options.tab) {
      this.activeTab = options.tab;
    }

    if (this.win && !this.win.isDestroyed()) {
      if (this.win.isMinimized()) this.win.restore();
      if (options.expand && this.collapsed) {
        this.setCollapsed(false);
      }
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

    // 新建窗口默认以完整 460×620 卡片态打开
    this.collapsed = false;
    const workArea = screen.getPrimaryDisplay().workArea;
    const { x, y } = computeSettlementWindowPosition(workArea);

    const iconCandidates = [
      join(process.resourcesPath ?? '', 'icon.ico'),
      join(__dirname, '../../resources/icon.ico'),
      join(__dirname, '../../resources/icon.png')
    ];
    const icon = iconCandidates.find((p) => p && existsSync(p));

    const win = new BrowserWindow({
      width: SETTLEMENT_WINDOW_WIDTH,
      height: SETTLEMENT_WINDOW_HEIGHT,
      minWidth: MINI_ORB_SIZE,
      minHeight: MINI_ORB_SIZE,
      x,
      y,
      title: '对局浮窗 · LOL 皮肤助手',
      ...(icon ? { icon } : {}),
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      hasShadow: false,
      thickFrame: false,
      // Windows 下 transparent: true 若开启 resizable/thickFrame 会由 DWM 绘出方形白边，
      // 固定为 false 并由 setBounds 精准在 460×620 与 56×56 之间切换，确保圆形悬浮球四角完全透明
      resizable: false,
      maximizable: false,
      fullscreenable: false,
      alwaysOnTop: this.pinned,
      show: false,
      autoHideMenuBar: true,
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
        this.collapsed = false;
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
   * 选人阶段锁定英雄:若处于悬浮球则自动恢复为完整卡片,以不抢焦点方式切到「选皮」标签页,
   * 不打断玩家在英雄联盟客户端里配符文、换召唤师技能。
   * - 同一英雄只切一次；
   * - 若玩家已主动切去「攻略」抄符文/出装，不强行抢走页面。
   */
  handleChampionLocked(championId = 0): void {
    const key = championId > 0 ? championId : -1;
    if (this.poppedSkinPickerChampId === key) return;
    this.poppedSkinPickerChampId = key;
    this.poppedAllyScoutForChampSelect = true;
    if (
      this.userPickedTabInPhase &&
      (this.activeTab === 'hero-guide' || this.activeTab === 'ai-recommend')
    ) {
      return;
    }
    this.open({ focus: false, tab: 'skin-picker', expand: true });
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
    this.collapsed = false;
  }

  /**
   * 跟随完整对局快照自动编排副窗口 6-Tab 线性全生命周期:
   *  1. 大厅 / 空闲 →「大厅」(lobby-prep)
   *  2. 进入选人 →「选人」(ally-scout)；敌我亮英雄仅点亮「攻略」提示点，不抢走当前页
   *  3. 峡谷锁定英雄 →「选皮」(skin-picker)（每个英雄仅切一次；大乱斗进房即锁定则先落位「选人」）
   *  4. 读条加载 / 正式对局 →「对局」(in-game)（常驻十人战力 + 闪现计时 + 快捷话术，不自动隐藏）
   *  5. 对局结束 →「结算」(settlement)（自动展开，30s 保护期防残留 2999 误切）
   */
  handleMatchSnapshot(snapshot: MatchSnapshot): void {
    const inLiveGame = isLiveInGameSnapshot(snapshot);
    const inLoading = isLoadingPhaseSnapshot(snapshot);

    if (inLoading || inLiveGame) {
      this.lastMatchState = inLiveGame ? 'in_game' : snapshot.state;
      this.poppedAllyScoutForChampSelect = false;
      this.champSelectSawUnlocked = false;
      this.poppedSkinPickerChampId = 0;

      const inSettlementGrace =
        this.activeTab === 'settlement' &&
        Date.now() - this.lastSettlementOpenedAt < POST_SETTLEMENT_GRACE_MS;
      if (!inSettlementGrace && !this.poppedInGameTab) {
        this.poppedInGameTab = true;
        this.userPickedTabInPhase = false;
        this.open({ focus: false, tab: 'in-game' });
      }
      return;
    }

    this.poppedInGameTab = false;
    this.handleMatchState(snapshot.state);

    if (snapshot.state === 'champ_select') {
      const locked = snapshot.champSelect?.myChampionLocked === true;
      if (!locked) {
        this.champSelectSawUnlocked = true;
        if (!this.poppedAllyScoutForChampSelect) {
          this.poppedAllyScoutForChampSelect = true;
          this.userPickedTabInPhase = false;
          this.open({ focus: false, tab: 'ally-scout' });
        }
        return;
      }

      // 进选人房第一帧就已锁定（典型场景：大乱斗/海克斯大乱斗自动分英雄）→
      // 优先落位「选人」看队友战绩与发战前思路，不直接跳过「选人」抢去「选皮」。
      if (!this.poppedAllyScoutForChampSelect && !this.champSelectSawUnlocked) {
        this.poppedAllyScoutForChampSelect = true;
        this.userPickedTabInPhase = false;
        this.open({ focus: false, tab: 'ally-scout' });
        return;
      }

      // 正常召唤师峡谷从「未锁定 → 锁定英雄」→ 顺畅切至「选皮」（每个英雄仅切一次）
      this.handleChampionLocked(snapshot.champSelect?.myChampionId ?? 0);
      return;
    }

    this.poppedAllyScoutForChampSelect = false;
    this.champSelectSawUnlocked = false;
    this.poppedSkinPickerChampId = 0;
  }

  /**
   * 跟随对局阶段自动编排副窗口默认落位:
   * - 客户端刚连上(`null`/`idle` → `lobby`):默认落位「大厅」(不打断局末打分);
   * - 进入对局(`in_game`):不再自动关闭副窗口,由「对局」Tab 常驻承载十人战力与闪现计时;
   * - 选人秒退回到大厅/空闲(`champ_select → lobby/idle`):若当前停在选人相关标签,
   *   温和切回「大厅」而不是粗暴关闭窗口，方便玩家无缝续排下一把。
   */
  handleMatchState(state: MatchState): void {
    const prev = this.lastMatchState;
    this.lastMatchState = state;

    if (state !== 'champ_select') {
      this.poppedAllyScoutForChampSelect = false;
      this.champSelectSawUnlocked = false;
      this.poppedSkinPickerChampId = 0;
    }

    if (state === 'in_game') {
      const inSettlementGrace =
        this.activeTab === 'settlement' &&
        Date.now() - this.lastSettlementOpenedAt < POST_SETTLEMENT_GRACE_MS;
      if (!inSettlementGrace && !this.poppedInGameTab) {
        this.poppedInGameTab = true;
        this.activeTab = 'in-game';
        this.userPickedTabInPhase = false;
        if (this.win && !this.win.isDestroyed()) {
          this.win.webContents.send(SECONDARY_WINDOW_TAB_CHANNEL, 'in-game');
        }
      }
      return;
    }

    this.poppedInGameTab = false;

    if (
      prev === 'champ_select' &&
      (state === 'lobby' || state === 'idle') &&
      (this.activeTab === 'skin-picker' ||
        this.activeTab === 'hero-guide' ||
        this.activeTab === 'ai-recommend' ||
        this.activeTab === 'ally-scout')
    ) {
      this.activeTab = 'lobby-prep';
      this.userPickedTabInPhase = false;
      if (this.win && !this.win.isDestroyed()) {
        this.win.webContents.send(SECONDARY_WINDOW_TAB_CHANNEL, 'lobby-prep');
      }
      return;
    }

    if ((prev === null || prev === 'idle') && state === 'lobby') {
      const inSettlementGrace =
        this.activeTab === 'settlement' &&
        Date.now() - this.lastSettlementOpenedAt < POST_SETTLEMENT_GRACE_MS;
      if (!inSettlementGrace && this.activeTab !== 'settlement') {
        this.activeTab = 'lobby-prep';
        this.userPickedTabInPhase = false;
        if (this.win && !this.win.isDestroyed()) {
          this.win.webContents.send(SECONDARY_WINDOW_TAB_CHANNEL, 'lobby-prep');
        }
      }
    }
  }

  /**
   * 主进程收到一条局末结算事件时的统一入口:
   * - 新的一局(key 变化):自动展开(若处于悬浮球)并弹出副窗口切到「结算」推送事件;
   * - 同一局补齐段(key 未变):仅在副窗口仍打开时推送更新,不再把已关掉的窗口重新弹出来。
   */
  handleSettlement(local: LocalSettlement): void {
    const isNewMatch = local.key !== this.lastOpenedKey;

    if (isNewMatch) {
      this.lastOpenedKey = local.key;
      this.lastSettlementOpenedAt = Date.now();
      this.userPickedTabInPhase = false;
      const win = this.open({ focus: true, tab: 'settlement', expand: true });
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
    this.collapsed = false;
    this.expandedBounds = null;
    this.activeTab = 'lobby-prep';
    this.lastOpenedKey = '';
    this.lastMatchState = null;
    this.lastSettlementOpenedAt = 0;
    this.poppedAllyScoutForChampSelect = false;
    this.champSelectSawUnlocked = false;
    this.poppedSkinPickerChampId = 0;
    this.poppedInGameTab = false;
    this.userPickedTabInPhase = false;
  }
}

export const settlementWindow = new SettlementWindowManager();
