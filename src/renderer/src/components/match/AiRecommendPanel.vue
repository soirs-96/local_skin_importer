<template>
  <div class="ai-panel">
    <!-- 顶部操作栏：当前位置 + 选人进度 + 生成按钮 -->
    <div class="top-bar">
      <div class="top-info">
        <span class="role-badge" :class="{ 'is-ready': Boolean(myRoleLabel) }">
          {{ myRoleLabel || '位置未定' }}
        </span>
        <span class="progress-text">{{ pickProgressText }}</span>
      </div>
      <div class="top-actions">
        <span v-if="generatedAtText" class="gen-time">{{ generatedAtText }}</span>
        <el-button
          size="small"
          type="primary"
          class="gen-btn"
          :loading="busy"
          :disabled="!canGenerate"
          @click="onRecommend"
        >
          {{ state?.markdown ? '刷新' : '生成推荐' }}
        </el-button>
      </div>
    </div>

    <!-- 未配置 Key 引导卡 -->
    <div v-if="llmLoaded && !llmConfigured" class="key-guide">
      <p class="key-guide-text">
        尚未配置 DeepSeek API Key，配置后可在选人阶段一键生成英雄、天赋与 6 神装速查。
      </p>
      <button type="button" class="jump-config-btn" @click="onOpenMainConfig">
        前往主窗口配置 AI Key ›
      </button>
    </div>

    <div v-if="state?.usedFallback" class="warn-bar">
      当前展示为降级内容（AI 响应未完整匹配模板）
    </div>
    <div v-if="state?.error" class="err-bar">{{ state.error }}</div>

    <!-- 推荐内容区 -->
    <template v-if="parsed">
      <!-- 双卡片对比：主推英雄 vs 备选英雄 -->
      <div v-if="primaryChamps.length > 0 || backupChamps.length > 0" class="hero-compare">
        <section class="hero-box hero-box--primary">
          <div class="box-title hx-label">主推英雄</div>
          <div v-if="primaryChamps.length > 0" class="hero-list">
            <div v-for="(c, idx) in primaryChamps" :key="`p-${idx}`" class="hero-item">
              <img
                v-if="c.iconUrl && !isBroken(c.iconUrl)"
                class="hero-icon"
                :src="c.iconUrl"
                :alt="c.text"
                @error="markBroken(c.iconUrl)"
              />
              <span v-else class="hero-icon hero-icon--empty">{{ c.text.slice(0, 1) }}</span>
              <div class="hero-meta">
                <span class="hero-name">{{ c.text }}</span>
                <span v-if="c.note" class="hero-note">{{ c.note }}</span>
              </div>
            </div>
          </div>
          <span v-else class="box-empty">—</span>
        </section>

        <section class="hero-box hero-box--backup">
          <div class="box-title hx-label">备选英雄</div>
          <div v-if="backupChamps.length > 0" class="hero-list">
            <div v-for="(c, idx) in backupChamps" :key="`b-${idx}`" class="hero-item">
              <img
                v-if="c.iconUrl && !isBroken(c.iconUrl)"
                class="hero-icon"
                :src="c.iconUrl"
                :alt="c.text"
                @error="markBroken(c.iconUrl)"
              />
              <span v-else class="hero-icon hero-icon--empty">{{ c.text.slice(0, 1) }}</span>
              <div class="hero-meta">
                <span class="hero-name">{{ c.text }}</span>
                <span v-if="c.note" class="hero-note">{{ c.note }}</span>
              </div>
            </div>
          </div>
          <span v-else class="box-empty">—</span>
        </section>
      </div>

      <!-- 核心天赋速查 -->
      <section v-if="runeItems.length > 0" class="sub-box">
        <div class="box-title hx-label">核心基石天赋</div>
        <div class="rune-chips">
          <span
            v-for="(rune, idx) in runeItems"
            :key="`r-${idx}`"
            class="rune-chip"
            :class="{ 'is-keystone': idx === 0 }"
          >
            {{ rune }}
          </span>
        </div>
      </section>

      <!-- 6 件核心装备图标流 -->
      <section v-if="buildItems.length > 0" class="sub-box">
        <div class="box-title hx-label">核心出装（{{ buildItems.length }} 件）</div>
        <div class="item-strip">
          <div
            v-for="(item, idx) in buildItems"
            :key="`i-${idx}`"
            class="build-slot"
            :title="item.label"
          >
            <div class="slot-frame">
              <img
                v-if="item.iconUrl && !isBroken(item.iconUrl)"
                class="slot-icon"
                :src="item.iconUrl"
                :alt="item.name"
                @error="markBroken(item.iconUrl)"
              />
              <span v-else class="slot-fallback">{{ item.name.slice(0, 2) }}</span>
            </div>
            <span class="slot-name">{{ item.name }}</span>
          </div>
        </div>
      </section>

      <!-- 精简 3 行对局思路说明 -->
      <section v-if="strategyText" class="sub-box">
        <div class="box-head">
          <span class="box-title hx-label">对局思路</span>
          <button
            v-if="strategyText.length > 70"
            type="button"
            class="expand-btn"
            @click="strategyExpanded = !strategyExpanded"
          >
            {{ strategyExpanded ? '收起' : '展开' }}
          </button>
        </div>
        <p class="strategy-text" :class="{ 'is-clamped': !strategyExpanded }">
          {{ strategyText }}
        </p>
      </section>

      <!-- 降级模式等非标准分段兜底 -->
      <template v-if="extraSections.length > 0">
        <section v-for="(sec, idx) in extraSections" :key="`x-${idx}`" class="sub-box">
          <div class="box-title hx-label">{{ sec.title }}</div>
          <ul v-if="sec.items.length > 0" class="extra-list">
            <li v-for="(line, i) in sec.items" :key="i">{{ line }}</li>
          </ul>
          <p v-if="sec.text" class="strategy-text">{{ sec.text }}</p>
        </section>
      </template>
    </template>

    <!-- 空状态引导 -->
    <div v-else-if="!busy" class="state-box">
      <span class="hx-diamond hx-diamond--blue" />
      <p class="state-title">
        {{ champSelect ? '选人阶段已就绪' : '等待进入英雄选择' }}
      </p>
      <p class="state-desc">
        {{
          champSelect
            ? myRoleLabel
              ? '点击右上角「生成推荐」，AI 将按当前双方阵容给出主推/备选英雄、核心天赋与 6 件出装。'
              : '等待客户端分配位置后即可生成针对性推荐。'
            : '进入选人阶段未锁定英雄时，浮窗会自动切到这里为你提供阵容建议。'
        }}
      </p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { ElMessage } from 'element-plus';
