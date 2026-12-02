<template>
  <section class="ig-bar">
    <!-- 1. 敌方闪现 CD 计时（Alt+1~Alt+5，自动拼接未到期时间戳写入剪贴板） -->
    <div class="ig-block">
      <div class="ig-bar-head">
        <div class="ig-bar-title-wrap">
          <span class="hx-diamond" />
          <span class="ig-bar-title">敌方闪现计时</span>
          <span class="ig-bar-badge" :class="flashBadgeClass">{{ flashBadgeText }}</span>
        </div>
        <div class="ig-head-ops">
          <button
            v-if="activeFlashSummary"
            type="button"
            class="mini-btn mini-btn--blue"
            title="重新复制全部未到期闪现时间"
            @click="onCopyAllFlash"
          >
            复制全部
          </button>
          <button
            v-if="activeFlashSummary"
            type="button"
            class="mini-btn"
            title="清空全部闪现计时"
            @click="onClearFlash()"
          >
            清空
          </button>
          <label
            class="ig-bar-toggle"
            title="开启后局内按 Alt+1~Alt+5 记下敌方上/野/中/下/辅闪现时间并复制到剪贴板"
          >
            <input
              type="checkbox"
              :checked="state.config.flashTimer.enabled"
              @change="onToggleFlash(($event.target as HTMLInputElement).checked)"
            />
            <span>热键</span>
          </label>
        </div>
      </div>

      <div class="flash-btn-grid">
        <button
          v-for="meta in FLASH_ROLE_METAS"
          :key="meta.role"
          type="button"
          class="flash-slot-btn"
          :class="{
            'has-timer': Boolean(timerOf(meta.role)),
            'is-just-copied': recentlyCopiedId === `flash:${meta.role}`
          }"
          :title="flashButtonTitle(meta.role, meta.label)"
          @click="onRecordFlash(meta.role)"
          @contextmenu.prevent="onClearFlash(meta.role)"
        >
          <span class="flash-btn-top">
            <span class="flash-role">{{ meta.role }}</span>
            <span v-if="flashKeyOf(meta.role)" class="flash-key">{{ flashKeyOf(meta.role) }}</span>
          </span>
          <span v-if="timerOf(meta.role)" class="flash-ready">
            {{ formatGameTimestamp(timerOf(meta.role)!.readyAtSeconds) }}
          </span>
          <span v-else class="flash-idle">{{ meta.label }}</span>
        </button>
      </div>

      <div v-if="activeFlashSummary" class="flash-summary-bar">
        <span class="flash-summary-text" :title="activeFlashSummary">{{ activeFlashSummary }}</span>
        <span class="flash-summary-hint">右键单格清除</span>
      </div>
    </div>

    <!-- 2. 局内战术快捷喊话（点按或按 Ctrl+Shift+1~6 复制） -->
    <div class="ig-block ig-block--chat">
      <div class="ig-bar-head">
        <div class="ig-bar-title-wrap">
          <span class="hx-diamond hx-diamond--blue" />
          <span class="ig-bar-title">局内快捷话术</span>
          <span class="ig-bar-badge" :class="badgeClass">{{ badgeText }}</span>
        </div>
        <label class="ig-bar-toggle" title="开启后局内按对应热键直接复制到剪贴板，手动回车粘贴即可">
          <input
            type="checkbox"
            :checked="state.config.enabled"
            @change="onToggleSlots(($event.target as HTMLInputElement).checked)"
          />
          <span>热键</span>
        </label>
      </div>

      <div class="ig-bar-grid">
        <button
          v-for="slot in state.config.slots"
          :key="slot.id"
          type="button"
          class="ig-slot-btn"
          :class="{ 'is-just-copied': recentlyCopiedId === slot.id }"
          :title="`点击或按 ${formatAcceleratorLabel(slot.accelerator)} 复制：\n${slot.text}`"
          @click="onCopySlot(slot.id)"
        >
          <span class="ig-label">{{ slot.label }}</span>
          <span v-if="recentlyCopiedId === slot.id" class="ig-ok">✓</span>
        </button>
      </div>

      <p class="ig-bar-tip">
        触发后自动写入剪贴板 → 局内按 <strong>Enter · Ctrl+V · Enter</strong> 发送（零风险，可在「实用功能」改键）
      </p>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { ElMessage } from 'element-plus';
