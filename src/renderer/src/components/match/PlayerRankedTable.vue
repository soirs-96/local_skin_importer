<template>
  <div class="ranked">
    <div class="row row--head">
      <span>类型</span>
      <span>总场次</span>
      <span>胜率</span>
      <span>胜场</span>
      <span>负场</span>
      <span>段位</span>
      <span>胜点</span>
      <span>赛季最高</span>
      <span>上赛季结算</span>
    </div>

    <div v-for="row in rows" :key="row.entry.queueType" class="row">
      <span class="cell cell--type">{{ row.queueName }}</span>
      <span
        class="cell"
        :class="{ 'cell--muted': row.lossesHidden }"
        :title="row.lossesHidden ? HIDDEN_LOSSES_TIP : undefined"
      >
        {{ row.lossesHidden ? '—' : row.entry.wins + row.entry.losses }}
      </span>
      <span
        class="cell"
        :class="row.lossesHidden ? 'cell--muted' : 'cell--rate'"
        :title="row.lossesHidden ? HIDDEN_LOSSES_TIP : undefined"
      >
        {{ row.lossesHidden ? '—' : `${Math.round(row.entry.winrate * 100)}%` }}
      </span>
      <span class="cell cell--win">{{ row.entry.wins }}</span>
      <span
        class="cell cell--lose"
        :title="row.lossesHidden ? HIDDEN_LOSSES_TIP : undefined"
      >
        {{ row.lossesHidden ? '—' : row.entry.losses }}
      </span>
      <span class="cell cell--tier">
        <img v-if="row.badge" class="tier-badge" :src="row.badge" alt="" />
        <span>{{ row.entry.display }}</span>
      </span>
      <span class="cell">{{ row.entry.leaguePoints }}</span>
      <span class="cell cell--muted">{{ row.entry.highestDisplay || '—' }}</span>
      <span class="cell cell--muted">{{ row.entry.previousSeasonDisplay || '—' }}</span>
    </div>

    <div v-if="hasHiddenLosses" class="ranked-note">
      客户端接口未开放他人负场数据，总场次 / 胜率 / 负场以「—」显示（仅本人可见完整胜负）
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { RankedEntry } from '../../../../shared/match';
import { queueLabel } from '../../../../shared/rankLabels';
import { tierIconDataUrl } from '../../../../shared/tierIcon';

const props = defineProps<{ entries: RankedEntry[]; isSelf?: boolean }>();

const HIDDEN_LOSSES_TIP = '英雄联盟客户端未开放他人负场数据';

interface RankedRow {
  entry: RankedEntry;
  queueName: string;
  /** 段位徽章;这个段位不认识就是 null */
  badge: string | null;
  /** LCU 是否隐藏了该行负场（他人账号 LCU 固定返回 losses: 0） */
  lossesHidden: boolean;
}

const QUEUE_PRIORITY: Record<string, number> = {
  RANKED_SOLO_5X5: 0,
  RANKED_FLEX_SR: 1,
  RANKED_FLEX_5X5: 1
};

const rows = computed<RankedRow[]>(() =>
  [...props.entries]
    .sort((a, b) => {
      const pa = QUEUE_PRIORITY[a.queueType.toUpperCase()] ?? 9;
      const pb = QUEUE_PRIORITY[b.queueType.toUpperCase()] ?? 9;
      return pa - pb;
    })
    .map((entry) => ({
      entry,
      queueName: queueLabel(entry.queueType),
      badge: tierIconDataUrl(entry.tier, entry.division),
      lossesHidden: Boolean(entry.lossesHidden) || (props.isSelf === false && entry.losses === 0)
    }))
);

const hasHiddenLosses = computed(() => rows.value.some((row) => row.lossesHidden));
</script>

<style scoped>
.ranked {
  border: 1px solid var(--hx-line);
  background: var(--hx-panel);
}
.row {
  display: grid;
  grid-template-columns: 1.25fr 0.72fr 0.72fr 0.72fr 0.72fr 1.45fr 0.68fr 1.25fr 1.25fr;
  align-items: center;
  border-top: 1px solid var(--hx-line);
}
.row:first-child {
  border-top: none;
}
.row--head {
  background: var(--hx-panel-2);
}
.row--head span {
  padding: 8px 10px;
  font-size: 11px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--hx-text-faint);
  text-align: center;
  white-space: nowrap;
}
.row--head span:first-child {
  text-align: left;
}
.cell {
  padding: 9px 10px;
  font-size: 12px;
  color: var(--hx-text);
  text-align: center;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.cell--type {
  text-align: left;
  color: var(--hx-text-dim);
  font-weight: 500;
}
.cell--rate {
  color: var(--hx-gold);
  font-weight: 600;
}
.cell--win {
  color: var(--hx-blue);
}
.cell--lose {
  color: var(--hx-text-faint);
}
.cell--muted {
  color: var(--hx-text-dim);
}
.cell--tier {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  color: var(--hx-gold-bright);
  font-weight: 600;
}
.tier-badge {
  width: 20px;
  height: 20px;
  flex-shrink: 0;
}
.ranked-note {
  padding: 6px 10px;
  border-top: 1px solid var(--hx-line);
  background: var(--hx-panel-2);
  font-size: 11px;
  color: var(--hx-text-faint);
}
</style>
