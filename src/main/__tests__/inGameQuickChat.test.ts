import { describe, expect, it, vi } from 'vitest';
import {
  computeFlashCooldownSeconds,
  createDefaultInGameQuickChatConfig,
  formatGameTimestamp,
  normalizeInGameQuickChatConfig
} from '../../shared/inGameQuickChat';
import { extractLiveFlashContext } from '../match/liveClient';
import { InGameQuickChatService } from '../inGameQuickChat';

function createFakeShortcuts(busyKeys: string[] = []) {
  const registered = new Map<string, () => void>();
  const busy = new Set(busyKeys);

  return {
    registered,
    adapter: {
      register: vi.fn((acc: string, cb: () => void) => {
        if (busy.has(acc)) return false;
        registered.set(acc, cb);
        return true;
      }),
      unregister: vi.fn((acc: string) => {
        registered.delete(acc);
      })
    },
    trigger(acc: string): void {
      registered.get(acc)?.();
    }
  };
}

describe('normalizeInGameQuickChatConfig & flash helpers', () => {
  it('拒绝不在白名单里的危险热键，自动去重，并把旧版 Alt+1~6 喊话迁移到 Ctrl+Shift+1~6', () => {
    const normalized = normalizeInGameQuickChatConfig({
      enabled: true,
      onlyInGame: true,
      slots: [
        { id: 's1', label: 'A', text: '文本A', accelerator: 'Alt+1' },
        { id: 's2', label: 'B', text: '文本B', accelerator: 'Alt+1' },
        { id: 's3', label: 'C', text: '文本C', accelerator: 'Alt+Q' }
      ]
    });

    expect(normalized.flashTimer.enabled).toBe(true);
    expect(normalized.flashTimer.accelerators).toEqual({
      top: 'Alt+1',
      jug: 'Alt+2',
      mid: 'Alt+3',
      adc: 'Alt+4',
      sup: 'Alt+5'
    });
    expect(normalized.slots).toHaveLength(3);
    expect(normalized.slots[0].accelerator).toBe('CommandOrControl+Shift+1');
    expect(normalized.slots[1].accelerator).toBe('');
    expect(normalized.slots[2].accelerator).toBe('');
  });

  it('按召唤师技能急速准确计算闪现冷却与 MM:SS 时间戳', () => {
    expect(computeFlashCooldownSeconds(0)).toBe(300);
    expect(computeFlashCooldownSeconds(10)).toBe(273);
    expect(computeFlashCooldownSeconds(70)).toBe(176);
    expect(formatGameTimestamp(500)).toBe('08:20');
    expect(formatGameTimestamp(3665)).toBe('61:05');
  });

  it('extractLiveFlashContext 正确识别敌方明朗之靴与大乱斗模式', () => {
    const ctx = extractLiveFlashContext({
      gameData: { gameTime: 200, gameMode: 'CLASSIC' },
      activePlayer: { riotIdGameName: '我', riotIdTagLine: '001' },
      allPlayers: [
        { riotIdGameName: '我', riotIdTagLine: '001', team: 'ORDER', position: 'UTILITY', items: [] },
        { riotIdGameName: '敌上', team: 'CHAOS', position: 'TOP', items: [{ itemID: 3158 }] },
        { riotIdGameName: '敌中', team: 'CHAOS', position: 'MIDDLE', items: [{ itemID: 3171 }] }
      ]
    });

    expect(ctx?.gameTime).toBe(200);
    expect(ctx?.isAram).toBe(false);
    expect(ctx?.enemyItemHasteByRole).toEqual({ top: 10, mid: 20 });
  });
});

