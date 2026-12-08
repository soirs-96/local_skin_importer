import axios from 'axios';
import { clearStoredToken, getStoredToken } from './auth';
import { BACKEND_BASE_URL } from './config';
import type {
  ForumComment,
  ForumPostDetail,
  ForumPostPage,
  ForumPostSummary,
  ForumVoteOption,
  ForumVoteState
} from '../shared/forum';

const FORUM_TIMEOUT_MS = 15_000;

interface BackendEnvelope<T> {
  code: number;
  data?: T;
  message?: string;
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

function num(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

function bool(v: unknown): boolean {
  return v === true || v === 1;
}

function authHeaders(): Record<string, string> {
  const token = getStoredToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function handleAxiosError(e: unknown): never {
  const looksLikeAxiosError =
    typeof e === 'object' && e !== null && (e as { isAxiosError?: unknown }).isAxiosError === true;
  if (looksLikeAxiosError) {
    const status = (e as { response?: { status?: number } }).response?.status;
    if (status === 401) {
      clearStoredToken();
      throw new Error('登录已过期，请用同步码重新登录');
    }
    const backendMsg = (e as { response?: { data?: { message?: unknown } } }).response?.data?.message;
    if (typeof backendMsg === 'string' && backendMsg.length > 0) {
      throw new Error(backendMsg);
    }
  }
  throw e;
}

function normalizeSummary(raw: Record<string, unknown>): ForumPostSummary {
  return {
    id: num(raw.id),
    title: str(raw.title),
    summary: str(raw.summary),
    coverUrl: str(raw.coverUrl),
    category: str(raw.category),
    pinned: bool(raw.pinned) || bool(raw.isPinned),
    viewCount: num(raw.viewCount),
    commentCount: num(raw.commentCount),
    publishedAt: str(raw.publishedAt),
    createdAt: str(raw.createdAt)
  };
}

function normalizeComment(raw: Record<string, unknown>): ForumComment {
  const rawChildren = Array.isArray(raw.children) ? raw.children : [];
  return {
    id: num(raw.id),
    postId: num(raw.postId),
    parentId: typeof raw.parentId === 'number' && Number.isFinite(raw.parentId) ? raw.parentId : null,
    userId: typeof raw.userId === 'number' && Number.isFinite(raw.userId) ? raw.userId : null,
    userNickname: str(raw.userNickname) || str(raw.nickname) || '召唤师',
    content: str(raw.content),
    createdAt: str(raw.createdAt),
    canDelete: bool(raw.canDelete),
    children: rawChildren
      .filter((c): c is Record<string, unknown> => typeof c === 'object' && c !== null)
      .map(normalizeComment)
  };
}

export async function fetchForumPosts(params: {
  page?: number;
  size?: number;
  category?: string;
}): Promise<ForumPostPage> {
  try {
    const { data } = await axios.get<BackendEnvelope<Record<string, unknown>>>(
      `${BACKEND_BASE_URL}/api/forum/posts`,
      {
        timeout: FORUM_TIMEOUT_MS,
        params: {
          page: params.page ?? 1,
          size: params.size ?? 20,
          category: params.category || undefined
        }
      }
    );
    if (data.code !== 200) {
      throw new Error(data.message || '加载攻略列表失败');
    }
    const pageData = data.data ?? {};
    const rawRecords = Array.isArray(pageData.records) ? pageData.records : [];
    const records = rawRecords
      .filter((r): r is Record<string, unknown> => typeof r === 'object' && r !== null)
      .map(normalizeSummary);
    return {
      records,
      total: num(pageData.total) || records.length,
      current: num(pageData.current) || (params.page ?? 1),
      size: num(pageData.size) || (params.size ?? 20)
    };
  } catch (e) {
    handleAxiosError(e);
  }
}

export async function fetchForumPostDetail(id: number): Promise<ForumPostDetail | null> {
  try {
    const { data } = await axios.get<BackendEnvelope<Record<string, unknown> | null>>(
      `${BACKEND_BASE_URL}/api/forum/posts/${id}`,
      {
        timeout: FORUM_TIMEOUT_MS
      }
    );
    if (data.code !== 200) {
      throw new Error(data.message || '加载攻略详情失败');
    }
    if (!data.data) return null;
    const raw = data.data;
    return {
      ...normalizeSummary(raw),
      content: str(raw.content),
      authorName: str(raw.authorName) || '打分工坊',
      activityId: typeof raw.activityId === 'number' && Number.isFinite(raw.activityId) ? raw.activityId : null
    };
  } catch (e) {
    handleAxiosError(e);
  }
}

export async function fetchForumComments(postId: number): Promise<ForumComment[]> {
  try {
    const { data } = await axios.get<BackendEnvelope<unknown[]>>(
      `${BACKEND_BASE_URL}/api/forum/posts/${postId}/comments`,
      {
        timeout: FORUM_TIMEOUT_MS,
        headers: authHeaders()
      }
    );
    if (data.code !== 200) {
      throw new Error(data.message || '加载评论失败');
    }
    const list = Array.isArray(data.data) ? data.data : [];
    return list
      .filter((c): c is Record<string, unknown> => typeof c === 'object' && c !== null)
      .map(normalizeComment);
  } catch (e) {
    handleAxiosError(e);
  }
}

export async function createForumComment(
  postId: number,
  content: string,
  parentId?: number | null
): Promise<ForumComment> {
  const token = getStoredToken();
  if (!token) throw new Error('请先登录后再发表评论');
  try {
    const { data } = await axios.post<BackendEnvelope<Record<string, unknown>>>(
      `${BACKEND_BASE_URL}/api/forum/posts/${postId}/comments`,
      { content, parentId: parentId ?? null },
      {
        timeout: FORUM_TIMEOUT_MS,
        headers: { Authorization: `Bearer ${token}` }
      }
    );
    if (data.code !== 200 || !data.data) {
      throw new Error(data.message || '发表评论失败');
    }
    return normalizeComment(data.data);
  } catch (e) {
    handleAxiosError(e);
  }
}

export async function deleteForumComment(commentId: number): Promise<void> {
  const token = getStoredToken();
  if (!token) throw new Error('请先登录');
  try {
    const { data } = await axios.delete<BackendEnvelope<unknown>>(
      `${BACKEND_BASE_URL}/api/forum/comments/${commentId}`,
      {
        timeout: FORUM_TIMEOUT_MS,
        headers: { Authorization: `Bearer ${token}` }
      }
    );
    if (data.code !== 200) {
      throw new Error(data.message || '删除评论失败');
    }
  } catch (e) {
    handleAxiosError(e);
  }
}

function normalizeVote(raw: Record<string, unknown> | null | undefined): ForumVoteState {
  if (!raw) {
    return { hasVote: false, question: '', totalVotes: 0, myChoice: null, options: [] };
  }
  const rawOpts = Array.isArray(raw.options) ? raw.options : [];
  const options: ForumVoteOption[] = rawOpts
    .filter((o): o is Record<string, unknown> => typeof o === 'object' && o !== null)
    .map((o) => ({
      key: str(o.key) || str(o.optionKey),
      label: str(o.label) || str(o.text),
      count: num(o.count) || num(o.votes),
      percent: num(o.percent)
    }));
  return {
    hasVote: options.length > 0,
    question: str(raw.question) || str(raw.title),
    totalVotes: num(raw.totalVotes) || options.reduce((acc, o) => acc + o.count, 0),
    myChoice: str(raw.myChoice) || null,
    options
  };
}

export async function fetchForumVote(postId: number): Promise<ForumVoteState> {
  try {
    const { data } = await axios.get<BackendEnvelope<Record<string, unknown> | null>>(
      `${BACKEND_BASE_URL}/api/forum/posts/${postId}/vote`,
      {
        timeout: FORUM_TIMEOUT_MS,
        headers: authHeaders()
      }
    );
    if (data.code !== 200) {
      return { hasVote: false, question: '', totalVotes: 0, myChoice: null, options: [] };
    }
    return normalizeVote(data.data);
  } catch {
    return { hasVote: false, question: '', totalVotes: 0, myChoice: null, options: [] };
  }
}

export async function submitForumVote(postId: number, optionKey: string): Promise<ForumVoteState> {
  const token = getStoredToken();
  if (!token) throw new Error('请先登录后再投票');
  try {
    const { data } = await axios.post<BackendEnvelope<Record<string, unknown>>>(
      `${BACKEND_BASE_URL}/api/forum/posts/${postId}/vote`,
      { optionKey },
      {
        timeout: FORUM_TIMEOUT_MS,
        headers: { Authorization: `Bearer ${token}` }
      }
    );
    if (data.code !== 200) {
      throw new Error(data.message || '投票失败');
    }
    return normalizeVote(data.data);
  } catch (e) {
    handleAxiosError(e);
  }
}
