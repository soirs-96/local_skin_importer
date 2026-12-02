import { app, clipboard, globalShortcut } from 'electron';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  computeFlashCooldownSeconds,
  createDefaultInGameQuickChatConfig,
  FLASH_ROLE_ORDER,
  formatActiveFlashTimers,
  normalizeInGameQuickChatConfig,
  type FlashRoleKey,
  type FlashTimerRecord,
  type InGameQuickChatConfig,
  type InGameQuickChatSlot,
  type InGameQuickChatState,
  type LastCopiedQuickChat
} from '../shared/inGameQuickChat';
import { getLiveFlashContext, type LiveFlashContext } from './match/liveClient';

const STATE_FILENAME = 'in-game-quick-chat.json';

export interface ShortcutAdapter {
  register: (accelerator: string, callback: () => void) => boolean;
  unregister: (accelerator: string) => void;
}

export interface QuickChatStorageAdapter {
  read: () => InGameQuickChatConfig;
  write: (config: InGameQuickChatConfig) => void;
}

export interface InGameQuickChatDeps {
  shortcuts: ShortcutAdapter;
  writeClipboard: (text: string) => void;
  storage: QuickChatStorageAdapter;
  fetchLiveFlashContext: () => Promise<LiveFlashContext | null>;
  now?: () => number;
}

function defaultStateFilePath(): string {
  return path.join(app.getPath('userData'), STATE_FILENAME);
}

function createDefaultStorage(): QuickChatStorageAdapter {
  return {
    read(): InGameQuickChatConfig {
      try {
        const raw = JSON.parse(fs.readFileSync(defaultStateFilePath(), 'utf-8')) as unknown;
        return normalizeInGameQuickChatConfig(raw);
      } catch {
        return createDefaultInGameQuickChatConfig();
      }
    },
    write(config: InGameQuickChatConfig): void {
      try {
        fs.writeFileSync(defaultStateFilePath(), JSON.stringify(config, null, 2), 'utf-8');
      } catch {
        // 写盘失败不影响本次运行
      }
    }
  };
}

function createDefaultShortcutAdapter(): ShortcutAdapter {
  return {
    register(accelerator: string, callback: () => void): boolean {
      try {
        return globalShortcut.register(accelerator, callback);
      } catch {
        return false;
      }
    },
    unregister(accelerator: string): void {
      try {
        globalShortcut.unregister(accelerator);
      } catch {
        // 应用退出阶段容错
      }
    }
  };
}

export type QuickChatListener = (state: InGameQuickChatState) => void;

export interface RecordFlashResult {
  ok: boolean;
  text?: string;
  state: InGameQuickChatState;
  error?: string;
}

/**
 * 局内零风险快捷发言 & 敌方闪现计时服务。
 *
 * 严格红线：仅通过 Electron 全局热键响应并写入系统剪贴板，绝不模拟键鼠、绝不碰游戏进程。
 */
export class InGameQuickChatService {
  private readonly deps: InGameQuickChatDeps;
  private config: InGameQuickChatConfig = createDefaultInGameQuickChatConfig();
  private inGame = false;
  private started = false;
  private lastGameTimeSeconds: number | null = null;
  private lastGameTimeSyncedAt = 0;
  private readonly registeredAccelerators = new Set<string>();
  private activeSlotIds: string[] = [];
  private failedSlots: Record<string, string> = {};
  private activeFlashRoles: FlashRoleKey[] = [];
  private failedFlashRoles: Partial<Record<FlashRoleKey, string>> = {};
  private flashTimers: Partial<Record<FlashRoleKey, FlashTimerRecord>> = {};
  private lastCopied: LastCopiedQuickChat | null = null;
  private readonly listeners = new Set<QuickChatListener>();

