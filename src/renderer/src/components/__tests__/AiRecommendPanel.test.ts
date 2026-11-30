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
    markdown: null,
    usedFallback: false,
    error: null,
    inflight: false,
    generatedAt: null
  });
  const requestRecommendation = vi.fn();

  Object.defineProperty(window, 'api', {
    configurable: true,
    value: {
      getAiStatus,
      getLlmStatus,
      getRecommendation,
      requestRecommendation,
      getChampionIndex: vi.fn().mockResolvedValue([]),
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
});
