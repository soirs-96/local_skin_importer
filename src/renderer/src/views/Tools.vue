<template>
  <div class="tools-view">
    <div class="page-head">
      <span class="hx-diamond" />
      <span class="page-title">实用功能</span>
      <span class="page-hint">对局自动化辅助与同大区双排找搭子</span>
    </div>

    <!-- 等高左右双栏 -->
    <div class="tools-grid">
      <!-- 左栏：对局自动化 -->
      <el-card class="tool-card automation-card" shadow="never">
        <template #header>
          <div class="card-header">
            <span class="hx-diamond" />
            <span class="hx-label">对局自动化</span>
            <span class="status-dot" :class="dotClass" />
            <span class="status-text">{{ statusText }}</span>
            <el-tooltip
              placement="top"
              content="仅在匹配弹窗与锁人确认阶段自动点击；不替你选英雄、不自动排位，倒计时期间改主意可随时取消。"
            >
              <span class="help-badge" tabindex="0">?</span>
            </el-tooltip>
            <el-switch
              class="switch"
              :model-value="state?.enabled ?? false"
              active-text="开启"
              inactive-text="关闭"
              @change="onToggle"
            />
          </div>
        </template>

        <div class="auto-subtitle">
          <span>自动接受对局与选人确认</span>
          <span class="auto-sub-hint">应用在后台同样生效</span>
        </div>

        <div class="meta-grid">
          <div class="meta-tile">
            <span class="hx-label">客户端阶段</span>
            <span class="meta-value">{{ phaseText }}</span>
          </div>
          <div class="meta-tile">
            <span class="hx-label">接受延时</span>
            <el-select
              class="delay-select"
              size="small"
              :model-value="state?.delaySeconds ?? DEFAULT_ACCEPT_DELAY_SECONDS"
              @change="onDelayChange"
            >
              <el-option
                v-for="sec in ACCEPT_DELAY_OPTIONS"
                :key="sec"
                :label="sec === 0 ? '不等待' : sec + ' 秒'"
                :value="sec"
              />
            </el-select>
          </div>
          <div class="meta-tile">
            <span class="hx-label">倒计时</span>
            <span class="meta-value" :class="{ 'meta-value--hot': countdownActive }">
              {{ countdownText }}
            </span>
          </div>
          <div class="meta-tile">
            <span class="hx-label">已接受次数</span>
            <span class="meta-value">{{ state?.acceptedCount ?? 0 }} 次</span>
          </div>
          <div class="meta-tile meta-tile--wide">
            <span class="hx-label">最近一次触发</span>
            <span class="meta-value">{{ lastAcceptedText }}</span>
          </div>
        </div>

        <div
          v-if="state?.enabled && state?.lastError && (state.status === 'error' || !state.clientConnected)"
          class="warn-row"
        >
          {{ state.lastError }}
        </div>

        <!-- 折叠规则说明，消除大段文本占位 -->
        <el-collapse v-model="openRules" class="rule-collapse">
          <el-collapse-item title="触发规则与安全边界" name="rules">
            <p class="tip-line">触发时机：</p>
            <ul class="tip-list">
              <li>匹配成功后的「接受对局」弹窗 —— 自动点击接受。</li>
              <li>选人阶段锁定英雄后 —— 自动点击确认。</li>
            </ul>
            <p class="tip-line">倒计时保护：</p>
            <ul class="tip-list">
              <li>按「接受延时」倒计时后执行；期间切换英雄会重置倒计时，手动点接受则自动取消。</li>
              <li>不替你选英雄，也不替你自动排位。</li>
            </ul>
          </el-collapse-item>
        </el-collapse>

        <!-- 底部快捷入口：直达实时开黑大厅 -->
        <div class="lobby-shortcut">
          <div class="lobby-shortcut-info">
            <div class="lobby-shortcut-head">
              <span class="hx-diamond hx-diamond--blue" />
              <span class="hx-label">实时开黑大厅</span>
            </div>
            <span class="lobby-shortcut-desc">在线玩家 · 实时喊话 · 一键拉进自定义房间</span>
          </div>
          <el-button type="primary" size="small" @click="goLobby">进入大厅</el-button>
        </div>
      </el-card>

      <!-- 右栏：同大区双排找搭子 -->
      <RegionBuddyCard class="buddy-col" />
    </div>

    <!-- 局内零风险快捷发言（全局热键写剪贴板） -->
    <InGameQuickChatCard />
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import { ACCEPT_DELAY_OPTIONS, DEFAULT_ACCEPT_DELAY_SECONDS } from '../../../shared/autoAccept';
import { useAutoAccept } from '../composables/useAutoAccept';
import RegionBuddyCard from '../components/RegionBuddyCard.vue';
import InGameQuickChatCard from '../components/InGameQuickChatCard.vue';

const router = useRouter();
const openRules = ref<string[]>([]);

