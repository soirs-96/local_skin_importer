<template>
  <div class="match-view">
    <MatchStatusCard
      :snapshot="snapshot"
      :loading="refreshing"
      :ranked="snapshot?.ranked ?? []"
      :ranked-source="snapshot?.rankedSource ?? null"
      @refresh="onRefresh"
    />

    <ChampSelectCard v-if="champSelect" :session="champSelect" />

    <!-- 全宽团队战绩矩阵：选人阶段看我方 5 人近期战绩，进入游戏后可切换看敌方近期排位战绩 -->
    <OpponentsCard
      :snapshot="opponents"
      :champ-select="champSelect"
      :self-ranked="snapshot?.ranked ?? []"
      :loading="opponentsLoading"
      @refresh="loadOpponents"
    />

    <!-- 本命英雄熟练度收至底部次要区，不挤占 5 列战绩矩阵宽度 -->
    <MasteryCard
      v-if="(snapshot?.mastery?.length ?? 0) > 0"
      :entries="snapshot?.mastery ?? []"
      :recent="snapshot?.recent ?? null"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';
import MatchStatusCard from '../components/match/MatchStatusCard.vue';
import ChampSelectCard from '../components/match/ChampSelectCard.vue';
import MasteryCard from '../components/match/MasteryCard.vue';
import OpponentsCard from '../components/match/OpponentsCard.vue';
import type { MatchSnapshot, OpponentsSnapshot } from '../../../shared/match';

const snapshot = shallowRef<MatchSnapshot | null>(null);
const refreshing = ref<boolean>(false);

const opponents = shallowRef<OpponentsSnapshot | null>(null);
const opponentsLoading = ref<boolean>(false);

let unsubscribe: (() => void) | null = null;
let enemyRetryTimer: ReturnType<typeof setTimeout> | null = null;

const champSelect = computed(() => snapshot.value?.champSelect ?? null);

function clearEnemyRetry(): void {
  if (enemyRetryTimer !== null) {
    clearTimeout(enemyRetryTimer);
    enemyRetryTimer = null;
  }
}

async function onRefresh(): Promise<void> {
  refreshing.value = true;
  try {
    snapshot.value = await window.api.refreshMatchState();
    await loadOpponents();
  } catch (e: unknown) {
    console.warn('refresh match state failed', e);
  } finally {
    refreshing.value = false;
  }
}

async function loadOpponents(allowRetry = false): Promise<void> {
  clearEnemyRetry();
  opponentsLoading.value = true;
  try {
    opponents.value = await window.api.getOpponents();
  } catch (e: unknown) {
    console.warn('get opponents failed', e);
    opponents.value = null;
  } finally {
    opponentsLoading.value = false;
  }

  // 刚进入对局时 gameflow 的 teamTwo 偶尔会比状态切变晚 1~2 秒才就绪，补拉一次确保敌方战绩及时浮现
  const hasEnemies = (opponents.value?.opponents ?? []).some((p) => p.side === 'enemy');
  if (allowRetry && snapshot.value?.state === 'in_game' && !hasEnemies) {
    enemyRetryTimer = setTimeout(() => {
      enemyRetryTimer = null;
      void loadOpponents(false);
    }, 2500);
  }
}

onMounted(async () => {
  try {
    snapshot.value = await window.api.getMatchState();
  } catch (e: unknown) {
    console.warn('get match state failed', e);
  }
  await loadOpponents(snapshot.value?.state === 'in_game');
  unsubscribe = window.api.onMatchState((next) => {
    snapshot.value = next;
  });
});

watch(
  () => snapshot.value?.state,
  (next, prev) => {
    if (next !== prev) void loadOpponents(next === 'in_game');
  }
);

watch(
  () => Boolean(snapshot.value?.champSelect),
  (hasSession, prev) => {
    if (prev && !hasSession) {
      void loadOpponents(true);
    }
  }
);

onUnmounted(() => {
  clearEnemyRetry();
  unsubscribe?.();
  unsubscribe = null;
});
</script>

<style scoped>
.match-view {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 18px 20px 24px;
  width: 100%;
  box-sizing: border-box;
}
</style>
