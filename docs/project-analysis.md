# LOL 皮肤助手（`local_skin_importer`）项目分析报告

> 分析对象：`E:\frontend_code\local_skin_importer`（包名 `lol-skin-local-importer`，当前版本 `0.53.0`）  
> 文档定位：涵盖项目定位、系统架构、全量业务模块、端到端数据流、IPC/持久化清单与工程质量评估。

---

## 一、项目概述与产品定位

**LOL 皮肤助手**是一款面向 **Windows 64 位国服英雄联盟玩家** 的 Electron 桌面伴侣应用，与「**LOL皮肤鉴赏**」微信小程序形成双端闭环：

- **小程序端负责内容与社区**：全量皮肤图鉴、官方分级、皮肤原画、四维评分与社区点评、个人收藏册进度展示。
- **桌面端负责本机数据桥梁与对局伴侣**：
  1. **皮肤库存同步**：直接连接本机国服英雄联盟客户端（LCU），精准采集玩家已拥有的全部皮肤（含已下架绝版皮肤）、本命英雄熟练度、段位、主玩位置及大区信息，同步至后端供小程序展示。
  2. **对局伴侣副窗口**：围绕单局游戏的完整生命周期提供轻量浮窗——**选人锁定英雄**时自动弹出当前英雄已拥有皮肤的评分排行并支持一键换皮/自动装备最高分；**进入对局**时自动收起释放资源；**对局结束**时自动弹出本局所用皮肤的四维评分与点评入口。
  3. **对局助手与战绩查询**：提供选人阶段 AI 阵容/天赋/出装推荐（DeepSeek）、实时段位/熟练度/战绩面板、直连腾讯 Ledge 网关查询任意召唤师历史对局并计算分位置表现分。
  4. **实用工具与开黑大厅**：支持自动接受对局（含自定义延时）、同大区双排搭子筛选、以及基于 WebSocket 的实时开黑大厅（在线状态、大厅聊天、悬浮战绩档案、一键拉人进房）。

---

## 二、技术栈与整体架构

### 2.1 技术栈总览

| 层次 | 选型 | 说明 |
|---|---|---|
| 桌面容器 | Electron `39.8.10` + `electron-vite` `3.1.0` | 主进程 / Preload / 渲染进程三端分离构建 |
| 前端框架 | Vue `3.5` + Vue Router `4.6`（Hash 模式）+ Pinia `3.0` | 组件化视图、全局状态管理与路由鉴权守卫 |
| UI 组件与主题 | Element Plus `2.14` + 自研海克斯科技主题（`hextech.css`） | 支持日间/夜间双主题与多窗口实时同步 |
| 网络与实时通信 | `axios` `1.7`、`ws` `8.21` | 本机 LCU HTTPS/WS、腾讯 Ledge 网关、自建 REST/WS、DeepSeek API |
| 语言与编码 | TypeScript `5.9`、`iconv-lite` | 严格类型校验（Node + Web 分离配置），修复 Windows 终端中文编码 |
| 质量与打包 | Vitest `3.2`、`@vue/test-utils`、ESLint 9、Prettier、`electron-builder` 26 | 69 个测试文件 / 977 条单测，NSIS Windows x64 安装包（含防杀软锁文件补丁） |

### 2.2 系统架构图