function goLobby(): void {
  void router.push('/lobby');
}

const {
  state,
  statusText,
  phaseText,
  countdownText,
  countdownActive,
  lastAcceptedText,
  toggle,
  setDelay
} = useAutoAccept();

const dotClass = computed<string>(() => {
  const s = state.value;
  if (!s || !s.enabled) return 'is-off';
  if (s.status === 'error') return 'is-off';
  if (s.status === 'accepted') return 'is-on';
  return 'is-idle';
});

function onToggle(value: string | number | boolean): void {
  void toggle(value === true);
}

function onDelayChange(value: unknown): void {
  const seconds = typeof value === 'number' ? value : Number(value);
  void setDelay(seconds);
}
</script>

<style scoped>
.tools-view {
  min-height: 100%;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 18px 20px 20px;
  width: 100%;
}

.page-head {
  display: flex;
  align-items: baseline;
  gap: 10px;
  flex-shrink: 0;
}

.page-title {
  font-size: 15px;
  color: var(--hx-gold);
  letter-spacing: 0.16em;
  text-transform: uppercase;
}

.page-hint {
  font-size: 12px;
  color: var(--hx-text-faint);
}

.tools-grid {
  flex: 1;
  min-height: 0;
  display: grid;
  /*
   * 左栏固定 340px,右栏吃掉剩下的全部宽度 ——
   * 右栏是筛选区,挤了就只能把下拉框折行。
   */
  grid-template-columns: 340px minmax(0, 1fr);
  gap: 16px;
  align-items: stretch;
}

.automation-card,
.buddy-col {
  min-width: 0;
  height: 100%;
  display: flex;
  flex-direction: column;
}

.automation-card :deep(.el-card__body) {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.card-header {
  display: flex;
  align-items: center;
  gap: 8px;
  /* 窄栏时让开关整组换到下一行,而不是把标题挤成一字一行 */
  flex-wrap: wrap;
}
/* 标题不参与压缩 —— CJK 逐字换行比截断难看 */
.card-header .hx-label {
  white-space: nowrap;
  flex-shrink: 0;
}

.status-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex-shrink: 0;
}
.status-dot.is-on {
  background: var(--hx-blue);
  box-shadow: 0 0 8px var(--hx-blue-glow);
}
.status-dot.is-idle {
  background: var(--hx-gold);
  opacity: 0.75;
}
.status-dot.is-off {
  background: var(--hx-text-faint);
}

.status-text {
  margin-left: auto;
  font-size: 12px;
  color: var(--hx-text-dim);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}

.help-badge {
  width: 17px;
  height: 17px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--hx-line-strong);
  color: var(--hx-gold);
  font-family: monospace;
  font-size: 11px;
  cursor: help;
  flex-shrink: 0;
}

.switch {
  margin-left: 6px;
  flex-shrink: 0;
}

.auto-subtitle {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
  color: var(--hx-text-dim);
}

.auto-sub-hint {
  font-size: 11px;
  color: var(--hx-text-faint);
}

.meta-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.meta-tile {
  padding: 10px 12px;
  background: var(--hx-inset);
  border: 1px solid var(--hx-line-soft);
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.meta-tile--wide {
  grid-column: 1 / -1;
}

.meta-value {
  font-size: 13px;
  color: var(--hx-text);
  font-family: monospace;
}

.meta-value--hot {
  color: var(--hx-gold-bright);
}

.delay-select {
  width: 100%;
}

.warn-row {
  padding: 8px 12px;
  border-left: 2px solid var(--hx-gold);
  background: var(--hx-tint-gold-soft);
  color: var(--hx-gold);
  font-size: 12px;
}

.rule-collapse {
  border-top: 1px solid var(--hx-line);
}

.tip-line {
  margin: 6px 0 4px;
  font-size: 12px;
  color: var(--hx-text-dim);
}

.tip-list {
  margin: 0;
  padding-left: 18px;
  font-size: 12px;
  color: var(--hx-text-faint);
  line-height: 1.8;
}

.lobby-shortcut {
  margin-top: auto;
  padding: 12px;
  background: var(--hx-panel-2);
  border: 1px solid var(--hx-line);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.lobby-shortcut-info {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.lobby-shortcut-head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.lobby-shortcut-desc {
  font-size: 11px;
  color: var(--hx-text-faint);
}

/*
 * 断点按「内容区」算,不是视口 —— 媒体查询量的是整个窗口宽度,
 * 不含左边 212px 导航栏,也不含页面自己的左右内边距。
 * 视口 - 212(导航) - 40(内边距) - 340(左栏) - 16(间距) = 右栏宽度,
 * 右栏掉到 440px 以下就开始挤 —— 对应视口 1060px。
 */
@media (max-width: 1060px) {
  .tools-grid {
    grid-template-columns: 1fr;
  }
}
</style>
