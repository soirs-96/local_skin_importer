import { BrowserWindow, screen } from 'electron';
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
 * 对局伴侣副窗口(集成「大厅备战」「AI 推荐」「选皮推荐」「局末打分」4 个全生命周期标签页 + 加载期战力透视 + Mini 悬浮球模式)。
 *
 * 独立于主窗口的轻量无边框卡片窗:
 * - 大厅 / 空闲(`idle` / `lobby`):手动打开或客户端刚连上时默认停留在「大厅备战」;
 * - 进入选人阶段且尚未锁定英雄(`champ_select` && `!locked`):不抢焦点(`showInactive`)自动弹出并切至「AI 推荐」;
 * - 选人阶段锁定英雄(`champ_select` && `locked`):自动展开(若处于悬浮球)并无缝切换至「选皮推荐」;
 * - 读条加载期(`GameStart` / `InProgress` 且尚无 2999 `gameTime > 0`):保持打开展示「本局战力透视」十人卡片;
 * - 正式进入对局(检测到 2999 `gameTime > 0`):立刻自动关闭释放进程与画面视野(保留 30s 局末保护期);
 * - 对局结束(`settlement`):自动展开并切到「局末打分」;
 * - Mini 悬浮球模式:支持一键折叠为 56×56 边缘贴靠圆球,点击或触发选人锁定/局末结算自动恢复 460×620 卡片。
 */

