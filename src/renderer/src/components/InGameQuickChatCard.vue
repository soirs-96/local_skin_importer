<template>
  <el-card class="tool-card ig-card" shadow="never">
    <template #header>
      <div class="card-header">
        <span class="hx-diamond hx-diamond--blue" />
        <span class="hx-label">局内快捷复制</span>
        <span class="safe-badge">零风险 · 仅写剪贴板</span>
        <span v-if="lastCopiedBanner" class="last-copied">{{ lastCopiedBanner }}</span>
      </div>
    </template>

    <div class="ig-intro">
      <span>
        局内按热键（或点浮窗按钮）瞬间写入剪贴板，手动按
        <strong>Enter → Ctrl+V → Enter</strong> 发出；不模拟按键、不碰游戏进程。
      </span>
    </div>

    <!-- 模块一：敌方闪现 CD 计时复制（Alt+1 ~ Alt+5） -->
    <div class="sub-section">
      <div class="sub-head">
        <div class="sub-title-wrap">
          <span class="hx-diamond" />
          <span class="sub-title">敌方闪现 CD 计时</span>
          <span class="status-pill" :class="flashStatusClass">{{ flashStatusText }}</span>
        </div>

        <div class="header-right">
          <label
            class="opt-toggle"
            title="读取 2999 实时对局数据，自动识别敌方明朗之靴（4:33）与大乱斗减 CD（2:56）"
          >
            <input
              type="checkbox"
              :checked="flashConfig.autoDetectHaste"
              @change="onToggleAutoHaste(($event.target as HTMLInputElement).checked)"
            />
            <span>自动算明朗鞋/大乱斗</span>
          </label>
          <label
            class="opt-toggle"
            title="开启后仅在对局期间注册 Alt+1~5，平时在浏览器/桌面不占用快捷键"
          >
            <input
              type="checkbox"
              :checked="flashConfig.onlyInGame"
              @change="onToggleFlashOnlyInGame(($event.target as HTMLInputElement).checked)"
            />
            <span>仅对局中生效</span>
          </label>
          <el-switch
            :model-value="flashConfig.enabled"
            active-text="开启"
            inactive-text="关闭"
            @change="onToggleFlashEnabled"
          />
        </div>
      </div>

      <div class="flash-grid">
        <div v-for="meta in FLASH_ROLE_METAS" :key="meta.role" class="flash-card">
          <div class="flash-card-top">
            <span class="flash-role-code">{{ meta.role }}</span>
            <span class="flash-role-name">{{ meta.label }}</span>
            <span
              v-if="state.failedFlashRoles[meta.role]"
              class="slot-flag slot-flag--err"
              :title="state.failedFlashRoles[meta.role]"
            >
              冲突
            </span>
            <span v-else-if="isFlashRoleActive(meta.role)" class="slot-flag slot-flag--ok">
              生效
            </span>
          </div>
          <el-select
            :model-value="flashConfig.accelerators[meta.role]"
            size="small"
            class="flash-accel-select"
            @change="(val: string) => onChangeFlashAccelerator(meta.role, val)"
          >
            <el-option
              v-for="opt in SAFE_ACCELERATOR_OPTIONS"
              :key="opt.value || 'none'"
              :label="opt.label"
              :value="opt.value"
              :disabled="opt.value !== '' && isAcceleratorUsedByOtherFlash(opt.value, meta.role)"
            />
          </el-select>
        </div>
      </div>

      <div class="flash-example">
        <span>
          按下后自动按当前对局时间 + 冷却算出转好时间，并将未到期的其他分路一并拼接复制，如：
          <code>top 08:20 mid 09:45 adc 11:10</code>
        </span>
      </div>
    </div>

    <!-- 模块二：局内战术喊话（Ctrl+Shift+1 ~ Ctrl+Shift+6） -->
    <div class="sub-section sub-section--chat">
      <div class="sub-head">
        <div class="sub-title-wrap">
          <span class="hx-diamond hx-diamond--blue" />
          <span class="sub-title">局内快捷喊话</span>
          <span class="status-pill" :class="slotStatusClass">{{ slotStatusText }}</span>
        </div>

        <div class="header-right">
          <label
            class="opt-toggle"
            title="开启后仅在对局加载和局内期间注册喊话热键，平时不占用桌面快捷键"
          >
            <input
              type="checkbox"
              :checked="config.onlyInGame"
              @change="onToggleOnlyInGame(($event.target as HTMLInputElement).checked)"
            />
            <span>仅对局中生效</span>
          </label>
          <el-switch
            :model-value="config.enabled"
            active-text="开启"
            inactive-text="关闭"
            @change="onToggleEnabled"
          />
        </div>
      </div>

      <div class="slot-list">
        <div v-for="(slot, idx) in draftSlots" :key="slot.id" class="slot-row">
          <div class="slot-key-col">
            <el-select
              :model-value="slot.accelerator"
              size="small"
              class="accel-select"
              @change="(val: string) => onChangeAccelerator(idx, val)"
            >
              <el-option
                v-for="opt in SAFE_ACCELERATOR_OPTIONS"
                :key="opt.value || 'none'"
                :label="opt.label"
                :value="opt.value"
                :disabled="opt.value !== '' && isAcceleratorUsedElsewhere(opt.value, slot.id)"
              />
            </el-select>
            <span
              v-if="state.failedSlots[slot.id]"
              class="slot-flag slot-flag--err"
              :title="state.failedSlots[slot.id]"
            >
              冲突
            </span>
            <span v-else-if="isSlotActive(slot.id)" class="slot-flag slot-flag--ok">生效</span>
          </div>

          <input
            v-model="slot.label"
            type="text"
            class="slot-input slot-input--label"
            maxlength="14"
            placeholder="短标签"
            @blur="() => persistDraft()"
          />

          <input
            v-model="slot.text"
            type="text"
            class="slot-input slot-input--text"
            maxlength="180"
            placeholder="复制到剪贴板的局内喊话内容"
            @blur="() => persistDraft()"
          />

          <div class="slot-ops">
            <button
              type="button"
              class="op-btn op-btn--copy"
              title="测试复制到系统剪贴板"
              @click="onCopySlot(slot.id)"
            >
              复制
            </button>
            <button
              type="button"
              class="op-btn op-btn--del"
              title="删除该条话术"
              @click="onRemoveSlot(slot.id)"
            >
              删
            </button>
          </div>
        </div>
      </div>

      <div class="ig-foot">
        <div class="ig-foot-left">
          <button
            type="button"
            class="foot-btn foot-btn--add"
            :disabled="draftSlots.length >= MAX_IN_GAME_SLOTS"
            @click="onAddSlot"
          >
            + 新增话术 ({{ draftSlots.length }}/{{ MAX_IN_GAME_SLOTS }})
          </button>
          <button type="button" class="foot-btn" @click="onResetDefaults">恢复全部默认</button>
        </div>
        <span class="ig-foot-tip">已自动避开技能、自我施法（Alt+QWER）与队友视角（F1~F5）热键</span>
      </div>
    </div>
  </el-card>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { ElMessage } from 'element-plus';