  constructor(deps?: Partial<InGameQuickChatDeps>) {
    this.deps = {
      shortcuts: deps?.shortcuts ?? createDefaultShortcutAdapter(),
      writeClipboard: deps?.writeClipboard ?? ((text: string) => clipboard.writeText(text)),
      storage: deps?.storage ?? createDefaultStorage(),
      fetchLiveFlashContext: deps?.fetchLiveFlashContext ?? (() => getLiveFlashContext()),
      now: deps?.now ?? (() => Date.now())
    };
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    this.config = this.deps.storage.read();
    this.reconcileShortcuts();
    this.emit();
  }

  stop(): void {
    this.unregisterOwned();
    this.activeSlotIds = [];
    this.failedSlots = {};
    this.activeFlashRoles = [];
    this.failedFlashRoles = {};
    this.started = false;
  }

  getState(): InGameQuickChatState {
    const timersCopy: Partial<Record<FlashRoleKey, FlashTimerRecord>> = {};
    for (const role of FLASH_ROLE_ORDER) {
      const rec = this.flashTimers[role];
      if (rec) timersCopy[role] = { ...rec };
    }
    return {
      config: {
        enabled: this.config.enabled,
        onlyInGame: this.config.onlyInGame,
        slots: this.config.slots.map((s) => ({ ...s })),
        flashTimer: {
          ...this.config.flashTimer,
          accelerators: { ...this.config.flashTimer.accelerators }
        }
      },
      inGame: this.inGame,
      gameTimeSeconds: this.estimateCurrentGameTime(),
      activeSlotIds: [...this.activeSlotIds],
      failedSlots: { ...this.failedSlots },
      activeFlashRoles: [...this.activeFlashRoles],
      failedFlashRoles: { ...this.failedFlashRoles },
      flashTimers: timersCopy,
      lastCopied: this.lastCopied ? { ...this.lastCopied } : null
    };
  }

