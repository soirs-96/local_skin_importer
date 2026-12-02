import axios from 'axios';
import * as https from 'node:https';
import type { LiveGameInfo } from '../../shared/match';
import type { LiveScore } from '../../shared/settlement';
import type { FlashRoleKey } from '../../shared/inGameQuickChat';

/**
 * Live Client Data API(2999 端口)。
 *
 * 这个端口**只在游戏内**开着,不需要鉴权,证书是自签的。
 * 客户端不在对局中时,连过去会直接被拒 —— 这就是「有没有在对局」最可靠的判据。
 */

const LIVE_CLIENT_BASE = 'https://127.0.0.1:2999';
const LIVE_CLIENT_TIMEOUT_MS = 1000;

/** 自签证书,得显式放行。复用一个实例,免得每 2 秒新建一个 agent。 */
const LIVE_CLIENT_AGENT = new https.Agent({ rejectUnauthorized: false });

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

function num(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

/**
 * 一个玩家在载荷里可能用哪几个名字出现。
 *
 * 国服客户端走 Riot ID(`riotIdGameName` + `riotIdTagLine`),`summonerName`
 * 常常是空的 —— 只认 `summonerName` 会把「我」整个漏掉,
 * 皮肤名(只挂在「我」那条上)也就跟着丢了。
 */
function nameKeys(raw: Record<string, unknown>): string[] {
  const keys: string[] = [];
  const summonerName = str(raw.summonerName);
  if (summonerName) keys.push(summonerName.toLowerCase());
  const game = str(raw.riotIdGameName);
  const tag = str(raw.riotIdTagLine);
  if (game) {
    keys.push(game.toLowerCase());
    if (tag) keys.push(`${game}#${tag}`.toLowerCase());
  }
  return keys;
}

/** allPlayers 里哪一条是「我」。 */
function findSelf(
  activePlayer: Record<string, unknown>,
  allPlayers: Record<string, unknown>[]
): Record<string, unknown> | undefined {
  const mine = nameKeys(activePlayer);
  if (mine.length === 0) return undefined;
  return allPlayers.find((p) => nameKeys(p).some((key) => mine.includes(key)));
}

/**
 * 读当前对局的实时数据。不在对局中(或者客户端没开)返回 null。
 *
 * 这里**不抛异常**:这个接口「连不上」是常态,不是错误 —— 调用方靠 null 判断
 * 状态,让它抛错只会让整轮采集失败。
 */
export async function getAllGameData(
  timeoutMs = LIVE_CLIENT_TIMEOUT_MS
): Promise<LiveGameInfo | null> {
  try {
    const response = await axios.get(`${LIVE_CLIENT_BASE}/liveclientdata/allgamedata`, {
      httpsAgent: LIVE_CLIENT_AGENT,
      timeout: timeoutMs,
      validateStatus: () => true,
      // 本机回环请求不能走代理 —— 装了代理软件的机器上,代理会直接接管这个请求。
      proxy: false
    });
    if (response.status !== 200) return null;
    const data = response.data;
    if (!isRecord(data)) return null;

    const activePlayer = isRecord(data.activePlayer) ? data.activePlayer : {};
    const gameData = isRecord(data.gameData) ? data.gameData : {};
    const allPlayers = Array.isArray(data.allPlayers) ? data.allPlayers.filter(isRecord) : [];
    const me = findSelf(activePlayer, allPlayers);

    return {
      summonerName: str(activePlayer.summonerName),
      currentGold: num(activePlayer.currentGold),
      gameTime: num(gameData.gameTime),
      gameMode: str(gameData.gameMode),
      // allPlayers 里那条的更可信 —— 局末 activePlayer 会被换成占位数据
      championName: (me ? str(me.championName) : '') || str(activePlayer.championName),
      skinName: me ? str(me.skin) || str(me.skinName) : ''
    };
  } catch {
    return null;
  }
}

/** 从一条记录里按候选字段名取第一个能用的数。 */
function pickNum(raw: Record<string, unknown>, keys: string[]): number {
  for (const key of keys) {
    const value = num(raw[key]);
    if (value !== 0) return value;
  }
  return 0;
}

/**
 * 从一条玩家记录里读出即时战绩。
 *
 * 认不出来(一个数都没有)返回 null —— 那说明这份载荷不是我们认得的形状,
 * 别把一堆 0 当成「这一局啥也没干」。
 */
function toLiveScore(raw: Record<string, unknown>): LiveScore | null {
  const score: LiveScore = {
    kills: pickNum(raw, ['championsKilled', 'kills']),
    deaths: pickNum(raw, ['deaths']),
    assists: pickNum(raw, ['assists']),
    minionKills: pickNum(raw, ['minionsKilled', 'totalMinionsKilled', 'minionKills']),
    goldEarned: pickNum(raw, ['goldEarned', 'totalGoldEarned', 'currentGold']),
    damageToChampions: pickNum(raw, [
      'damageDealtToChampions',
      'damageToChampions',
      'totalDamageDealtToChampions'
    ]),
    level: pickNum(raw, ['level', 'championLevel'])
  };
  const allZero =
    score.kills === 0 &&
    score.deaths === 0 &&
    score.assists === 0 &&
    score.minionKills === 0 &&
    score.goldEarned === 0;
  return allZero ? null : score;
}

/**
 * 局内即时战绩(/liveclientdata/playerstats)。
 *
 * 载荷形状各版本不一样:统计可能在 `activePlayer` 里,也可能只在
 * `allPlayers[]` 里(按名字找「我」那条 —— 国服走 Riot ID,见 `findSelf`)。两种都试。
 *
 * **不抛异常** —— 2999 连不上是常态(局末它就关了)。
 */
export async function getPlayerStats(
  timeoutMs = LIVE_CLIENT_TIMEOUT_MS
): Promise<LiveScore | null> {
  try {
    const response = await axios.get(`${LIVE_CLIENT_BASE}/liveclientdata/playerstats`, {
      httpsAgent: LIVE_CLIENT_AGENT,
      timeout: timeoutMs,
      validateStatus: () => true,
      proxy: false
    });
    if (response.status !== 200) return null;
    const data = response.data;
    if (!isRecord(data)) return null;

    const active = isRecord(data.activePlayer) ? data.activePlayer : {};
    const players = Array.isArray(data.allPlayers) ? data.allPlayers.filter(isRecord) : [];
    const inAllPlayers = findSelf(active, players);

    for (const source of [active, inAllPlayers]) {
      if (!isRecord(source)) continue;
      const score = toLiveScore(source);
      if (score) return score;
    }
    return null;
  } catch {
    return null;
  }
}

export interface LiveFlashContext {
  gameTime: number;
  gameMode: string;
  isAram: boolean;
  /** 敌方各位置通过装备获得的召唤师技能急速（明朗鞋 3158 → 10，猩红明朗鞋 3171 → 20） */
  enemyItemHasteByRole: Partial<Record<FlashRoleKey, number>>;
}

function normalizeLivePosition(raw: string): FlashRoleKey | null {
  const key = raw.trim().toUpperCase();
  if (key === 'TOP') return 'top';
  if (key === 'JUNGLE') return 'jug';
  if (key === 'MIDDLE' || key === 'MID') return 'mid';
  if (key === 'BOTTOM' || key === 'BOT' || key === 'ADC') return 'adc';
  if (key === 'UTILITY' || key === 'SUPPORT') return 'sup';
  return null;
}

function readItemSummonerHaste(items: unknown): number {
  if (!Array.isArray(items)) return 0;
  let haste = 0;
  for (const item of items) {
    if (!isRecord(item)) continue;
    const itemId = num(item.itemID) || num(item.itemId);
    // 3171: 猩红明朗之靴 (+20 召唤师技能急速); 3158: 明朗之靴 (+10 召唤师技能急速)
    if (itemId === 3171) {
      haste = Math.max(haste, 20);
    } else if (itemId === 3158) {
      haste = Math.max(haste, 10);
    }
  }
  return haste;
}

export function extractLiveFlashContext(data: unknown): LiveFlashContext | null {
  if (!isRecord(data)) return null;
  const gameData = isRecord(data.gameData) ? data.gameData : {};
  const gameTime = num(gameData.gameTime);
  if (gameTime <= 0 && !str(gameData.gameMode)) return null;

  const gameMode = str(gameData.gameMode).toUpperCase();
  const isAram = gameMode === 'ARAM' || gameMode === 'KIWI';

  const activePlayer = isRecord(data.activePlayer) ? data.activePlayer : {};
  const allPlayers = Array.isArray(data.allPlayers) ? data.allPlayers.filter(isRecord) : [];
  const me = findSelf(activePlayer, allPlayers);
  const myTeam = me ? str(me.team).toUpperCase() : '';

  const enemyItemHasteByRole: Partial<Record<FlashRoleKey, number>> = {};
  if (myTeam) {
    for (const player of allPlayers) {
      const team = str(player.team).toUpperCase();
      if (!team || team === myTeam) continue;
      const role = normalizeLivePosition(str(player.position));
      if (!role) continue;
      const itemHaste = readItemSummonerHaste(player.items);
      if (itemHaste > 0) {
        enemyItemHasteByRole[role] = itemHaste;
      }
    }
  }

  return { gameTime, gameMode, isAram, enemyItemHasteByRole };
}

/**
 * 实时读取 2999 端口的精确对局时间与敌方召唤师技能急速（仅在局内有效，失败返回 null）。
 */
export async function getLiveFlashContext(
  timeoutMs = LIVE_CLIENT_TIMEOUT_MS
): Promise<LiveFlashContext | null> {
  try {
    const response = await axios.get(`${LIVE_CLIENT_BASE}/liveclientdata/allgamedata`, {
      httpsAgent: LIVE_CLIENT_AGENT,
      timeout: timeoutMs,
      validateStatus: () => true,
      proxy: false
    });
    if (response.status !== 200) return null;
    return extractLiveFlashContext(response.data);
  } catch {
    return null;
  }
}
