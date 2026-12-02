<template>
  <div class="guide-panel">
    <!-- 顶部筛选栏：返回强度榜 + 搜英雄 + 分路切换 + 版本号 -->
    <div class="filter-bar">
      <button
        v-if="guide"
        type="button"
        class="back-board-btn"
        title="返回当前版本各分路强度排行"
        @click="backToTierList"
      >
        ‹ 强度榜
      </button>

      <el-select
        v-model="selectedChampionId"
        class="champ-select"
        size="small"
        filterable
        clearable
        placeholder="搜索或选择英雄…"
        :filter-method="onFilterChampions"
        @change="onManualChampionChange"
        @clear="backToTierList"
      >
        <el-option
          v-for="opt in filteredChampionOptions"
          :key="opt.id"
          :label="`${opt.name} · ${opt.title}`"
          :value="opt.id"
        >
          <div class="champ-opt">
            <img
              v-if="!isBroken(opt.iconUrl)"
              class="champ-opt-icon"
              :src="opt.iconUrl"
              :alt="opt.name"
              @error="markBroken(opt.iconUrl)"
            />
            <span class="champ-opt-name">{{ opt.name }}</span>
            <span class="champ-opt-title">{{ opt.title }}</span>
          </div>
        </el-option>
      </el-select>

      <div v-if="guide && guide.availableLanes.length > 0" class="lane-pills">
        <button
          v-for="lane in guide.availableLanes"
          :key="lane"
          type="button"
          class="lane-pill"
          :class="{ 'is-active': activeLane === lane }"
          @click="selectLane(lane)"
        >
          {{ guideLaneLabel(lane) }}
        </button>
      </div>

      <span v-if="displayPatch" class="patch-tag">v{{ displayPatch }}</span>
    </div>

    <!-- 大乱斗兜底提示 -->
    <div v-if="guide?.isSrFallback" class="fallback-bar">
      当前为非峡谷模式，以下展示 <strong>召唤师峡谷 {{ guideLaneLabel(activeLane) }}</strong> 真实版本参考数据
    </div>

    <!-- 加载态 / 错误态 / 版本强度排行首页 -->
    <div v-if="loading && !guide" class="state-box">
      <span class="hx-diamond hx-diamond--blue" />
      <p class="state-title">正在读取当前版本真实攻略数据…</p>
    </div>

    <div v-else-if="error && !guide" class="state-box">
      <span class="hx-diamond" />
      <p class="state-title">攻略加载失败</p>
      <p class="state-desc">{{ error }}</p>
      <el-button size="small" class="hx-gold" @click="reloadCurrent">重试</el-button>
    </div>

    <section v-else-if="!guide || !laneData" class="card tier-board">
      <div class="tier-board-head">
        <div class="tier-title-wrap">
          <span class="hx-diamond hx-diamond--blue" />
          <span class="tier-board-title">版本分路强度榜</span>
          <span class="tier-board-sub">点击英雄直达符文 / 出装</span>
        </div>

        <div class="tier-sort-pills">
          <button
            v-for="opt in TIER_SORT_OPTIONS"
            :key="opt.key"
            type="button"
            class="tier-sort-btn"
            :class="{ 'is-active': tierSort === opt.key }"
            @click="tierSort = opt.key"
          >
            {{ opt.label }}
          </button>
        </div>
      </div>

      <div class="tier-lane-tabs">
        <button
          v-for="lane in GUIDE_LANES"
          :key="lane"
          type="button"
          class="tier-lane-tab"
          :class="{ 'is-active': tierLane === lane }"
          @click="tierLane = lane"
        >
          {{ guideLaneLabel(lane) }}
          <span v-if="tierList" class="tier-lane-cnt">{{ tierList.lanes[lane].length }}</span>
        </button>
      </div>

      <div v-if="tierListLoading && !tierList" class="tier-empty">正在读取当前版本分路强度榜…</div>
      <div v-else-if="tierListError && !tierList" class="tier-empty">
        <p>{{ tierListError }}</p>
        <el-button size="small" class="hx-gold" @click="loadTierList">重试</el-button>
      </div>
      <div v-else-if="visibleTierRows.length === 0" class="tier-empty">暂无该分路强度数据</div>

      <div v-else class="tier-table">
        <div class="tier-thead">
          <span class="col-rank">#</span>
          <span class="col-champ">英雄</span>
          <span class="col-tier">梯队</span>
          <span class="col-wr">胜率</span>
          <span class="col-pr">登场率</span>
          <span class="col-br">禁用率</span>
        </div>

        <div class="tier-tbody">
          <button
            v-for="(row, idx) in visibleTierRows"
            :key="`${row.lane}-${row.championId}`"
            type="button"
            class="tier-row"
            :title="`查看 ${row.championName}（${guideLaneLabel(row.lane)}）完整攻略`"
            @click="openFromTierList(row)"
          >
            <span class="col-rank" :class="{ 'is-top3': idx < 3 }">
              <span class="rank-num">{{ idx + 1 }}</span>
              <span
                v-if="tierSort === 'rank' && row.rankDelta !== 0"
                class="rank-delta"
                :class="row.rankDelta > 0 ? 'is-up' : 'is-down'"
              >
                {{ row.rankDelta > 0 ? `▲${row.rankDelta}` : `▼${Math.abs(row.rankDelta)}` }}
              </span>
            </span>

            <span class="col-champ">
              <img
                v-if="!isBroken(row.iconUrl)"
                class="tier-avatar"
                :src="row.iconUrl"
                :alt="row.championName"
                @error="markBroken(row.iconUrl)"
              />
              <span v-else class="tier-avatar tier-avatar--empty">
                {{ row.championName.slice(0, 1) }}
              </span>
              <span class="tier-champ-name">{{ row.championName }}</span>
            </span>

            <span class="col-tier">
              <span class="tier-badge-sm" :class="`tier-${row.tier}`">T{{ row.tier }}</span>
            </span>

            <span class="col-wr" :class="winRateClass(row.winRate)">
              {{ formatGuidePercent(row.winRate) }}
            </span>

            <span class="col-pr">{{ formatGuidePercent(row.pickRate) }}</span>

            <span class="col-br">{{ formatGuidePercent(row.banRate) }}</span>
          </button>
        </div>
      </div>
    </section>

    <!-- 完整 6 大视觉模块 -->
    <template v-else>
      <!-- 1. 英雄头部统计卡 -->
      <section class="card hero-card">
        <div class="hero-left">
          <div class="hero-avatar-wrap">
            <img
              v-if="!isBroken(guide.championIconUrl)"
              class="hero-avatar"
              :src="guide.championIconUrl"
              :alt="guide.championName"
              @error="markBroken(guide.championIconUrl)"
            />
            <span v-else class="hero-avatar hero-avatar--empty">{{ guide.championName.slice(0, 1) }}</span>
          </div>
          <div class="hero-ident">
            <div class="hero-title-row">
              <span class="hero-name">{{ guide.championName }}</span>
              <span v-if="guide.championTitle" class="hero-alias">{{ guide.championTitle }}</span>
            </div>
            <div class="hero-sub-row">
              <span class="hero-lane-chip">{{ guideLaneLabel(activeLane) }}</span>
              <span v-if="laneData.laneRank > 0" class="hero-rank-chip">
                分路 #{{ laneData.laneRank }}
              </span>
              <span v-if="loading" class="hero-loading-dot">刷新中…</span>
            </div>
          </div>
        </div>

        <div class="hero-metrics">
          <div class="metric-cell">
            <span class="metric-label">胜率</span>
            <span class="metric-val" :class="winRateClass(laneData.winRate)">
              {{ formatGuidePercent(laneData.winRate) }}
            </span>
          </div>
          <div class="metric-cell">
            <span class="metric-label">登场率</span>
            <span class="metric-val">{{ formatGuidePercent(laneData.pickRate) }}</span>
          </div>
          <div class="metric-cell">
            <span class="metric-label">禁用率</span>
            <span class="metric-val">{{ formatGuidePercent(laneData.banRate) }}</span>
          </div>
          <div v-if="laneData.tier > 0" class="tier-shield" :class="`tier-${laneData.tier}`">
            T{{ laneData.tier }}
          </div>
        </div>
      </section>

      <!-- 2. 召唤师技能组合（选人期一键写入，保留闪现 D/F 习惯） -->
      <section v-if="laneData.spells.length > 0" class="card spells-card">
        <div
          v-for="(pair, idx) in laneData.spells.slice(0, 2)"
          :key="`sp-${idx}`"
          class="spell-pair"
          :class="{ 'is-clickable': inChampSelect }"
          :title="inChampSelect ? '点击一键装备这套召唤师技能（自动保留闪现 D/F 习惯）' : '进入选人阶段后可点击一键更换'"
          @click="inChampSelect && onApplySpells(pair.spellIds)"
        >
          <div class="spell-icons">
            <el-tooltip
              v-for="sid in pair.spellIds"
              :key="sid"
              effect="dark"
              placement="top"
              :show-after="120"
            >
              <template #content>
                <div class="tip-box">
                  <div class="tip-title">{{ spellMeta(sid).name }}</div>
                  <div class="tip-desc">{{ spellMeta(sid).description }}</div>
                </div>
              </template>
              <img
                class="spell-icon"
                :src="lcuIconUrl('spell', sid)"
                :alt="spellMeta(sid).name"
              />
            </el-tooltip>
          </div>
          <div class="stat-col">
            <span class="stat-wr" :class="winRateClass(pair.winRate)">
              {{ formatGuidePercent(pair.winRate) }}
            </span>
            <span class="stat-games">{{ formatGamesCount(pair.games) }}</span>
          </div>
          <span class="stat-pr">{{ formatGuidePercent(pair.pickRate) }}</span>
          <button
            v-if="inChampSelect"
            type="button"
            class="spell-apply-chip"
            :disabled="applyingSpells"
            @click.stop="onApplySpells(pair.spellIds)"
          >
            应用
          </button>
        </div>
      </section>

      <!-- 3. 视觉符文矩阵 + 多套热门符文页 + 一键设为当前符文页 -->
      <section v-if="activeRunePage && primaryTree && subTree" class="card rune-card">
        <div class="rune-layout">
          <!-- 左：主系 + 副系 + 3×3 属性碎片矩阵 -->
          <div class="rune-matrix">
            <!-- 主系 -->
            <div class="tree-col">
              <div class="tree-head" :title="primaryTree.name">
                <img class="tree-crest" :src="primaryTree.iconUrl" :alt="primaryTree.name" />
              </div>
              <div
                v-for="(row, rIdx) in primaryTree.slots"
                :key="`p-row-${rIdx}`"
                class="rune-row"
                :class="{ 'is-keystone-row': rIdx === 0 }"
              >
                <el-tooltip
                  v-for="perkId in row"
                  :key="perkId"
                  effect="dark"
                  placement="top"
                  :show-after="100"
                >
                  <template #content>
                    <div class="tip-box">
                      <div class="tip-title">{{ runeMeta(perkId).name }}</div>
                      <div v-if="runeMeta(perkId).desc" class="tip-desc">{{ runeMeta(perkId).desc }}</div>
                    </div>
                  </template>
                  <span
                    class="perk-node"
                    :class="{
                      'is-keystone': rIdx === 0,
                      'is-selected': isPrimaryPerkSelected(perkId)
                    }"
                  >
                    <img
                      class="perk-icon"
                      :src="lcuIconUrl('perk', perkId)"
                      :alt="runeMeta(perkId).name"
                    />
                  </span>
                </el-tooltip>
              </div>
            </div>

            <!-- 副系 -->
            <div class="tree-col tree-col--sub">
              <div class="tree-head" :title="subTree.name">
                <img class="tree-crest" :src="subTree.iconUrl" :alt="subTree.name" />
              </div>
              <div
                v-for="(row, rIdx) in subTree.slots.slice(1)"
                :key="`s-row-${rIdx}`"
                class="rune-row"
              >
                <el-tooltip
                  v-for="perkId in row"
                  :key="perkId"
                  effect="dark"
                  placement="top"
                  :show-after="100"
                >
                  <template #content>
                    <div class="tip-box">
                      <div class="tip-title">{{ runeMeta(perkId).name }}</div>
                      <div v-if="runeMeta(perkId).desc" class="tip-desc">{{ runeMeta(perkId).desc }}</div>
                    </div>
                  </template>
                  <span
                    class="perk-node"
                    :class="{ 'is-selected': isSubPerkSelected(perkId) }"
                  >
                    <img
                      class="perk-icon"
                      :src="lcuIconUrl('perk', perkId)"
                      :alt="runeMeta(perkId).name"
                    />
                  </span>
                </el-tooltip>
              </div>
            </div>

            <!-- 属性碎片 3×3 -->
            <div class="tree-col tree-col--shards">
              <div class="tree-head tree-head--shards">碎片</div>
              <div
                v-for="(row, rIdx) in shardRows"
                :key="`sh-row-${rIdx}`"
                class="rune-row rune-row--shards"
              >
                <el-tooltip
                  v-for="shardId in row"
                  :key="`${rIdx}-${shardId}`"
                  effect="dark"
                  placement="top"
                  :show-after="100"
                >
                  <template #content>
                    <div class="tip-box">
                      <div class="tip-title">{{ runeMeta(shardId).name }}</div>
                      <div v-if="runeMeta(shardId).desc" class="tip-desc">{{ runeMeta(shardId).desc }}</div>
                    </div>
                  </template>
                  <span
                    class="perk-node perk-node--shard"
                    :class="{ 'is-selected': isShardSelected(rIdx, shardId) }"
                  >
                    <img
                      class="perk-icon"
                      :src="lcuIconUrl('perk', shardId)"
                      :alt="runeMeta(shardId).name"
                    />
                  </span>
                </el-tooltip>
              </div>
            </div>
          </div>

          <!-- 右：热门符文页切换 + 一键设为当前符文页 -->
          <div class="rune-pages-col">
            <div class="rune-page-list">
              <button
                v-for="(page, idx) in laneData.runePages.slice(0, 3)"
                :key="page.id"
                type="button"
                class="rune-page-btn"
                :class="{ 'is-active': idx === activeRuneIndex }"
                @click="activeRuneIndex = idx"
              >
                <img
                  class="rune-page-keystone"
                  :src="lcuIconUrl('perk', page.keystoneId)"
                  :alt="runeMeta(page.keystoneId).name"
                />
                <div class="rune-page-stats">
                  <span class="stat-wr" :class="winRateClass(page.winRate)">
                    {{ formatGuidePercent(page.winRate) }}
                  </span>
                  <span class="stat-games">{{ formatGamesCount(page.games) }}</span>
                </div>
                <span class="stat-pr">{{ formatGuidePercent(page.pickRate) }}</span>
              </button>
            </div>

            <button
              type="button"
              class="apply-rune-cta"
              :disabled="applyingRunes"
              @click="onApplyRunes"
            >
              {{ applyingRunes ? '正在写入客户端…' : '设为当前符文页' }}
            </button>
          </div>
        </div>
      </section>

      <!-- 4. 技能加点（主副加点 + 1~15 级逐级格子） -->
      <section v-if="activeSkillOrder" class="card skill-card">
        <div class="skill-head">
          <div class="skill-priority">
            <template v-for="(sk, idx) in activeSkillOrder.priority" :key="`${sk}-${idx}`">
              <span class="skill-pill" :class="`sk-${sk.toLowerCase()}`">{{ sk }}</span>
              <span v-if="idx < activeSkillOrder.priority.length - 1" class="skill-arrow">›</span>
            </template>
            <button
              v-if="laneData.skillOrders.length > 1"
              type="button"
              class="skill-switch-btn"
              @click="activeSkillIndex = (activeSkillIndex + 1) % laneData.skillOrders.length"
            >
              切换加点 ({{ activeSkillIndex + 1 }}/{{ laneData.skillOrders.length }})
            </button>
          </div>

          <div class="skill-metrics">
            <div class="stat-col stat-col--right">
              <span class="stat-wr" :class="winRateClass(activeSkillOrder.winRate)">
                {{ formatGuidePercent(activeSkillOrder.winRate) }}
              </span>
              <span v-if="activeSkillOrder.games > 0" class="stat-games">
                {{ formatGamesCount(activeSkillOrder.games) }}
              </span>
            </div>
            <span class="stat-pr">{{ formatGuidePercent(activeSkillOrder.pickRate) }}</span>
          </div>
        </div>

        <div class="skill-levels">
          <div
            v-for="(sk, lvIdx) in activeSkillOrder.levels"
            :key="`lv-${lvIdx}`"
            class="lv-cell"
            :class="`sk-${sk.toLowerCase()}`"
            :title="`Lv.${lvIdx + 1}: 升级 ${sk}`"
          >
            <span class="lv-key">{{ sk }}</span>
          </div>
        </div>
      </section>

      <!-- 5. 出装区（出门装 | 鞋子 + 热门备选装备墙 + 核心三件套） -->
      <section class="card items-card">
        <div class="items-top-grid">
          <!-- 出门装 -->
          <div class="items-sub-col">
            <div class="sub-label">出门装</div>
            <div
              v-for="(build, idx) in laneData.starterItems"
              :key="`st-${idx}`"
              class="build-row"
            >
              <div class="build-icons">
                <el-tooltip
                  v-for="(it, iIdx) in build.items"
                  :key="`st-${idx}-${iIdx}`"
                  effect="dark"
                  placement="top"
                  :show-after="120"
                >
                  <template #content>
                    <div class="tip-box">
                      <div class="tip-title">
                        {{ it.name }}<span v-if="it.price" class="tip-price"> {{ it.price }}G</span>
                      </div>
                      <div v-if="it.description" class="tip-desc">{{ it.description }}</div>
                    </div>
                  </template>
                  <img class="item-icon item-icon--sm" :src="it.iconUrl" :alt="it.name" />
                </el-tooltip>
              </div>
              <div class="stat-col stat-col--right">
                <span class="stat-wr" :class="winRateClass(build.winRate)">
                  {{ formatGuidePercent(build.winRate) }}
                </span>
                <span class="stat-games">{{ formatGamesCount(build.games) }}</span>
              </div>
              <span class="stat-pr stat-pr--sm">{{ formatGuidePercent(build.pickRate) }}</span>
            </div>
          </div>

          <!-- 鞋子 -->
          <div class="items-sub-col">
            <div class="sub-label">鞋子</div>
            <div
              v-for="(build, idx) in laneData.boots"
              :key="`bt-${idx}`"
              class="build-row"
            >
              <div class="build-icons">
                <el-tooltip
                  v-for="(it, iIdx) in build.items"
                  :key="`bt-${idx}-${iIdx}`"
                  effect="dark"
                  placement="top"
                  :show-after="120"
                >
                  <template #content>
                    <div class="tip-box">
                      <div class="tip-title">
                        {{ it.name }}<span v-if="it.price" class="tip-price"> {{ it.price }}G</span>
                      </div>
                      <div v-if="it.description" class="tip-desc">{{ it.description }}</div>
                    </div>
                  </template>
                  <img class="item-icon item-icon--sm" :src="it.iconUrl" :alt="it.name" />
                </el-tooltip>
              </div>
              <div class="stat-col stat-col--right">
                <span class="stat-wr" :class="winRateClass(build.winRate)">
                  {{ formatGuidePercent(build.winRate) }}
                </span>
                <span class="stat-games">{{ formatGamesCount(build.games) }}</span>
              </div>
              <span class="stat-pr stat-pr--sm">{{ formatGuidePercent(build.pickRate) }}</span>
            </div>
          </div>
        </div>

        <!-- 热门备选装备墙 -->
        <div v-if="laneData.situationalItems.length > 0" class="situational-strip">
          <el-tooltip
            v-for="it in laneData.situationalItems"
            :key="`sit-${it.itemId}`"
            effect="dark"
            placement="top"
            :show-after="120"
          >
            <template #content>
              <div class="tip-box">
                <div class="tip-title">
                  {{ it.name }}<span v-if="it.price" class="tip-price"> {{ it.price }}G</span>
                </div>
                <div v-if="it.description" class="tip-desc">{{ it.description }}</div>
              </div>
            </template>
            <img class="item-icon item-icon--rail" :src="it.iconUrl" :alt="it.name" />
          </el-tooltip>
        </div>

        <!-- 核心三件套路线 -->
        <div v-if="laneData.coreBuilds.length > 0" class="core-list">
          <div class="sub-label">核心三件套</div>
          <div
            v-for="(build, idx) in laneData.coreBuilds"
            :key="`core-${idx}`"
            class="core-row"
          >
            <div class="core-chain">
              <template v-for="(it, iIdx) in build.items" :key="`c-${idx}-${iIdx}`">
                <el-tooltip effect="dark" placement="top" :show-after="120">
                  <template #content>
                    <div class="tip-box">
                      <div class="tip-title">
                        {{ it.name }}<span v-if="it.price" class="tip-price"> {{ it.price }}G</span>
                      </div>
                      <div v-if="it.description" class="tip-desc">{{ it.description }}</div>
                    </div>
                  </template>
                  <img class="item-icon item-icon--core" :src="it.iconUrl" :alt="it.name" />
                </el-tooltip>
                <span v-if="iIdx < build.items.length - 1" class="chain-arrow">›</span>
              </template>
            </div>
            <div class="stat-col stat-col--right">
              <span class="stat-wr" :class="winRateClass(build.winRate)">
                {{ formatGuidePercent(build.winRate) }}
              </span>
              <span class="stat-games">{{ formatGamesCount(build.games) }}</span>
            </div>
            <span class="stat-pr">{{ formatGuidePercent(build.pickRate) }}</span>
          </div>
        </div>
      </section>

      <!-- 6. 对位克制榜（左：优势好打 | 右：劣势难打） -->
      <section
        v-if="laneData.favorableMatchups.length > 0 || laneData.unfavorableMatchups.length > 0"
        class="card matchup-card"
      >
        <div class="matchup-grid">
          <div class="matchup-col">
            <div class="sub-label sub-label--good">优势对位（好打）</div>
            <button
              v-for="m in laneData.favorableMatchups"
              :key="`fav-${m.championId}`"
              type="button"
              class="matchup-row"
              :title="`点击查看 ${m.championName} 攻略`"
              @click="jumpToChampion(m.championId)"
            >
              <img class="matchup-avatar" :src="m.iconUrl" :alt="m.championName" />
              <span class="matchup-name">{{ m.championName }}</span>
              <span class="matchup-games">{{ m.games }}局</span>
              <span class="matchup-wr is-good">{{ formatGuidePercent(m.winRate) }}</span>
            </button>
            <span v-if="laneData.favorableMatchups.length === 0" class="matchup-empty">暂无样本</span>
          </div>

          <div class="matchup-col">
            <div class="sub-label sub-label--bad">劣势对位（难打）</div>
            <button
              v-for="m in laneData.unfavorableMatchups"
              :key="`unfav-${m.championId}`"
              type="button"
              class="matchup-row"
              :title="`点击查看 ${m.championName} 攻略`"
              @click="jumpToChampion(m.championId)"
            >
              <img class="matchup-avatar" :src="m.iconUrl" :alt="m.championName" />
              <span class="matchup-name">{{ m.championName }}</span>
              <span class="matchup-games">{{ m.games }}局</span>
              <span class="matchup-wr is-bad">{{ formatGuidePercent(m.winRate) }}</span>
            </button>
            <span v-if="laneData.unfavorableMatchups.length === 0" class="matchup-empty">暂无样本</span>
          </div>
        </div>
      </section>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, watch } from 'vue';
