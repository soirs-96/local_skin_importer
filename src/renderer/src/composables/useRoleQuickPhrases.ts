import { ref } from 'vue';
import {
  addQuickPhrase,
  createDefaultRoleQuickPhrases,
  normalizeStoredQuickPhrases,
  removeQuickPhrase,
  resetRoleQuickPhrases,
  updateQuickPhrase,
  type QuickPhraseRole,
  type RoleQuickPhraseMap
} from '../../../shared/pregameQuickPhrases';

const STORAGE_KEY = 'lol-skin-helper:role-quick-phrases:v1';

function loadFromStorage(): RoleQuickPhraseMap {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultRoleQuickPhrases();
    return normalizeStoredQuickPhrases(JSON.parse(raw));
  } catch {
    return createDefaultRoleQuickPhrases();
  }
}

function saveToStorage(map: RoleQuickPhraseMap): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    /* ignore storage errors */
  }
}

/** 模块级共享状态：大厅配置和选人房发送实时同步，无需刷新页面 */
const phrasesRef = ref<RoleQuickPhraseMap>(loadFromStorage());

export function useRoleQuickPhrases() {
  function commit(next: RoleQuickPhraseMap): void {
    phrasesRef.value = next;
    saveToStorage(next);
  }

  return {
    phrasesByRole: phrasesRef,
    addPhrase(role: QuickPhraseRole, label: string, text: string): void {
      commit(addQuickPhrase(phrasesRef.value, role, label, text));
    },
    updatePhrase(role: QuickPhraseRole, id: string, label: string, text: string): void {
      commit(updateQuickPhrase(phrasesRef.value, role, id, label, text));
    },
    removePhrase(role: QuickPhraseRole, id: string): void {
      commit(removeQuickPhrase(phrasesRef.value, role, id));
    },
    resetRole(role: QuickPhraseRole): void {
      commit(resetRoleQuickPhrases(phrasesRef.value, role));
    }
  };
}
