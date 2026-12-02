<template>
  <section class="quick-chat-box">
    <div class="qc-head">
      <div class="qc-title-wrap">
        <span class="hx-diamond hx-diamond--blue" />
        <span class="qc-title">位置自主发言</span>
        <span v-if="myRoleMeta" class="qc-role-pill">本局 {{ myRoleMeta.label }}</span>
        <span v-else-if="!canSend" class="qc-sub-pill">选人房一键发</span>
      </div>
      <div class="qc-head-actions">
        <button
          type="button"
          class="qc-manage-btn"
          :class="{ 'is-active': managing }"
          @click="toggleManage"
        >
          {{ managing ? '完成' : '自定义' }}
        </button>
      </div>
    </div>

    <!-- 五个位置切换栏 -->
    <div class="qc-role-tabs" role="tablist">
      <button
        v-for="meta in QUICK_PHRASE_ROLES"
        :key="meta.role"
        type="button"
        role="tab"
        class="qc-role-tab"
        :class="{
          'is-active': activeRole === meta.role,
          'is-mine': myRole === meta.role
        }"
        @click="selectRole(meta.role)"
      >
        <span>{{ meta.label }}</span>
        <span v-if="myRole === meta.role" class="mine-dot" title="本局分配位置" />
      </button>
    </div>

    <!-- 发送模式：2 列快捷发言胶囊 -->
    <template v-if="!managing">
      <div v-if="currentPhrases.length > 0" class="qc-grid">
        <button
          v-for="item in currentPhrases"
          :key="item.id"
          type="button"
          class="qc-chip"
          :class="{ 'is-sending': sendingId === item.id, 'is-preview': !canSend }"
          :disabled="canSend && sendingId !== ''"
          :title="canSend ? `点击发送到选人房队聊：\n${item.text}` : `点击编辑该话术：\n${item.text}`"
          @click="onClickPhrase(item)"
        >
          <span class="qc-chip-top">
            <span class="qc-chip-label">{{ item.label }}</span>
            <span class="qc-chip-icon">
              {{ sendingId === item.id ? '…' : canSend ? '发送' : '编辑' }}
            </span>
          </span>
          <span class="qc-chip-preview">{{ item.text }}</span>
        </button>
      </div>

      <div v-else class="qc-empty">
        <span>当前位置暂无快捷发言，点右上角「自定义」添加</span>
      </div>
    </template>

    <!-- 管理模式：增删改 + 恢复默认 -->
    <template v-else>
      <div class="qc-manage-list">
        <div
          v-for="item in currentPhrases"
          :key="item.id"
          class="qc-manage-row"
          :class="{ 'is-editing': editingId === item.id }"
        >
          <div class="qc-manage-info">
            <span class="qc-manage-label">{{ item.label }}</span>
            <span class="qc-manage-text" :title="item.text">{{ item.text }}</span>
          </div>
          <div class="qc-manage-ops">
            <button type="button" class="qc-op-btn" @click="startEdit(item)">改</button>
            <button type="button" class="qc-op-btn qc-op-btn--danger" @click="onRemove(item.id)">
              删
            </button>
          </div>
        </div>
      </div>

      <div v-if="formOpen" class="qc-editor">
        <div class="qc-editor-row">
          <input
            v-model="formLabel"
            type="text"
            class="qc-input"
            maxlength="14"
            placeholder="按钮短标签（如：打法激进 / 游走跟野）"
          />
        </div>
        <textarea
          v-model="formText"
          class="qc-textarea"
          rows="2"
          maxlength="180"
          placeholder="发送给队友的完整发言，例如：我喜欢支援打野拿资源，射手最好选有自保能力的英雄！"
        />
        <div class="qc-editor-actions">
          <button type="button" class="qc-btn-ghost" @click="cancelForm">取消</button>
          <button
            type="button"
            class="qc-btn-save"
            :disabled="!formLabel.trim() || !formText.trim()"
            @click="saveForm"
          >
            {{ editingId ? '保存修改' : '添加发言' }}
          </button>
        </div>
      </div>

      <div class="qc-manage-foot">
        <button
          v-if="!formOpen"
          type="button"
          class="qc-add-btn"
          :disabled="currentPhrases.length >= MAX_PHRASES_PER_ROLE"
          @click="startAdd"
        >
          + 新增{{ activeRoleMeta.label }}发言 ({{ currentPhrases.length }}/{{ MAX_PHRASES_PER_ROLE }})
        </button>
        <span v-else class="qc-foot-spacer" />
        <button type="button" class="qc-reset-btn" @click="onResetRole">恢复默认</button>
      </div>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { ElMessage } from 'element-plus';
import {
  MAX_PHRASES_PER_ROLE,
  QUICK_PHRASE_ROLES,
  type QuickPhraseItem,
  type QuickPhraseRole
} from '../../../../shared/pregameQuickPhrases';
import { useRoleQuickPhrases } from '../../composables/useRoleQuickPhrases';