import {
  FLASH_ROLE_METAS,
  formatAcceleratorLabel,
  formatActiveFlashTimers,
  formatGameTimestamp,
  type FlashRoleKey,
  type FlashTimerRecord
} from '../../../../shared/inGameQuickChat';
import { useInGameQuickChat } from '../../composables/useInGameQuickChat';

const { state, saveConfig, copySlot, recordFlash, copyAllFlash, clearFlash } = useInGameQuickChat();

const recentlyCopiedId = ref<string>('');
let clearTimer: ReturnType<typeof setTimeout> | null = null;

watch(
  () => state.value.lastCopied?.copiedAt,
  () => {
    const last = state.value.lastCopied;
    if (!last) return;
    recentlyCopiedId.value = last.slotId;
    if (clearTimer) clearTimeout(clearTimer);
    clearTimer = setTimeout(() => {
      recentlyCopiedId.value = '';
    }, 2200);
  }
);

onBeforeUnmount(() => {
  if (clearTimer) clearTimeout(clearTimer);
});

const flashBadgeText = computed<string>(() => {
  if (!state.value.config.flashTimer.enabled) return '点击计时';
  if (state.value.activeFlashRoles.length > 0) {
    return `Alt+1~5 生效`;
  }
  return '待进局生效';
});

const flashBadgeClass = computed<string>(() => {
  if (!state.value.config.flashTimer.enabled) return 'is-off';
  if (state.value.activeFlashRoles.length > 0) return 'is-on';
  return 'is-wait';
});

const badgeText = computed<string>(() => {
  if (!state.value.config.enabled) return '点击复制';
  if (state.value.activeSlotIds.length > 0) {
    return `热键 ${state.value.activeSlotIds.length}`;
  }
  return '待进局';
});

const badgeClass = computed<string>(() => {
  if (!state.value.config.enabled) return 'is-off';
  if (state.value.activeSlotIds.length > 0) return 'is-on';
  return 'is-wait';
});

const activeFlashSummary = computed<string>(() =>
  formatActiveFlashTimers(state.value.flashTimers, state.value.gameTimeSeconds ?? 0)
);

function timerOf(role: FlashRoleKey): FlashTimerRecord | null {
  const rec = state.value.flashTimers[role];
  if (!rec) return null;
  if (
    state.value.gameTimeSeconds !== null &&
    rec.readyAtSeconds <= state.value.gameTimeSeconds
  ) {
    return null;
  }
  return rec;
}

function flashKeyOf(role: FlashRoleKey): string {
  const acc = state.value.config.flashTimer.accelerators[role] ?? '';
  if (!acc) return '';
  return acc.replace(/^CommandOrControl/i, 'Ctrl').replace(/^Alt\+/i, 'A+');
}

function flashButtonTitle(role: FlashRoleKey, label: string): string {
  const acc = formatAcceleratorLabel(state.value.config.flashTimer.accelerators[role] ?? '');
  const rec = timerOf(role);
  if (rec) {
    const note = rec.hasteNote ? `（已按${rec.hasteNote}减CD）` : '';
    return `${role} ${label} 闪现转好：${formatGameTimestamp(rec.readyAtSeconds)}${note}\n左键重记并复制 · 右键清除 · 热键 ${acc}`;
  }
  return `点击或按 ${acc} 记录敌方${label}交闪，并复制所有未转好的闪现时间`;
}

async function onToggleFlash(enabled: boolean): Promise<void> {
  await saveConfig({
    ...state.value.config,
    flashTimer: {
      ...state.value.config.flashTimer,
      enabled
    }
  });
}

async function onToggleSlots(enabled: boolean): Promise<void> {
  await saveConfig({
    ...state.value.config,
    enabled
  });
}

async function onRecordFlash(role: FlashRoleKey): Promise<void> {
  const res = await recordFlash(role);
  if (res.ok && res.text) {
    ElMessage.success(`已复制：${res.text}`);
  } else if (res.error) {
    ElMessage.warning(res.error);
  }
}

async function onCopyAllFlash(): Promise<void> {
  const res = await copyAllFlash();
  if (res.ok && res.text) {
    ElMessage.success(`已复制：${res.text}`);
  } else if (res.error) {
    ElMessage.warning(res.error);
  }
}

async function onClearFlash(role?: FlashRoleKey): Promise<void> {
  await clearFlash(role);
}

async function onCopySlot(slotId: string): Promise<void> {
  const ok = await copySlot(slotId);
  if (ok) {
    ElMessage.success('已复制到剪贴板，局内回车粘贴即可');
  }
}
</script>

