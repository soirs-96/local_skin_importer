/**
 * 局内零风险快捷发言（全局热键 → 系统剪贴板）+ 敌方闪现 CD 计时复制 共享契约。
 *
 * 安全边界：
 *  - 只通过 Electron `globalShortcut` 响应热键，并将话术/闪现时间戳写入系统剪贴板；
 *  - 局内游戏时间与敌方明朗鞋仅读取官方只读 Live Client Data 接口（127.0.0.1:2999）；
 *  - 绝不向游戏窗口发送模拟按键、绝不读写或注入游戏进程；
 *  - 玩家在局内按热键后，自行按 Enter → Ctrl+V → Enter 发出。
 */

export const IN_GAME_QUICK_CHAT_CHANNEL = 'in-game-quick-chat:state';

export const MAX_IN_GAME_SLOTS = 8;

export const FLASH_BASE_COOLDOWN_SECONDS = 300;

export type FlashRoleKey = 'top' | 'jug' | 'mid' | 'adc' | 'sup';

export interface FlashRoleMeta {
  role: FlashRoleKey;
  label: string;
  defaultAccelerator: string;
}

/** 固定顺序：Alt+1 ~ Alt+5 分别对应敌方 上/野/中/下/辅 */
export const FLASH_ROLE_METAS: readonly FlashRoleMeta[] = [
  { role: 'top', label: '上单', defaultAccelerator: 'Alt+1' },
  { role: 'jug', label: '打野', defaultAccelerator: 'Alt+2' },
  { role: 'mid', label: '中单', defaultAccelerator: 'Alt+3' },
  { role: 'adc', label: '下路', defaultAccelerator: 'Alt+4' },
  { role: 'sup', label: '辅助', defaultAccelerator: 'Alt+5' }
] as const;

export const FLASH_ROLE_ORDER: readonly FlashRoleKey[] = ['top', 'jug', 'mid', 'adc', 'sup'] as const;

export interface FlashTimerConfig {
  /** 是否开启敌方闪现计时热键（默认开启，仅在对局中注册 Alt+1~Alt+5） */
  enabled: boolean;
  /** 仅在对局中注册闪现热键，避免平时占用 Alt+1~5（默认 true） */
  onlyInGame: boolean;
  /** 自动识别大乱斗减 CD 与敌方明朗之靴（默认 true） */
  autoDetectHaste: boolean;
  /** 各位置热键绑定（默认 Alt+1~Alt+5） */
  accelerators: Record<FlashRoleKey, string>;
}

export interface FlashTimerRecord {
  role: FlashRoleKey;
  /** 记录瞬间的游戏内时间（秒） */
  recordedAtSeconds: number;
  /** 预计闪现转好的游戏内时间（秒） */
  readyAtSeconds: number;
  /** 本次计算使用的冷却秒数（如 300 / 273 / 176） */
  cooldownSeconds: number;
  /** 是否因为明朗鞋或大乱斗减 CD 调整过冷却 */
  hasteNote?: string;
}

export interface InGameQuickChatSlot {
  id: string;
  /** 短标签（2~10 字，如「稳住发育」「集合控龙」） */
  label: string;
  /** 复制到剪贴板的完整局内话术 */
  text: string;
  /** Electron Accelerator（如 'Ctrl+Shift+1'）；空串表示不绑定热键（仍可点按钮复制） */
  accelerator: string;
}

export interface InGameQuickChatConfig {
  /** 局内喊话全局热键开关（默认关闭，用户主动开启后生效） */
  enabled: boolean;
  /** 仅在对局中注册局内喊话全局热键（默认 true） */
  onlyInGame: boolean;
  slots: InGameQuickChatSlot[];
  /** 敌方闪现 CD 计时复制配置（Alt+1~Alt+5） */
  flashTimer: FlashTimerConfig;
}

export interface LastCopiedQuickChat {
  slotId: string;
  label: string;
  text: string;
  accelerator: string;
  copiedAt: number;
}

export interface InGameQuickChatState {
  config: InGameQuickChatConfig;
  /** 当前客户端是否处于对局加载/局内阶段 */
  inGame: boolean;
  /** 最近同步到的对局内时间（秒）；null = 尚未读到 */
  gameTimeSeconds: number | null;
  /** 当前已成功向系统注册全局热键的喊话槽位 id */
  activeSlotIds: string[];
  /** 喊话槽位注册失败原因 */
  failedSlots: Record<string, string>;
  /** 当前已成功注册热键的闪现计时位置 */
  activeFlashRoles: FlashRoleKey[];
  /** 闪现计时热键注册失败原因 */
  failedFlashRoles: Partial<Record<FlashRoleKey, string>>;
  /** 当前尚未转好的敌方闪现计时记录 */
  flashTimers: Partial<Record<FlashRoleKey, FlashTimerRecord>>;
  /** 最近一次复制成功的反馈（喊话或闪现时间戳） */
  lastCopied: LastCopiedQuickChat | null;
}