import { ElMessage } from 'element-plus';
import {
  DEFAULT_RUNE_TREES,
  DEFAULT_STAT_SHARD_ROWS,
  GUIDE_LANES,
  SUMMONER_SPELL_META,
  formatGamesCount,
  formatGuidePercent,
  guideLaneLabel,
  normalizeRoleToGuideLane,
  type ChampionGuideResult,
  type GuideChampionOption,
  type GuideLane,
  type GuideLaneData,
  type GuideRunePage,
  type GuideSkillOrder,
  type GuideTierListEntry,
  type GuideTierListResult,
  type RuneCatalog,
  type RuneTreeLayout
} from '../../../../shared/championGuide';
import { lcuIconUrl } from '../../../../shared/icons';
import { useBrokenIcons } from '../../composables/useBrokenIcons';

const props = defineProps<{
  /** 外部指定的目标英雄 ID（来自选人悬停/锁定、AI 推荐卡片点击或选皮快捷入口） */
  championId: number;
  /** 当前选人分路（可选，用于默认定位分路） */
  preferredRole?: string;
  /** 是否处于英雄选择阶段（决定召唤师技能能否一键写入） */
  inChampSelect?: boolean;
  /** 是否处于大乱斗等非峡谷模式 */
  isAram?: boolean;
}>();