import type { ChampSelectSession, LlmStatus, RecommendationState } from '../../../../shared/match';
import {
  buildChampionIndex,
  buildItemIndex,
  matchChampion,
  matchItem,
  parseRecommendation,
  type ChampionIndex,
  type ItemIndex,
  type RecommendationSection
} from '../../../../shared/recommendation';
import { lcuIconUrl } from '../../../../shared/icons';
import { useBrokenIcons } from '../../composables/useBrokenIcons';

const props = defineProps<{
  champSelect: ChampSelectSession | null;
}>();

const ROLE_LABELS: Record<string, string> = {
  TOP: '上单',
  JUNGLE: '打野',
  MIDDLE: '中单',
  BOTTOM: '射手',
  SUPPORT: '辅助'
};

interface ChampionEntry {
  text: string;
  note: string;
  iconUrl: string | null;
}

interface BuildEntry {
  name: string;
  label: string;
  iconUrl: string | null;
}

const state = ref<RecommendationState | null>(null);
const busy = ref<boolean>(false);
const llmStatus = ref<LlmStatus | null>(null);
const llmLoaded = ref<boolean>(false);
const championIndex = ref<ChampionIndex>(new Map());
const itemIndex = ref<ItemIndex>(new Map());
const strategyExpanded = ref<boolean>(false);
const { isBroken, markBroken } = useBrokenIcons();

