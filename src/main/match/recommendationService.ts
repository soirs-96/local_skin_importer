import type { AiStatus, ChampSelectSession, RecommendationState } from '../../shared/match';
import { emptyRecommendation, fetchAiStatus, recommend } from './recommender';

/**
 * 推荐面板的状态放在主进程。
 *
 * 渲染进程切页、刷新都会丢状态,把它留在主进程里,页面重新进来时能立刻
 * 拿到上一份结果,不用重新消耗推荐配额。
 */

let state: RecommendationState = emptyRecommendation();
let inflight = false;

export function getRecommendationState(): RecommendationState {
  return state;
}

/**
 * 查询当前登录用户的 AI VIP 资格、当日配额与段位/锐评解锁进度。
 */
export async function getAiStatus(): Promise<AiStatus | null> {
  return fetchAiStatus();
}

export async function requestRecommendation(
  session: ChampSelectSession,
  myRole: string
): Promise<RecommendationState> {
  // 并发保护:连点两下「生成推荐」不该发两次请求。
  if (inflight) return state;
  inflight = true;
  state = { ...state, inflight: true, error: null, errorCode: null };

  try {
    const result = await recommend(session, myRole);
    state = result;
    return result;
  } catch (e: unknown) {
    // recommend 内部已经兜过大部分错误,这里只是防止状态卡在 inflight。
    state = {
      ...state,
      inflight: false,
      error: e instanceof Error ? e.message : String(e)
    };
    return state;
  } finally {
    inflight = false;
  }
}