const { isBroken, markBroken } = useBrokenIcons();

const championOptions = shallowRef<GuideChampionOption[]>([]);
const searchQuery = ref('');
const selectedChampionId = ref<number | undefined>(props.championId > 0 ? props.championId : undefined);
const activeLane = ref<GuideLane>('mid');
const activeRuneIndex = ref(0);
const activeSkillIndex = ref(0);

const runeCatalog = shallowRef<RuneCatalog>({
  trees: DEFAULT_RUNE_TREES,
  statShardRows: DEFAULT_STAT_SHARD_ROWS,
  runes: {}
});

const guide = shallowRef<ChampionGuideResult | null>(null);
const loading = ref(false);
const error = ref<string | null>(null);
const applyingRunes = ref(false);
const applyingSpells = ref(false);

type TierSortKey = 'rank' | 'winRate' | 'pickRate' | 'banRate';

const TIER_SORT_OPTIONS: ReadonlyArray<{ key: TierSortKey; label: string }> = [
  { key: 'rank', label: '综合强度' },
  { key: 'winRate', label: '胜率' },
  { key: 'pickRate', label: '登场率' },
  { key: 'banRate', label: '禁用率' }
];

const tierList = shallowRef<GuideTierListResult | null>(null);
const tierListLoading = ref(false);
const tierListError = ref<string | null>(null);
const tierLane = ref<GuideLane>(normalizeRoleToGuideLane(props.preferredRole) ?? 'mid');
const tierSort = ref<TierSortKey>('rank');