import {
  FLASH_ROLE_METAS,
  FLASH_ROLE_ORDER,
  formatAcceleratorLabel,
  MAX_IN_GAME_SLOTS,
  SAFE_ACCELERATOR_OPTIONS,
  type FlashRoleKey,
  type InGameQuickChatSlot
} from '../../../shared/inGameQuickChat';
import { useInGameQuickChat } from '../composables/useInGameQuickChat';

const { state, saveConfig, resetSlots, copySlot } = useInGameQuickChat();

const config = computed(() => state.value.config);
const flashConfig = computed(() => state.value.config.flashTimer);
const draftSlots = ref<InGameQuickChatSlot[]>([]);

watch(
  () => state.value.config.slots,
  (next) => {
    draftSlots.value = next.map((s) => ({ ...s }));
  },
  { immediate: true, deep: true }
);

const flashStatusText = computed<string>(() => {
  if (!flashConfig.value.enabled) return '未开启';
  const boundCount = FLASH_ROLE_ORDER.filter((r) => Boolean(flashConfig.value.accelerators[r])).length;
  if (flashConfig.value.onlyInGame && !state.value.inGame) return '等待进局生效';
  const activeCount = state.value.activeFlashRoles.length;
  if (Object.keys(state.value.failedFlashRoles).length > 0) {
    return `部分冲突 (${activeCount}/${boundCount})`;
  }
  return `热键生效中 (${activeCount}/${boundCount})`;
});

