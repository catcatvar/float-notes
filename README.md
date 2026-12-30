# 小虎斑便签

常驻桌面的悬浮便签与待办小窗。把今天要做的小事放在手边，记下、完成、到点提醒。

[![License: MIT](https://img.shields.io/badge/License-MIT-2ea44f.svg)](LICENSE)
[![Electron](https://img.shields.io/badge/Electron-40.10.6-47848f.svg)](https://www.electronjs.org/)
[![React](https://img.shields.io/badge/React-19-149eca.svg)](https://react.dev/)

源码仓库：<https://github.com/catcatvar/float-notes>

![小虎斑便签概览](docs/screenshots/01-overview-cream.png)

当前版本：**v0.1.4** · Windows 10/11 x64 · 本地单机

> v0.1.4 起项目更名为「小虎斑便签」；旧版「浮光便签」的数据会在首次启动时自动迁移，旧数据目录保留不删除。

## 已经实现

- **悬浮小窗**：无边框圆角卡片、始终置顶、可拖动、可调整大小，记住窗口位置和尺寸
- **收起胶囊**：一键缩成小胶囊，只显示待完成数量和最近一条待办
- **鼠标穿透锁定**：小窗不挡鼠标操作；右上角窗口控制按钮（解锁、收起、置顶、隐藏）和胶囊展开按钮仍可点击，其余待办、标签、按钮和提示不响应悬停动画；也可用快捷键或托盘菜单解锁
- **拖拽调尺寸**：展开时拖动四边、四角或右下角斜线手柄即可调整窗口大小；最小 340×460，最大 760×1100，尺寸自动记住
- **托盘常驻**：关闭按钮默认隐藏到托盘；托盘菜单支持显示/隐藏、快速新增、置顶、锁定、展开/收起和退出
- **全局快捷键**：默认 `Alt + Shift + 空格` 呼出/隐藏，可在设置中切换
- **快速新增**：回车即记下，新待办出现在列表顶部
- **待办管理**：完成/撤销、编辑标题与备注、优先级（普通/重要/紧急）、截止时间、提醒时间
- **标签**：可为每条待办添加最多 8 个标签，点击标签即可搜索
- **四种视图**：全部、今日（含逾期）、近期（未来 7 天）、已完成；另有回收站
- **搜索**：按待办内容、备注、标签搜索
- **拖拽排序**：在「全部」视图中拖动左侧手柄调整顺序
- **回收站**：软删除可还原；彻底删除前有确认提示；支持清空回收站
- **提醒**：主进程定时调度，到点弹出系统通知并显示应用内提醒；错过的提醒会补发一次；不会重复提醒
- **主题**：晨光、薄荷、樱粉、夜幕四套主题
- **窗口不透明度**：设置里可调 30%–100%（每步 5%），拖动时实时生效；会记住并在重启后恢复，收起胶囊时同样生效
- **无阴影贴合**：去掉窗口外围的投影和透明留白，卡片直接贴合圆角窗口边界，不再出现一圈暗色阴影底
- **数据安全**：SQLite（WebAssembly 版，无需本机 C++ 编译环境）、软删除、自动每日备份、手动备份、最多保留 7 份备份
- **导入导出**：设置中可导出/导入 JSON 备份，导入前会二次确认
- **开机自启**：设置中可开启，登录 Windows 后自动在托盘待命
- **安全边界**：`contextIsolation: true`、`nodeIntegration: false`、受限 preload API；只加载本地界面

## 截图

| 编辑待办 | 夜幕主题 | 收起胶囊 |
| --- | --- | --- |
| ![编辑待办](docs/screenshots/02-editor-clean.png) | ![夜幕主题](docs/screenshots/05-overview-night-clean.png) | ![收起胶囊](docs/screenshots/06-collapsed-clean.png) |

## 运行

### 当前交付：便携版

1. 解压 `XiaoHuBanNotes-0.1.4-Portable.zip`
2. 双击 **`启动小虎斑便签.cmd`**
3. 首次启动会自带 4 条上手示例，可以逐条完成或删除

> **兼容性说明**
>
> 当前测试机是 Windows 11 IoT 企业版 LTSC（26100）。这台机器上官方 Electron 的 GPU 沙箱会导致应用直接闪退（退出码 `0x80000003`），只有带 `--no-sandbox` 才能正常启动。为此：
>
> - 便携版请通过 `启动小虎斑便签.cmd` 启动（它会给应用传入 `--no-sandbox`）；
> - 打包版的开机自启注册项也会自动附带该参数；
> - 应用仍保持 `contextIsolation`、关闭 `nodeIntegration`，并且只加载打包内的本地页面。
>
> 如果你的 Windows 环境不需要该兼容参数，也可以直接运行 `XiaoHuBanNotes.exe`。

> **安装版说明**
>
> 本版先交付已验证可运行的便携版。NSIS 安装包脚本仍在项目中，但本机静默安装验证未通过（安装器未写入目标目录，也与当前受限执行环境有关），因此 **v0.1.4 暂不提供安装包**，后续版本再单独验证。

## 快捷键与操作

| 操作 | 方式 |
| --- | --- |
| 呼出 / 隐藏 | `Alt + Shift + 空格`（可在设置中更换） |
| 保存快速新增 | 在输入框按 `Enter` |
| 新增多行备注 | 编辑面板中的备注框支持换行 |
| 完成 / 取消完成 | 点击待办左侧圆圈 |
| 编辑待办 | 点击行尾铅笔，或双击待办正文 |
| 调透明度 | 设置 → 窗口不透明度：向左更透，向右更清晰 |
| 移除标签 | 在编辑面板点击已选标签 |
| 添加标签 | 输入新标签后回车，或点击已有标签建议 |
| 收起小窗 | 标题栏「收起」按钮，或托盘菜单 |
| 鼠标穿透解锁 | 按全局快捷键，或右键托盘 → 取消「鼠标穿透（锁定）」 |
| 退出应用 | 右键托盘 → 退出小虎斑便签 |

## 数据存在哪里

默认数据根目录：

```text
%APPDATA%\小虎斑便签\store
├─ data\float-notes.sqlite      主数据库
└─ backups\                     自动 / 手动备份（保留最近 7 份）
```

> 从旧版「浮光便签」升级：首次启动会把旧的 `%APPDATA%\浮光便签\store` 复制到 `%APPDATA%\小虎斑便签\store`，旧目录保留作为备份；如果新目录已有数据则不会覆盖。数据库文件名、备份文件名和内部导入格式保持不变，旧备份仍可导入。

设置里可以直接打开数据目录、立即备份、导出 JSON 和导入 JSON。

提醒依赖应用在托盘后台运行；程序完全退出后不会触发提醒。

## 参与开发

欢迎 Issue 和 Pull Request。克隆并启动：

```powershell
git clone https://github.com/catcatvar/float-notes.git
cd float-notes
npm ci
npm run dev
```

## 开发

环境：Node.js ≥ 22.12（本机 24.22.1）、npm；不需要本机 C++ 编译环境。

```powershell
npm install
npm run dev        # 开发模式
npm run typecheck  # TypeScript 类型检查
npm test           # 数据层单元测试（14 个）
npm run test:e2e   # Playwright 驱动真实 Electron 的端到端测试
npm run build      # 构建 out/
npm run dist:dir   # 免安装目录 release/win-unpacked
npm run dist       # NSIS 安装包（构建配置保留；v0.1.1 未验证，暂不交付）
```

打包依赖 Electron 40.10.6（已固定在 `package.json`），避免 Electron 44/45 在当前 Windows 版本上的沙箱启动崩溃。打包时使用 Electron 40 的测试环境仍带兼容参数启动；打包后的便携版请用启动器，它已处理 `--no-sandbox`。

如果当前网络下载 Electron 较慢，可在打包前设置：

```powershell
$env:ELECTRON_MIRROR = 'https://npmmirror.com/mirrors/electron/'
$env:ELECTRON_BUILDER_BINARIES_MIRROR = 'https://npmmirror.com/mirrors/electron-builder-binaries/'
```

## 项目结构

```text
src/
├─ main/
│  ├─ index.ts         窗口、托盘、快捷键、提醒、IPC、主题、自启
│  └─ database.ts      SQLite 数据层（sql.js）、备份、导入导出
├─ preload/
│  └─ index.ts         受限 IPC 桥接
├─ renderer/
│  ├─ index.html
│  └─ src/
│     ├─ App.tsx       主界面与交互流程
│     ├─ store.ts      Zustand 应用状态
│     ├─ components/   标题栏、待办项、编辑面板、设置、胶囊、Toast 等
│     ├─ lib/          日期与错误处理
│     └─ styles.css    四套主题与全部样式
└─ shared/types.ts     主进程 / 渲染层共享类型

build/                 应用图标、安装器自定义脚本
resources/             托盘图标、便携启动器
tests/
├─ database.test.ts    数据层单元测试
└─ e2e.mjs             真实 Electron 端到端测试
docs/screenshots/      UI 截图
```

## 已验证

- `npm run typecheck` 通过
- `npm test`：14 个数据层测试通过（含透明度默认值、持久化、越界钳制与旧品牌数据迁移）
- `npm run test:e2e`：在真实 Electron 窗口中完成 12 组流程，并额外验证透明度、锁定态页面操作与拖动缩放：
  - 首次启动、快速新增、完成/撤销、编辑与优先级/标签/提醒
  - 提醒调度到点触发并打开对应待办
  - 搜索、标签搜索、视图切换
  - 四套主题切换、快捷键切换、立即备份
  - 不透明度滑到 65% 时，主进程 `BrowserWindow.getOpacity()` 实测约 0.65；重启后设置和原生透明度都恢复
  - 收起胶囊 / 展开并恢复窗口尺寸；拖动右下角手柄后窗口实际从 404×668 变为 458×735，重启后尺寸保留
  - 置顶切换、鼠标锁定；锁定后通过页面锁按钮解锁、收起为胶囊、展开并再次解锁全部通过
  - 锁定后将鼠标移到待办行上，行不进入 `:hover`，背景/边框/阴影保持不变；窗口控制按钮仍可点击
  - 删除、回收站、恢复、彻底删除
  - 退出重启后数据与主题保留
- `release/win-unpacked` 打包程序经启动器启动验证，窗口、数据写入与首启示例正常
- 最终 `XiaoHuBanNotes-0.1.4-Portable.zip` 已解压复测，启动器可正常拉起应用

## 当前版本边界

- 单便签、本地单用户；暂不支持多便签、子任务、重复任务、日历视图、富文本/图片、云同步、手机端
- 不包含账号、联网、AI 功能
- 可执行文件未签名、未接入自动更新；首次运行可能看到 Windows 安全提示
- 提醒仅在应用运行时生效；完全退出后不会触发
- 当前测试机的 `--no-sandbox` 是已知 Windows 11 沙箱兼容方案，不影响本地待办功能

## 开源许可

本项目采用 [MIT License](LICENSE) 开源。
