import { createLcuClient, getSharedLcuAuth, resolveLcuAuthAsync } from '../lcu';

/**
 * 选人房队聊发送服务（直连本地 LCU `/lol-chat/v1/conversations`）。
 *
 * 无需模拟键盘或抓取客户端输入框 —— 走客户端官方本地会话接口直接发消息到当前选人房。
 */

export interface SendChampSelectChatResult {
  ok: boolean;
  sentCount?: number;
  error?: string;
}

const MAX_LINES_PER_SEND = 4;
const MAX_CHARS_PER_LINE = 180;
const LINE_INTERVAL_MS = 350;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

/**
 * 从 `/lol-chat/v1/conversations` 列表中定位当前选人房会话 ID。
 *
 * 匹配优先级：
 *  1. 若传入了 session 的 `chatDetails.multiUserChatId`，精确或前缀匹配会话 id；
 *  2. `type === 'championSelect'`（区分大小写不敏感）；
 *  3. 会话 `id` 包含 `champ-select` / `champion-select`（兜底）。
 */
export function findChampSelectConversationId(
  conversations: unknown,
  multiUserChatId = ''
): string | null {
  if (!Array.isArray(conversations)) return null;
  const list = conversations.filter(isRecord);
  const targetMuc = multiUserChatId.trim();

  if (targetMuc) {
    const byMuc = list.find((c) => {
      const id = str(c.id);
      return id === targetMuc || id.startsWith(`${targetMuc}@`);
    });
    if (byMuc && str(byMuc.id)) return str(byMuc.id);
  }

  const byType = list.find((c) => str(c.type).toLowerCase() === 'championselect');
  if (byType && str(byType.id)) return str(byType.id);

  const byId = list.find((c) => /champ[-_]?select/i.test(str(c.id)));
  if (byId && str(byId.id)) return str(byId.id);

  return null;
}

/**
 * 将待发文本按行与 LCU 单条长度上限切分为安全消息序列。
 */
export function splitChatMessages(
  text: string,
  maxChars = MAX_CHARS_PER_LINE,
  maxLines = MAX_LINES_PER_SEND
): string[] {
  const rawLines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const out: string[] = [];
  for (const line of rawLines) {
    if (out.length >= maxLines) break;
    if (line.length <= maxChars) {
      out.push(line);
      continue;
    }
    let rest = line;
    while (rest.length > 0 && out.length < maxLines) {
      if (rest.length <= maxChars) {
        out.push(rest);
        break;
      }
      // 优先在标点处切分，避免把词切烂
      const slice = rest.slice(0, maxChars);
      const cutIdx = Math.max(
        slice.lastIndexOf('。'),
        slice.lastIndexOf('！'),
        slice.lastIndexOf('；'),
        slice.lastIndexOf('，'),
        slice.lastIndexOf(' ')
      );
      const splitAt = cutIdx >= Math.floor(maxChars * 0.5) ? cutIdx + 1 : maxChars;
      out.push(rest.slice(0, splitAt).trim());
      rest = rest.slice(splitAt).trim();
    }
  }
  return out;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * 向当前选人房队聊发送消息。
 */
export async function sendChampSelectChatMessage(
  message: string
): Promise<SendChampSelectChatResult> {
  const lines = splitChatMessages(message);
  if (lines.length === 0) {
    return { ok: false, error: '发送内容不能为空' };
  }

  let auth = getSharedLcuAuth();
  if (!auth) {
    try {
      auth = await resolveLcuAuthAsync();
    } catch {
      return { ok: false, error: '未检测到运行中的英雄联盟客户端' };
    }
  }

  const client = createLcuClient(auth);
  try {
    const [convRes, sessionRes] = await Promise.all([
      client.get('/lol-chat/v1/conversations', { timeout: 5_000 }),
      client.get('/lol-champ-select/v1/session', { timeout: 4_000 }).catch(() => null)
    ]);

    const chatDetails =
      sessionRes && isRecord(sessionRes.data) && isRecord(sessionRes.data.chatDetails)
        ? sessionRes.data.chatDetails
        : null;
    const multiUserChatId = chatDetails ? str(chatDetails.multiUserChatId) : '';

    const convId = findChampSelectConversationId(convRes.data, multiUserChatId);
    if (!convId) {
      return { ok: false, error: '未找到选人房聊天室，请确认已进入禁用/选人界面' };
    }

    const postPath = `/lol-chat/v1/conversations/${encodeURIComponent(convId)}/messages`;
    let sentCount = 0;
    for (let i = 0; i < lines.length; i += 1) {
      if (i > 0) await sleep(LINE_INTERVAL_MS);
      await client.post(
        postPath,
        { body: lines[i], type: 'chat' },
        { timeout: 5_000 }
      );
      sentCount += 1;
    }
    return { ok: true, sentCount };
  } catch (e: unknown) {
    const msg = (e as { message?: string })?.message ?? '发送选人房消息失败';
    return { ok: false, error: msg };
  }
}