const llmConfigured = computed<boolean>(() => llmStatus.value?.configured === true);

const myRoleLabel = computed<string>(() => {
  const role = props.champSelect?.myRole?.toUpperCase() ?? '';
  return ROLE_LABELS[role] ?? props.champSelect?.myRole ?? '';
});

const pickProgressText = computed<string>(() => {
  const cs = props.champSelect;
  if (!cs) return '等待进入选人';
  const myPicked = cs.myTeam.filter((m) => m.championId > 0).length;
  const enemyPicked = cs.theirTeam.filter((m) => m.championId > 0).length;
  const myTotal = cs.myTeam.length || 5;
  const enemyTotal = cs.theirTeam.length || 5;
  return `我方 ${myPicked}/${myTotal} · 敌方 ${enemyPicked}/${enemyTotal}`;
});

const canGenerate = computed<boolean>(
  () => Boolean(props.champSelect?.myRole) && llmConfigured.value && !busy.value
);

const generatedAtText = computed<string>(() => {
  if (!state.value?.generatedAt) return '';
  const d = new Date(state.value.generatedAt);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
});

const parsed = computed(() =>
  state.value?.markdown ? parseRecommendation(state.value.markdown) : null
);

function splitTokens(lines: string[]): string[] {
  return lines
    .flatMap((line) => line.split(/[、,，→>+\/|]/))
    .map((part) => part.replace(/^\d+[.)、]\s*/, '').trim())
    .filter(Boolean);
}

function sectionByKeyword(keyword: string): RecommendationSection | null {
  return parsed.value?.sections.find((s) => s.title.includes(keyword)) ?? null;
}

function toChampionEntries(section: RecommendationSection | null): ChampionEntry[] {
  if (!section) return [];
  const rawLines = section.items.length > 0 ? section.items : section.text ? [section.text] : [];
  return splitTokens(rawLines)
    .slice(0, 4)
    .map((raw) => {
      const hit = matchChampion(raw, championIndex.value);
      return {
        text: hit ? hit.name : raw,
        note: hit ? hit.note : '',
        iconUrl: hit ? lcuIconUrl('champion', hit.id) : null
      };
    });
}

const primaryChamps = computed<ChampionEntry[]>(() => toChampionEntries(sectionByKeyword('主推英雄')));
const backupChamps = computed<ChampionEntry[]>(() => toChampionEntries(sectionByKeyword('备选英雄')));

const runeItems = computed<string[]>(() => {
  const sec = sectionByKeyword('核心天赋') ?? sectionByKeyword('天赋');
  if (!sec) return [];
  const rawLines = sec.items.length > 0 ? sec.items : sec.text ? sec.text.split(/\r?\n/) : [];
  return splitTokens(rawLines).slice(0, 6);
});

const buildItems = computed<BuildEntry[]>(() => {
  const sec = sectionByKeyword('出装思路') ?? sectionByKeyword('出装');
  if (!sec) return [];
  const rawLines = sec.items.length > 0 ? sec.items : sec.text ? sec.text.split(/\r?\n/) : [];
  const tokens = splitTokens(rawLines);
  const seen = new Set<string>();
  const out: BuildEntry[] = [];
  for (const raw of tokens) {
    if (out.length >= 6) break;
    const hit = matchItem(raw, itemIndex.value);
    const name = hit ? hit.name : raw.replace(/[（(].*?[）)]/g, '').trim() || raw;
    const key = hit ? `id:${hit.id}` : `raw:${name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      name,
      label: raw,
      iconUrl: hit ? lcuIconUrl('item', hit.id) : null
    });
  }
  return out;
});

const strategyText = computed<string>(() => {
  const sec = sectionByKeyword('思路说明') ?? sectionByKeyword('思路');
  if (!sec) return '';
  const parts: string[] = [];
  if (sec.text) parts.push(sec.text);
  if (sec.items.length > 0) parts.push(sec.items.join('；'));
  return parts
    .join(' ')
    .replace(/\*\*/g, '')
    .replace(/`/g, '')
    .replace(/\s+/g, ' ')
    .trim();
});