const props = withDefaults(
  defineProps<{
    /** 当前选人房分配给「我」的位置；为空时默认切到射手 */
    myRole?: QuickPhraseRole | '';
    /** 是否处于选人房可一键发送状态；大厅空闲时为 false，点击卡片直接进入编辑 */
    canSend?: boolean;
  }>(),
  {
    myRole: '',
    canSend: true
  }
);

const { phrasesByRole, addPhrase, updatePhrase, removePhrase, resetRole } = useRoleQuickPhrases();

const activeRole = ref<QuickPhraseRole>(props.myRole || 'ADC');
const managing = ref<boolean>(false);
const sendingId = ref<string>('');

const formOpen = ref<boolean>(false);
const editingId = ref<string>('');
const formLabel = ref<string>('');
const formText = ref<string>('');

// 进入选人房拿到本局分配位置后，自动切到对应位置的发言栏
watch(
  () => props.myRole,
  (next) => {
    if (next) {
      activeRole.value = next;
    }
  },
  { immediate: true }
);

const myRoleMeta = computed(
  () => QUICK_PHRASE_ROLES.find((m) => m.role === props.myRole) ?? null
);

const activeRoleMeta = computed(
  () => QUICK_PHRASE_ROLES.find((m) => m.role === activeRole.value) ?? QUICK_PHRASE_ROLES[3]
);

const currentPhrases = computed<QuickPhraseItem[]>(
  () => phrasesByRole.value[activeRole.value] ?? []
);

function selectRole(role: QuickPhraseRole): void {
  activeRole.value = role;
  cancelForm();
}

function toggleManage(): void {
  managing.value = !managing.value;
  if (!managing.value) {
    cancelForm();
  }
}

function startAdd(): void {
  editingId.value = '';
  formLabel.value = '';
  formText.value = '';
  formOpen.value = true;
}

function startEdit(item: QuickPhraseItem): void {
  managing.value = true;
  editingId.value = item.id;
  formLabel.value = item.label;
  formText.value = item.text;
  formOpen.value = true;
}

function cancelForm(): void {
  formOpen.value = false;
  editingId.value = '';
  formLabel.value = '';
  formText.value = '';
}

function saveForm(): void {
  const label = formLabel.value.trim();
  const text = formText.value.trim();
  if (!label || !text) return;
  if (editingId.value) {
    updatePhrase(activeRole.value, editingId.value, label, text);
    ElMessage.success('已更新快捷发言');
  } else {
    addPhrase(activeRole.value, label, text);
    ElMessage.success('已添加快捷发言');
  }
  cancelForm();
}

function onRemove(id: string): void {
  if (editingId.value === id) cancelForm();
  removePhrase(activeRole.value, id);
}

function onResetRole(): void {
  cancelForm();
  resetRole(activeRole.value);
  ElMessage.success(`已恢复${activeRoleMeta.value.label}默认话术`);
}

async function onClickPhrase(item: QuickPhraseItem): Promise<void> {
  if (!props.canSend) {
    startEdit(item);
    return;
  }
  if (sendingId.value) return;
  sendingId.value = item.id;
  try {
    const res = await window.api.sendChampSelectChat(item.text);
    if (res.ok) {
      ElMessage.success(`已发送：${item.label}`);
    } else {
      ElMessage.warning(res.error ?? '发送到选人房失败');
    }
  } catch (e: unknown) {
    ElMessage.error((e as { message?: string })?.message ?? '发送到选人房失败');
  } finally {
    sendingId.value = '';
  }
}
</script>

<style scoped>
.quick-chat-box {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 10px;
  background: var(--hx-panel-2);
  border: 1px solid var(--hx-line);
}

.qc-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.qc-title-wrap {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.qc-title {
  font-size: 12px;
  font-weight: 700;
  color: var(--hx-text);
  white-space: nowrap;
}

.qc-role-pill {
  padding: 1px 6px;
  font-size: 10px;
  font-weight: 600;
  color: var(--hx-blue-bright);
  background: var(--hx-tint-blue-faint);
  border: 1px solid var(--hx-tint-blue-mid);
  white-space: nowrap;
}

.qc-sub-pill {
  padding: 1px 6px;
  font-size: 10px;
  color: var(--hx-text-faint);
  background: var(--hx-inset);
  border: 1px solid var(--hx-line);
  white-space: nowrap;
}

.qc-manage-btn {
  padding: 2px 7px;
  font-size: 10px;
  font-family: inherit;
  color: var(--hx-text-dim);
  background: transparent;
  border: 1px solid var(--hx-line);
  cursor: pointer;
  white-space: nowrap;
  transition:
    border-color 0.12s,
    color 0.12s,
    background 0.12s;
}

.qc-manage-btn:hover {
  color: var(--hx-gold-bright);
  border-color: var(--hx-line-strong);
}

.qc-manage-btn.is-active {
  color: var(--hx-gold-bright);
  border-color: var(--hx-gold);
  background: var(--hx-tint-gold-faint);
}

.qc-role-tabs {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 4px;
}

.qc-role-tab {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 4px 2px;
  font-size: 11px;
  font-family: inherit;
  color: var(--hx-text-faint);
  background: var(--hx-inset);
  border: 1px solid var(--hx-line);
  cursor: pointer;
  transition:
    border-color 0.12s,
    color 0.12s,
    background 0.12s;
}

.qc-role-tab:hover {
  color: var(--hx-text);
  border-color: var(--hx-line-strong);
}

.qc-role-tab.is-active {
  color: var(--hx-gold-bright);
  border-color: var(--hx-gold);
  background: var(--hx-tint-gold-faint);
  font-weight: 600;
}

.mine-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--hx-blue-bright);
  flex-shrink: 0;
}