const displayPatch = computed<string>(
  () => guide.value?.gameVersion || tierList.value?.gameVersion || ''
);

const visibleTierRows = computed<GuideTierListEntry[]>(() => {
  const rows = tierList.value?.lanes[tierLane.value] ?? [];
  if (tierSort.value === 'rank') return rows;
  const key = tierSort.value;
  return [...rows].sort((a, b) => b[key] - a[key] || a.rank - b.rank);
});

async function loadTierList(): Promise<void> {
  tierListLoading.value = true;
  tierListError.value = null;
  try {
    tierList.value = await window.api.getGuideTierList();
  } catch (e: unknown) {
    tierListError.value = (e as { message?: string })?.message ?? '拉取版本强度榜失败，请检查网络';
  } finally {
    tierListLoading.value = false;
  }
}

function backToTierList(): void {
  requestSeq += 1;
  loading.value = false;
  error.value = null;
  if (guide.value) {
    tierLane.value = activeLane.value;
  }
  guide.value = null;
  selectedChampionId.value = undefined;
  searchQuery.value = '';
  if (!tierList.value && !tierListLoading.value) {
    void loadTierList();
  }
}

function openFromTierList(row: GuideTierListEntry): void {
  void loadChampion(row.championId, row.lane);
}

let requestSeq = 0;