const KNOWN_KEYS = ['主推英雄', '备选英雄', '核心天赋', '天赋', '出装思路', '出装', '思路说明', '思路'];

const extraSections = computed<RecommendationSection[]>(() => {
  if (!parsed.value) return [];
  return parsed.value.sections.filter((s) => !KNOWN_KEYS.some((k) => s.title.includes(k)));
});

async function refreshLlmStatus(): Promise<void> {
  try {
    llmStatus.value = await window.api.getLlmStatus();
  } catch {
    llmStatus.value = null;
  } finally {
    llmLoaded.value = true;
  }
}

async function onRecommend(): Promise<void> {
  busy.value = true;
  strategyExpanded.value = false;
  try {
    state.value = await window.api.requestRecommendation();
    if (state.value.error) {
      ElMessage.error(state.value.error);
    }
  } catch (e: unknown) {
    const msg = (e as { message?: string }).message ?? '生成失败';
    ElMessage.error(msg);
    state.value = {
      markdown: state.value?.markdown ?? null,
      usedFallback: false,
      error: msg,
      inflight: false,
      generatedAt: state.value?.generatedAt ?? null
    };
  } finally {
    busy.value = false;
  }
}

function onOpenMainConfig(): void {
  void window.api.openLlmConfig();
}

function onWindowFocus(): void {
  void refreshLlmStatus();
}

onMounted(async () => {
  window.addEventListener('focus', onWindowFocus);
  await Promise.all([
    refreshLlmStatus(),
    window.api
      .getRecommendation()
      .then((res) => {
        state.value = res;
      })
      .catch(() => {
        state.value = null;
      }),
    window.api
      .getChampionIndex()
      .then((list) => {
        championIndex.value = buildChampionIndex(list);
      })
      .catch(() => {
        championIndex.value = new Map();
      }),
    window.api
      .getItemIndex()
      .then((list) => {
        itemIndex.value = buildItemIndex(list);
      })
      .catch(() => {
        itemIndex.value = new Map();
      })
  ]);
});

onBeforeUnmount(() => {
  window.removeEventListener('focus', onWindowFocus);
});
</script>

<style scoped>
.ai-panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}

.top-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 10px;
  background: var(--hx-panel-2);
  border: 1px solid var(--hx-line);
}

