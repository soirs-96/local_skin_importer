import axios from 'axios';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import {
  REQUIRED_HEADERS,
  buildFallback,
  buildSystemPrompt,
  buildUserPrompt,
  emptyRecommendation,
  extractTeamChampions,
  fetchAiStatus,
  recommend,
  validateMarkdown
} from '../recommender';
import { clearStoredToken, getStoredToken } from '../../auth';
import { complete, getLlmApiKey, LlmError } from '../../llm';
import type { AiStatus, ChampSelectSession } from '../../../shared/match';

vi.mock('axios', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn()
  }
}));

vi.mock('../../auth', () => ({
  getStoredToken: vi.fn(),
  clearStoredToken: vi.fn()
}));

vi.mock('../../config', () => ({
  BACKEND_BASE_URL: 'https://api.example.test'
}));

vi.mock('../../llm', () => {
  class LlmError extends Error {
    readonly statusCode: number | null;
    constructor(message: string, statusCode: number | null = null) {
      super(message);
      this.name = 'LlmError';
      this.statusCode = statusCode;
    }
  }
  return {
    complete: vi.fn(),
    getLlmApiKey: vi.fn(),
    LlmError
  };
});

const axiosGetMock = vi.mocked(axios.get);
const axiosPostMock = vi.mocked(axios.post);
const getStoredTokenMock = vi.mocked(getStoredToken);
const clearStoredTokenMock = vi.mocked(clearStoredToken);
const completeMock = vi.mocked(complete);
const getLlmApiKeyMock = vi.mocked(getLlmApiKey);

const sampleStatus: AiStatus = {
  enabled: true,
  isVip: false,
  vipSource: 'NONE',
  dailyLimit: 1,
  usedToday: 1,
  remainingToday: 0,
  progress: {
    currentTier: '黄金 · 资深收藏家',
    tierCode: 'GOLD',
    isMaxTier: false,
    currentExp: 1200,
    targetExp: 15000,
    currentReviewCount: 12,
    targetReviewCount: 50,
    requireMode: 'ANY'
  }
};

const session: ChampSelectSession = {
  myTeam: [
    {
      championId: 64,
      championName: '李青',
      championIconUrl: null,
      assignedPosition: 'JUNGLE',
      cellId: 4,
      skinId: 0,
      selectedSkinId: -1,
      summonerId: 222,
      puuid: '',
      displayName: '',
      tagLine: '',
      summonerLevel: 0,
      profileIconId: 0,
      rankedDisplay: ''
    }
  ],
  theirTeam: [
    {
      championId: 238,
      championName: '劫',
      championIconUrl: null,
      assignedPosition: 'MIDDLE',
      cellId: 6,
      skinId: 0,
      selectedSkinId: -1,
      summonerId: 333,
      puuid: '',
      displayName: '',
      tagLine: '',
      summonerLevel: 0,
      profileIconId: 0,
      rankedDisplay: ''
    }
  ],
  myRole: 'JUNGLE',
  myChampionId: 64,
  myChampionLocked: true,
  mySkinId: 0,
  mySelectedSkinId: -1,
  myCellId: 4,
  bannedChampions: [{ championId: 1, championName: '安妮', championIconUrl: null }]
};

beforeEach(() => {
  axiosGetMock.mockReset();
  axiosPostMock.mockReset();
  getStoredTokenMock.mockReset();
  clearStoredTokenMock.mockReset();
  completeMock.mockReset();
  getLlmApiKeyMock.mockReset();

  getStoredTokenMock.mockReturnValue('desktop-jwt-token');
  getLlmApiKeyMock.mockReturnValue(null);
});

describe('buildSystemPrompt', () => {
  it('把位置写进提示词,并要求五个固定标题', () => {
    const prompt = buildSystemPrompt('JUNGLE');
    expect(prompt).toContain('JUNGLE');
    for (const header of REQUIRED_HEADERS) {
      expect(prompt).toContain(header);
    }
  });
});

describe('buildUserPrompt & extractTeamChampions', () => {
  it('输出的是合法 JSON,里面带着双方阵容和禁用英雄', () => {
    const payload = JSON.parse(buildUserPrompt(session)) as {
      myTeam: { champion: string }[];
      bannedChampions: string[];
    };
    expect(payload.myTeam[0].champion).toBe('李青');
    expect(payload.bannedChampions).toEqual(['安妮']);
    expect(extractTeamChampions(session.myTeam)).toEqual(['李青']);
    expect(extractTeamChampions(session.theirTeam)).toEqual(['劫']);
  });
});

describe('validateMarkdown', () => {
  it('五个标题齐全才算通过', () => {
    const full = REQUIRED_HEADERS.map((h) => `${h}\n内容`).join('\n');
    expect(validateMarkdown(full)).toBe(true);
    expect(validateMarkdown('## 主推英雄\n只有一段')).toBe(false);
  });
});

describe('buildFallback', () => {
  it('降级内容至少把双方阵容列出来', () => {
    const text = buildFallback(session, 'LLM 挂了');
    expect(text).toContain('李青');
    expect(text).toContain('LLM 挂了');
  });
});

describe('emptyRecommendation', () => {
  it('初始状态什么也没有', () => {
    expect(emptyRecommendation()).toEqual({
      markdown: null,
      usedFallback: false,
      error: null,
      inflight: false,
      generatedAt: null
    });
  });
});