const filteredChampionOptions = computed<GuideChampionOption[]>(() => {
  const q = searchQuery.value.trim().toLowerCase();
  if (!q) return championOptions.value;
  return championOptions.value.filter(
    (c) =>
      c.name.toLowerCase().includes(q) ||
      c.title.toLowerCase().includes(q) ||
      c.alias.toLowerCase().includes(q)
  );
});

function onFilterChampions(query: string): void {
  searchQuery.value = query;
}

const laneData = computed<GuideLaneData | null>(() => {
  if (!guide.value) return null;
  return guide.value.lanes[activeLane.value] ?? guide.value.lanes[guide.value.defaultLane] ?? null;
});

const activeRunePage = computed<GuideRunePage | null>(() => {
  const pages = laneData.value?.runePages ?? [];
  return pages[activeRuneIndex.value] ?? pages[0] ?? null;
});

const activeSkillOrder = computed<GuideSkillOrder | null>(() => {
  const orders = laneData.value?.skillOrders ?? [];
  return orders[activeSkillIndex.value] ?? orders[0] ?? null;
});

const primaryTree = computed<RuneTreeLayout | null>(() => {
  const page = activeRunePage.value;
  if (!page) return null;
  return (
    runeCatalog.value.trees.find((t) => t.id === page.primaryStyleId) ??
    runeCatalog.value.trees[0] ??
    null
  );
});

const subTree = computed<RuneTreeLayout | null>(() => {
  const page = activeRunePage.value;
  if (!page) return null;
  return (
    runeCatalog.value.trees.find((t) => t.id === page.subStyleId) ??
    runeCatalog.value.trees[1] ??
    null
  );
});

const shardRows = computed<number[][]>(() => runeCatalog.value.statShardRows);

function isPrimaryPerkSelected(perkId: number): boolean {
  const ids = activeRunePage.value?.selectedPerkIds;
  if (!ids) return false;
  return ids.slice(0, 4).includes(perkId);
}

function isSubPerkSelected(perkId: number): boolean {
  const ids = activeRunePage.value?.selectedPerkIds;
  if (!ids) return false;
  return ids.slice(4, 6).includes(perkId);
}

function isShardSelected(rowIndex: number, shardId: number): boolean {
  const ids = activeRunePage.value?.selectedPerkIds;
  if (!ids || ids.length < 9) return false;
  return ids[6 + rowIndex] === shardId;
}

function runeMeta(perkId: number): { name: string; desc: string } {
  const meta = runeCatalog.value.runes[perkId];
  if (meta) {
    return {
      name: meta.name,
      desc: meta.longDesc || meta.shortDesc
    };
  }
  return { name: `符文 #${perkId}`, desc: '' };
}

function spellMeta(spellId: number): { name: string; description: string } {
  return (
    SUMMONER_SPELL_META[spellId] ?? {
      name: `召唤师技能 #${spellId}`,
      description: ''
    }
  );
}

function winRateClass(wr: number): string {
  if (!Number.isFinite(wr) || wr <= 0) return '';
  return wr >= 50 ? 'is-good' : 'is-bad';
}

function selectLane(lane: GuideLane): void {
  activeLane.value = lane;
  activeRuneIndex.value = 0;
  activeSkillIndex.value = 0;
}

async function loadChampion(champId: number, roleHint?: string): Promise<void> {
  if (!Number.isInteger(champId) || champId <= 0) return;
  const seq = ++requestSeq;
  loading.value = true;
  error.value = null;
  selectedChampionId.value = champId;

  try {
    const res = await window.api.getChampionGuide({
      championId: champId,
      preferredRole: roleHint,
      isAram: props.isAram === true
    });
    if (seq !== requestSeq) return;
    guide.value = res;
    const normalizedRole = normalizeRoleToGuideLane(roleHint);
    activeLane.value =
      normalizedRole && res.lanes[normalizedRole] ? normalizedRole : res.defaultLane;
    activeRuneIndex.value = 0;
    activeSkillIndex.value = 0;
  } catch (e: unknown) {
    if (seq !== requestSeq) return;
    error.value = (e as { message?: string })?.message ?? '拉取英雄攻略失败，请检查网络';
  } finally {
    if (seq === requestSeq) loading.value = false;
  }
}

function onManualChampionChange(champId: number | undefined): void {
  searchQuery.value = '';
  if (!champId) {
    backToTierList();
    return;
  }
  void loadChampion(champId, undefined);
}

function jumpToChampion(champId: number): void {
  void loadChampion(champId, activeLane.value);
}

function reloadCurrent(): void {
  if (selectedChampionId.value) {
    void loadChampion(selectedChampionId.value, props.preferredRole);
  }
}

async function onApplyRunes(): Promise<void> {
  const page = activeRunePage.value;
  if (!page || !guide.value) return;
  applyingRunes.value = true;
  try {
    const keystoneMeta = runeCatalog.value.runes[page.keystoneId];
    const res = await window.api.applyGuideRunes({
      championName: guide.value.championName,
      keystoneName: keystoneMeta?.name,
      primaryStyleId: page.primaryStyleId,
      subStyleId: page.subStyleId,
      selectedPerkIds: page.selectedPerkIds
    });
    if (res.ok) {
      ElMessage.success(`已设为当前符文页：${res.pageName ?? guide.value.championName}`);
    } else {
      ElMessage.warning(res.error ?? '写入符文页失败');
    }
  } catch (e: unknown) {
    ElMessage.error((e as { message?: string })?.message ?? '写入符文页失败');
  } finally {
    applyingRunes.value = false;
  }
}

async function onApplySpells(spellIds: [number, number]): Promise<void> {
  applyingSpells.value = true;
  try {
    const res = await window.api.applyGuideSpells({ spellIds });
    if (res.ok) {
      const s1 = spellMeta(res.spell1Id ?? spellIds[0]).name;
      const s2 = spellMeta(res.spell2Id ?? spellIds[1]).name;
      ElMessage.success(`已更换召唤师技能：D ${s1} / F ${s2}`);
    } else {
      ElMessage.warning(res.error ?? '更换召唤师技能失败');
    }
  } catch (e: unknown) {
    ElMessage.error((e as { message?: string })?.message ?? '更换召唤师技能失败');
  } finally {
    applyingSpells.value = false;
  }
}