  subscribe(listener: QuickChatListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  setInGame(inGame: boolean): void {
    this.syncMatchStatus(inGame, undefined);
  }

  /**
   * 同步对局状态与游戏内秒数（由 matchPoller 驱动）：
   *  - 对局结束或游戏时间回退（开启新对局）时自动清空上一局闪现记录；
   *  - 自动剔除已转好的过期闪现计时。
   */
  syncMatchStatus(inGame: boolean, gameTimeSeconds?: number | null): void {
    let changed = false;
    const prevInGame = this.inGame;

    if (prevInGame !== inGame) {
      this.inGame = inGame;
      changed = true;
      if (!inGame) {
        this.lastGameTimeSeconds = null;
        this.lastGameTimeSyncedAt = 0;
        if (Object.keys(this.flashTimers).length > 0) {
          this.flashTimers = {};
        }
      }
      if (this.started) {
        this.reconcileShortcuts();
      }
    }

    if (typeof gameTimeSeconds === 'number' && Number.isFinite(gameTimeSeconds) && gameTimeSeconds >= 0) {
      // 游戏时间大幅回退说明开启了新对局或训练模式重置，清空旧计时
      if (
        this.lastGameTimeSeconds !== null &&
        gameTimeSeconds + 15 < this.lastGameTimeSeconds &&
        Object.keys(this.flashTimers).length > 0
      ) {
        this.flashTimers = {};
        changed = true;
      }
      this.lastGameTimeSeconds = gameTimeSeconds;
      this.lastGameTimeSyncedAt = this.nowMs();
      if (this.pruneExpiredTimers(gameTimeSeconds)) {
        changed = true;
      }
    }

    if (changed) {
      this.emit();
    }
  }

  updateConfig(raw: unknown): InGameQuickChatState {
    if (!this.started) {
      this.started = true;
    }
    this.config = normalizeInGameQuickChatConfig(raw);
    this.deps.storage.write(this.config);
    this.reconcileShortcuts();
    this.emit();
    return this.getState();
  }

  resetConfig(): InGameQuickChatState {
    const defaults = createDefaultInGameQuickChatConfig();
    return this.updateConfig({
      ...defaults,
      enabled: this.config.enabled,
      onlyInGame: this.config.onlyInGame,
      flashTimer: {
        ...defaults.flashTimer,
        enabled: this.config.flashTimer.enabled,
        onlyInGame: this.config.flashTimer.onlyInGame,
        autoDetectHaste: this.config.flashTimer.autoDetectHaste
      }
    });
  }

  copySlot(slotId: string): { ok: boolean; state: InGameQuickChatState; error?: string } {
    const slot = this.config.slots.find((s) => s.id === slotId);
    if (!slot) {
      return { ok: false, state: this.getState(), error: '未找到该条快捷发言' };
    }
    this.triggerCopySlot(slot);
    return { ok: true, state: this.getState() };
  }

  /**
   * 记录敌方指定分路交闪时间，并把所有尚未转好的敌方闪现时间戳一并复制到剪贴板：
   * 例如：`top 08:20 mid 09:45`
   */
  async recordFlash(role: FlashRoleKey): Promise<RecordFlashResult> {
    const liveCtx = await this.deps.fetchLiveFlashContext().catch(() => null);
    let nowGameTime: number | null = null;

    if (liveCtx && Number.isFinite(liveCtx.gameTime) && liveCtx.gameTime >= 0) {
      // 顺便检查是否开新局
      if (
        this.lastGameTimeSeconds !== null &&
        liveCtx.gameTime + 15 < this.lastGameTimeSeconds
      ) {
        this.flashTimers = {};
      }
      nowGameTime = liveCtx.gameTime;
      this.lastGameTimeSeconds = liveCtx.gameTime;
      this.lastGameTimeSyncedAt = this.nowMs();
    } else {
      nowGameTime = this.estimateCurrentGameTime();
    }

    if (nowGameTime === null) {
      return {
        ok: false,
        state: this.getState(),
        error: '当前未在对局中，无法读取游戏时间'
      };
    }

    this.pruneExpiredTimers(nowGameTime);

    let spellHaste = 0;
    const notes: string[] = [];
    if (this.config.flashTimer.autoDetectHaste && liveCtx) {
      if (liveCtx.isAram) {
        spellHaste += 70;
        notes.push('大乱斗');
      }
      const itemHaste = liveCtx.enemyItemHasteByRole[role] ?? 0;
      if (itemHaste > 0) {
        spellHaste += itemHaste;
        notes.push(itemHaste >= 20 ? '猩红明朗鞋' : '明朗鞋');
      }
    }

    const cooldownSeconds = computeFlashCooldownSeconds(spellHaste);
    const recordedAtSeconds = Math.round(nowGameTime);
    const readyAtSeconds = recordedAtSeconds + cooldownSeconds;

    this.flashTimers[role] = {
      role,
      recordedAtSeconds,
      readyAtSeconds,
      cooldownSeconds,
      ...(notes.length > 0 ? { hasteNote: notes.join('+') } : {})
    };

    const text = formatActiveFlashTimers(this.flashTimers, nowGameTime);
    this.deps.writeClipboard(text);
    this.lastCopied = {
      slotId: `flash:${role}`,
      label: `${role} 闪现`,
      text,
      accelerator: this.config.flashTimer.accelerators[role] ?? '',
      copiedAt: this.nowMs()
    };
    this.emit();

    return { ok: true, text, state: this.getState() };
  }

  /** 将当前所有尚未转好的敌方闪现时间戳重新复制到剪贴板 */
  async copyAllFlashTimers(): Promise<RecordFlashResult> {
    const liveCtx = await this.deps.fetchLiveFlashContext().catch(() => null);
    const nowGameTime =
      liveCtx && Number.isFinite(liveCtx.gameTime)
        ? liveCtx.gameTime
        : (this.estimateCurrentGameTime() ?? 0);

    this.pruneExpiredTimers(nowGameTime);
    const text = formatActiveFlashTimers(this.flashTimers, nowGameTime);
    if (!text) {
      this.emit();
      return {
        ok: false,
        state: this.getState(),
        error: '当前没有尚未转好的敌方闪现记录'
      };
    }

    this.deps.writeClipboard(text);
    this.lastCopied = {
      slotId: 'flash:all',
      label: '敌方闪现汇总',
      text,
      accelerator: '',
      copiedAt: this.nowMs()
    };
    this.emit();
    return { ok: true, text, state: this.getState() };
  }

  /** 清空单个分路或全部敌方闪现记录 */
  clearFlashTimers(role?: FlashRoleKey): InGameQuickChatState {
    if (role) {
      delete this.flashTimers[role];
    } else {
      this.flashTimers = {};
    }
    this.emit();
    return this.getState();
  }

  private nowMs(): number {
    return (this.deps.now ?? Date.now)();
  }

  private estimateCurrentGameTime(): number | null {
    if (this.lastGameTimeSeconds === null) return null;
    if (!this.inGame) return this.lastGameTimeSeconds;
    const elapsed = Math.max(0, (this.nowMs() - this.lastGameTimeSyncedAt) / 1000);
    // 防止轮询停顿过久导致时间飘太远，最多外推 30 秒
    return this.lastGameTimeSeconds + Math.min(elapsed, 30);
  }

  private pruneExpiredTimers(nowGameTime: number): boolean {
    let removed = false;
    for (const role of FLASH_ROLE_ORDER) {
      const rec = this.flashTimers[role];
      if (rec && rec.readyAtSeconds <= nowGameTime) {
        delete this.flashTimers[role];
        removed = true;
      }
    }
    return removed;
  }

  private triggerCopySlot(slot: InGameQuickChatSlot): void {
    this.deps.writeClipboard(slot.text);
    this.lastCopied = {
      slotId: slot.id,
      label: slot.label,
      text: slot.text,
      accelerator: slot.accelerator,
      copiedAt: this.nowMs()
    };
    this.emit();
  }

  private shouldRegisterFlashNow(): boolean {
    if (!this.started || !this.config.flashTimer.enabled) return false;
    if (this.config.flashTimer.onlyInGame && !this.inGame) return false;
    return true;
  }

  private shouldRegisterSlotsNow(): boolean {
    if (!this.started || !this.config.enabled) return false;
    if (this.config.onlyInGame && !this.inGame) return false;
    return true;
  }

  private unregisterOwned(): void {
    for (const acc of this.registeredAccelerators) {
      this.deps.shortcuts.unregister(acc);
    }
    this.registeredAccelerators.clear();
  }

  private reconcileShortcuts(): void {
    this.unregisterOwned();
    this.activeSlotIds = [];
    this.failedSlots = {};
    this.activeFlashRoles = [];
    this.failedFlashRoles = {};

    // 1. 优先注册敌方闪现计时热键（Alt+1~Alt+5）
    if (this.shouldRegisterFlashNow()) {
      for (const role of FLASH_ROLE_ORDER) {
        const accel = this.config.flashTimer.accelerators[role];
        if (!accel) continue;
        const ok = this.deps.shortcuts.register(accel, () => {
          void this.recordFlash(role);
        });
        if (ok) {
          this.registeredAccelerators.add(accel);
          this.activeFlashRoles.push(role);
        } else {
          this.failedFlashRoles[role] = '热键被其他软件占用';
        }
      }
    }

    // 2. 注册局内自定义喊话热键
    if (this.shouldRegisterSlotsNow()) {
      for (const slot of this.config.slots) {
        if (!slot.accelerator) continue;
        if (this.registeredAccelerators.has(slot.accelerator)) {
          this.failedSlots[slot.id] = '与闪现计时热键冲突';
          continue;
        }
        const ok = this.deps.shortcuts.register(slot.accelerator, () => {
          this.triggerCopySlot(slot);
        });
        if (ok) {
          this.registeredAccelerators.add(slot.accelerator);
          this.activeSlotIds.push(slot.id);
        } else {
          this.failedSlots[slot.id] = '热键被其他软件占用';
        }
      }
    }
  }

  private emit(): void {
    const snapshot = this.getState();
    for (const listener of this.listeners) {
      try {
        listener(snapshot);
      } catch {
        // 单个订阅者异常不影响其他窗口
      }
    }
  }
}

export const inGameQuickChatService = new InGameQuickChatService();