```mermaid
flowchart TB
    subgraph Renderer["渲染进程 (Sandboxed Chromium · Vue 3 + Element Plus)"]
        MainUI["主窗口 (App.vue) - 皮肤同步 / 对局助手 / 战绩查询 / 实用功能 / 开黑大厅"]
        SubUI["对局伴侣副窗口 (/settlement) - 无边框置顶卡片：选皮推荐 & 局末打分"]
    end

    Preload["Preload 安全桥 (src/preload/index.ts) - contextIsolation + sandbox + window.api"]

    subgraph Main["Electron 主进程 (src/main/)"]
        IPC["IPC 路由中枢 (ipc.ts · 49 个通道)"]
        LCU["LCU 探测与通信层 (lcu/) - 多通道发现 → 实测裁决 → HTTPS"]
        Poller["对局状态引擎 (match/poller.ts) - LCU WS 加速 + 2s 轮询 + 局末识别"]
        Picker["选皮推荐服务 (match/skinPicker.ts)"]
        SubMgr["副窗口生命周期管理 (settlementWindow.ts)"]
        SyncMod["同步 / 鉴权 / 评分 / 图鉴 (auth / owned / backend / catalog / rating)"]
        ToolsMod["自动接受 / 后台查战绩执行器 / AI 推荐 (autoAccept / matchTaskRunner / recommender)"]
        LobbyMod["开黑大厅编排 (lobby/service.ts)"]
    end

    subgraph External["外部与本机依赖"]
        GameLCU["本机国服 LOL 客户端 (LCU 127.0.0.1 · HTTPS + WebSocket)"]
        Live2999["本机 Live Client Data (127.0.0.1:2999)"]
        Ledge["腾讯对局服务 Ledge 网关 (tj101-sgp.lol.qq.com:21019)"]
        Backend["自建后端服务 (lol-skin-api · REST API + Lobby WS)"]
        LLM["DeepSeek API (deepseek-chat)"]
    end

    MainUI <--> Preload
    SubUI <--> Preload
    Preload <--> IPC

    IPC --> LCU & Poller & Picker & SubMgr & SyncMod & ToolsMod & LobbyMod
    Poller --> Picker & SubMgr
    LCU <--> GameLCU
    Poller <--> GameLCU & Live2999 & Ledge
    Picker <--> GameLCU & Backend
    SyncMod <--> Backend
    ToolsMod <--> GameLCU & Backend & LLM
    LobbyMod <--> GameLCU & Backend
```

### 2.3 目录与代码分层

```text
local_skin_importer/
├── src/
│   ├── main/                 # Electron 主进程（业务逻辑核心）
│   │   ├── index.ts          # 启动入口：注册自定义协议、控制台桥、IPC、后台常驻服务与主窗口
│   │   ├── ipc.ts            # 集中注册全部 49 个 ipcMain.handle 与事件推送广播
│   │   ├── settlementWindow.ts # 副窗口管理器（定位、置顶、双标签、对局中自动隐藏）
│   │   ├── auth.ts / backend.ts / catalog.ts / owned.ts / rating.ts / regionUsers.ts / llm.ts
│   │   ├── lcu/              # LCU 客户端多通道探测、实测裁决、HTTP 封装与大区识别
│   │   ├── match/            # 对局轮询、LCU WS、选人/选皮、战绩/Ledge、AI 推荐、自动接受、结算
│   │   └── lobby/            # 开黑大厅 WS 客户端、HTTP 降级、拉房邀请、悬浮档案
│   ├── preload/index.ts      # contextBridge 暴露 window.api，严格隔离 Node 权限
│   ├── renderer/src/         # Vue 3 前端界面
│   │   ├── views/            # Login / Sync / Match / Players / Tools / Lobby / SettlementWindow
│   │   ├── components/       # 皮肤图鉴/卡片/详情/评分弹窗、大厅卡片、对局各子卡片、调试控制台
│   │   ├── composables/      # 图鉴筛选虚拟列表、评分、自动接受、主题同步、控制台采集
│   │   ├── stores/           # Pinia 状态（auth / console / dev / log）
│   │   └── styles/hextech.css # 海克斯深浅双主题 CSS 变量体系
│   └── shared/               # 零 Electron/Node 依赖的跨进程共享类型、通道常量与纯算法
├── scripts/                  # LCU 探测抓包脚本 + NSIS 卸载器文件锁自愈补丁
└── docs/superpowers/         # 各阶段功能设计规格书（specs/）与实现计划（plans/）
```

---

## 三、核心业务模块与流程详解

### 3.1 账号认证与安全体系

- **核心文件**：`src/main/auth.ts`、`src/renderer/src/views/Login.vue`、`src/renderer/src/router/index.ts`
- **业务流程**：
  1. 用户在微信小程序「LOL皮肤鉴赏 → 我的 → 获取桌面同步码」生成 **6 位一次性数字同步码**（5 分钟有效、30 秒冷却、单 IP 连续输错 5 次锁 10 分钟）。
  2. 桌面端调用 `POST /api/sync-code/redeem-desktop` 兑换 **30 天有效期的桌面端 JWT Token**。
  3. 主进程通过 Electron `safeStorage`（底层调用 Windows DPAPI）加密后落盘至 `userData/auth.bin`；若系统加密不可用则拒绝明文落盘。
  4. 启动与路由守卫校验登录态时，主进程解析 JWT `exp` 与 `userId`：若已过期或任意接口返回 `401`，立即清理本地失效凭证并引导重新登录。
  5. **鉴权隔离设计**：后端区分桌面端 Token（需接口标注 `@AllowsDesktopToken`）与公开匿名接口——例如皮肤目录查询 `GET /api/skins/list` 必须匿名访问，评分接口则必须携带桌面端 `Bearer Token`。

