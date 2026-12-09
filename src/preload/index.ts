import { contextBridge, ipcRenderer } from 'electron';
import { MATCH_STATE_CHANNEL } from '../shared/match';
import type {
  AiStatus,
  LlmStatus,
  MatchSnapshot,
  OpponentsSnapshot,
  PlayerGame,
  PlayerGamesSummary,
  PlayerLookup,
  PlayerPeer,
  RecommendationState,
  TopChampion
} from '../shared/match';
import { DEV_LOG_CHANNEL } from '../shared/dev';
import { SETTLEMENT_CHANNEL } from '../shared/settlement';
import type {
  LocalSettlement,
  MySkinRating,
  SettlementView,
  SettlementWindowState,
  SkinRatingStats
} from '../shared/settlement';
import type { ChampionIndexEntry, ItemIndexEntry } from '../shared/recommendation';
import type {
  ApplyRunePagePayload,
  ApplyRunePageResult,
  ApplySpellsPayload,
  ApplySpellsResult,
  ChampionGuideResult,
  GuideChampionOption,
  GuideTierListResult,
  RuneCatalog
} from '../shared/championGuide';
import type { DevLogLine } from '../shared/dev';
import type { AutoAcceptState } from '../shared/autoAccept';
import type {
  RegionUser,
  RegionUsersQuery,
  RegionUsersResult
} from '../shared/regionUsers';
import type {
  MatchProfile,
  PositionReport,
  RankedReport
} from '../shared/matchProfile';
import type { BindingInfo } from '../shared/binding';
import type { CollectionReport } from '../shared/collection';
import type { LcuDiagnosis, LcuFailureCode } from '../main/lcu/types';
import { LOBBY_EVENT_CHANNEL } from '../shared/lobby';
import type { LobbyInviteResult, LobbyPlayerProfile, LobbyState } from '../shared/lobby';
import {
  OPEN_LLM_CONFIG_CHANNEL,
  OPEN_LOBBY_CHANNEL,
  OPEN_SKIN_REVIEW_CHANNEL,
  SECONDARY_WINDOW_COLLAPSED_CHANNEL,
  SECONDARY_WINDOW_TAB_CHANNEL,
  SKIN_PICKER_CHANNEL,
  type EquipSkinResult,
  type SecondaryWindowTab,
  type SkinPickerItem,
  type SkinPickerPrefs,
  type SkinPickerSnapshot
} from '../shared/skinPicker';
import {
  IN_GAME_QUICK_CHAT_CHANNEL,
  type FlashRoleKey,
  type InGameQuickChatConfig,
  type InGameQuickChatState
} from '../shared/inGameQuickChat';
import type { CompAnalysisRequest, CompAnalysisState } from '../shared/compAnalysis';
import type {
  ForumComment,
  ForumPostDetail,
  ForumPostPage,
  ForumVoteState
} from '../shared/forum';

export type {
  ForumCategoryKey,
  ForumComment,
  ForumPostDetail,
  ForumPostPage,
  ForumPostSummary,
  ForumVoteOption,
  ForumVoteState
} from '../shared/forum';

export type {
  CompAnalysisRequest,
  CompAnalysisState,
  CompPowerTrend,
  CompStageAdvice,
  CompTokenUsage,
  CompWinRates,
  ParsedCompAnalysis
} from '../shared/compAnalysis';
export type { AutoAcceptState, AutoAcceptStatus } from '../shared/autoAccept';
export type { RegionUser, RegionUsersQuery, RegionUsersResult } from '../shared/regionUsers';
export type {
  MatchProfile,
  PositionCode,
  PositionReport,
  RankedReport
} from '../shared/matchProfile';

export type {
  AiRecommendErrorCode,
  AiRequireMode,
  AiStatus,
  AiStatusProgress,
  AiVipSource,
  ChampSelectMember,
  ChampSelectSession,
  ChampionRef,
  LlmStatus,
  LiveGameInfo,
  MatchSnapshot,
  MatchState,
  MatchSummoner,
  Opponent,
  OpponentsSnapshot,
  PlayerGame,
  PlayerGamesSummary,
  PlayerLookup,
  PlayerPeer,
  RankedEntry,
  RecentMatch,
  RecentMatchesSummary,
  RecommendationSource,
  RecommendationState,
  TopChampion
} from '../shared/match';