describe('fetchAiStatus', () => {
  it('未登录时返回 null 且不发请求', async () => {
    getStoredTokenMock.mockReturnValue(null);
    expect(await fetchAiStatus()).toBeNull();
    expect(axiosGetMock).not.toHaveBeenCalled();
  });

  it('已登录时携带 Bearer Token 拉取 /api/ai/status', async () => {
    axiosGetMock.mockResolvedValue({ status: 200, data: { code: 200, data: sampleStatus } });

    const res = await fetchAiStatus();
    expect(res).toEqual(sampleStatus);
    expect(axiosGetMock).toHaveBeenCalledWith(
      'https://api.example.test/api/ai/status',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer desktop-jwt-token' })
      })
    );
  });

  it('返回 401 时清理本地 token 并抛错', async () => {
    axiosGetMock.mockResolvedValue({ status: 401, data: { code: 401, message: 'token 无效' } });

    await expect(fetchAiStatus()).rejects.toThrow(/过期/);
    expect(clearStoredTokenMock).toHaveBeenCalledOnce();
  });
});

describe('recommend', () => {
  it('优先携带桌面端 Token 与防重放时间戳走官方代理网关并返回五段式结果', async () => {
    const full = REQUIRED_HEADERS.map((h) => `${h}\n内容`).join('\n');
    axiosPostMock.mockResolvedValue({
      status: 200,
      data: {
        code: 200,
        data: {
          content: full,
          cacheHit: true,
          status: { ...sampleStatus, isVip: true, remainingToday: 19, dailyLimit: 20 }
        }
      }
    });

    const state = await recommend(session, 'JUNGLE');

    expect(state.markdown).toBe(full);
    expect(state.usedFallback).toBe(false);
    expect(state.error).toBeNull();
    expect(state.cacheHit).toBe(true);
    expect(state.source).toBe('gateway');
    expect(state.aiStatus?.isVip).toBe(true);
    expect(completeMock).not.toHaveBeenCalled();
    expect(axiosPostMock).toHaveBeenCalledWith(
      'https://api.example.test/api/ai/recommend',
      { lane: 'JUNGLE', allyChampions: ['李青'], enemyChampions: ['劫'] },
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Bearer desktop-jwt-token',
          'X-Timestamp': expect.stringMatching(/^\d+$/)
        })
      })
    );
  });

  it('官方网关返回 NOT_VIP 且无本地自定义 Key 时透出进度与错误码', async () => {
    axiosPostMock.mockResolvedValue({
      status: 200,
      data: {
        code: 403,
        message: '今日免费尝鲜次数已用完',
        data: {
          errorCode: 'NOT_VIP',
          status: sampleStatus
        }
      }
    });

    const state = await recommend(session, 'JUNGLE');

    expect(state.markdown).toBeNull();
    expect(state.errorCode).toBe('NOT_VIP');
    expect(state.error).toContain('免费尝鲜');
    expect(state.aiStatus).toEqual(sampleStatus);
    expect(completeMock).not.toHaveBeenCalled();
  });

  it('官方网关返回 NOT_VIP 且本地配置了自定义 DeepSeek Key 时走高级备选兜底', async () => {
    const full = REQUIRED_HEADERS.map((h) => `${h}\n本地兜底内容`).join('\n');
    getLlmApiKeyMock.mockReturnValue('sk-local-custom-key');
    axiosPostMock.mockResolvedValue({
      status: 200,
      data: {
        code: 403,
        message: '未解锁 VIP',
        data: { errorCode: 'NOT_VIP', status: sampleStatus }
      }
    });
    completeMock.mockResolvedValue(full);

    const state = await recommend(session, 'JUNGLE');

    expect(completeMock).toHaveBeenCalledOnce();
    expect(state.markdown).toBe(full);
    expect(state.source).toBe('custom_key');
    expect(state.error).toBeNull();
    expect(state.aiStatus).toEqual(sampleStatus);
  });

  it('官方网关响应不合规时降级,并记下错误', async () => {
    axiosPostMock.mockResolvedValue({
      status: 200,
      data: { code: 200, data: { content: '随便写点东西', cacheHit: false } }
    });
    const state = await recommend(session, 'JUNGLE');
    expect(state.usedFallback).toBe(true);
    expect(state.error).toBe('响应未通过模板校验');
    expect(state.markdown).toContain('李青');
  });

  it('没选位置时直接失败,不发请求', async () => {
    const state = await recommend(session, '');
    expect(axiosPostMock).not.toHaveBeenCalled();
    expect(completeMock).not.toHaveBeenCalled();
    expect(state.error).toBe('尚未选择位置,无法生成推荐');
  });

  it('未登录且无本地自定义 Key 时提示先登录', async () => {
    getStoredTokenMock.mockReturnValue(null);
    const state = await recommend(session, 'JUNGLE');
    expect(axiosPostMock).not.toHaveBeenCalled();
    expect(state.errorCode).toBe('UNAUTHORIZED');
    expect(state.error).toContain('登录');
  });

  it('未登录但配置了本地自定义 Key 时,自定义 LLM 报错会透出来', async () => {
    getStoredTokenMock.mockReturnValue(null);
    getLlmApiKeyMock.mockReturnValue('sk-local-custom-key');
    completeMock.mockRejectedValue(new LlmError('LLM 返回 401:无效密钥', 401));

    const state = await recommend(session, 'JUNGLE');
    expect(state.error).toBe('LLM 返回 401:无效密钥');
    expect(state.markdown).toBeNull();
    expect(state.source).toBe('custom_key');
  });
});