const flashStatusClass = computed<string>(() => {
  if (!flashConfig.value.enabled) return 'is-off';
  if (flashConfig.value.onlyInGame && !state.value.inGame) return 'is-wait';
  if (Object.keys(state.value.failedFlashRoles).length > 0) return 'is-warn';
  return 'is-on';
});

const slotStatusText = computed<string>(() => {
  if (!config.value.enabled) return '未开启';
  const activeCount = state.value.activeSlotIds.length;
  const boundCount = config.value.slots.filter((s) => Boolean(s.accelerator)).length;
  if (config.value.onlyInGame && !state.value.inGame) {
    return '等待进局生效';
  }
  if (Object.keys(state.value.failedSlots).length > 0) {
    return `部分冲突 (${activeCount}/${boundCount})`;
  }
  return `热键生效中 (${activeCount}/${boundCount})`;
});

const slotStatusClass = computed<string>(() => {
  if (!config.value.enabled) return 'is-off';
  if (config.value.onlyInGame && !state.value.inGame) return 'is-wait';
  if (Object.keys(state.value.failedSlots).length > 0) return 'is-warn';
  return 'is-on';
});

const lastCopiedBanner = computed<string>(() => {
  const last = state.value.lastCopied;
  if (!last) return '';
  const keyText = last.accelerator ? `[${formatAcceleratorLabel(last.accelerator)}] ` : '';
  return `已复制：${keyText}${last.text}`;
});

function isFlashRoleActive(role: FlashRoleKey): boolean {
  return state.value.activeFlashRoles.includes(role);
}

function isSlotActive(slotId: string): boolean {
  return state.value.activeSlotIds.includes(slotId);
}

function isAcceleratorUsedByOtherFlash(accel: string, selfRole: FlashRoleKey): boolean {
  return FLASH_ROLE_ORDER.some((r) => r !== selfRole && flashConfig.value.accelerators[r] === accel);
}

function isAcceleratorUsedElsewhere(accel: string, selfId: string): boolean {
  if (
    flashConfig.value.enabled &&
    FLASH_ROLE_ORDER.some((r) => flashConfig.value.accelerators[r] === accel)
  ) {
    return true;
  }
  return draftSlots.value.some((s) => s.id !== selfId && s.accelerator === accel);
}

async function persistDraft(
  overrides?: Partial<{
    enabled: boolean;
    onlyInGame: boolean;
    flashTimer: typeof flashConfig.value;
  }>
): Promise<void> {
  const cleaned = draftSlots.value
    .map((s) => ({
      ...s,
      label: s.label.trim(),
      text: s.text.trim()
    }))
    .filter((s) => s.label && s.text);
  await saveConfig({
    enabled: overrides?.enabled ?? config.value.enabled,
    onlyInGame: overrides?.onlyInGame ?? config.value.onlyInGame,
    slots: cleaned,
    flashTimer: overrides?.flashTimer ?? flashConfig.value
  });
}

async function onToggleFlashEnabled(val: string | number | boolean): Promise<void> {
  const enabled = Boolean(val);
  await persistDraft({
    flashTimer: { ...flashConfig.value, enabled }
  });
  if (enabled) {
    ElMessage.success(
      flashConfig.value.onlyInGame
        ? '已开启敌方闪现计时（进入对局后自动启用 Alt+1~Alt+5）'
        : '已开启敌方闪现计时热键'
    );
  }
}

async function onToggleFlashOnlyInGame(onlyInGame: boolean): Promise<void> {
  await persistDraft({
    flashTimer: { ...flashConfig.value, onlyInGame }
  });
}

async function onToggleAutoHaste(autoDetectHaste: boolean): Promise<void> {
  await persistDraft({
    flashTimer: { ...flashConfig.value, autoDetectHaste }
  });
}

