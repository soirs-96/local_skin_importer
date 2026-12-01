<template>
  <div class="login-stage">
    <div class="login-deck">
      <!-- 左：品牌与用途说明 -->
      <section class="login-brand">
        <div class="brand-mark">
          <span class="hx-diamond hx-diamond--blue" />
          <span class="brand-name">跨端同步</span>
        </div>
        <p class="brand-lead">
          登录后即可在桌面端同步你的皮肤收藏、查看对局助手与战绩数据。
        </p>
        <ul class="feature-list">
          <li v-for="f in FEATURES" :key="f.title" class="feature-item">
            <span class="hx-diamond" />
            <div class="feature-text">
              <span class="feature-title">{{ f.title }}</span>
              <span class="feature-desc">{{ f.desc }}</span>
            </div>
          </li>
        </ul>
      </section>

      <!-- 右：登录卡 -->
      <section class="login-card">
        <header class="card-head">
          <span class="hx-diamond" />
          <span class="card-title">登录桌面端</span>
        </header>

        <!-- 同步码兑换 -->
        <form class="login-form" @submit.prevent="onSubmit">
          <label class="field-label" for="sync-code">同步码</label>
          <el-input
            id="sync-code"
            v-model="code"
            class="code-input"
            placeholder="······"
            autocomplete="off"
            inputmode="numeric"
            maxlength="6"
            :disabled="submitting"
          />

          <p v-if="errorMessage" class="error-text">{{ errorMessage }}</p>

          <el-button
            class="submit-btn"
            type="primary"
            native-type="submit"
            :loading="submitting"
          >
            登录
          </el-button>

          <div class="steps">
            <span class="hx-label steps-title">获取方式</span>
            <ol class="step-list">
              <li>打开微信小程序「我的」</li>
              <li>进入「桌面同步码」页面</li>
              <li>输入页面上显示的 6 位数字</li>
            </ol>
          </div>
        </form>

        <button type="button" class="version-entry" @click="openDevPanel">{{ APP_VERSION }}</button>
      </section>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { APP_VERSION } from '../config/dev';
import { useDevEntry } from '../composables/useDevEntry';
import { useAuthStore } from '../stores/auth';

const auth = useAuthStore();
const router = useRouter();
const { openDevPanel } = useDevEntry();

const code = ref<string>('');
const submitting = ref<boolean>(false);
const errorMessage = ref<string | null>(null);

const FEATURES = [
  { title: '皮肤同步', desc: '读取本机库存,一键同步到小程序' },
  { title: '对局助手', desc: '选人期 AI 推荐、符文加点与出装一键写入' },
  { title: '战绩查询', desc: '任意玩家对局记录与英雄评分' }
];

/**
 * IPC 抛回来的错误消息带一层 Electron 的壳
 * (Error invoking remote method 'auth:login': Error: 码格式无效),
 * 摘掉只留主进程那句,免得用户看一串英文。
 */
function describeError(e: unknown): string {
  const raw = (e as { message?: string })?.message ?? '';
  const m = /Error invoking remote method '[^']+':\s*Error:\s*(.+)$/.exec(raw);
  return (m ? m[1] : raw) || '兑换失败';
}

async function onSubmit(): Promise<void> {
  if (submitting.value) return;
  errorMessage.value = null;

  const c = code.value.trim();
  if (!/^\d{6}$/.test(c)) {
    errorMessage.value = '请输入 6 位数字同步码';
    return;
  }

  submitting.value = true;
  try {
    await auth.redeemCode(c);
  } catch (e: unknown) {
    errorMessage.value = describeError(e);
    submitting.value = false;
    return;
  }

  code.value = '';
  // 兑换成功,登录态已就位 —— 路由守卫会把 /login 弹去 /sync
  await router.push('/sync');
}
</script>

<style scoped>
/*
 * flex:1 0 auto —— 撑满 .main 居中,但高度不够时也不压缩,
 * 内容溢出由 .main 的 overflow-y:auto 接管(百分比高度做不到这一点)。
 */
