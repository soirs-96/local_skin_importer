import { onBeforeUnmount, onMounted, ref } from 'vue';
import {
  createDefaultInGameQuickChatConfig,
  type FlashRoleKey,
  type InGameQuickChatConfig,
  type InGameQuickChatState
} from '../../../shared/inGameQuickChat';

function fallbackState(): InGameQuickChatState {
  return {
    config: createDefaultInGameQuickChatConfig(),
    inGame: false,
    gameTimeSeconds: null,
    activeSlotIds: [],
    failedSlots: {},
    activeFlashRoles: [],
    failedFlashRoles: {},
    flashTimers: {},
    lastCopied: null
  };
}

export function useInGameQuickChat() {
  const state = ref<InGameQuickChatState>(fallbackState());
  const loading = ref<boolean>(true);
  let unsubscribe: (() => void) | null = null;

  async function refresh(): Promise<void> {
    try {
      state.value = await window.api.getInGameQuickChatState();
    } catch {
      /* ignore in non-electron test env */
    } finally {
      loading.value = false;
    }
  }

  async function saveConfig(next: InGameQuickChatConfig): Promise<InGameQuickChatState> {
    const updated = await window.api.updateInGameQuickChatConfig(next);
    state.value = updated;
    return updated;
  }

  async function resetSlots(): Promise<InGameQuickChatState> {
    const updated = await window.api.resetInGameQuickChat();
    state.value = updated;
    return updated;
  }

  async function copySlot(slotId: string): Promise<boolean> {
    const res = await window.api.copyInGameQuickChatSlot(slotId);
    state.value = res.state;
    return res.ok;
  }

  async function recordFlash(
    role: FlashRoleKey
  ): Promise<{ ok: boolean; text?: string; error?: string }> {
    const res = await window.api.recordEnemyFlash(role);
    state.value = res.state;
    return { ok: res.ok, text: res.text, error: res.error };
  }

  async function copyAllFlash(): Promise<{ ok: boolean; text?: string; error?: string }> {
    const res = await window.api.copyAllEnemyFlash();
    state.value = res.state;
    return { ok: res.ok, text: res.text, error: res.error };
  }

  async function clearFlash(role?: FlashRoleKey): Promise<void> {
    state.value = await window.api.clearEnemyFlash(role);
  }

  onMounted(() => {
    void refresh();
    if (typeof window.api?.onInGameQuickChatState === 'function') {
      unsubscribe = window.api.onInGameQuickChatState((next) => {
        state.value = next;
        loading.value = false;
      });
    }
  });

  onBeforeUnmount(() => {
    unsubscribe?.();
    unsubscribe = null;
  });

  return {
    state,
    loading,
    refresh,
    saveConfig,
    resetSlots,
    copySlot,
    recordFlash,
    copyAllFlash,
    clearFlash
  };
}