---

### 3.2 国服 LCU 客户端探测与连接

- **核心文件**：`src/main/lcu/`（`types.ts`、`parse.ts`、`channels.ts`、`scan.ts`、`credentials.ts`、`client.ts`、`gameZone.ts`）
- **设计亮点**：采用「**分层候选发现 → 端口探活与 HTTP 实测 → 结构化裁决**」三段式管线，并强制设置 `axios({ proxy: false })` 防止本机代理软件劫持 `127.0.0.1` 回环请求。
- **候选发现优先级**（生成器短路执行，命中即止）：
  1. **内存凭据缓存**（60 秒 TTL）；
  2. **系统进程命令行**（查询 `LeagueClientUx.exe` / `LeagueClient.exe` 启动参数提取 `--app-port` 与 `--remoting-auth-token`）；
  3. **常见路径与路径缓存的 `lockfile`**（优先国服 WeGame 安装路径，识别国际服 `Riot Games` 目录）；
  4. **全盘扫描 `lockfile`**（仅在用户手动触发「深检测」时启用，避免自动检查扫盘卡顿）。
- **结构化失败诊断**：输出明确失败分类码（如 `client-not-running`、`client-starting`、`stale-credentials`、`not-cn-client`、`port-occupied`、`process-query-failed`）和面向用户的中文结论，同时在开发者面板保留每条通道明细。

---

### 3.3 皮肤库存同步、图鉴总览与账号改绑

- **核心文件**：`src/main/owned.ts`、`src/main/catalog.ts`、`src/main/backend.ts`、`src/main/syncState.ts`、`src/renderer/src/views/Sync.vue`
- **业务流程**：

```mermaid
sequenceDiagram
    participant UI as 皮肤同步页 (Sync.vue)
    participant Main as 主进程 (owned / backend)
    participant LCU as 本机 LOL 客户端
    participant API as 自建后端 (lol-skin-api)

    UI->>Main: 触发读取（启动自动 / 手动点击）
    par 并行读取本机身份与库存
        Main->>LCU: GET /lol-summoner/v1/current-summoner
        Main->>LCU: GET /lol-inventory/v2/inventory/CHAMPION_SKIN
        Main->>LCU: 读取大区编号 (gameZone)
        Main->>API: GET /api/skins/list (匿名拉取站内目录)
    end
    Note over Main: 口径：库存 ∩ 站内目录，剔除默认皮/炫彩/变体；库存不可用时降级商城目录
    Main-->>UI: 返回 ownedSkinIds + 数据来源标记(inventory/store)
    UI->>Main: 附带拉取本命英雄(Top 15) + 段位与主玩位置
    UI->>Main: backend:sync（本地节流：自动 60s / 手动 10s）
    Main->>API: POST /api/skins/sync-user-skins（网络错误最多重试 3 次）
    alt 正常同步 (200)
        API-->>Main: { added, updated, totalOwned }
        Main-->>UI: 更新上次同步时间与统计卡片
    else 账号冲突 (409 PUID_MISMATCH)
        API-->>Main: 409 已绑定其他 LOL 账号
        Main-->>UI: 标记 PUID_MISMATCH_MARKER → 引导确认改绑
        UI->>Main: backend:rebind（POST 换绑，清空旧号皮肤并全量写入新号）
    end
```

- **桌面端皮肤图鉴与打分**：内置图鉴浏览弹窗（`SkinOverviewDialog.vue`），支持按英雄、官方分级、关键词、已拥有/未拥有筛选，采用虚拟滚动渲染上万条皮肤，支持直接查看皮肤详情和提交/修改个人四维评分。

---

### 3.4 对局全生命周期感知引擎

