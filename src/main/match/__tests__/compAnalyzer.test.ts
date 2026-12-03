import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CompAnalysisRequest } from '../../../shared/compAnalysis';

const mocks = vi.hoisted(() => ({
  axiosPost: vi.fn(),
  getStoredToken: vi.fn<() => string | null>(),
  clearStoredToken: vi.fn(),
  getLlmApiKey: vi.fn<() => string | null>(),
  completeWithUsage: vi.fn()
}));

vi.mock('axios', () => ({
  default: { post: mocks.axiosPost }
}));

vi.mock('../../auth', () => ({
  getStoredToken: mocks.getStoredToken,
  clearStoredToken: mocks.clearStoredToken
}));

vi.mock('../../llm', () => ({
  getLlmApiKey: mocks.getLlmApiKey,
  completeWithUsage: mocks.completeWithUsage,
  LlmError: class LlmError extends Error {}
}));

import {
  _resetCompAnalysisForTest,
  analyzeComp,
  buildCompUserPrompt,
  COMP_ANALYSIS_MAX_TOKENS,
  getCompAnalysisState,
  requestCompAnalysis
} from '../compAnalyzer';

const SAMPLE_REQ: CompAnalysisRequest = {
  gameMode: '5v5 单双排',
  allyChampions: ['奥恩', '盲僧', '阿狸', '金克丝', '娜美'],
  enemyChampions: ['剑魔', '佛耶戈', '辛德拉', '卡莎', '泰坦'],
  myChampion: '娜美',
  rosterHighlights: ['我方金克丝(大腿/4连胜)']
};

const VALID_MD = `## 胜率波动
前期(0-15m)：45% | 中期(15-25m)：53% | 后期(25m+)：61%
我方后期团战更强。

## 前期思路
- 稳住下路补刀
- 打野控巢虫

## 中期思路
- 围绕小龙听牌团发力
- 做好河道视野

## 后期思路
- 正面 5v5 保金克丝输出
- 留技能反手克制进场

## 胜负手
- 防备泰坦开团`;

describe('compAnalyzer (Scheme A)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    _resetCompAnalysisForTest();
    mocks.getStoredToken.mockReturnValue('jwt-token-1');
    mocks.getLlmApiKey.mockReturnValue(null);
  });

  it('builds concise plain-text user prompt capped at 5 champs and 2 highlights', () => {
    const prompt = buildCompUserPrompt({
      ...SAMPLE_REQ,
      rosterHighlights: ['亮点1', '亮点2', '亮点3']
    });
    expect(prompt).toContain('模式：5v5 单双排');
    expect(prompt).toContain('我方阵容：奥恩、盲僧、阿狸、金克丝、娜美');
    expect(prompt).toContain('我使用英雄：娜美');
    expect(prompt).toContain('亮点1；亮点2');
    expect(prompt).not.toContain('亮点3');
  });

  it('calls official gateway /api/ai/comp-analysis and caches result per compKey', async () => {
    mocks.axiosPost.mockResolvedValueOnce({
      status: 200,
      data: {
        code: 200,
        data: {
          content: VALID_MD,
          cacheHit: false,
          promptTokens: 340,
          completionTokens: 410,
          totalTokens: 750
        }
      }
    });

    const first = await requestCompAnalysis(SAMPLE_REQ);
    expect(first.error).toBeNull();
    expect(first.source).toBe('gateway');
    expect(first.parsed?.winRates).toEqual({ early: 45, mid: 53, late: 61 });
    expect(first.usage).toEqual({ promptTokens: 340, completionTokens: 410, totalTokens: 750 });
    expect(mocks.axiosPost).toHaveBeenCalledTimes(1);
    expect(mocks.axiosPost.mock.calls[0][0]).toContain('/api/ai/comp-analysis');

    // 同套阵容不同顺序再次请求 → 直接命中主进程缓存，不再发 HTTP 请求
    const second = await requestCompAnalysis({
      ...SAMPLE_REQ,
      allyChampions: [...SAMPLE_REQ.allyChampions].reverse()
    });
    expect(second).toBe(first);
    expect(mocks.axiosPost).toHaveBeenCalledTimes(1);
    expect(getCompAnalysisState()).toBe(first);
  });

  it('falls back to local custom DeepSeek key with maxTokens cap when gateway returns 404 or QUOTA_EXCEEDED', async () => {
    mocks.getLlmApiKey.mockReturnValue('sk-local-key');
    mocks.axiosPost.mockResolvedValueOnce({
      status: 404,
      data: { code: 404, message: 'Not Found' }
    });
    mocks.completeWithUsage.mockResolvedValueOnce({
      content: VALID_MD,
      usage: { promptTokens: 320, completionTokens: 380, totalTokens: 700 }
    });

    const res = await analyzeComp(SAMPLE_REQ);
    expect(res.source).toBe('custom_key');
    expect(res.error).toBeNull();
    expect(res.parsed?.winRates?.late).toBe(61);
    expect(mocks.completeWithUsage).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(String),
      expect.objectContaining({ maxTokens: COMP_ANALYSIS_MAX_TOKENS })
    );
  });

  it('returns clear ENDPOINT_NOT_READY error when gateway returns 404 without custom key', async () => {
    mocks.axiosPost.mockResolvedValueOnce({
      status: 404,
      data: { code: 404, message: 'Not Found' }
    });

    const res = await analyzeComp(SAMPLE_REQ);
    expect(res.errorCode).toBe('ENDPOINT_NOT_READY');
    expect(res.error).toContain('/api/ai/comp-analysis');
    expect(res.markdown).toBeNull();
  });

  it('clears token on 401 and returns UNAUTHORIZED when no custom key', async () => {
    mocks.axiosPost.mockResolvedValueOnce({
      status: 401,
      data: { code: 401, message: 'Unauthorized' }
    });

    const res = await analyzeComp(SAMPLE_REQ);
    expect(mocks.clearStoredToken).toHaveBeenCalledTimes(1);
    expect(res.errorCode).toBe('UNAUTHORIZED');
  });
});