<style scoped>
.ig-bar {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px 9px;
  background: var(--hx-panel-2);
  border: 1px solid var(--hx-line);
}

.ig-block {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.ig-block--chat {
  padding-top: 7px;
  border-top: 1px solid var(--hx-line-soft);
}

.ig-bar-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.ig-bar-title-wrap {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.ig-bar-title {
  font-size: 11px;
  font-weight: 700;
  color: var(--hx-text);
  white-space: nowrap;
}

.ig-bar-badge {
  padding: 0 5px;
  font-size: 10px;
  line-height: 15px;
  border: 1px solid var(--hx-line);
  background: var(--hx-inset);
  color: var(--hx-text-faint);
  white-space: nowrap;
}

.ig-bar-badge.is-on {
  color: #5eead4;
  border-color: rgba(45, 212, 191, 0.45);
  background: rgba(20, 184, 166, 0.14);
}

.ig-bar-badge.is-wait {
  color: var(--hx-blue-bright);
  border-color: var(--hx-tint-blue-mid);
  background: var(--hx-tint-blue-faint);
}

.ig-head-ops {
  display: flex;
  align-items: center;
  gap: 5px;
}

.mini-btn {
  padding: 1px 6px;
  font-size: 10px;
  font-family: inherit;
  color: var(--hx-text-dim);
  background: transparent;
  border: 1px solid var(--hx-line);
  cursor: pointer;
}

.mini-btn:hover {
  color: var(--hx-text);
  border-color: var(--hx-line-strong);
}

.mini-btn--blue {
  color: var(--hx-blue-bright);
  border-color: var(--hx-tint-blue-mid);
  background: var(--hx-tint-blue-faint);
}

.ig-bar-toggle {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 10px;
  color: var(--hx-text-dim);
  cursor: pointer;
  user-select: none;
}

.ig-bar-toggle input {
  accent-color: #22d3ee;
  cursor: pointer;
}

.flash-btn-grid {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 4px;
}

.flash-slot-btn {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 5px 4px;
  font-family: inherit;
  background: var(--hx-inset);
  border: 1px solid var(--hx-line);
  cursor: pointer;
  min-width: 0;
  transition:
    border-color 0.12s,
    background 0.12s;
}

.flash-slot-btn:hover {
  border-color: var(--hx-gold);
  background: var(--hx-tint-gold-faint);
}

.flash-slot-btn.has-timer {
  border-color: var(--hx-gold);
  background: var(--hx-tint-gold-faint);
}

.flash-slot-btn.is-just-copied {
  border-color: #2dd4bf;
  background: rgba(20, 184, 166, 0.2);
}

.flash-btn-top {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 3px;
  width: 100%;
}

.flash-role {
  font-family: monospace;
  font-size: 11px;
  font-weight: 700;
  color: var(--hx-text);
}

.flash-key {
  font-family: monospace;
  font-size: 9px;
  color: var(--hx-text-faint);
}

.flash-ready {
  font-family: monospace;
  font-size: 11px;
  font-weight: 700;
  color: var(--hx-gold-bright);
}

.flash-idle {
  font-size: 10px;
  color: var(--hx-text-faint);
}

.flash-summary-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 4px 7px;
  background: var(--hx-inset);
  border: 1px solid var(--hx-line-strong);
}

.flash-summary-text {
  font-family: monospace;
  font-size: 11px;
  color: #5eead4;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.flash-summary-hint {
  font-size: 9px;
  color: var(--hx-text-faint);
  flex-shrink: 0;
}

.ig-bar-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 4px;
}

.ig-slot-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 4px 6px;
  font-size: 10px;
  font-family: inherit;
  color: var(--hx-text);
  background: var(--hx-inset);
  border: 1px solid var(--hx-line);
  cursor: pointer;
  min-width: 0;
  transition:
    border-color 0.12s,
    background 0.12s;
}

.ig-slot-btn:hover {
  border-color: var(--hx-blue-bright);
  background: var(--hx-tint-blue-faint);
}

.ig-slot-btn.is-just-copied {
  border-color: #2dd4bf;
  background: rgba(20, 184, 166, 0.18);
}

.ig-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ig-ok {
  color: #5eead4;
  font-weight: 700;
  flex-shrink: 0;
}

.ig-bar-tip {
  margin: 0;
  font-size: 10px;
  color: var(--hx-text-faint);
}

.ig-bar-tip strong {
  color: var(--hx-gold);
  font-family: monospace;
}
</style>