export type { LcuChannelReport, LcuDiagnosis, LcuFailureCode } from '../main/lcu/types';

export type { BindingInfo } from '../shared/binding';
export type { CollectionReport } from '../shared/collection';
export { PUID_MISMATCH_MARKER, parseSyncError } from '../shared/syncErrors';

export type {
  LobbyChatFrame,
  LobbyClientStatus,
  LobbyInviteResult,
  LobbyMe,
  LobbyMessage,
  LobbyPlayer,
  LobbyPlayerProfile,
  LobbySnapshot,
  LobbyState,
  LobbyStats
} from '../shared/lobby';

export type { ChampionIndexEntry, ItemIndexEntry } from '../shared/recommendation';
export type {
  ApplyRunePagePayload,
  ApplyRunePageResult,
  ApplySpellsPayload,
  ApplySpellsResult,
  ChampionGuideResult,
  GuideChampionOption,
  GuideItemBuild,
  GuideItemEntry,
  GuideLane,
  GuideLaneData,
  GuideMatchup,
  GuideRunePage,
  GuideSkillOrder,
  GuideSpellPair,
  GuideTierListEntry,
  GuideTierListResult,
  RuneCatalog,
  RuneTooltipMeta,
  RuneTreeLayout,
  SkillKey
} from '../shared/championGuide';

export type {
  LocalSettlement,
  LiveScore,
  MatchScore,
  MyRating,
  MySkinRating,
  SettlementSkin,
  SettlementView,
  SettlementWindowState,
  SkinRatingStats,
  UsedSkin
} from '../shared/settlement';

export type {
  EquipSkinResult,
  SecondaryWindowTab,
  SkinPickerItem,
  SkinPickerPrefs,
  SkinPickerSnapshot
} from '../shared/skinPicker';

export interface LcuStatus {
  running: boolean;
  port?: number;
  summoner?: {
    displayName: string;
    puuid: string;
  };
  error?: string;
  /** 失败分类码 —— 界面据此决定文案与图标。 */
  code?: LcuFailureCode;
  /** 一句话结论,直接给用户看。 */
  summary?: string;
  /** 完整诊断明细,开发者面板用。 */
  diagnosis?: LcuDiagnosis;
}

/**
 * 「已拥有皮肤」的数据来源。
 *  - inventory: LCU 库存端点,权威口径,能读到已下架(绝版)的皮肤
 *  - store:     商城目录 owned 标记,降级口径,读不到已下架皮肤
 */
export type OwnedDataSource = 'inventory' | 'store';

export interface FetchSkinsResult {
  summoner: {
    displayName: string;
    puuid: string;
    /** Riot ID 的标签(# 后面那串)—— 小程序那边叫「游戏ID」 */
    tagLine: string;
  };
  ownedSkinIds: number[];
  source: OwnedDataSource;
  /** 是否已跟站内目录取交集(后端没升级 skinId 字段时为 false) */
  catalogFiltered: boolean;
  /**
   * 这份集合是不是完整口径 —— 是的话同步时才让后端做全量对账。
   *
   * 只有库存端点(inventory)读出来的那份才算;商城目录兜底的那份不算。
   */
  authoritative: boolean;
  /** 大区编号(腾讯那套)—— 认不出来是空串 */
  gameZone: string;
}

export interface AuthStatus {
  loggedIn: boolean;
  tokenPreview: string | null;
}

export interface SyncPayload {
  puuid: string;
  summonerName: string;
  ownedSkinIds: number[];
  /** 本命英雄(熟练度前 15)—— 后端收藏册按它把英雄排到前面 */
  topChampions?: TopChampion[];
  /** 排位段位 —— 后端拿来筛「分数差不多」的搭子 */
  ranked?: RankedReport[];
  /** 主玩位置 —— 后端拿来筛「一起打这个位」的搭子 */
  positions?: PositionReport[];
  /** auto = 启动自动同步(60s 节流);manual = 用户手点(10s 节流) */
  mode?: 'auto' | 'manual';
  /** Riot ID 的标签(# 后面那串)—— 后端回填小程序的「游戏ID」 */
  summonerTag?: string;
  /** 大区编号(腾讯那套)—— 后端转成大区名回填 */
  gameZone?: string;
  /**
   * 这份已拥有集合是不是完整口径 —— 是的话后端会做全量对账,
   * 把「这次没带上」的 PC 行删掉。
   */
  authoritative?: boolean;
}

