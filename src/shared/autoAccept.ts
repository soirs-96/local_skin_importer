/**
 * 自动接受对局 —— 主进程和界面共用的类型与判定逻辑。
 *
 * 「现在该不该点接受」是纯判定:给它阶段和选人名单,它给一个动作。
 * 放在 shared 里是为了能直接单测 —— 不必起一个真的客户端。
 *
 * 判定口径(**宁可不做,也不乱做**):
 *   - 匹配成功后的「接受对局」弹窗 = ready check,阶段是 `ReadyCheck`;
 *   - 选人阶段的「确认」= champ select,阶段是 `ChampSelect`,
 *     但**必须先锁定自己的英雄** —— 没锁定就点,客户端不会认。
 */

/** 界面上显示的状态。 */
export type AutoAcceptStatus = 'off' | 'waiting' | 'countdown' | 'acting' | 'accepted' | 'error';

/**
 * 接受前要等多久(秒)。
 *
 * 不等的话一进选人就被点掉了 —— 用户连反应时间都没有。
 * 延时期间改主意还来得及:换英雄会让倒计时重新开始。
 */
export const DEFAULT_ACCEPT_DELAY_SECONDS = 5;

/** 界面上的延时选项 —— 固定几档,不用手输。 */
export const ACCEPT_DELAY_OPTIONS: number[] = [0, 3, 5, 10, 15];

export interface AutoAcceptState {
  /** 总开关。关掉就什么都不做。 */
  enabled: boolean;
  status: AutoAcceptStatus;
  /** 本次运行已经接受的次数。 */
  acceptedCount: number;
  /** 最近一次接受的时刻(epoch ms);null = 还没接受过。 */
  lastAcceptedAt: number | null;
  /** 最近一次失败的原因 —— 给用户看,不是给开发者看。 */
  lastError: string | null;
  /** 客户端当前阶段(原始值,比如 ChampSelect)。 */
  phase: string;
  /** 实际用通的端点 —— 知道了就不用每次挨个试。 */
  endpoint: string | null;
  /** 客户端连上了没。 */
  clientConnected: boolean;
  /** 接受前要等多久(秒)。 */
  delaySeconds: number;
  /** 倒计时起算的时刻(epoch ms);null = 现在没在倒计时。 */
  pendingAt: number | null;
}

/**
 * 还剩几秒。
 *
 * 主进程只给起算时刻,剩余秒数由界面自己按当前时间算 ——
 * 否则界面每秒轮询一次,倒计时会一跳一跳的。
 */
export function countdownRemaining(
  pendingAt: number | null,
  delaySeconds: number,
  now: number
): number {
  if (!pendingAt) return 0;
  const left = Math.ceil((pendingAt + delaySeconds * 1000 - now) / 1000);
  return left > 0 ? left : 0;
}

/** 现在要做什么。 */
export type AcceptAction = 'none' | 'ready-check' | 'champ-select';

/** 选人名单里的一个人(只取认人需要的字段)。 */
export interface AcceptProbeMember {
  cellId: number;
  puuid: string;
  championId: number;
}

export interface AcceptProbe {
  /** gameflow 的阶段。 */
  phase: string;
  /** 选人会话里的本地玩家格位(-1 = 客户端没给)。 */
  localPlayerCellId: number;
  /** 我自己的 puuid —— 格位缺失时用它认人。 */
  myPuuid: string;
  /** 我方名单。 */
  myTeam: AcceptProbeMember[];
  /**
   * 选人会话里是否确实存在 `accept` 类动作。
   * 明确为 false 时(普通排位/大乱斗等无选人确认按钮的模式)不再白发 accept 请求导致报错。
   */
  hasAcceptAction?: boolean;
}

/**
 * 名单里哪个人是我。
 *
 * 两个认法:格位(localPlayerCellId,最准)和 puuid(唯一,老客户端不给格位时用)。
 * 两个都认不出就返回 null —— **宁可不做也不认错人**。
 */
export function findMyMember(probe: AcceptProbe): AcceptProbeMember | null {
  const cellId = probe.localPlayerCellId;
  if (cellId >= 0) {
    const byCell = probe.myTeam.find((m) => m.cellId === cellId);
    if (byCell) return byCell;
  }
  if (probe.myPuuid) {
    const byPuuid = probe.myTeam.find((m) => Boolean(m.puuid) && m.puuid === probe.myPuuid);
    if (byPuuid) return byPuuid;
  }
  return null;
}

/**
 * 该不该现在去点「接受」。
 *
 * `none` 有好几种含义(不在对局里 / 没锁定英雄 / 认不出自己),
 * 上层只关心「现在不动」。
 */
export function decideAccept(probe: AcceptProbe): AcceptAction {
  if (probe.phase === 'ReadyCheck') return 'ready-check';
  if (probe.phase !== 'ChampSelect') return 'none';
  if (probe.hasAcceptAction === false) return 'none';

  const me = findMyMember(probe);
  if (!me) return 'none';
  // 没锁定英雄 —— 客户端的确认按钮是灰的,点了也没用。
  if (me.championId <= 0) return 'none';
  return 'champ-select';
}

/** 界面上的状态文案。 */
export function statusLabel(status: AutoAcceptStatus): string {
  switch (status) {
    case 'off':
      return '未开启';
    case 'waiting':
      return '等待对局';
    case 'countdown':
      return '即将接受';
    case 'acting':
      return '正在接受';
    case 'accepted':
      return '已接受';
    case 'error':
      return '出错了';
    default:
      return '未开启';
  }
}

/** 阶段的中文名(客户端给的是英文)。 */
export function phaseLabel(phase: string): string {
  switch (phase) {
    case 'None':
      return '未进入';
    case 'Lobby':
      return '大厅';
    case 'Matchmaking':
      return '匹配中';
    case 'ReadyCheck':
      return '等待接受';
    case 'ChampSelect':
      return '英雄选择';
    case 'GameStart':
      return '游戏即将开始';
    case 'InProgress':
      return '对局进行中';
    case 'WaitingForStats':
      return '结算中';
    case 'PreEndOfGame':
      return '结算中';
    case 'EndOfGame':
      return '已结束';
    default:
      return phase || '未进入';
  }
}