.qc-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 5px;
}

.qc-chip {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 6px 8px;
  text-align: left;
  font-family: inherit;
  background: var(--hx-inset);
  border: 1px solid var(--hx-line);
  cursor: pointer;
  min-width: 0;
  transition:
    border-color 0.12s,
    background 0.12s;
}

.qc-chip:hover:not(:disabled) {
  border-color: var(--hx-blue-bright);
  background: var(--hx-tint-blue-faint);
}

.qc-chip.is-preview:hover {
  border-color: var(--hx-gold);
  background: var(--hx-tint-gold-faint);
}

.qc-chip:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.qc-chip-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
}

.qc-chip-label {
  font-size: 11px;
  font-weight: 600;
  color: var(--hx-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.qc-chip-icon {
  font-size: 10px;
  color: var(--hx-blue-bright);
  flex-shrink: 0;
}

.qc-chip.is-preview .qc-chip-icon {
  color: var(--hx-gold);
}

.qc-chip-preview {
  font-size: 10px;
  line-height: 1.35;
  color: var(--hx-text-faint);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.qc-empty {
  padding: 10px;
  font-size: 11px;
  color: var(--hx-text-faint);
  text-align: center;
  border: 1px dashed var(--hx-line);
  background: var(--hx-inset);
}

.qc-manage-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 150px;
  overflow-y: auto;
}

.qc-manage-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 5px 7px;
  background: var(--hx-inset);
  border: 1px solid var(--hx-line);
}

.qc-manage-row.is-editing {
  border-color: var(--hx-gold);
}

.qc-manage-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1;
}

.qc-manage-label {
  font-size: 11px;
  font-weight: 600;
  color: var(--hx-gold-bright);
}

.qc-manage-text {
  font-size: 10px;
  color: var(--hx-text-dim);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.qc-manage-ops {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.qc-op-btn {
  padding: 2px 6px;
  font-size: 10px;
  font-family: inherit;
  color: var(--hx-text-dim);
  background: transparent;
  border: 1px solid var(--hx-line);
  cursor: pointer;
}

.qc-op-btn:hover {
  color: var(--hx-text);
  border-color: var(--hx-line-strong);
}

.qc-op-btn--danger:hover {
  color: #fca5a5;
  border-color: rgba(248, 113, 113, 0.55);
}

.qc-editor {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 7px;
  background: var(--hx-inset);
  border: 1px solid var(--hx-line-strong);
}

.qc-input,
.qc-textarea {
  width: 100%;
  box-sizing: border-box;
  padding: 5px 7px;
  font-size: 11px;
  font-family: inherit;
  color: var(--hx-text);
  background: var(--hx-panel);
  border: 1px solid var(--hx-line);
  outline: none;
}

.qc-textarea {
  resize: none;
  line-height: 1.45;
}

.qc-input:focus,
.qc-textarea:focus {
  border-color: var(--hx-gold);
}

.qc-editor-actions {
  display: flex;
  justify-content: flex-end;
  gap: 6px;
}

.qc-btn-ghost {
  padding: 3px 8px;
  font-size: 10px;
  font-family: inherit;
  color: var(--hx-text-dim);
  background: transparent;
  border: 1px solid var(--hx-line);
  cursor: pointer;
}

.qc-btn-save {
  padding: 3px 10px;
  font-size: 10px;
  font-weight: 600;
  font-family: inherit;
  color: #06131c;
  background: linear-gradient(180deg, #38bdf8, #0ea5e9);
  border: 1px solid #7dd3fc;
  cursor: pointer;
}

.qc-btn-save:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.qc-manage-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.qc-add-btn {
  padding: 3px 8px;
  font-size: 10px;
  font-family: inherit;
  color: var(--hx-blue-bright);
  background: var(--hx-tint-blue-faint);
  border: 1px solid var(--hx-tint-blue-mid);
  cursor: pointer;
}

.qc-add-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.qc-reset-btn {
  padding: 3px 7px;
  font-size: 10px;
  font-family: inherit;
  color: var(--hx-text-faint);
  background: transparent;
  border: 1px solid var(--hx-line);
  cursor: pointer;
}

.qc-reset-btn:hover {
  color: var(--hx-gold);
  border-color: var(--hx-line-strong);
}

.qc-foot-spacer {
  flex: 1;
}
</style>