export interface SyncResult {
  added: number;
  updated: number;
  totalOwned: number;
  /**
   * 这次同步清掉了多少款手机端手动点亮的皮肤。
   *
   * 可选:桌面端可能连到还没发版的后端,那时这个字段是 undefined。
   */
  clearedManual?: number;
  /**
   * 这次同步清掉了多少款「电脑上已经没有」的皮肤(全量对账时才有值)。
   *
   * 可选:同上 —— 老后端不带这个字段。
   */
  removedStale?: number;
}

export interface SyncOutcome {
  /** true = 被本地节流挡掉了,没打后端 */
  skipped: boolean;
  /** 最近一次成功同步的时刻(epoch ms) */
  lastSyncAt: number | null;
  /** 后端返回的计数;skipped 时为 null */
  result: SyncResult | null;
}

export interface CatalogSkin {
  id: number;
  skinId: number | null;
  heroId: number | null;
  heroName: string | null;
  name: string | null;
  nameEn: string | null;
  rarity: string | null;
  priceRp: number | null;
  splashUrl: string | null;
  iconUrl: string | null;
}

export interface SkinPool {
  code: string;
  name: string;
  count: number;
}

export interface CatalogResult {
  total: number;
  records: CatalogSkin[];
  /**
   * 响应里是否存在 `skinId` 这个 key。
   * false = 后端未升级,无法比对已拥有状态。
   */
  skinIdFieldPresent: boolean;
}

export interface OwnedSnapshot {
  /** 已同步到后端的已拥有总数(含目录未收录的) */
  totalOwnedCount: number;
  /** 已拥有的游戏内皮肤 ID 列表(t_skin.skin_id 口径,可能含目录没收录的) */
  ownedSkinIds: number[];
  /** 最近一次同步时刻(ISO 字符串);null = 从未同步过 */
  lastSyncAt: string | null;
}

function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  return ipcRenderer.invoke(channel, ...args) as Promise<T>;
}