async function onChangeFlashAccelerator(role: FlashRoleKey, accelerator: string): Promise<void> {
  await persistDraft({
    flashTimer: {
      ...flashConfig.value,
      accelerators: {
        ...flashConfig.value.accelerators,
        [role]: accelerator
      }
    }
  });
}

async function onToggleEnabled(val: string | number | boolean): Promise<void> {
  const enabled = Boolean(val);
  await persistDraft({ enabled });
  if (enabled) {
    ElMessage.success(
      config.value.onlyInGame
        ? '已开启局内快捷喊话（进入对局后自动启用热键）'
        : '已开启局内快捷喊话，现在按热键即可复制到剪贴板'
    );
  }
}

async function onToggleOnlyInGame(onlyInGame: boolean): Promise<void> {
  await persistDraft({ onlyInGame });
}

async function onChangeAccelerator(idx: number, accelerator: string): Promise<void> {
  if (!draftSlots.value[idx]) return;
  draftSlots.value[idx].accelerator = accelerator;
  await persistDraft();
}

function pickNextFreeAccelerator(): string {
  const used = new Set<string>([
    ...draftSlots.value.map((s) => s.accelerator).filter(Boolean),
    ...(flashConfig.value.enabled
      ? FLASH_ROLE_ORDER.map((r) => flashConfig.value.accelerators[r]).filter(Boolean)
      : [])
  ]);
  const free = SAFE_ACCELERATOR_OPTIONS.find((o) => o.value !== '' && !used.has(o.value));
  return free?.value ?? '';
}

async function onAddSlot(): Promise<void> {
  if (draftSlots.value.length >= MAX_IN_GAME_SLOTS) return;
  const next: InGameQuickChatSlot = {
    id: `ig-custom-${Date.now()}`,
    label: `自定义 ${draftSlots.value.length + 1}`,
    text: '注意小地图信号，稳住节奏配合打团！',
    accelerator: pickNextFreeAccelerator()
  };
  draftSlots.value = [...draftSlots.value, next];
  await persistDraft();
}

async function onRemoveSlot(slotId: string): Promise<void> {
  draftSlots.value = draftSlots.value.filter((s) => s.id !== slotId);
  await persistDraft();
}

async function onResetDefaults(): Promise<void> {
  await resetSlots();
  ElMessage.success('已恢复默认闪现热键与局内话术');
}

async function onCopySlot(slotId: string): Promise<void> {
  const ok = await copySlot(slotId);
  if (ok) {
    ElMessage.success('已复制到剪贴板，局内按 Enter → Ctrl+V → Enter 发送');
  }
}
</script>

<style scoped>
.ig-card {
  display: flex;
  flex-direction: column;
}

.card-header {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.safe-badge {
  padding: 1px 6px;
  font-size: 10px;
  color: #5eead4;
  background: rgba(20, 184, 166, 0.14);
  border: 1px solid rgba(45, 212, 191, 0.4);
  white-space: nowrap;
}

.last-copied {
  margin-left: auto;
  font-size: 11px;
  color: #5eead4;
  max-width: 420px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ig-intro {
  margin-bottom: 12px;
  padding: 8px 10px;
  font-size: 12px;
  color: var(--hx-text-dim);
  background: var(--hx-inset);
  border: 1px solid var(--hx-line);
}

.ig-intro strong {
  color: var(--hx-gold-bright);
  font-family: monospace;
}

.sub-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.sub-section--chat {
  margin-top: 14px;
  padding-top: 14px;
  border-top: 1px solid var(--hx-line);
}

.sub-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.sub-title-wrap {
  display: flex;
  align-items: center;
  gap: 7px;
}

.sub-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--hx-text);
}

.status-pill {
  padding: 1px 7px;
  font-size: 11px;
  border: 1px solid var(--hx-line);
  background: var(--hx-inset);
  color: var(--hx-text-faint);
  white-space: nowrap;
}

.status-pill.is-on {
  color: #5eead4;
  border-color: rgba(45, 212, 191, 0.45);
  background: rgba(20, 184, 166, 0.12);
}

.status-pill.is-wait {
  color: var(--hx-blue-bright);
  border-color: var(--hx-tint-blue-mid);
  background: var(--hx-tint-blue-faint);
}

