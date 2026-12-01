<template>
  <el-dialog
    :model-value="modelValue"
    width="340px"
    align-center
    append-to-body
    class="contact-dialog"
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <template #header>
      <div class="contact-head">
        <span class="hx-diamond" />
        <span class="contact-title">联系我们 · VIP 交流群</span>
      </div>
    </template>

    <div class="contact-body">
      <p class="contact-lead">使用微信扫一扫，加入「英雄的新衣大赏 VIP 交流群」</p>

      <div class="qr-frame">
        <img class="qr-image" :src="vipGroupQr" alt="英雄的新衣大赏 VIP 交流群二维码" />
      </div>

      <p class="contact-tip">问题反馈、功能建议、开黑组队与版本更新通知都在群里</p>
    </div>
  </el-dialog>
</template>

<script setup lang="ts">
import vipGroupQr from '../assets/vip-group-qr.png';

defineProps<{
  modelValue: boolean;
}>();

defineEmits<{
  'update:modelValue': [value: boolean];
}>();
</script>

<style scoped>
.contact-head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.contact-title {
  color: var(--hx-gold);
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.12em;
}

.contact-body {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 4px 0 6px;
  text-align: center;
}

.contact-lead {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--hx-text-dim);
}

.qr-frame {
  padding: 10px;
  background: #ffffff;
  border: 1px solid var(--hx-line-strong);
  border-radius: 6px;
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.32);
}

.qr-image {
  display: block;
  width: 236px;
  height: auto;
  border-radius: 4px;
}

.contact-tip {
  margin: 0;
  font-size: 11px;
  line-height: 1.5;
  color: var(--hx-text-faint);
}
</style>