- **核心文件**：`src/main/match/poller.ts`、`src/main/match/lcuWs.ts`、`src/main/match/liveClient.ts`、`src/main/match/usedSkin.ts`
- **双通道驱动**：
  - **高速通道（LCU WebSocket）**：监听客户端事件流，阶段变更、选人变化、段位更新第一时间触发采集；
  - **兜底通道（2 秒定时轮询）**：优先探测 Live Client Data（`127.0.0.1:2999`）判定是否在局内（`in_game`），否则访问 LCU 判定 `champ_select` / `lobby` / `idle`。
- **本局皮肤五级识别链（`usedSkin.ts`）**：针对国服客户端各阶段字段缺失与局末会话秒清的痛点，建立优先级降级识别策略：
  1. 局中提前缓存的 `gameflow.playerChampionSelections`（国服最准确，且支持炫彩识别与底图皮肤映射）；
  2. 选人会话缓存的 `skinId` / `selectedSkinId`（经皮肤清单消歧）；
  3. 局末 `gameflow` 队伍条目；
  4. `match history` 对局参与者记录；
  5. Live Client `allPlayers[].skin` 英文资源名兜底；若仍未认出且确认英雄编号，退到该英雄默认皮肤并在界面明示。
- **局末结算两段式推送**：
  1. **即时段**：`gameflow` 进入 `PreEndOfGame / EndOfGame / PostGame` 边沿时，立刻携带本地事实（英雄、皮肤、2999 最后一帧 KDA）推送结算，零等待弹窗；
  2. **补齐段**：局末 15 秒后轮询战绩记录，补全胜负、分路位置与时长后推送同 `key` 刷新，界面**就地更新而不重置玩家正在写的评价**。

---

### 3.5 对局伴侣副窗口（选皮推荐 + 局末打分 + 对局自动隐藏）

- **核心文件**：`src/main/settlementWindow.ts`、`src/main/match/skinPicker.ts`、`src/main/skinPickerState.ts`、`src/renderer/src/views/SettlementWindow.vue`、`src/renderer/src/components/match/SkinPickerPanel.vue`、`src/renderer/src/components/match/SkinRatingPanel.vue`
- **窗口形态**：独立于主窗口的轻量无边框海克斯卡片窗（`460×620`，默认右下角工作区、默认置顶可切换、自定义可拖拽顶栏、支持 `Esc` 关闭与日夜间主题实时同步，主窗口关闭时自动连带销毁）。
- **完整生命周期状态流转**：

```mermaid
stateDiagram-v2
    [*] --> Hidden: 应用启动 / 大厅空闲
    Hidden --> SkinPicker: 选人锁定英雄 (showInactive 不抢焦点弹出「选皮推荐」)
    SkinPicker --> SkinPicker: 切换英雄或一键装备皮肤 (PATCH my-selection)
    SkinPicker --> Hidden: 离开选人进加载页或秒退回大厅 (自动关闭释放进程)
    Hidden --> Hidden: 对局进行中 (in_game 不遮挡画面、零额外渲染内存)
    Hidden --> Settlement: 对局结束自动弹出「局末打分」(含 30s 防 2999 残留保护)
    Settlement --> Settlement: 同局战绩补齐就地刷新 / 下一局结束顶部提示切换
    Settlement --> Hidden: 提交评分 / 稍后再评 / 手动关闭
    Hidden --> ManualOpen: 主窗口侧边栏点「对局浮窗」手动查看
    ManualOpen --> Hidden: 手动关闭 / 进入新一局对局自动收起
```

- **Tab 1 · 选皮推荐（`SkinPickerPanel`）**：
  - 优先读取本机 LCU `/lol-champ-select/v1/skin-carousel-skins` 获取当前英雄已拥有皮肤（自动涵盖大乱斗体验/活动解锁皮肤并过滤炫彩，失败时降级走 5 分钟缓存库存）；
  - 结合主进程 10 分钟缓存目录（`fetchCatalogSkinsByChampion`）与批量评分接口（`GET /api/ratings/skin-stats?skinIds=...`），按**社区综合评分降序**（同分按人数，无评分排后）标出「最高推荐」款；
  - 展示 10 分制综合分、评级档位、四维均分及「我评 X.X」，支持**一键装备**至客户端，并提供持久化的 **「锁定英雄自动装备最高分」** 开关（单次选人每英雄仅自动执行一次，不覆盖用户手动切换）。