.status-pill.is-warn {
  color: #fcd34d;
  border-color: rgba(251, 191, 36, 0.45);
  background: rgba(245, 158, 11, 0.12);
}

.header-right {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.opt-toggle {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  color: var(--hx-text-dim);
  cursor: pointer;
  user-select: none;
  white-space: nowrap;
}

.opt-toggle input {
  accent-color: #22d3ee;
  cursor: pointer;
}

.flash-grid {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 8px;
}

.flash-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px;
  background: var(--hx-inset);
  border: 1px solid var(--hx-line);
}

.flash-card-top {
  display: flex;
  align-items: center;
  gap: 5px;
}

.flash-role-code {
  font-family: monospace;
  font-size: 12px;
  font-weight: 700;
  color: var(--hx-gold-bright);
}

.flash-role-name {
  font-size: 11px;
  color: var(--hx-text-dim);
}

.flash-accel-select {
  width: 100%;
}

.flash-example {
  font-size: 11px;
  color: var(--hx-text-faint);
}

.flash-example code {
  padding: 1px 6px;
  font-family: monospace;
  color: var(--hx-gold-bright);
  background: var(--hx-inset);
  border: 1px solid var(--hx-line);
}

.slot-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.slot-row {
  display: grid;
  grid-template-columns: 186px 124px minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
}

.slot-key-col {
  display: flex;
  align-items: center;
  gap: 5px;
}

.accel-select {
  width: 146px;
}

.slot-flag {
  margin-left: auto;
  padding: 1px 4px;
  font-size: 10px;
  border: 1px solid transparent;
  white-space: nowrap;
}

.slot-flag--ok {
  color: #5eead4;
  border-color: rgba(45, 212, 191, 0.4);
  background: rgba(20, 184, 166, 0.12);
}

.slot-flag--err {
  color: #fca5a5;
  border-color: rgba(248, 113, 113, 0.45);
  background: rgba(239, 68, 68, 0.14);
}

.slot-input {
  width: 100%;
  box-sizing: border-box;
  padding: 6px 8px;
  font-size: 12px;
  font-family: inherit;
  color: var(--hx-text);
  background: var(--hx-inset);
  border: 1px solid var(--hx-line);
  outline: none;
}

.slot-input:focus {
  border-color: var(--hx-gold);
}

.slot-input--label {
  color: var(--hx-gold-bright);
  font-weight: 600;
}

.slot-ops {
  display: flex;
  align-items: center;
  gap: 5px;
}

.op-btn {
  padding: 5px 9px;
  font-size: 11px;
  font-family: inherit;
  background: transparent;
  border: 1px solid var(--hx-line);
  color: var(--hx-text-dim);
  cursor: pointer;
  white-space: nowrap;
}

.op-btn--copy:hover {
  color: var(--hx-blue-bright);
  border-color: var(--hx-tint-blue-mid);
  background: var(--hx-tint-blue-faint);
}

.op-btn--del:hover {
  color: #fca5a5;
  border-color: rgba(248, 113, 113, 0.5);
}

.ig-foot {
  padding-top: 8px;
  border-top: 1px solid var(--hx-line);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.ig-foot-left {
  display: flex;
  align-items: center;
  gap: 8px;
}

.foot-btn {
  padding: 4px 10px;
  font-size: 11px;
  font-family: inherit;
  color: var(--hx-text-dim);
  background: transparent;
  border: 1px solid var(--hx-line);
  cursor: pointer;
}

.foot-btn:hover:not(:disabled) {
  color: var(--hx-gold-bright);
  border-color: var(--hx-line-strong);
}

.foot-btn--add {
  color: var(--hx-blue-bright);
  border-color: var(--hx-tint-blue-mid);
  background: var(--hx-tint-blue-faint);
}

.foot-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.ig-foot-tip {
  font-size: 11px;
  color: var(--hx-text-faint);
}

@media (max-width: 960px) {
  .flash-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .slot-row {
    grid-template-columns: 162px 104px minmax(0, 1fr) auto;
  }
  .accel-select {
    width: 126px;
  }
}
</style>