describe('InGameQuickChatService', () => {
  it('敌方闪现 Alt+1~Alt+5：记录并拼接未到期时间戳，过期自动剔除，出局自动清空', async () => {
    const shortcuts = createFakeShortcuts();
    const written: string[] = [];
    let currentLiveTime = 200; // 03:20
    let enemyHaste: Partial<Record<'top' | 'jug' | 'mid' | 'adc' | 'sup', number>> = {};

    const service = new InGameQuickChatService({
      shortcuts: shortcuts.adapter,
      writeClipboard: (text) => written.push(text),
      storage: {
        read: () => createDefaultInGameQuickChatConfig(),
        write: vi.fn()
      },
      fetchLiveFlashContext: async () => ({
        gameTime: currentLiveTime,
        gameMode: 'CLASSIC',
        isAram: false,
        enemyItemHasteByRole: enemyHaste
      }),
      now: () => 1700000000000
    });

    service.start();
    // 未进局时默认不注册 Alt+1~Alt+5
    expect(shortcuts.registered.size).toBe(0);

    // 进局后自动注册 Alt+1~Alt+5
    service.syncMatchStatus(true, currentLiveTime);
    expect(service.getState().activeFlashRoles).toEqual(['top', 'jug', 'mid', 'adc', 'sup']);

    // 1. 03:20 (200s) 敌方上单交闪 → top 08:20 (500s)
    const r1 = await service.recordFlash('top');
    expect(r1.ok).toBe(true);
    expect(r1.text).toBe('top 08:20');
    expect(written.at(-1)).toBe('top 08:20');

    // 2. 04:45 (285s) 敌方中单交闪（上单未到期，一并带上） → top 08:20 mid 09:45
    currentLiveTime = 285;
    const r2 = await service.recordFlash('mid');
    expect(r2.text).toBe('top 08:20 mid 09:45');

    // 3. 06:00 (360s) 敌方打野带明朗鞋交闪 (273s → 633s = 10:33)，按 top jug mid 顺序拼接
    currentLiveTime = 360;
    enemyHaste = { jug: 10 };
    const r3 = await service.recordFlash('jug');
    expect(r3.text).toBe('top 08:20 jug 10:33 mid 09:45');

    // 4. 09:00 (540s) 敌方辅助交闪：top 08:20 (500s) 已过期被剔除，保留 jug/mid + 新增 sup 14:00
    currentLiveTime = 540;
    enemyHaste = {};
    const r4 = await service.recordFlash('sup');
    expect(r4.text).toBe('jug 10:33 mid 09:45 sup 14:00');

    // 5. 对局结束自动注销热键并清空上一局闪现计时
    service.syncMatchStatus(false, null);
    expect(shortcuts.registered.size).toBe(0);
    expect(service.getState().flashTimers).toEqual({});
  });

  it('开启喊话热键且关闭仅对局中生效时，注册热键并在冲突时记录 failedSlots', () => {
    const shortcuts = createFakeShortcuts(['CommandOrControl+Shift+1']);
    const written: string[] = [];
    const base = createDefaultInGameQuickChatConfig();
    base.enabled = true;
    base.onlyInGame = false;
    base.flashTimer.enabled = false;

    const service = new InGameQuickChatService({
      shortcuts: shortcuts.adapter,
      writeClipboard: (text) => written.push(text),
      storage: {
        read: () => base,
        write: vi.fn()
      },
      fetchLiveFlashContext: async () => null
    });

    service.start();
    const state = service.getState();
    expect(state.failedSlots['ig-steady']).toContain('占用');
    expect(state.activeSlotIds).not.toContain('ig-steady');
    expect(state.activeSlotIds).toContain('ig-objective');

    shortcuts.trigger('CommandOrControl+Shift+2');
    expect(written).toHaveLength(1);
    expect(written[0]).toContain('小龙');

    service.stop();
    expect(shortcuts.registered.size).toBe(0);
  });

  it('未开启全局热键时仍可点击槽位手动复制到剪贴板', () => {
    const shortcuts = createFakeShortcuts();
    const written: string[] = [];
    const service = new InGameQuickChatService({
      shortcuts: shortcuts.adapter,
      writeClipboard: (text) => written.push(text),
      storage: {
        read: () => createDefaultInGameQuickChatConfig(),
        write: vi.fn()
      },
      fetchLiveFlashContext: async () => null
    });

    service.start();
    const res = service.copySlot('ig-steady');
    expect(res.ok).toBe(true);
    expect(written).toHaveLength(1);
    expect(written[0]).toContain('打赢血赚');
  });
});
