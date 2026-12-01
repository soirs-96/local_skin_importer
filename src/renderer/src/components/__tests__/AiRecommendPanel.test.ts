// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import AiRecommendPanel from '../match/AiRecommendPanel.vue';
import type { AiStatus, ChampSelectSession } from '../../../../shared/match';

vi.mock('element-plus', () => ({
  ElMessage: {
    error: vi.fn(),
    success: vi.fn(),
    warning: vi.fn()
  }
}));

const champSelect: ChampSelectSession = {
  myTeam: [],
  theirTeam: [],
  myRole: 'MIDDLE',
  myChampionId: 0,
  myChampionLocked: false,
  mySkinId: 0,
  mySelectedSkinId: -1,
  myCellId: 1,
  bannedChampions: []
};

function setupWindowApi(overrides: {
  aiStatus?: AiStatus | null;
  llmConfigured?: boolean;
  markdown?: string | null;
  champions?: Array<{ id: number; name: string }>;
}) {
  const openMainSkinReview = vi.fn().mockResolvedValue({ ok: true });
  const getAiStatus = vi.fn().mockResolvedValue(overrides.aiStatus ?? null);
  const getLlmStatus = vi.fn().mockResolvedValue({
    configured: overrides.llmConfigured ?? false,
    baseUrl: 'https://api.deepseek.com',
    model: 'deepseek-chat',
    persisted: true
  });
  const getRecommendation = vi.fn().mockResolvedValue({
    markdown: overrides.markdown ?? null,
    usedFallback: false,
    error: null,
    inflight: false,
    generatedAt: overrides.markdown ? Date.now() : null
  });
  const requestRecommendation = vi.fn();

  Object.defineProperty(window, 'api', {
    configurable: true,
    value: {
      getAiStatus,
      getLlmStatus,
      getRecommendation,
      requestRecommendation,
      getChampionIndex: vi.fn().mockResolvedValue(overrides.champions ?? []),
      getItemIndex: vi.fn().mockResolvedValue([]),
      openMainSkinReview
    }
  });

  return { openMainSkinReview, getAiStatus, requestRecommendation };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('AiRecommendPanel', () => {
  it('VIP 用户展示至臻 VIP 配额徽标,且不提示配置 API Key', async () => {
    setupWindowApi({
      aiStatus: {
        enabled: true,
        isVip: true,
        vipSource: 'TIER_CHALLENGER',
        dailyLimit: 20,
        usedToday: 1,
        remainingToday: 19,
        progress: {
          currentTier: '王者 · 至臻大宗师',
          isMaxTier: true,
          currentExp: 18000,
          targetExp: 15000,
          currentReviewCount: 15,
          targetReviewCount: 50,
          requireMode: 'ANY'
        }
      }
    });

    const wrapper = mount(AiRecommendPanel, {
      props: { champSelect },
      global: { stubs: { 'el-button': { template: '<button><slot /></button>' } } }
    });
    await flushPromises();

    expect(wrapper.find('.vip-badge').text()).toContain('至臻 VIP · 今日剩余 19/20 次');
    expect(wrapper.find('.vip-unlock-card').exists()).toBe(false);
    expect(wrapper.text()).not.toContain('API Key');
  });

  it('普通用户当日尝鲜次数用尽时展示海克斯鎏金激励卡片并支持跳转写锐评', async () => {
    const { openMainSkinReview } = setupWindowApi({
      aiStatus: {
        enabled: true,
        isVip: false,
        vipSource: 'NONE',
        dailyLimit: 1,
        usedToday: 1,
        remainingToday: 0,
        progress: {
          currentTier: '铂金 · 符文鉴赏官',
          isMaxTier: false,
          currentExp: 3200,
          targetExp: 15000,
          currentReviewCount: 18,
          targetReviewCount: 50,
          requireMode: 'ANY'
        }
      }
    });

    const wrapper = mount(AiRecommendPanel, {
      props: { champSelect },
      global: { stubs: { 'el-button': { template: '<button><slot /></button>' } } }
    });
    await flushPromises();

    expect(wrapper.find('.vip-badge').text()).toContain('每日免费体验 · 剩余 0/1 次');
    const card = wrapper.find('.vip-unlock-card');
    expect(card.exists()).toBe(true);
    expect(card.text()).toContain('解锁无限次 VIP AI 阵容推荐');
    expect(card.text()).toContain('铂金 · 符文鉴赏官');
    expect(card.text()).toContain('18 / 50 条');
    expect(wrapper.text()).not.toContain('配置 AI Key');

    const cta = card.find('.review-cta-btn');
    expect(cta.text()).toContain('去写皮肤锐评 (+50 EXP)');
    await cta.trigger('click');
    expect(openMainSkinReview).toHaveBeenCalledOnce();
  });

  it('LCU utility 分路显示为中文「辅助」，AI 选人解耦展示英雄与对局思路，且支持点英雄跳攻略', async () => {
    setupWindowApi({
      champions: [
        { id: 89, name: '蕾欧娜' },
        { id: 497, name: '洛' },
        { id: 104, name: '格雷福斯' },
        { id: 22, name: '艾希' },
        { id: 245, name: '艾克' }
      ],
      markdown: [
        '## 主推英雄',
        '**蕾欧娜**。敌方四人中，格雷福斯、艾希均依赖普攻与突进输出。',
        '',
        '## 备选英雄',
        '- 洛：敌方突进多，我方需要机动开团与保护，R闪魅惑可反打艾克、格雷福斯',
        '',
        '## 核心天赋',
        '主系**坚决**: 余震（基石）、生命源泉、骸骨镀层、坚定; 副系**启迪**: 饼干配送、星界洞悉; 属性碎片: 适应之力、护甲、生命值',
        '',
        '## 出装思路',
        '- 钢铁烈阳之匣',
        '',
        '## 思路说明',
        '前期找机会先手开团。'
      ].join('\n')
    });

    const wrapper = mount(AiRecommendPanel, {
      props: { champSelect: { ...champSelect, myRole: 'utility' } },
      global: {
        stubs: {
          'el-button': { template: '<button><slot /></button>' },
          ChampionGuidePanel: { template: '<div class="guide-stub" />', props: ['championId'] }
        }
      }
    });
    await flushPromises();

    expect(wrapper.find('.role-badge').text()).toBe('辅助');

    const primaryNames = wrapper.findAll('.hero-box--primary .hero-name').map((n) => n.text());
    const backupNames = wrapper.findAll('.hero-box--backup .hero-name').map((n) => n.text());
    expect(primaryNames).toEqual(['蕾欧娜']);
    expect(backupNames).toEqual(['洛']);

    expect(wrapper.find('.hero-box--primary .hero-reason').text()).toContain('敌方四人中');
    expect(wrapper.find('.hero-box--backup .hero-reason').text()).not.toMatch(/^[:：]/);
    // 已解耦：AI 选人页不再展示 AI 编造的符文与 6 件出装
    expect(wrapper.find('.rune-group-label').exists()).toBe(false);
    expect(wrapper.find('.item-strip').exists()).toBe(false);
    expect(wrapper.text()).toContain('前期找机会先手开团');
    expect(wrapper.text()).not.toContain('**');

    // 点击主推英雄卡片直跳「英雄攻略」子视图
    await wrapper.find('.hero-box--primary .hero-item').trigger('click');
    await flushPromises();
    expect(wrapper.find('.guide-stub').exists()).toBe(true);
  });
});