.login-stage {
  flex: 1 0 auto;
  width: 100%;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 28px 24px;
  /*
   * 登录页整屏原本是空的,只放一张小卡片会显得很寡淡。
   * 底纹用主题里已有的极淡金线(8%)画方格,再压一团魔法蓝光晕,
   * 跟主界面的深色金属感对齐 —— 不抢内容,只是把空间填实。
   */
  background:
    radial-gradient(680px 360px at 74% 46%, var(--hx-tint-blue-faint), transparent 70%),
    repeating-linear-gradient(0deg, var(--hx-line-faintest) 0 1px, transparent 1px 46px),
    repeating-linear-gradient(90deg, var(--hx-line-faintest) 0 1px, transparent 1px 46px);
}

.login-deck {
  width: 100%;
  max-width: 880px;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 360px;
  gap: 32px;
  align-items: center;
}

/* ============================ 左侧品牌区 ============================ */
.login-brand {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
}

.brand-mark {
  display: flex;
  align-items: center;
  gap: 10px;
}

.brand-name {
  color: var(--hx-gold);
  font-size: 18px;
  font-weight: 700;
  letter-spacing: 0.28em;
  text-transform: uppercase;
  white-space: nowrap;
}

.brand-lead {
  margin: 0;
  color: var(--hx-text-dim);
  font-size: 13px;
  line-height: 1.7;
  max-width: 380px;
}

.feature-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.feature-item {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}

.feature-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.feature-title {
  color: var(--hx-text);
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.06em;
}

.feature-desc {
  color: var(--hx-text-faint);
  font-size: 11px;
  line-height: 1.5;
}

/* ============================ 右侧登录卡 ============================ */
.login-card {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 20px 22px 16px;
  background: linear-gradient(180deg, var(--hx-panel-2), var(--hx-panel));
  border: 1px solid var(--hx-line-strong);
  box-shadow: var(--hx-shadow);
}

/* 顶边一道金线,压住整体重量 */
.login-card::before {
  content: '';
  position: absolute;
  top: -1px;
  left: -1px;
  right: -1px;
  height: 2px;
  background: linear-gradient(90deg, var(--hx-gold), transparent 70%);
}

.card-head {
  display: flex;
  align-items: center;
  gap: 9px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--hx-line);
}

.card-title {
  color: var(--hx-gold);
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.22em;
  text-transform: uppercase;
}

.login-form {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.field-label {
  display: block;
  color: var(--hx-text-dim);
  font-size: 11px;
  letter-spacing: 0.18em;
}

/* 同步码输入:大号等宽数字,一眼看出是 6 位 */
.code-input :deep(.el-input__inner) {
  height: 44px;
  font-family: monospace;
  font-size: 22px;
  font-weight: 700;
  letter-spacing: 0.5em;
  text-align: center;
  text-indent: 0.5em;
  color: var(--hx-gold-bright);
}

.code-input :deep(.el-input__inner::placeholder) {
  color: var(--hx-text-faint);
  letter-spacing: 0.4em;
  font-weight: 400;
}

.error-text {
  margin: 0;
  padding: 7px 10px;
  color: var(--hx-danger);
  font-size: 12px;
  line-height: 1.5;
  border: 1px solid var(--hx-line-danger);
  background: var(--hx-tint-danger-soft);
}

.submit-btn {
  width: 100%;
  height: 38px;
  font-size: 13px;
}

.steps {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-top: 12px;
  border-top: 1px solid var(--hx-line-soft);
}

.steps-title {
  color: var(--hx-text-faint);
  font-size: 11px;
  letter-spacing: 0.18em;
}

.step-list {
  margin: 0;
  padding-left: 16px;
  display: flex;
  flex-direction: column;
  gap: 3px;
  color: var(--hx-text-dim);
  font-size: 11px;
  line-height: 1.6;
}

/* 版本号:平时几乎看不见,点它可以进开发者模式 */
.version-entry {
  align-self: center;
  margin-top: 2px;
  padding: 0;
  border: none;
  background: none;
  cursor: pointer;
  color: var(--hx-text-faint);
  font-size: 10px;
  letter-spacing: 0.18em;
  font-family: monospace;
  opacity: 0.45;
}

.version-entry:hover {
  color: var(--hx-gold);
  opacity: 0.9;
}

/* 窄窗口:品牌区收成一行,不再挤占竖向空间 */
@media (max-width: 760px) {
  .login-deck {
    grid-template-columns: minmax(0, 1fr);
    gap: 20px;
    max-width: 420px;
  }

  .feature-list {
    display: none;
  }
}
</style>