export interface SafeAcceleratorOption {
  value: string;
  label: string;
}

/**
 * 避开英雄联盟默认技能/视角/表情键位的安全热键白名单：
 *  - 避开 Q/W/E/R/D/F、Alt+Q/W/E/R（自我施法）、Ctrl+1~4（表情）、F1~F5（切队友视角）
 */
export const SAFE_ACCELERATOR_OPTIONS: readonly SafeAcceleratorOption[] = [
  { value: '', label: '不绑定热键' },
  { value: 'Alt+1', label: 'Alt + 1' },
  { value: 'Alt+2', label: 'Alt + 2' },
  { value: 'Alt+3', label: 'Alt + 3' },
  { value: 'Alt+4', label: 'Alt + 4' },
  { value: 'Alt+5', label: 'Alt + 5' },
  { value: 'Alt+6', label: 'Alt + 6' },
  { value: 'Alt+7', label: 'Alt + 7' },
  { value: 'Alt+8', label: 'Alt + 8' },
  { value: 'F6', label: 'F6' },
  { value: 'F7', label: 'F7' },
  { value: 'F8', label: 'F8' },
  { value: 'F9', label: 'F9' },
  { value: 'F10', label: 'F10' },
  { value: 'CommandOrControl+Shift+1', label: 'Ctrl + Shift + 1' },
  { value: 'CommandOrControl+Shift+2', label: 'Ctrl + Shift + 2' },
  { value: 'CommandOrControl+Shift+3', label: 'Ctrl + Shift + 3' },
  { value: 'CommandOrControl+Shift+4', label: 'Ctrl + Shift + 4' },
  { value: 'CommandOrControl+Shift+5', label: 'Ctrl + Shift + 5' },
  { value: 'CommandOrControl+Shift+6', label: 'Ctrl + Shift + 6' }
] as const;

const ALLOWED_ACCELERATORS = new Set<string>(SAFE_ACCELERATOR_OPTIONS.map((o) => o.value));

export function createDefaultFlashTimerConfig(): FlashTimerConfig {
  return {
    enabled: true,
    onlyInGame: true,
    autoDetectHaste: true,
    accelerators: {
      top: 'Alt+1',
      jug: 'Alt+2',
      mid: 'Alt+3',
      adc: 'Alt+4',
      sup: 'Alt+5'
    }
  };
}

/** 局内喊话默认改用 Ctrl+Shift+1~6，把最顺手的 Alt+1~Alt+5 完整留给敌方闪现计时 */
export const DEFAULT_IN_GAME_SLOTS: readonly InGameQuickChatSlot[] = [
  {
    id: 'ig-steady',
    label: '稳住发育',
    text: '兄弟们稳住发育少硬拼，对线打赢血赚劣势不亏，等中期打团稳赢！',
    accelerator: 'CommandOrControl+Shift+1'
  },
  {
    id: 'ig-objective',
    label: '集合控龙',
    text: '小龙/巢虫快刷了，大家提前推线回城补状态，准备抱团控资源！',
    accelerator: 'CommandOrControl+Shift+2'
  },
  {
    id: 'ig-group',
    label: '抱团别单',
    text: '对面抓单很凶，千万别单独带线太深，我们抱团推进打正面！',
    accelerator: 'CommandOrControl+Shift+3'
  },
  {
    id: 'ig-cooldown',
    label: '等我技能',
    text: '先拉扯一下别急开，等我大招/闪现转好这波团稳赢！',
    accelerator: 'CommandOrControl+Shift+4'
  },
  {
    id: 'ig-retreat',
    label: '撤退保命',
    text: '这波状态不好打不了，先撤退放资源稳住，别给对面一波机会！',
    accelerator: 'CommandOrControl+Shift+5'
  },
  {
    id: 'ig-push',
    label: '推塔拿龙',
    text: '对面减员了直接逼大龙或推塔，拿完资源赶紧回城补装备！',
    accelerator: 'CommandOrControl+Shift+6'
  }
] as const;

export function createDefaultInGameQuickChatConfig(): InGameQuickChatConfig {
  return {
    enabled: false,
    onlyInGame: true,
    slots: DEFAULT_IN_GAME_SLOTS.map((s) => ({ ...s })),
    flashTimer: createDefaultFlashTimerConfig()
  };
}

export function formatAcceleratorLabel(accelerator: string): string {
  const found = SAFE_ACCELERATOR_OPTIONS.find((o) => o.value === accelerator);
  if (found) return found.label;
  if (!accelerator) return '未绑定';
  return accelerator.replace(/^CommandOrControl/i, 'Ctrl');
}

/** 按召唤师技能急速计算闪现冷却秒数（标准 300s，明朗鞋 +10 → 273s，大乱斗 +70 → 176s） */
export function computeFlashCooldownSeconds(spellHaste: number): number {
  const haste = Number.isFinite(spellHaste) && spellHaste > 0 ? spellHaste : 0;
  return Math.round((FLASH_BASE_COOLDOWN_SECONDS * 100) / (100 + haste));
}