- **Tab 2 · 局末打分（`SkinRatingPanel`）**：
  - 与小程序严格对齐评分口径：后端存 `1~5` 整数星，界面展示通过 `toTen` 换算为 **10 分制**，映射到 5 档段位（`≥9.0 夯`、`≥8.0 顶级`、`≥6.5 人上人`、`≥5.0 NPC`、`<5.0 拉完了`）；
  - 支持四维打星（**手感巅峰、原画天花板、局部模型、嘲讽拉满**）与 500 字评价提交，提交后自动失效本地个人评分缓存。

---

### 3.6 对局助手与 AI 选人推荐

- **核心文件**：`src/renderer/src/views/Match.vue`、`src/main/match/champSelect.ts`、`src/main/match/recommender.ts`、`src/main/match/recommendationService.ts`、`src/main/llm.ts`
- **业务流程**：
  1. 选人阶段串行补全我方五人资料（昵称、等级、头像、段位——刻意串行防止挤爆本机 LCU 单连接回环口），展示双方英雄与禁用列表。
  2. 用户配置个人 **DeepSeek API Key**（经 `safeStorage` 加密持久化，模型固定 `deepseek-chat`）后，选人且确定位置时可一键请求 AI 推荐。
  3. 后端提示词强制要求严格输出五个固定二级标题（`## 主推英雄`、`## 备选英雄`、`## 核心天赋`、`## 出装思路`、`## 思路说明`），前端结合英雄名→ID 对照表配齐头像；若模型输出不合规或异常，自动降级为结构化双方阵容清单。
  4. 页面同时展示实时段位（兼容 WS 兜底段位）、最近 20 局战绩、以及按官方熟练度点数 / 近 20 局胜率排序的英雄熟练度列表。

---

### 3.7 战绩查询、玩家表现评分引擎与远程任务执行器

- **核心文件**：`src/main/match/playerLookup.ts`、`src/main/match/tencentLedge.ts`、`src/main/match/matchTaskRunner.ts`、`src/shared/scoring.ts`、`src/renderer/src/views/Players.vue`
- **核心能力**：
  1. **任意玩家查资料 + 查战绩**：
     - 资料秒回：通过本机 LCU 按 `名字#标签` 或游戏 ID 搜索召唤师资料（等级、头像、各队列段位、PUUID）；
     - 突破国服限制查历史战绩：国服 LCU 裁剪了他人战绩路由，桌面端从本机 LCU 提取短效 `league-session-token`（缓存 5 分钟并合并并发请求），直连腾讯 Ledge 网关 `https://tj101-sgp.lol.qq.com:21019/match-history-query/v1/products/lol/player/{puuid}/SUMMARY`，一次拉取任意玩家最近 20 局含十人全量明细的数据（完全本地直连，不经自建服务器）。
  2. **排位表现评分引擎（`src/shared/scoring.ts`）**：
     - 仅对召唤师峡谷排位队列（`400 / 420 / 440`）计算；
     - 依据角色任务道具与分路识别位置（`MID / JUNGLE / ADC / TOP / SUPPORT`），采用「**按位置基准值归一化 + 对数曲线映射（0~10 分）+ 同场十人对比**」口径，综合参团率（KP）、经济份额、伤害份额与 KDA 四个维度客观评价玩家发挥，并标出相对同场均值的差值。
  3. **当前对局双方十人透视**：展示 `gameflow` 中的敌我双方十人，支持一键点击查资料与全队评分汇总（`useRosterScores.ts`）。
  4. **后台战绩查询执行器（`matchTaskRunner.ts`）**：应用启动后每 5 秒轮询后端领取来自管理后台/小程序的远程战绩查询任务，在本机利用客户端会话令牌查完后回传结果，充当分布式查询节点。

---

### 3.8 实用功能（自动接受对局 + 同大区搭子匹配）

- **核心文件**：`src/main/match/autoAccept.ts`、`src/main/autoAcceptState.ts`、`src/main/regionUsers.ts`、`src/renderer/src/views/Tools.vue`
- **自动接受对局**：
  - 独立 1 秒轮询服务（不依赖是否打开对局页），设置持久化至 `userData/auto-accept.json`（默认关闭，支持配置 `0~300` 秒接受延时倒计时）；
  - 同时支持 **匹配成功弹窗（`ReadyCheck`）** 与 **选人确认（`ChampSelect`）**，通过候选端点与 HTTP 方法试探自动锁定当前客户端版本可用的 2xx 路径，连续失败时指数退避至 10 秒。