.top-info {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.role-badge {
  padding: 1px 7px;
  font-size: 11px;
  border: 1px solid var(--hx-line);
  color: var(--hx-text-faint);
  flex-shrink: 0;
}

.role-badge.is-ready {
  color: var(--hx-blue-bright);
  border-color: var(--hx-tint-blue-mid);
  background: var(--hx-tint-blue-faint);
}

.progress-text {
  font-size: 11px;
  color: var(--hx-text-dim);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.top-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.gen-time {
  font-family: monospace;
  font-size: 10px;
  color: var(--hx-text-faint);
}

.gen-btn {
  --el-button-bg-color: var(--hx-blue);
  --el-button-border-color: var(--hx-blue);
  --el-button-hover-bg-color: var(--hx-blue-bright);
  --el-button-hover-border-color: var(--hx-blue-bright);
}

.key-guide {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border: 1px solid var(--hx-line-strong);
  background: var(--hx-tint-gold-faint);
}

.key-guide-text {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--hx-gold);
}

.jump-config-btn {
  align-self: flex-start;
  padding: 4px 10px;
  border: 1px solid var(--hx-gold);
  background: var(--hx-panel-2);
  color: var(--hx-gold-bright);
  font-family: inherit;
  font-size: 11px;
  letter-spacing: 0.05em;
  cursor: pointer;
  transition: background 0.12s;
}

.jump-config-btn:hover {
  background: var(--hx-tint-gold-mid);
}

.warn-bar {
  padding: 6px 10px;
  font-size: 11px;
  color: var(--hx-gold);
  border-left: 2px solid var(--hx-gold);
  background: var(--hx-tint-gold-soft);
}

.err-bar {
  padding: 6px 10px;
  font-size: 11px;
  color: var(--hx-danger);
  border-left: 2px solid var(--hx-danger);
  background: var(--hx-tint-danger-soft);
}

/* 横向双卡片对比：主推英雄 vs 备选英雄 */
.hero-compare {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.hero-box {
  padding: 9px 10px;
  background: var(--hx-panel-2);
  border: 1px solid var(--hx-line);
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.hero-box--primary {
  border-color: var(--hx-tint-blue-mid);
  background: linear-gradient(180deg, var(--hx-tint-blue-faint), var(--hx-panel-2));
}

.hero-box--backup {
  border-color: var(--hx-line-strong);
}

.box-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.box-title {
  font-size: 10px;
  letter-spacing: 0.14em;
}

.hero-box--primary .box-title {
  color: var(--hx-blue-bright);
}

.hero-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.hero-item {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.hero-icon {
  width: 30px;
  height: 30px;
  border: 1px solid var(--hx-line-strong);
  object-fit: cover;
  flex-shrink: 0;
}

.hero-icon--empty {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--hx-panel-3);
  color: var(--hx-gold);
  font-size: 12px;
}

.hero-meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.hero-name {
  font-size: 12px;
  color: var(--hx-text);
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.hero-note {
  display: inline-block;
  align-self: flex-start;
  max-width: 100%;
  padding: 0 5px;
  font-size: 10px;
  line-height: 15px;
  color: var(--hx-gold);
  background: var(--hx-tint-gold-faint);
  border: 1px solid var(--hx-line);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.box-empty {
  font-size: 12px;
  color: var(--hx-text-faint);
}

.sub-box {
  padding: 9px 10px;
  background: var(--hx-panel-2);
  border: 1px solid var(--hx-line);
  display: flex;
  flex-direction: column;
  gap: 7px;
}

/* 天赋芯片 */
.rune-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.rune-chip {
  padding: 2px 8px;
  font-size: 11px;
  color: var(--hx-text-regular);
  background: var(--hx-inset);
  border: 1px solid var(--hx-line);
}

.rune-chip.is-keystone {
  color: var(--hx-gold-bright);
  border-color: var(--hx-gold);
  background: var(--hx-tint-gold-faint);
}

/* 6 件核心装备图标流 */
.item-strip {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 6px;
}

.build-slot {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  min-width: 0;
}

.slot-frame {
  width: 40px;
  height: 40px;
  border: 1px solid var(--hx-line-strong);
  background: var(--hx-inset);
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
}

.slot-icon {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.slot-fallback {
  font-size: 11px;
  color: var(--hx-gold);
}

.slot-name {
  width: 100%;
  font-size: 10px;
  color: var(--hx-text-dim);
  text-align: center;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 3 行对局思路 */
.strategy-text {
  margin: 0;
  font-size: 12px;
  line-height: 1.55;
  color: var(--hx-text-regular);
}

.strategy-text.is-clamped {
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.expand-btn {
  padding: 0;
  border: none;
  background: none;
  color: var(--hx-gold);
  font-size: 11px;
  cursor: pointer;
}

.extra-list {
  margin: 0;
  padding-left: 16px;
  font-size: 11px;
  line-height: 1.7;
  color: var(--hx-text-dim);
}

.state-box {
  min-height: 220px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  gap: 10px;
  padding: 20px 16px;
}

.state-title {
  margin: 4px 0 0;
  font-size: 14px;
  color: var(--hx-gold);
  letter-spacing: 0.08em;
}

.state-desc {
  margin: 0;
  max-width: 290px;
  font-size: 12px;
  line-height: 1.7;
  color: var(--hx-text-faint);
}
</style>