watch(
  () => props.championId,
  (nextId) => {
    if (nextId > 0 && nextId !== selectedChampionId.value) {
      void loadChampion(nextId, props.preferredRole);
    }
  }
);

watch(
  () => props.preferredRole,
  (nextRole) => {
    const lane = normalizeRoleToGuideLane(nextRole);
    if (!lane) return;
    if (!guide.value) {
      tierLane.value = lane;
      return;
    }
    if (guide.value.lanes[lane] && activeLane.value !== lane) {
      selectLane(lane);
    }
  }
);

onMounted(async () => {
  await Promise.all([
    window.api
      .getGuideChampions()
      .then((list) => {
        championOptions.value = list;
      })
      .catch(() => {}),
    window.api
      .getRuneCatalog()
      .then((catalog) => {
        runeCatalog.value = catalog;
      })
      .catch(() => {}),
    loadTierList()
  ]);

  if (props.championId > 0) {
    void loadChampion(props.championId, props.preferredRole);
  }
});
</script>

<style scoped>
.guide-panel {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}

/* 顶部搜索与分路栏 */
.filter-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.back-board-btn {
  padding: 4px 8px;
  font-size: 11px;
  font-family: inherit;
  border: 1px solid var(--hx-line);
  background: var(--hx-panel-2);
  color: var(--hx-gold);
  cursor: pointer;
  flex-shrink: 0;
  transition: all 0.14s ease;
}

.back-board-btn:hover {
  border-color: var(--hx-gold);
  background: var(--hx-tint-gold-soft);
}

.champ-select {
  width: 162px;
  flex-shrink: 0;
}

.champ-opt {
  display: flex;
  align-items: center;
  gap: 7px;
}

.champ-opt-icon {
  width: 20px;
  height: 20px;
  border-radius: 3px;
  object-fit: cover;
}

.champ-opt-name {
  font-size: 12px;
  color: var(--hx-text);
  font-weight: 600;
}

.champ-opt-title {
  font-size: 11px;
  color: var(--hx-text-faint);
}

.lane-pills {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
}

.lane-pill {
  padding: 3px 8px;
  font-size: 11px;
  font-family: inherit;
  border: 1px solid var(--hx-line);
  background: var(--hx-panel-2);
  color: var(--hx-text-dim);
  cursor: pointer;
  transition: all 0.14s ease;
}

.lane-pill:hover {
  color: var(--hx-text);
  border-color: var(--hx-line-strong);
}

.lane-pill.is-active {
  color: var(--hx-gold-bright);
  border-color: var(--hx-gold);
  background: var(--hx-tint-gold-soft);
  font-weight: 600;
}

.patch-tag {
  margin-left: auto;
  padding: 2px 6px;
  font-family: monospace;
  font-size: 10px;
  color: var(--hx-text-faint);
  border: 1px solid var(--hx-line);
  background: var(--hx-inset);
}

.fallback-bar {
  padding: 5px 9px;
  font-size: 11px;
  color: var(--hx-gold);
  border: 1px solid var(--hx-line-strong);
  background: var(--hx-tint-gold-faint);
}

/* 通用海克斯卡片 */
.card {
  padding: 9px 10px;
  background: var(--hx-panel-2);
  border: 1px solid var(--hx-line);
}

/* 1. 英雄头部卡 */
.hero-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  background: linear-gradient(135deg, var(--hx-panel-2) 0%, var(--hx-panel-3) 100%);
  border-color: var(--hx-line-strong);
}