- **同大区找搭子**：
  - 拉取同大区已同步用户列表（大区优先以服务端入库值为准，未同步时并行读取本机客户端大区兜底）；
  - 支持按主玩位置、段位差、是否包含更高段位及收藏度差值等条件精准筛选双排搭子。

---

### 3.9 开黑大厅（在线组队 + 实时聊天 + 一键拉房）

- **核心文件**：`src/main/lobby/`（`service.ts`、`client.ts`、`api.ts`、`invite.ts`、`profile.ts`、`prefs.ts`）、`src/renderer/src/views/Lobby.vue`
- **业务流程**：
  1. **常驻在线与双入口容灾**：应用启动即连接后端大厅 WebSocket（同时配置主 IP 与域名 `wss://www.sxdtaz.cn` 备用入口，解决 Nginx 入口未开 Upgrade 时自动切换）；WS 断连期间自动降级为 HTTP 轮询（3 秒刷在线名单、2 秒刷聊天记录），登录/登出与 Token 变更即时重连或断开，应用退出前主动下线避免滞留在线列表。
  2. **游戏状态实时同步**：每 2 秒同步 `matchPoller` 的游戏阶段到服务端（大厅 / 选人 / 对局中），支持用户切换「在大厅公开我的信息」隐私开关。
  3. **悬浮战绩档案卡片**：悬停大厅玩家时，通过本机客户端 + 腾讯 Ledge 拉取其近 10 场排位并套用同一套 `scoring.ts` 引擎展示实力画像。
  4. **一键拉人进房**：纯本机通过 LCU 依次探测建房/邀请路由向对方发游戏内邀请；若版本不兼容或对方未填游戏 ID，自动无缝降级为复制 `游戏名#标签` 至剪贴板并给出提示。

---

### 3.10 可观测性与调试体验

- **跨进程开发日志控制台（`DevConsole.vue` + `devLogger.ts`）**：启动即接管主进程与渲染进程 `console`、未捕获异常与未处理 Promise 拒绝；主进程保留环形历史日志，即便先复现故障再输入口令打开控制台也能回溯全过程，支持按级别过滤和一键复制。
- **开发者诊断面板（`DevPanel.vue`）**：点击版本号输口令进入，集中展示 PUUID、LCU 各通道探测诊断明细、图鉴 ID 覆盖率、登录凭证预览与一键「复制诊断信息」，极大降低远程排查成本。
- **海克斯双主题与自定义图标协议**：通过 `theme-boot.js` 在首帧前定好日/夜间类名防止白屏闪烁，并监听 `storage` 事件实现主/副窗口主题实时同步；注册特权协议 `lcuicon://` 代理本机客户端英雄/装备/头像资源。

---

## 四、IPC 通信与本地持久化清单

### 4.1 IPC 通道汇总（共 49 个 `invoke` 通道 + 5 个主→渲染推送频道）

| 模块 | 请求-响应通道（`ipcMain.handle`） | 推送频道 |
|---|---|---|
| **LCU 客户端** | `lcu:check-status`、`lcu:fetch-skins` | — |
| **认证鉴权** | `auth:login`、`auth:logout`、`auth:get-status` | — |
| **皮肤同步与图鉴** | `backend:sync`、`backend:rebind`、`backend:binding-info`、`catalog:fetch-all`、`catalog:fetch-owned` | — |
| **对局与战绩** | `match:get-state`、`match:refresh`、`match:get-top-champions`、`match:get-profile`、`match:lookup-player`、`match:fetch-player-games`、`match:get-opponents`、`match:get-champion-index`、`match:get-recommendation`、`match:recommend` | `match:state` |
| **局末结算与副窗口** | `match:get-settlement`、`settlement:open`、`settlement:close`、`settlement:get-window-state`、`settlement:set-pinned` | `match:settlement`、`settlement:tab` |
| **选人选皮推荐** | `skin-picker:get-state`、`skin-picker:refresh`、`skin-picker:equip`、`skin-picker:get-prefs`、`skin-picker:set-prefs` | `match:skin-picker` |
| **皮肤评分** | `rating:submit`、`rating:my-list`、`rating:skin-stats` | — |
| **AI 配置** | `llm:get-status`、`llm:set-key`、`llm:clear-key` | — |
| **实用工具** | `tools:get-auto-accept`、`tools:set-auto-accept`、`tools:set-auto-accept-delay`、`tools:fetch-region-users` | — |
| **开黑大厅** | `lobby:get-state`、`lobby:set-public`、`lobby:send`、`lobby:invite`、`lobby:player-profile` | `lobby:event` |
| **开发调试** | `dev:open-devtools`、`dev:copy-text`、`dev:console-attach`、`dev:console-detach` | `dev:log` |