const api = {
  /**
   * 检测游戏客户端。
   * deep = true 时允许扫盘找客户端(用户手点按钮时用);
   * 不传时是浅检测(界面挂载时的自动检查用)。
   */
  checkLcu: (deep?: boolean): Promise<LcuStatus> =>
    deep === true ? invoke('lcu:check-status', true) : invoke('lcu:check-status'),
  fetchSkins: (): Promise<FetchSkinsResult> => invoke('lcu:fetch-skins'),
  redeemCode: (code: string): Promise<AuthStatus> =>
    invoke('auth:login', { code }),
  logout: (): Promise<{ ok: true }> => invoke('auth:logout'),
  getAuthStatus: (): Promise<AuthStatus> => invoke('auth:get-status'),
  sync: (payload: SyncPayload): Promise<SyncOutcome> => invoke('backend:sync', payload),
  /**
   * 改绑 —— 绑错了 LOL 账号时换绑到另一个账号。
   * 破坏性操作:后端会清掉旧账号已同步的皮肤数据。
   */
  rebind: (payload: SyncPayload): Promise<SyncOutcome> => invoke('backend:rebind', payload),
  /** 当前绑的是哪个 LOL 账号 */
  getBindingInfo: (): Promise<BindingInfo> => invoke('backend:binding-info'),
  /** 个人海克斯藏品价值鉴定报告 */
  getCollectionReport: (): Promise<CollectionReport> => invoke('backend:collection-report'),
  fetchCatalog: (): Promise<CatalogResult> => invoke('catalog:fetch-all'),
  fetchMyOwned: (): Promise<OwnedSnapshot> => invoke('catalog:fetch-owned'),
  fetchSkinPools: (force?: boolean): Promise<SkinPool[]> =>
    force === true ? invoke('catalog:fetch-pools', true) : invoke('catalog:fetch-pools'),
  fetchPoolSkins: (poolCode: string, force?: boolean): Promise<CatalogSkin[]> =>
    force === true
      ? invoke('catalog:fetch-pool-skins', { poolCode, force: true })
      : invoke('catalog:fetch-pool-skins', poolCode),
  /** 打开 Chromium 开发者工具(开发者面板用) */
  openDevTools: (): Promise<{ ok: true }> => invoke('dev:open-devtools'),
  /** 把一段文本写进系统剪贴板(复制诊断信息 / 游戏ID 用) */
  copyText: (text: string): Promise<{ ok: true }> => invoke('dev:copy-text', text),

  // ---- 开发日志控制台 --------------------------------------------------------
  /**
   * 开始收主进程的日志,并把之前的历史捞回来。
   * afterSeq = 已经知道的最后一条序号,主进程只给更新的那些。
   */
  attachConsole: (afterSeq?: number): Promise<DevLogLine[]> =>
    invoke('dev:console-attach', afterSeq ?? 0),
  /** 停止收主进程的日志(控制台关掉时调) */
  detachConsole: (): Promise<{ ok: true }> => invoke('dev:console-detach'),
  /** 订阅主进程推来的日志,返回取消订阅的函数 */
  onDevLog: (cb: (line: DevLogLine) => void): (() => void) => {
    const listener = (_e: Electron.IpcRendererEvent, line: DevLogLine): void => {
      cb(line);
    };
    ipcRenderer.on(DEV_LOG_CHANNEL, listener);
    return () => {
      ipcRenderer.removeListener(DEV_LOG_CHANNEL, listener);
    };
  },

  // ---- 对局助手 ------------------------------------------------------------
  /** 取一次当前快照(同时会把主进程轮询器唤醒) */
  getMatchState: (): Promise<MatchSnapshot> => invoke('match:get-state'),
  /** 立刻重采一次 */
  refreshMatchState: (): Promise<MatchSnapshot> => invoke('match:refresh'),
  /** 取熟练度最高的 15 个英雄(本命英雄),同步时一起传给后端 */
  getTopChampions: (): Promise<TopChampion[]> => invoke('match:get-top-champions'),
  /** 读一份「段位 + 主玩位置」—— 同步时一起报给后端,后端靠它筛搭子 */
  getMatchProfile: (): Promise<MatchProfile> => invoke('match:get-profile'),
  /**
   * 查一个召唤师的资料(名字#标签 或 游戏 ID)。
   * 只有资料 —— 战绩在下面那个接口。
   */
  lookupPlayer: (query: string): Promise<PlayerLookup> =>
    invoke('match:lookup-player', { query }),
  /**
   * 查某个玩家的历史战绩(腾讯的对局服务)。
   * `puuid` 可以是**任何人**的 —— 客户端那层给不了别人的战绩。
   */
  fetchPlayerGames: (
    puuid: string,
    startIndex = 0,
    count = 20
  ): Promise<PlayerGamesSummary> =>
    invoke('match:fetch-player-games', { puuid, startIndex, count }),
  /** 最近一局的两队人(gameflow) */
  getOpponents: (): Promise<OpponentsSnapshot> => invoke('match:get-opponents'),
  /** 查询当前登录用户的 AI VIP 权限、今日配额与解锁进度 */
  getAiStatus: (): Promise<AiStatus | null> => invoke('match:get-ai-status'),
  /** 主进程里存着的上一份推荐(切页回来还能看到) */
  getRecommendation: (): Promise<RecommendationState> => invoke('match:get-recommendation'),
  /** 英雄名 → 编号 的对照表 —— 界面靠它把 AI 给的英雄名配上头像 */
  getChampionIndex: (): Promise<ChampionIndexEntry[]> => invoke('match:get-champion-index'),
  /** 装备名 → 编号 的对照表 —— 副窗口 AI 推荐靠它渲染 6 件核心装备图标流 */
  getItemIndex: (): Promise<ItemIndexEntry[]> => invoke('match:get-item-index'),
  /** 拿当前选人会话去生成推荐 */
  requestRecommendation: (): Promise<RecommendationState> => invoke('match:recommend'),
  getLlmStatus: (): Promise<LlmStatus> => invoke('llm:get-status'),
  setLlmApiKey: (apiKey: string): Promise<LlmStatus> => invoke('llm:set-key', { apiKey }),
  clearLlmApiKey: (): Promise<LlmStatus> => invoke('llm:clear-key'),
  /** 从副窗口唤醒主窗口并弹出 AI Key 配置对话框 */
  openLlmConfig: (): Promise<{ ok: true }> => invoke('llm:open-config'),
  /** 主窗口监听副窗口发来的「打开 AI Key 配置弹窗」请求 */
  onOpenLlmConfig: (cb: () => void): (() => void) => {
    const listener = (): void => {
      cb();
    };
    ipcRenderer.on(OPEN_LLM_CONFIG_CHANNEL, listener);
    return () => {
      ipcRenderer.removeListener(OPEN_LLM_CONFIG_CHANNEL, listener);
    };
  },

  // ---- 实用功能 ------------------------------------------------------------
  /** 自动接受对局的当前状态 */
  getAutoAccept: (): Promise<AutoAcceptState> => invoke('tools:get-auto-accept'),
  /** 开关自动接受对局 */
  setAutoAccept: (enabled: boolean): Promise<AutoAcceptState> =>
    invoke('tools:set-auto-accept', { enabled }),
  /** 设置接受前要等多久(秒) */
  setAutoAcceptDelay: (delaySeconds: number): Promise<AutoAcceptState> =>
    invoke('tools:set-auto-accept-delay', { delaySeconds }),
  /** 拉同大区的用户(找人双排) */
  fetchRegionUsers: (query?: RegionUsersQuery): Promise<RegionUsersResult> =>
    invoke('tools:fetch-region-users', query ?? {}),

  // ---- 开黑大厅 ------------------------------------------------------------
  /** 大厅当前状态(在线列表 / 聊天 / 连接状态)。 */
  getLobbyState: (): Promise<LobbyState> => invoke('lobby:get-state'),
  /** 「在大厅公开我的信息」开关。 */
  setLobbyPublic: (publicVisible: boolean): Promise<LobbyState> =>
    invoke('lobby:set-public', { publicVisible }),
  /** 在大厅里说一句话。 */
  sendLobbyMessage: (text: string): Promise<{ ok: boolean; message?: string }> =>
    invoke('lobby:send', { text }),
  /** 删除大厅单条留言（仅超级管理员）。 */
  deleteLobbyMessage: (messageId: number): Promise<{ ok: boolean; message?: string }> =>
    invoke('lobby:delete-message', { messageId }),
  /** 把一个人拉进房间;撞不到接口就降级成复制游戏ID。 */
  inviteLobbyPlayer: (nickname: string, gameId: string): Promise<LobbyInviteResult> =>
    invoke('lobby:invite', { nickname, gameId }),
  /**
   * 悬浮卡片:某个人近 10 场排位的档案。
   *
   * <p>走「最近战绩」那条路(腾讯的对局服务),跟「战绩查询」页同一套评分。
   * 需要游戏客户端开着 —— 腾讯的会话令牌是从客户端拿的。
   */
  getLobbyPlayerProfile: (query: { nickname: string; gameId: string }): Promise<LobbyPlayerProfile> =>
    invoke('lobby:player-profile', query),
  /** 订阅主进程推来的大厅状态,返回取消订阅的函数 */
  onLobbyState: (cb: (state: LobbyState) => void): (() => void) => {
    const listener = (_e: Electron.IpcRendererEvent, state: LobbyState): void => {
      cb(state);
    };
    ipcRenderer.on(LOBBY_EVENT_CHANNEL, listener);
    return () => {
      ipcRenderer.removeListener(LOBBY_EVENT_CHANNEL, listener);
    };
  },
  /** 从副窗口唤醒主窗口并跳转至开黑大厅 */
  openMainLobby: (): Promise<{ ok: true }> => invoke('lobby:open-main'),
  /** 主窗口监听副窗口发来的「前往开黑大厅」请求 */
  onOpenMainLobby: (cb: () => void): (() => void) => {
    const listener = (): void => {
      cb();
    };
    ipcRenderer.on(OPEN_LOBBY_CHANNEL, listener);
    return () => {
      ipcRenderer.removeListener(OPEN_LOBBY_CHANNEL, listener);
    };
  },
  /** 从副窗口唤醒主窗口并直接打开皮肤图鉴/评分弹窗 */
  openMainSkinReview: (): Promise<{ ok: true }> => invoke('sync:open-skin-review'),
  /** 主窗口监听副窗口发来的「写皮肤锐评」请求 */
  onOpenMainSkinReview: (cb: () => void): (() => void) => {
    const listener = (): void => {
      cb();
    };
    ipcRenderer.on(OPEN_SKIN_REVIEW_CHANNEL, listener);
    return () => {
      ipcRenderer.removeListener(OPEN_SKIN_REVIEW_CHANNEL, listener);
    };
  },

  // ---- 局末结算 & 副窗口 ----------------------------------------------------
  /** 取完整的那份结算;null = 还没打过一局 */
  getSettlement: (): Promise<SettlementView | null> => invoke('match:get-settlement'),
  /** 手动打开(或唤起)对局浮窗,可选指定初始标签页 */
  openSettlementWindow: (tab?: SecondaryWindowTab): Promise<{ ok: true }> =>
    tab ? invoke('settlement:open', tab) : invoke('settlement:open'),
  /** 关闭对局浮窗 */
  closeSettlementWindow: (): Promise<{ ok: true }> => invoke('settlement:close'),
  /** 取对局浮窗状态(置顶状态 + 当前标签页) */
  getSettlementWindowState: (): Promise<SettlementWindowState> =>
    invoke('settlement:get-window-state'),
  /** 同步渲染进程手动点击的标签页回主进程 */
  setSettlementActiveTab: (tab: SecondaryWindowTab): Promise<SettlementWindowState> =>
    invoke('settlement:set-tab', { tab }),
  /** 切换对局浮窗是否置顶 */
  setSettlementWindowPinned: (pinned: boolean): Promise<SettlementWindowState> =>
    invoke('settlement:set-pinned', { pinned }),
  /** 切换对局浮窗 Mini 悬浮球折叠态(56×56 ↔ 460×620) */
  setSettlementWindowCollapsed: (collapsed: boolean): Promise<SettlementWindowState> =>
    invoke('settlement:set-collapsed', { collapsed }),
  /** 拖拽 Mini 悬浮球时实时更新窗口位置 */
  moveSettlementOrb: (x: number, y: number): Promise<{ ok: true }> =>
    invoke('settlement:move-orb', { x, y }),
  /** 拖拽 Mini 悬浮球松手后吸附到最近边缘 */
  snapSettlementOrb: (): Promise<{ ok: true }> => invoke('settlement:snap-orb'),
  /** 订阅主进程要求副窗口切换标签页的事件 */
  onSecondaryWindowTab: (cb: (tab: SecondaryWindowTab) => void): (() => void) => {
    const listener = (_e: Electron.IpcRendererEvent, tab: SecondaryWindowTab): void => {
      cb(tab);
    };
    ipcRenderer.on(SECONDARY_WINDOW_TAB_CHANNEL, listener);
    return () => {
      ipcRenderer.removeListener(SECONDARY_WINDOW_TAB_CHANNEL, listener);
    };
  },
  /** 订阅主进程要求副窗口切换折叠态(悬浮球 ↔ 完整卡片)的事件 */
  onSecondaryWindowCollapsed: (cb: (collapsed: boolean) => void): (() => void) => {
    const listener = (_e: Electron.IpcRendererEvent, collapsed: boolean): void => {
      cb(collapsed);
    };
    ipcRenderer.on(SECONDARY_WINDOW_COLLAPSED_CHANNEL, listener);
    return () => {
      ipcRenderer.removeListener(SECONDARY_WINDOW_COLLAPSED_CHANNEL, listener);
    };
  },

  // ---- 选人选皮推荐 --------------------------------------------------------
  /** 取当前英雄的已拥有皮肤评分榜快照 */
  getSkinPickerState: (): Promise<SkinPickerSnapshot> => invoke('skin-picker:get-state'),
  /** 刷新当前英雄的已拥有皮肤与评分 */
  refreshSkinPicker: (): Promise<SkinPickerSnapshot> => invoke('skin-picker:refresh'),
  /** 一键给客户端装备指定皮肤 */
  equipSkin: (riotSkinId: number): Promise<EquipSkinResult> =>
    invoke('skin-picker:equip', { riotSkinId }),
  /** 取选皮推荐偏好 */
  getSkinPickerPrefs: (): Promise<SkinPickerPrefs> => invoke('skin-picker:get-prefs'),
  /** 写选皮推荐偏好 */
  setSkinPickerPrefs: (prefs: Partial<SkinPickerPrefs>): Promise<SkinPickerPrefs> =>
    invoke('skin-picker:set-prefs', prefs),
  /** 订阅主进程推来的选皮推荐快照 */
  onSkinPickerState: (cb: (snapshot: SkinPickerSnapshot) => void): (() => void) => {
    const listener = (_e: Electron.IpcRendererEvent, snapshot: SkinPickerSnapshot): void => {
      cb(snapshot);
    };
    ipcRenderer.on(SKIN_PICKER_CHANNEL, listener);
    return () => {
      ipcRenderer.removeListener(SKIN_PICKER_CHANNEL, listener);
    };
  },
  /** 提交皮肤评分 */
  submitRating: (payload: {
    skinId: number;
    handFeel: number;
    artwork: number;
    model: number;
    mockery: number;
    /** 评价文字;空 = 只打星 */
    content?: string;
  }): Promise<{
    ok: true;
    stats: SkinRatingStats | null;
    /** 后端实际存下来的评价文字;null = 没写上 */
    savedContent: string | null;
  }> => invoke('rating:submit', payload),
  /** 我打过的全部评分(一次拉完,按站内皮肤 id 建索引) */
  fetchMyRatings: (): Promise<MySkinRating[]> => invoke('rating:my-list'),
  /** 某款皮肤的聚合评分;null = 还没人打过分 */
  fetchSkinRatingStats: (skinId: number): Promise<SkinRatingStats | null> =>
    invoke('rating:skin-stats', skinId),
  /** 订阅主进程推来的局末结算,返回取消订阅的函数 */
  onSettlement: (cb: (settlement: LocalSettlement) => void): (() => void) => {
    const listener = (_e: Electron.IpcRendererEvent, settlement: LocalSettlement): void => {
      cb(settlement);
    };
    ipcRenderer.on(SETTLEMENT_CHANNEL, listener);
    return () => {
      ipcRenderer.removeListener(SETTLEMENT_CHANNEL, listener);
    };
  },

  /** 订阅主进程推来的对局快照,返回取消订阅的函数 */
  onMatchState: (cb: (snapshot: MatchSnapshot) => void): (() => void) => {
    const listener = (_e: Electron.IpcRendererEvent, snapshot: MatchSnapshot): void => {
      cb(snapshot);
    };
    ipcRenderer.on(MATCH_STATE_CHANNEL, listener);
    return () => {
      ipcRenderer.removeListener(MATCH_STATE_CHANNEL, listener);
    };
  },

  // ---- 对局双方阵容 AI 分析（方案 A：官方代理网关 + 自定义 Key 兜底） --------
  /** 读取主进程缓存的本局 AI 双方阵容分析结果 */
  getCompAnalysis: (): Promise<CompAnalysisState> => invoke('match:get-comp-analysis'),
  /** 触发 AI 分析敌我双方前/中/后期节奏与胜率波动曲线 */
  analyzeComp: (
    payload: CompAnalysisRequest & { force?: boolean }
  ): Promise<CompAnalysisState> => invoke('match:analyze-comp', payload),

  // ---- OP.GG 风格英雄攻略 ---------------------------------------------------
  /** 获取全量英雄搜索清单（离线/未开客户端也可用） */
  getGuideChampions: (): Promise<GuideChampionOption[]> => invoke('guide:get-champions'),
  /** 获取当前版本各分路英雄强度排行（T1~T5 / 胜率 / 登场率 / 禁用率） */
  getGuideTierList: (): Promise<GuideTierListResult> => invoke('guide:get-tier-list'),
  /** 获取 5 大符文树结构 + 3×3 属性碎片 + 全部中文提示 */
  getRuneCatalog: (): Promise<RuneCatalog> => invoke('guide:get-rune-catalog'),
  /** 获取指定英雄当前版本的完整分路攻略数据 */
  getChampionGuide: (payload: {
    championId: number;
    preferredRole?: string;
    isAram?: boolean;
  }): Promise<ChampionGuideResult> => invoke('guide:get-champion', payload),
  /** 一键将推荐符文页写入 LCU 客户端并设为当前页 */
  applyGuideRunes: (payload: ApplyRunePagePayload): Promise<ApplyRunePageResult> =>
    invoke('guide:apply-runes', payload),
  /** 选人阶段一键更换召唤师技能（保留闪现 D/F 习惯） */
  applyGuideSpells: (payload: ApplySpellsPayload): Promise<ApplySpellsResult> =>
    invoke('guide:apply-spells', payload),
  /** 向当前选人房队聊发送战前分析/赢法建议（走 LCU 本地聊天接口） */
  sendChampSelectChat: (
    message: string
  ): Promise<{ ok: boolean; sentCount?: number; error?: string }> =>
    invoke('champ-select:send-chat', { message }),

  // ---- 局内零风险快捷发言（全局热键写剪贴板） ------------------------------
  /** 读取局内快捷发言状态与配置 */
  getInGameQuickChatState: (): Promise<InGameQuickChatState> =>
    invoke('in-game-quick-chat:get-state'),
  /** 保存局内快捷发言配置并重新注册热键 */
  updateInGameQuickChatConfig: (config: InGameQuickChatConfig): Promise<InGameQuickChatState> =>
    invoke('in-game-quick-chat:update-config', config),
  /** 恢复内置默认局内话术（保留开关状态） */
  resetInGameQuickChat: (): Promise<InGameQuickChatState> =>
    invoke('in-game-quick-chat:reset'),
  /** 立即将指定槽位话术写入剪贴板 */
  copyInGameQuickChatSlot: (
    slotId: string
  ): Promise<{ ok: boolean; state: InGameQuickChatState; error?: string }> =>
    invoke('in-game-quick-chat:copy-slot', { slotId }),
  /** 记录敌方指定分路交闪并复制全部未到期闪现时间戳 */
  recordEnemyFlash: (
    role: FlashRoleKey
  ): Promise<{ ok: boolean; text?: string; state: InGameQuickChatState; error?: string }> =>
    invoke('in-game-quick-chat:record-flash', { role }),
  /** 重新复制全部尚未转好的敌方闪现时间戳 */
  copyAllEnemyFlash: (): Promise<{
    ok: boolean;
    text?: string;
    state: InGameQuickChatState;
    error?: string;
  }> => invoke('in-game-quick-chat:copy-all-flash'),
  /** 清空单个分路或全部敌方闪现计时 */
  clearEnemyFlash: (role?: FlashRoleKey): Promise<InGameQuickChatState> =>
    invoke('in-game-quick-chat:clear-flash', role ? { role } : {}),
  /** 订阅主进程推来的局内快捷发言状态（含热键复制反馈） */
  onInGameQuickChatState: (cb: (state: InGameQuickChatState) => void): (() => void) => {
    const listener = (_e: Electron.IpcRendererEvent, state: InGameQuickChatState): void => {
      cb(state);
    };
    ipcRenderer.on(IN_GAME_QUICK_CHAT_CHANNEL, listener);
    return () => {
      ipcRenderer.removeListener(IN_GAME_QUICK_CHAT_CHANNEL, listener);
    };
  },

  // ---- 攻略资讯 ------------------------------------------------------------
  getForumPosts: (payload?: {
    page?: number;
    size?: number;
    category?: string;
  }): Promise<ForumPostPage> => invoke('forum:list', payload ?? {}),
  getForumPostDetail: (id: number): Promise<ForumPostDetail | null> =>
    invoke('forum:detail', { id }),
  getForumComments: (postId: number): Promise<ForumComment[]> =>
    invoke('forum:comments', { postId }),
  createForumComment: (payload: {
    postId: number;
    content: string;
    parentId?: number | null;
  }): Promise<ForumComment> => invoke('forum:create-comment', payload),
  deleteForumComment: (commentId: number): Promise<{ ok: true }> =>
    invoke('forum:delete-comment', { commentId }),
  getForumVote: (postId: number): Promise<ForumVoteState> =>
    invoke('forum:get-vote', { postId }),
  submitForumVote: (postId: number, optionKey: string): Promise<ForumVoteState> =>
    invoke('forum:submit-vote', { postId, optionKey })
};

contextBridge.exposeInMainWorld('api', api);

export type ExposedApi = typeof api;