.hero-left {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.hero-avatar-wrap {
  width: 44px;
  height: 44px;
  border-radius: 50%;
  border: 2px solid var(--hx-gold);
  overflow: hidden;
  flex-shrink: 0;
  background: var(--hx-inset);
}

.hero-avatar {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.hero-avatar--empty {
  display: grid;
  place-items: center;
  color: var(--hx-gold);
  font-weight: 700;
}

.hero-ident {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.hero-title-row {
  display: flex;
  align-items: baseline;
  gap: 6px;
}

.hero-name {
  font-size: 15px;
  font-weight: 700;
  color: var(--hx-text);
  white-space: nowrap;
}

.hero-alias {
  font-size: 11px;
  color: var(--hx-text-faint);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.hero-sub-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.hero-lane-chip {
  font-size: 11px;
  color: var(--hx-blue-bright);
}

.hero-rank-chip {
  font-size: 10px;
  font-family: monospace;
  padding: 0 5px;
  color: var(--hx-gold);
  border: 1px solid var(--hx-line-strong);
  background: var(--hx-inset);
}

.hero-loading-dot {
  font-size: 10px;
  color: var(--hx-text-faint);
}

.hero-metrics {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-shrink: 0;
}

.metric-cell {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
}

.metric-label {
  font-size: 10px;
  color: var(--hx-text-faint);
}

.metric-val {
  font-family: monospace;
  font-size: 12px;
  font-weight: 700;
  color: var(--hx-text);
}

.tier-shield {
  width: 28px;
  height: 30px;
  display: grid;
  place-items: center;
  font-size: 11px;
  font-weight: 800;
  clip-path: polygon(0 0, 100% 0, 100% 74%, 50% 100%, 0 74%);
  color: #0b111a;
}

.tier-1 {
  background: linear-gradient(180deg, #f6d57a, #c89b3c);
}

.tier-2 {
  background: linear-gradient(180deg, #56ccf2, #2f80ed);
}

.tier-3 {
  background: linear-gradient(180deg, #5eead4, #14b8a6);
}

.tier-4,
.tier-5 {
  background: linear-gradient(180deg, #94a3b8, #64748b);
}

/* 语义数据色（OP.GG 口径） */
.is-good {
  color: #4ade80 !important;
}

.is-bad {
  color: #f87171 !important;
}

.stat-col {
  display: flex;
  flex-direction: column;
  line-height: 1.2;
}

.stat-col--right {
  align-items: flex-end;
  margin-left: auto;
}

.stat-wr {
  font-family: monospace;
  font-size: 11px;
  font-weight: 700;
  color: var(--hx-text);
}

.stat-games {
  font-family: monospace;
  font-size: 10px;
  color: var(--hx-text-faint);
}

.stat-pr {
  font-family: monospace;
  font-size: 12px;
  font-weight: 700;
  color: #38bdf8;
  min-width: 44px;
  text-align: right;
}

.stat-pr--sm {
  font-size: 11px;
  min-width: 40px;
}

/* 2. 召唤师技能 */
.spells-card {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  padding: 7px 9px;
}

.spell-pair {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 4px 6px;
  background: var(--hx-inset);
  border: 1px solid var(--hx-line);
}

.spell-pair.is-clickable {
  cursor: pointer;
}

.spell-pair.is-clickable:hover {
  border-color: #38bdf8;
}

.spell-icons {
  display: flex;
  gap: 3px;
  flex-shrink: 0;
}

.spell-icon {
  width: 24px;
  height: 24px;
  border-radius: 3px;
  border: 1px solid var(--hx-line-strong);
  display: block;
}

.spell-apply-chip {
  padding: 2px 6px;
  font-size: 10px;
  font-family: inherit;
  border: 1px solid rgba(56, 189, 248, 0.55);
  background: rgba(56, 189, 248, 0.14);
  color: #7dd3fc;
  cursor: pointer;
  flex-shrink: 0;
}

.spell-apply-chip:hover {
  background: rgba(56, 189, 248, 0.28);
}

/* 3. 视觉符文矩阵 */
.rune-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 158px;
  gap: 8px;
  align-items: stretch;
}

.rune-matrix {
  display: flex;
  align-items: flex-start;
  justify-content: space-evenly;
  gap: 4px;
  padding: 6px 5px;
  background: var(--hx-inset);
  border: 1px solid var(--hx-line);
  min-width: 0;
  overflow-x: auto;
  overflow-y: hidden;
}

.tree-col {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 7px;
  flex: 0 0 auto;
}

.tree-col--sub {
  padding-top: 2px;
}

.tree-col--shards {
  padding-left: 5px;
  border-left: 1px solid var(--hx-line);
}

.tree-head {
  height: 22px;
  display: grid;
  place-items: center;
}

.tree-head--shards {
  font-size: 10px;
  color: var(--hx-text-faint);
}

.tree-crest {
  width: 20px;
  height: 20px;
  object-fit: contain;
}

.rune-row {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 3px;
  flex: 0 0 auto;
}

.rune-row--shards {
  gap: 3px;
}

.perk-node {
  width: 21px;
  height: 21px;
  flex: 0 0 auto;
  border-radius: 50%;
  border: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(0, 0, 0, 0.35);
  overflow: hidden;
  display: grid;
  place-items: center;
  opacity: 0.26;
  filter: grayscale(1);
  transition: transform 0.12s ease, opacity 0.12s ease;
  cursor: help;
}

.perk-node.is-keystone {
  width: 25px;
  height: 25px;
}

.perk-node--shard {
  width: 18px;
  height: 18px;
}

@media (max-width: 465px) {
  .rune-layout {
    grid-template-columns: minmax(0, 1fr);
  }
}

.perk-node:hover {
  opacity: 0.85;
  filter: none;
  transform: scale(1.08);
}

.perk-node.is-selected {
  opacity: 1;
  filter: none;
  border-color: var(--hx-gold-bright);
  box-shadow: 0 0 8px rgba(200, 155, 60, 0.45);
}

.perk-node--shard.is-selected {
  border-color: #38bdf8;
  box-shadow: 0 0 6px rgba(56, 189, 248, 0.5);
}

.perk-icon {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.rune-pages-col {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 6px;
  min-width: 0;
}

.rune-page-list {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.rune-page-btn {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 5px 6px;
  width: 100%;
  font-family: inherit;
  background: var(--hx-inset);
  border: 1px solid var(--hx-line);
  cursor: pointer;
  text-align: left;
  transition: border-color 0.14s ease, background 0.14s ease;
}

.rune-page-btn:hover {
  border-color: var(--hx-line-strong);
}

.rune-page-btn.is-active {
  border-color: #22d3ee;
  background: rgba(34, 211, 238, 0.08);
}

.rune-page-keystone {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  flex-shrink: 0;
}

.rune-page-stats {
  display: flex;
  flex-direction: column;
  line-height: 1.2;
  margin-right: auto;
}

.apply-rune-cta {
  width: 100%;
  padding: 7px 10px;
  border: none;
  border-radius: 2px;
  font-family: inherit;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.04em;
  color: #061820;
  background: linear-gradient(90deg, #22d3ee, #06b6d4);
  cursor: pointer;
  transition: filter 0.14s ease, transform 0.1s ease;
}

.apply-rune-cta:hover:not(:disabled) {
  filter: brightness(1.1);
}

.apply-rune-cta:active:not(:disabled) {
  transform: translateY(1px);
}

.apply-rune-cta:disabled {
  opacity: 0.6;
  cursor: wait;
}

/* 4. 技能加点 */
.skill-card {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.skill-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.skill-priority {
  display: flex;
  align-items: center;
  gap: 5px;
}

.skill-pill {
  width: 24px;
  height: 24px;
  border-radius: 3px;
  display: grid;
  place-items: center;
  font-size: 12px;
  font-weight: 800;
  border: 1px solid currentColor;
  background: rgba(0, 0, 0, 0.35);
}

.skill-arrow {
  color: var(--hx-text-faint);
  font-size: 13px;
}

.skill-switch-btn {
  margin-left: 6px;
  padding: 2px 6px;
  font-size: 10px;
  font-family: inherit;
  color: var(--hx-text-dim);
  border: 1px solid var(--hx-line);
  background: var(--hx-inset);
  cursor: pointer;
}

.skill-switch-btn:hover {
  color: var(--hx-gold);
  border-color: var(--hx-line-strong);
}

.skill-metrics {
  display: flex;
  align-items: center;
  gap: 8px;
}

.skill-levels {
  display: grid;
  grid-template-columns: repeat(15, minmax(0, 1fr));
  gap: 3px;
}

.lv-cell {
  height: 22px;
  border-radius: 3px;
  display: grid;
  place-items: center;
  font-size: 11px;
  font-weight: 700;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: var(--hx-inset);
}

.sk-q {
  color: #38bdf8;
  border-color: rgba(56, 189, 248, 0.45);
}

.sk-w {
  color: #34d399;
  border-color: rgba(52, 211, 153, 0.45);
}

.sk-e {
  color: #f59e0b;
  border-color: rgba(245, 158, 11, 0.45);
}

.sk-r {
  color: #ffffff;
  background: linear-gradient(180deg, #3b82f6, #1d4ed8);
  border-color: #60a5fa;
}

/* 5. 出装区 */
.items-card {
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.items-top-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.items-sub-col {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
}

.sub-label {
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: var(--hx-text-faint);
}

.sub-label--good {
  color: #4ade80;
}

.sub-label--bad {
  color: #f87171;
}

.build-row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 3px 5px;
  background: var(--hx-inset);
  border: 1px solid var(--hx-line);
}

.build-icons {
  display: flex;
  align-items: center;
  gap: 3px;
  flex-shrink: 0;
}

.item-icon {
  border-radius: 3px;
  border: 1px solid var(--hx-line-strong);
  display: block;
  object-fit: cover;
  cursor: help;
}

.item-icon--sm {
  width: 24px;
  height: 24px;
}

.item-icon--rail {
  width: 26px;
  height: 26px;
}

.item-icon--core {
  width: 28px;
  height: 28px;
}

.situational-strip {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
  padding: 6px;
  background: var(--hx-inset);
  border: 1px solid var(--hx-line);
}

.core-list {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.core-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 7px;
  background: var(--hx-inset);
  border: 1px solid var(--hx-line);
}

.core-chain {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-shrink: 0;
}

.chain-arrow {
  color: var(--hx-text-faint);
  font-size: 13px;
}

/* 6. 对位克制榜 */
.matchup-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.matchup-col {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.matchup-row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 6px;
  width: 100%;
  font-family: inherit;
  background: var(--hx-inset);
  border: 1px solid var(--hx-line);
  cursor: pointer;
  text-align: left;
  transition: border-color 0.12s ease;
}

.matchup-row:hover {
  border-color: var(--hx-gold);
}

.matchup-avatar {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  object-fit: cover;
  flex-shrink: 0;
}

.matchup-name {
  font-size: 11px;
  color: var(--hx-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  margin-right: auto;
}

.matchup-games {
  font-family: monospace;
  font-size: 10px;
  color: var(--hx-text-faint);
  flex-shrink: 0;
}

.matchup-wr {
  font-family: monospace;
  font-size: 11px;
  font-weight: 700;
  flex-shrink: 0;
}

.matchup-empty {
  font-size: 11px;
  color: var(--hx-text-faint);
  padding: 6px 2px;
}

/* 版本分路强度榜 */
.tier-board {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.tier-board-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  flex-wrap: wrap;
}

.tier-title-wrap {
  display: flex;
  align-items: center;
  gap: 6px;
}

.tier-board-title {
  font-size: 13px;
  font-weight: 700;
  color: var(--hx-text);
}

.tier-board-sub {
  font-size: 10px;
  color: var(--hx-text-faint);
}

.tier-sort-pills {
  display: flex;
  align-items: center;
  gap: 3px;
}

.tier-sort-btn {
  padding: 2px 6px;
  font-size: 10px;
  font-family: inherit;
  border: 1px solid var(--hx-line);
  background: var(--hx-inset);
  color: var(--hx-text-dim);
  cursor: pointer;
  transition: all 0.12s ease;
}

.tier-sort-btn:hover {
  color: var(--hx-text);
  border-color: var(--hx-line-strong);
}

.tier-sort-btn.is-active {
  color: #7dd3fc;
  border-color: rgba(56, 189, 248, 0.55);
  background: rgba(56, 189, 248, 0.12);
}

.tier-lane-tabs {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 4px;
}

.tier-lane-tab {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 5px 4px;
  font-size: 11px;
  font-family: inherit;
  border: 1px solid var(--hx-line);
  background: var(--hx-inset);
  color: var(--hx-text-dim);
  cursor: pointer;
  transition: all 0.14s ease;
}

.tier-lane-tab:hover {
  color: var(--hx-text);
  border-color: var(--hx-line-strong);
}

.tier-lane-tab.is-active {
  color: var(--hx-gold-bright);
  border-color: var(--hx-gold);
  background: var(--hx-tint-gold-soft);
  font-weight: 700;
}

.tier-lane-cnt {
  font-family: monospace;
  font-size: 10px;
  color: var(--hx-text-faint);
}

.tier-lane-tab.is-active .tier-lane-cnt {
  color: var(--hx-gold);
}

.tier-empty {
  padding: 26px 12px;
  text-align: center;
  font-size: 11px;
  color: var(--hx-text-dim);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}

.tier-table {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--hx-line);
  background: var(--hx-inset);
}

.tier-thead,
.tier-row {
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr) 36px 56px 56px 54px;
  align-items: center;
  gap: 6px;
  padding: 5px 8px;
}

.tier-thead {
  font-size: 10px;
  color: var(--hx-text-faint);
  border-bottom: 1px solid var(--hx-line);
  background: var(--hx-panel-2);
}

.tier-thead .col-tier {
  text-align: center;
}

.tier-thead .col-wr,
.tier-thead .col-pr,
.tier-thead .col-br {
  text-align: right;
}

.tier-tbody {
  display: flex;
  flex-direction: column;
  max-height: 410px;
  overflow-y: auto;
}

.tier-row {
  width: 100%;
  border: none;
  border-bottom: 1px solid rgba(255, 255, 255, 0.04);
  background: transparent;
  font-family: inherit;
  text-align: left;
  cursor: pointer;
  transition: background 0.12s ease;
}

.tier-row:last-child {
  border-bottom: none;
}

.tier-row:hover {
  background: rgba(200, 155, 60, 0.1);
}

.col-rank {
  display: flex;
  align-items: center;
  gap: 3px;
  font-family: monospace;
  font-size: 11px;
  color: var(--hx-text-dim);
}

.col-rank.is-top3 .rank-num {
  color: var(--hx-gold-bright);
  font-weight: 700;
}

.rank-delta {
  font-size: 9px;
  line-height: 1;
}

.rank-delta.is-up {
  color: #4ade80;
}

.rank-delta.is-down {
  color: #f87171;
}

.col-champ {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.tier-avatar {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  border: 1px solid var(--hx-line-strong);
  object-fit: cover;
  flex-shrink: 0;
}

.tier-avatar--empty {
  display: grid;
  place-items: center;
  font-size: 10px;
  color: var(--hx-gold);
  background: var(--hx-panel-2);
}

.tier-champ-name {
  font-size: 12px;
  font-weight: 600;
  color: var(--hx-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.col-tier {
  display: flex;
  justify-content: center;
}

.tier-badge-sm {
  width: 22px;
  height: 22px;
  display: grid;
  place-items: center;
  font-size: 10px;
  font-weight: 800;
  clip-path: polygon(0 0, 100% 0, 100% 74%, 50% 100%, 0 74%);
  color: #0b111a;
}

.col-wr,
.col-pr,
.col-br {
  font-family: monospace;
  font-size: 11px;
  text-align: right;
}

.col-wr {
  font-weight: 700;
  color: var(--hx-text);
}

.col-pr {
  color: #38bdf8;
  font-weight: 600;
}

.col-br {
  color: var(--hx-text-dim);
}

/* 状态占位 */
.state-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 28px 18px;
  text-align: center;
  background: var(--hx-panel-2);
  border: 1px solid var(--hx-line);
}

.state-title {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--hx-text);
}

.state-desc {
  margin: 0;
  font-size: 11px;
  line-height: 1.55;
  color: var(--hx-text-dim);
  max-width: 340px;
}

/* Tooltip 内容排版 */
.tip-box {
  max-width: 240px;
  line-height: 1.45;
}

.tip-title {
  font-size: 12px;
  font-weight: 700;
  color: #f6d57a;
  margin-bottom: 3px;
}

.tip-price {
  font-family: monospace;
  font-size: 11px;
  color: #38bdf8;
}

.tip-desc {
  font-size: 11px;
  color: #e2e8f0;
  white-space: pre-line;
}
</style>