export const SETTLEMENT_WINDOW_WIDTH = 460;
export const SETTLEMENT_WINDOW_HEIGHT = 620;
export const SETTLEMENT_WINDOW_MIN_WIDTH = 400;
export const SETTLEMENT_WINDOW_MIN_HEIGHT = 460;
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
  const hasLiveFrames = snapshot.live !== null && snapshot.live.gameTime > 0;
  if (hasLiveFrames) return false;
  if (phase === 'GameStart' || phase === 'InProgress') return true;
  if (snapshot.state === 'in_game' && snapshot.live !== null && snapshot.live.gameTime <= 0) {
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
  if (snapshot.live !== null) return snapshot.live.gameTime > 0;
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
  /** 本次选人阶段是否已自动弹出过「队友透视」 —— 避免玩家关掉后每 2 秒又顶出来 */
  private poppedAllyScoutForChampSelect = false;
  /** 本次选人阶段是否已自动切到过「AI 推荐」 —— 允许玩家手动点回「队友透视」 */
  private poppedAiForChampSelect = false;
  /** 本次选人阶段已自动切到「选皮推荐」的锁定英雄 ID(0 = 尚未切过) —— 允许玩家手动点回「AI 推荐」 */
  private poppedSkinPickerChampId = 0;
  /** 本次读条加载期是否已触发过「本局战力透视」自动展示 */
  private poppedLoadingScout = false;

  /** 判断某个 BrowserWindow 实例是不是当前副窗口(用于主窗口聚焦查找)。 */
  isWindow(candidate: BrowserWindow): boolean {
    return this.win !== null && this.win === candidate;
  }

  getState(): SettlementWindowState {
    return { pinned: this.pinned, activeTab: this.activeTab, collapsed: this.collapsed };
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

    const win = new BrowserWindow({
      width: SETTLEMENT_WINDOW_WIDTH,
      height: SETTLEMENT_WINDOW_HEIGHT,
      minWidth: MINI_ORB_SIZE,
      minHeight: MINI_ORB_SIZE,
      x,
      y,
      title: '对局浮窗 · LOL 皮肤助手',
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
   * 选人阶段锁定英雄:若处于悬浮球则自动恢复为完整卡片,以不抢焦点方式弹出并切到「选皮推荐」标签页,
   * 不打断玩家在英雄联盟客户端里配符文、换召唤师技能。
   * 同一英雄在一次选人中只自动切换一次,确保玩家能随时手动点回「AI 推荐」抄天赋出装。
   */
  handleChampionLocked(championId = 0): void {
    const key = championId > 0 ? championId : -1;
    if (this.poppedSkinPickerChampId === key) return;
    this.poppedSkinPickerChampId = key;
    this.poppedAllyScoutForChampSelect = true;
    this.poppedAiForChampSelect = true;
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
   * 跟随完整对局快照自动编排副窗口全生命周期:
   * - 正式进入对局(检测到 2999 `gameTime > 0`):立刻自动隐藏关闭,严格零遮挡(保留局末 30s 保护期);
   * - 读条加载期(`GameStart` / `InProgress` 且尚无 2999 `gameTime > 0`):保持/弹出副窗口展示「本局战力透视」;
   * - 大厅/空闲(`idle` / `lobby`):客户端刚连上时默认落位「大厅备战」;
   * - 选人未锁定英雄(`champ_select` && `!locked`):首次进入本轮选人时以不抢焦点方式弹出「AI 推荐」;
   * - 选人已锁定英雄(`champ_select` && `locked`):自动展开并无缝切换至「选皮推荐」(每个锁定英雄只切一次)。
   */
  handleMatchSnapshot(snapshot: MatchSnapshot): void {
    if (isLiveInGameSnapshot(snapshot)) {
      this.poppedLoadingScout = false;
      this.poppedAllyScoutForChampSelect = false;
      this.poppedAiForChampSelect = false;
      this.poppedSkinPickerChampId = 0;
      this.handleMatchState('in_game');
      return;
    }

    if (isLoadingPhaseSnapshot(snapshot)) {
      // 仍在读条加载期(哪怕 2999 刚吐出 gameTime=0 初始帧)不把 lastMatchState 记成 'in_game',
      // 确保正式进入峡谷(gameTime > 0)时边沿检测 `prev !== 'in_game'` 必然触发零遮挡关闭。
      this.lastMatchState = 'lobby';
      this.poppedAllyScoutForChampSelect = false;
      this.poppedAiForChampSelect = false;
      this.poppedSkinPickerChampId = 0;
      if (!this.poppedLoadingScout) {
        this.poppedLoadingScout = true;
        this.open({ focus: false });
      }
      return;
    }

    this.poppedLoadingScout = false;
    this.handleMatchState(snapshot.state);

    if (snapshot.state === 'champ_select') {
      const locked = snapshot.champSelect?.myChampionLocked === true;
      if (locked) {
        this.handleChampionLocked(snapshot.champSelect?.myChampionId ?? 0);
        return;
      }
      if (hasChampSelectPicks(snapshot)) {
        this.poppedAllyScoutForChampSelect = true;
        if (!this.poppedAiForChampSelect) {
          this.poppedAiForChampSelect = true;
          this.open({ focus: false, tab: 'ai-recommend' });
        }
        return;
      }
      if (!this.poppedAllyScoutForChampSelect) {
        this.poppedAllyScoutForChampSelect = true;
        this.open({ focus: false, tab: 'ally-scout' });
      }
      return;
    }

    this.poppedAllyScoutForChampSelect = false;
    this.poppedAiForChampSelect = false;
    this.poppedSkinPickerChampId = 0;
  }

  /**
   * 跟随对局阶段自动编排副窗口隐藏与默认落位:
   * - 客户端刚连上(`null`/`idle` → `lobby`):默认落位「大厅备战」(不打断局末打分);
   * - 进入对局(`!in_game → in_game`):自动关闭副窗口(既不遮挡画面,也释放对局期间的渲染进程内存);
   *   使用边沿检测 + 局末保护期,避免水晶爆炸那几秒残留的 2999 端口把刚弹出的打分窗误关;
   * - 离开选人(`champ_select → 非 champ_select`):若当前停在「AI 推荐」或「选皮推荐」标签
   *   (如有人秒退回到大厅),立刻收起副窗口并将下次打开默认标签重置为「大厅备战」。
   */
  handleMatchState(state: MatchState): void {
    const prev = this.lastMatchState;
    this.lastMatchState = state;

    if (state !== 'champ_select') {
      this.poppedAllyScoutForChampSelect = false;
      this.poppedAiForChampSelect = false;
      this.poppedSkinPickerChampId = 0;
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
      (this.activeTab === 'skin-picker' ||
        this.activeTab === 'ai-recommend' ||
        this.activeTab === 'ally-scout')
    ) {
      this.activeTab = 'lobby-prep';
      this.close();
      return;
    }

    if ((prev === null || prev === 'idle') && state === 'lobby') {
      const inSettlementGrace =
        this.activeTab === 'settlement' &&
        Date.now() - this.lastSettlementOpenedAt < POST_SETTLEMENT_GRACE_MS;
      if (!inSettlementGrace && this.activeTab !== 'settlement') {
        this.activeTab = 'lobby-prep';
        if (this.win && !this.win.isDestroyed()) {
          this.win.webContents.send(SECONDARY_WINDOW_TAB_CHANNEL, 'lobby-prep');
        }
      }
    }
  }

  /**
   * 主进程收到一条局末结算事件时的统一入口:
   * - 新的一局(key 变化):自动展开(若处于悬浮球)并弹出副窗口切到「局末打分」推送事件;
   * - 同一局补齐段(key 未变):仅在副窗口仍打开时推送更新,不再把已关掉的窗口重新弹出来。
   */
  handleSettlement(local: LocalSettlement): void {
    const isNewMatch = local.key !== this.lastOpenedKey;

    if (isNewMatch) {
      this.lastOpenedKey = local.key;
      this.lastSettlementOpenedAt = Date.now();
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
    this.poppedAiForChampSelect = false;
    this.poppedSkinPickerChampId = 0;
    this.poppedLoadingScout = false;
  }
}

export const settlementWindow = new SettlementWindowManager();