### 4.2 本机持久化文件（均存放在 Electron `userData` 目录）

| 文件名 | 所属模块 | 存储方式 | 用途 |
|---|---|---|---|
| `auth.bin` | `auth.ts` | `safeStorage`（DPAPI 加密） | 30 天桌面端 JWT Token |
| `llm-key.bin` | `llm.ts` | `safeStorage`（DPAPI 加密） | DeepSeek API Key |
| `sync-state.json` | `syncState.ts` | JSON 明文 | 上次成功同步时间戳（本地节流） |
| `auto-accept.json` | `autoAcceptState.ts` | JSON 明文 | 自动接受开关与延时秒数 |
| `skin-picker.json` | `skinPickerState.ts` | JSON 明文 | 锁定英雄自动装备最高分开关 |
| `lobby-prefs.json` | `lobby/prefs.ts` | JSON 明文 | 开黑大厅是否公开个人信息开关 |
| LCU 路径缓存 | `lcu/channels.ts` | JSON 明文 | 缓存已发现的非标准国服客户端安装路径 |
| `localStorage` | 渲染进程 | 浏览器本地存储 | 日/夜间主题偏好（`hx-theme`）、最近查玩家历史 |

---

## 五、工程质量、打包机制与架构观察

### 5.1 测试与构建保障

- **高覆盖率单元测试**：覆盖主进程、LCU 探测裁决、对局轮询与皮肤消歧、选皮与副窗口生命周期、大厅状态机、共享评分引擎以及前端组合式函数/组件，共 **69 个测试文件、977 条用例**，全部可在 Node/jsdom 环境脱离真实游戏客户端与外网离线执行。
- **面向国内网络的工程化打包**：
  - `electron-builder.yml` 配置 `electronDist: node_modules/electron/dist`，直接复用本地 Electron 二进制，彻底规避国内网络从 GitHub 下载超时的顽疾；
  - `scripts/patch-electron-builder-nsis.mjs` 在 `postinstall` 阶段幂等修补 `app-builder-lib`，通过「预读触发杀软缓存 → 连续 3 秒检测释放 → 失败重试」三步自愈解决 Windows 杀软锁死 `__uninstaller.exe` 导致 NSIS 二次打包失败的问题。

### 5.2 架构亮点与后续演进建议

- **架构亮点**：
  1. **强契约与安全边界**：渲染进程全程 `sandbox: true` + `contextIsolation: true` + 导航拦截，所有本机敏感操作收敛在主进程，跨进程数据结构集中定义在零依赖的 `src/shared/`。
  2. **极强的国服实测容错意识**：从 LCU 禁用代理、串行查队友资料防止挤爆回环口、五级皮肤识别链、腾讯 Ledge 网关直连、到大厅双 WS 入口自动故障转移，大量设计直击国服客户端的真实边界条件。
  3. **低打扰伴侣体验**：副窗口「选人锁定不抢焦点弹出 → 对局自动关闭零开销 → 局末自动弹出且防 2999 残留误关」形成自然闭环。
- **可考虑的后续优化方向**：
  1. **后端地址统一配置化**：目前 `BACKEND_BASE_URL`（`http://101.34.210.254`）分散硬编码在 `auth.ts`、`backend.ts`、`catalog.ts`、`rating.ts`、`regionUsers.ts`、`lobby/service.ts`、`matchTaskRunner.ts` 等 7 个模块中，建议抽成单一 `src/main/config.ts` 并支持环境变量覆盖，便于后续切换 HTTPS 域名或区分测试/生产环境。
  2. **自动更新与版本提醒**：目前为手动下载安装包升级，可在启动时增加轻量的版本检查接口，有新版本时在侧边栏底部温和提示。
  3. **选皮推荐后端窄接口**：当前首次选人会匿名拉取全量皮肤目录缓存（10 分钟有效），未来若后端提供按英雄查皮肤+评分的聚合窄接口，可将首次选人冷启动耗时进一步压到毫秒级。
