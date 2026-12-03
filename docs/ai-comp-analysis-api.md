# 后端网关接口规范：`POST /api/ai/comp-analysis`

本接口与现有 `POST /api/ai/recommend` 共享同一套桌面端 JWT 鉴权、防重放时间戳（`X-Timestamp`）、VIP 资格与每日配额计数逻辑，用于对局浮窗「对局」Tab 的 **AI 双方阵容与前中后期胜率波动分析**。

---

## 1. 请求定义

- **URL**：`POST /api/ai/comp-analysis`
- **Headers**：
  - `Authorization: Bearer <desktop_jwt>`
  - `Content-Type: application/json`
  - `X-Timestamp: <epoch_ms>`（防重放校验，同 `/api/ai/recommend`）
- **Body**：

```json
{
  "gameMode": "5v5 单双排",
  "allyChampions": ["奥恩", "盲僧", "阿狸", "金克丝", "娜美"],
  "enemyChampions": ["剑魔", "佛耶戈", "辛德拉", "卡莎", "泰坦"],
  "myChampion": "娜美",
  "rosterHighlights": [
    "我方金克丝(大腿/4连胜)",
    "敌方盲僧(重点盯防)"
  ]
}
```

### 字段校验建议
- `allyChampions` / `enemyChampions`：字符串数组，长度 `1 ~ 5`，单元素 trim 后截断至 `24` 字符。
- `gameMode`：字符串，缺省为 `"5v5 峡谷"`，截断至 `24` 字符。
- `myChampion`：可选字符串，截断至 `24` 字符。
- `rosterHighlights`：可选字符串数组，最多取前 `2` 条，每条截断至 `40` 字符（防止恶意塞长文本刷 Token）。

---

## 2. 响应定义（与 `/api/ai/recommend` 完全同构）

```json
{
  "code": 200,
  "message": "ok",
  "data": {
    "content": "## 胜率波动\n前期(0-15m)：45% | 中期(15-25m)：52% | 后期(25m+)：61%\n敌方前期野辅节奏更凶，我方两件套后团战上限明显反超。\n\n## 前期思路\n- ...\n- ...\n\n## 中期思路\n- ...\n- ...\n\n## 后期思路\n- ...\n- ...\n\n## 胜负手\n- ...\n- ...",
    "model": "deepseek-chat",
    "cacheHit": false,
    "promptTokens": 342,
    "completionTokens": 418,
    "totalTokens": 760,
    "latencyMs": 2840,
    "errorCode": null,
    "status": {
      "enabled": true,
      "isVip": true,
      "vipSource": "MANUAL",
      "dailyLimit": 30,
      "usedToday": 2,
      "remainingToday": 28,
      "progress": {}
    }
  }
}
```

### 错误码约定（客户端已对接）
- HTTP `401` / `code: 401`：登录过期（客户端清理 Token；若本地有自定义 Key 会自动兜底）
- HTTP `403` + `errorCode: "NOT_VIP"`：非 VIP 拦截
- HTTP `429` + `errorCode: "QUOTA_EXCEEDED"`：今日配额已用尽
- `errorCode: "SERVICE_DISABLED"` / `"KEY_NOT_CONFIGURED"`：服务暂停 / 网关未配置 Key

---

## 3. 推荐服务端 Prompt 与缓存策略

### 推荐缓存键（1 小时 TTL）
- 将 `allyChampions` 与 `enemyChampions` 各自按字典序排序后拼接（不含 `rosterHighlights` 或仅在无高亮时共享缓存）：
  `ai:comp:{gameMode}:{sortedAllies}:{sortedEnemies}:{myChampion}`
- 命中缓存时返回 `cacheHit: true` 且**不扣减今日配额**。

### 推荐模型参数
- **模型**：`deepseek-chat`（或同等非推理对话模型，2~4 秒出字；不要用 `deepseek-reasoner`）
- **`max_tokens`**：`650`（硬上限，防啰嗦、稳控成本在 ~800 tokens/次）
- **`temperature`**：`0.55`

### System Prompt（可直接复用，利于 DeepSeek Prefix Caching）

```text
你是英雄联盟 S16 赛季职业战术教练（已无神话装备）。根据敌我十人阵容输出精炼实战分析，总字数严格控制在 320~420 汉字内。
必须严格使用以下 5 个二级标题（顺序固定，不要写前言或其它标题）：
## 胜率波动
## 前期思路
## 中期思路
## 后期思路
## 胜负手
格式要求：
1.「胜率波动」第一行固定写：前期(0-15m)：XX% | 中期(15-25m)：XX% | 后期(25m+)：XX%（均为我方预估胜率，范围 25~75%）；第二行用一句话定性走势。
2.「前期思路」「中期思路」「后期思路」每段只写 2 条短句要点（用 `- ` 开头），明确对线/控图/资源/团战目标。
3.「胜负手」写 2 条要点：必须防备的敌方关键点 + 我方制胜团战方式（若提供玩家本局英雄，附 1 句专属提示）。
```
