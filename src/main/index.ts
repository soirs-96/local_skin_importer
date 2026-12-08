import { app, BrowserWindow } from 'electron';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { registerIpcHandlers } from './ipc';
import { installMainConsoleBridge } from './devLogger';
import { installConsoleEncoding } from './consoleEncoding';
import { registerIconProtocol, registerIconScheme } from './match/iconAssets';
import { autoAcceptService } from './match/autoAccept';
import { matchPoller } from './match/poller';
import { matchTaskRunner } from './match/matchTaskRunner';
import { lobbyService } from './lobby/service';
import { readAutoAcceptPrefs } from './autoAcceptState';
import { settlementWindow } from './settlementWindow';
import { inGameQuickChatService } from './inGameQuickChat';

// 自定义协议要先登记成特权协议,这一步必须发生在 app ready 之前
registerIconScheme();

// 终端编码要先定下来 —— 启动横幅也是中文的,晚了就成乱码了。
const consoleInfo = installConsoleEncoding();

// 尽早接管 console —— 启动阶段的报错也得进日志。
installMainConsoleBridge();

function resolveAppIcon(): string | undefined {
  const candidates = [
    join(process.resourcesPath ?? '', 'icon.ico'),
    join(__dirname, '../../resources/icon.ico'),
    join(__dirname, '../../resources/icon.png')
  ];
  return candidates.find((p) => p && existsSync(p));
}

function createWindow(): void {
  const icon = resolveAppIcon();
  const win = new BrowserWindow({
    // 默认宽度按「右栏不挤」倒推:视口 - 212(左边导航) - 40(页面内边距)
    // - 340(左栏) - 18(间距) = 右栏 ≥ 570px。920px 的时候右栏只剩 250px,
    // 皮肤墙和筛选区都被压成竖排一条字。
    width: 1180,
    height: 720,
    // 战绩列表的九列在 880px 宽以下是塞不下的 —— 再窄日期就会被挤出可视区。
    minWidth: 880,
    minHeight: 520,
    title: 'LOL 皮肤助手',
    ...(icon ? { icon } : {}),
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      // Sandbox is Electron's default; the renderer here uses only the
      // small `window.api` surface exposed by the preload bridge, so we
      // don't need Node integration or a non-sandboxed renderer process.
      sandbox: true
    }
  });

  win.once('ready-to-show', () => {
    win.show();
  });

  // 主窗口关闭时顺带销毁副窗口 —— 不让孤立的局末打分浮窗留在后台阻止应用退出。
  win.on('closed', () => {
    settlementWindow.destroy();
  });

  // Navigation hardening: deny window.open and block top-level navigations
  // to anything other than the dev server origin or local file URLs.
  // This prevents a malicious link/redirect from stranding the user
  // outside the Electron shell.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, url) => {
    const parsed = new URL(url);
    if (parsed.origin !== 'http://localhost:5173' && parsed.origin !== 'file://') {
      event.preventDefault();
    }
  });

  const devUrl = process.env['ELECTRON_RENDERER_URL'];
  if (devUrl) {
    win.loadURL(devUrl);
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'));
  }
}

app.whenReady().then(() => {
  // 启动信息也进日志:开发日志控制台开着的时候,一眼就能看出
  // 对方手上是哪个版本、是不是打包版 —— 顺带保证它永远不是空的。
  console.info(
    '[app] 启动 · 版本 ' +
      app.getVersion() +
      ' · Electron ' +
      (process.versions.electron ?? 'unknown') +
      ' · Node ' +
      process.versions.node +
      ' · ' +
      process.platform +
      '/' +
      process.arch +
      (app.isPackaged ? ' · 已打包' : ' · 开发模式')
  );
  // 纯 ASCII —— 万一终端还在乱码,这一行也读得到。
  console.info(
    '[app] console encoding: ' +
      consoleInfo.encoding +
      ' · code page ' +
      String(consoleInfo.codePage) +
      ' · ansi ' +
      String(consoleInfo.ansiCodePage) +
      ' · file ' +
      String(consoleInfo.isFile) +
      ' · override ' +
      String(consoleInfo.override ?? 'none')
  );
  registerIconProtocol();
  registerIpcHandlers();
  // 局末结算要在**任何页面**都能弹出来 —— 轮询器不能等用户打开对局页才启动。
  // (代价:游戏客户端没开时,凭据解析会每 10 秒重试一次 —— 那是既有行为。)
  matchPoller.start();
  // 大厅的应用启动就起来 —— presence 反映的是「应用在跑」,
  // 退到托盘也保持连接(退出应用才下线)。
  lobbyService.start();
  // 后台的「战绩查询」靠它干活 —— 查询动作得在这台装了游戏客户端的电脑上做。
  matchTaskRunner.start();
  // 上次开着就接着开 —— 自动接受这种事,重启一次就得重设一遍太烦人。
  const autoAcceptPrefs = readAutoAcceptPrefs();
  autoAcceptService.setDelay(autoAcceptPrefs.delaySeconds);
  if (autoAcceptPrefs.enabled) autoAcceptService.setEnabled(true);
  inGameQuickChatService.start();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// 退出前先把大厅连接关掉 —— 让服务端立刻把人从在线名单里摘掉,
// 而不是等它自己发现 TCP 断了(最坏要等 presence 的 90 秒 TTL)。
app.on('before-quit', () => {
  inGameQuickChatService.stop();
  settlementWindow.destroy();
  lobbyService.stop();
});