/** 秒数格式化为 `MM:SS`（如 `08:20`、`14:05`） */
export function formatGameTimestamp(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * 过滤掉已经转好的旧记录，按 `top jug mid adc sup` 顺序拼出可直接粘贴到队聊的文本：
 * 例如 `top 08:20 mid 09:45 adc 11:10`
 */
export function formatActiveFlashTimers(
  timers: Partial<Record<FlashRoleKey, FlashTimerRecord>>,
  nowGameTimeSeconds: number
): string {
  const parts: string[] = [];
  for (const role of FLASH_ROLE_ORDER) {
    const rec = timers[role];
    if (!rec) continue;
    if (rec.readyAtSeconds <= nowGameTimeSeconds) continue;
    parts.push(`${role} ${formatGameTimestamp(rec.readyAtSeconds)}`);
  }
  return parts.join(' ');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeFlashTimerConfig(raw: unknown): FlashTimerConfig {
  const defaults = createDefaultFlashTimerConfig();
  if (!isRecord(raw)) return defaults;

  const enabled = typeof raw.enabled === 'boolean' ? raw.enabled : defaults.enabled;
  const onlyInGame = typeof raw.onlyInGame === 'boolean' ? raw.onlyInGame : defaults.onlyInGame;
  const autoDetectHaste =
    typeof raw.autoDetectHaste === 'boolean' ? raw.autoDetectHaste : defaults.autoDetectHaste;

  const rawAccels = isRecord(raw.accelerators) ? raw.accelerators : {};
  const accelerators: Record<FlashRoleKey, string> = { ...defaults.accelerators };
  const used = new Set<string>();

  for (const role of FLASH_ROLE_ORDER) {
    const candidate =
      typeof rawAccels[role] === 'string'
        ? (rawAccels[role] as string).trim()
        : defaults.accelerators[role];
    let accel = ALLOWED_ACCELERATORS.has(candidate) ? candidate : '';
    if (accel && used.has(accel)) {
      accel = '';
    }
    if (accel) used.add(accel);
    accelerators[role] = accel;
  }

  return { enabled, onlyInGame, autoDetectHaste, accelerators };
}

/**
 * 清洗并去重局内快捷发言与闪现计时配置：
 *  - 闪现计时热键与喊话热键共享安全白名单并互不重复；
 *  - 若读到旧版尚未包含 `flashTimer` 的配置且喊话沿用旧默认 `Alt+1~6`，自动迁移为 `Ctrl+Shift+1~6`。
 */
export function normalizeInGameQuickChatConfig(raw: unknown): InGameQuickChatConfig {
  const defaults = createDefaultInGameQuickChatConfig();
  if (!isRecord(raw)) return defaults;

  const enabled = raw.enabled === true;
  const onlyInGame = typeof raw.onlyInGame === 'boolean' ? raw.onlyInGame : true;
  const hasFlashTimerField = isRecord(raw.flashTimer);
  const flashTimer = normalizeFlashTimerConfig(raw.flashTimer);

  if (!Array.isArray(raw.slots)) {
    return { enabled, onlyInGame, slots: defaults.slots, flashTimer };
  }

  const flashUsedAccels = new Set<string>(
    flashTimer.enabled
      ? FLASH_ROLE_ORDER.map((r) => flashTimer.accelerators[r]).filter(Boolean)
      : []
  );

  const slots: InGameQuickChatSlot[] = [];
  const usedIds = new Set<string>();
  const usedAccels = new Set<string>();

  for (let i = 0; i < raw.slots.length; i += 1) {
    const item = raw.slots[i];
    if (!isRecord(item)) continue;
    const id = typeof item.id === 'string' && item.id.trim() ? item.id.trim().slice(0, 40) : '';
    const label = typeof item.label === 'string' ? item.label.trim().slice(0, 14) : '';
    const text = typeof item.text === 'string' ? item.text.trim().slice(0, 180) : '';
    let rawAccel = typeof item.accelerator === 'string' ? item.accelerator.trim() : '';

    if (!id || !label || !text || usedIds.has(id)) continue;
    usedIds.add(id);

    // 兼容旧版配置迁移：未配置过 flashTimer 时，旧默认 Alt+1~6 自动挪到 Ctrl+Shift+1~6
    if (!hasFlashTimerField && /^Alt\+[1-6]$/.test(rawAccel)) {
      const digit = rawAccel.slice(-1);
      rawAccel = `CommandOrControl+Shift+${digit}`;
    }

    let accelerator = ALLOWED_ACCELERATORS.has(rawAccel) ? rawAccel : '';
    if (accelerator && (usedAccels.has(accelerator) || flashUsedAccels.has(accelerator))) {
      accelerator = '';
    }
    if (accelerator) {
      usedAccels.add(accelerator);
    }

    slots.push({ id, label, text, accelerator });
    if (slots.length >= MAX_IN_GAME_SLOTS) break;
  }

  return { enabled, onlyInGame, slots, flashTimer };
}
