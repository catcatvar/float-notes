import {
  app,
  BrowserWindow,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  Notification,
  powerMonitor,
  screen,
  shell,
  Tray
} from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { NotesDatabase, migrateStoreDirectory, type ReminderCandidate } from './database'
import {
  RESIZE_DIRECTIONS,
  WINDOW_OPACITY_MAX,
  WINDOW_OPACITY_MIN,
  type BackupResult,
  type BootstrapData,
  type FileActionResult,
  type ImportResult,
  type PreferencesResult,
  type ReminderEvent,
  type ResizeDirection,
  type TodoInput,
  type TodoPatch,
  type UserSettings,
  type WindowBounds,
  type WindowMode,
  type WindowState
} from '../shared/types'

const APP_ID = 'com.xiaohuban.notes'
const DEFAULT_WIDTH = 404
const DEFAULT_HEIGHT = 668
const COLLAPSED_WIDTH = 286
const COLLAPSED_HEIGHT = 72
const MIN_EXPANDED_WIDTH = 340
const MIN_EXPANDED_HEIGHT = 460
const MAX_EXPANDED_WIDTH = 760
const MAX_EXPANDED_HEIGHT = 1100
const REMINDER_INTERVAL_MS = Math.max(400, Number(process.env.FLOAT_NOTES_REMINDER_INTERVAL_MS) || 15_000)

app.setName('小虎斑便签')
if (process.env.FLOAT_NOTES_USER_DATA) {
  app.setPath('userData', process.env.FLOAT_NOTES_USER_DATA)
}
if (process.platform === 'win32') app.setAppUserModelId(APP_ID)

const gotSingleInstanceLock = app.requestSingleInstanceLock()
if (!gotSingleInstanceLock) {
  app.quit()
}

let database: NotesDatabase | null = null
let mainWindow: BrowserWindow | null = null
let tray: Tray | null = null
let currentMode: WindowMode = 'expanded'
let locked = false
let currentShortcut = ''
let isQuitting = false
let reminderTimer: NodeJS.Timeout | null = null
let checkingReminders = false
let suppressBoundsUntil = 0
let boundsSaveTimer: NodeJS.Timeout | null = null
let resizeStartBounds: WindowBounds | null = null
let resizeDirection: ResizeDirection | null = null
let lockInteractive = false
let lastTrayClickAt = 0
const liveNotifications = new Set<Notification>()

function getStoreRoot(): string {
  return process.env.FLOAT_NOTES_STORE_DIR || path.join(app.getPath('userData'), 'store')
}

function migrateLegacyStore(): void {
  // Tests and development overrides use an isolated store; never mix real user data into it.
  if (process.env.FLOAT_NOTES_STORE_DIR || process.env.FLOAT_NOTES_USER_DATA) return
  const legacyStore = path.join(app.getPath('appData'), '浮光便签', 'store')
  try {
    if (migrateStoreDirectory(legacyStore, getStoreRoot())) {
      console.log('Migrated legacy FloatNotes store to the new data directory.')
    }
  } catch (error) {
    console.error('Failed to migrate legacy store:', error)
  }
}

function iconPath(name: string): string {
  if (app.isPackaged) return path.join(process.resourcesPath, 'resources', name)
  return path.join(app.getAppPath(), 'resources', name)
}

function getDb(): NotesDatabase {
  if (!database) throw new Error('本地数据还没有准备好')
  return database
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

// -----------------------------------------------------------------------------
// Window geometry
// -----------------------------------------------------------------------------

type Bounds = { x: number; y: number; width: number; height: number }

function defaultBounds(mode: WindowMode): Bounds {
  const workArea = screen.getPrimaryDisplay().workArea
  if (mode === 'collapsed') {
    return {
      x: workArea.x + workArea.width - COLLAPSED_WIDTH - 24,
      y: workArea.y + 64,
      width: COLLAPSED_WIDTH,
      height: COLLAPSED_HEIGHT
    }
  }
  return {
    x: workArea.x + workArea.width - DEFAULT_WIDTH - 24,
    y: workArea.y + Math.min(64, Math.max(16, Math.round((workArea.height - DEFAULT_HEIGHT) / 4))),
    width: DEFAULT_WIDTH,
    height: DEFAULT_HEIGHT
  }
}

function isVisibleOnSomeDisplay(bounds: Bounds): boolean {
  return screen.getAllDisplays().some((display) => {
    const area = display.workArea
    const overlapX = Math.min(bounds.x + bounds.width, area.x + area.width) - Math.max(bounds.x, area.x)
    const overlapY = Math.min(bounds.y + bounds.height, area.y + area.height) - Math.max(bounds.y, area.y)
    return overlapX >= Math.min(120, bounds.width) && overlapY >= Math.min(40, bounds.height)
  })
}

function fitToNearestDisplay(bounds: Bounds): Bounds {
  const centerX = bounds.x + bounds.width / 2
  const centerY = bounds.y + bounds.height / 2
  const display =
    screen.getAllDisplays().find((item) => {
      const area = item.workArea
      return centerX >= area.x && centerX <= area.x + area.width && centerY >= area.y && centerY <= area.y + area.height
    }) ?? screen.getPrimaryDisplay()
  const area = display.workArea
  const width = clamp(bounds.width, 180, Math.max(180, area.width))
  const height = clamp(bounds.height, 48, Math.max(48, area.height))
  return {
    x: clamp(bounds.x, area.x, area.x + Math.max(0, area.width - width)),
    y: clamp(bounds.y, area.y, area.y + Math.max(0, area.height - height)),
    width,
    height
  }
}

function readStoredBounds(mode: WindowMode): Bounds | null {
  const raw = getDb().getSetting(`bounds.${mode}`)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<Bounds>
    if (
      typeof parsed.x !== 'number' ||
      typeof parsed.y !== 'number' ||
      typeof parsed.width !== 'number' ||
      typeof parsed.height !== 'number' ||
      !Number.isFinite(parsed.x) ||
      !Number.isFinite(parsed.y) ||
      !Number.isFinite(parsed.width) ||
      !Number.isFinite(parsed.height)
    ) {
      return null
    }
    return { x: parsed.x, y: parsed.y, width: parsed.width, height: parsed.height }
  } catch {
    return null
  }
}

function getModeFromSettings(): WindowMode {
  return getDb().getSetting('windowMode') === 'collapsed' ? 'collapsed' : 'expanded'
}

function resolveInitialBounds(mode: WindowMode): Bounds {
  const saved = readStoredBounds(mode)
  if (saved) {
    const adjusted: Bounds =
      mode === 'collapsed'
        ? { ...saved, width: COLLAPSED_WIDTH, height: COLLAPSED_HEIGHT }
        : {
            ...saved,
            width: clamp(saved.width, MIN_EXPANDED_WIDTH, MAX_EXPANDED_WIDTH),
            height: clamp(saved.height, MIN_EXPANDED_HEIGHT, MAX_EXPANDED_HEIGHT)
          }
    if (isVisibleOnSomeDisplay(adjusted)) return fitToNearestDisplay(adjusted)
  }
  return fitToNearestDisplay(defaultBounds(mode))
}

function applyModeConstraints(mode: WindowMode): void {
  if (!mainWindow || mainWindow.isDestroyed()) return
  if (mode === 'collapsed') {
    mainWindow.setResizable(false)
    mainWindow.setMinimumSize(220, 56)
    mainWindow.setMaximumSize(560, 120)
  } else {
    mainWindow.setResizable(true)
    mainWindow.setMinimumSize(MIN_EXPANDED_WIDTH, MIN_EXPANDED_HEIGHT)
    mainWindow.setMaximumSize(MAX_EXPANDED_WIDTH, MAX_EXPANDED_HEIGHT)
  }
}

function saveCurrentBounds(): void {
  if (!mainWindow || mainWindow.isDestroyed() || Date.now() < suppressBoundsUntil) return
  getDb().setSetting(`bounds.${currentMode}`, JSON.stringify(mainWindow.getBounds()))
}

function scheduleBoundsSave(): void {
  if (!mainWindow || mainWindow.isDestroyed() || Date.now() < suppressBoundsUntil) return
  if (boundsSaveTimer) clearTimeout(boundsSaveTimer)
  boundsSaveTimer = setTimeout(() => {
    boundsSaveTimer = null
    try {
      saveCurrentBounds()
    } catch {
      // Position saving must never interrupt the UI.
    }
  }, 260)
}

function getWindowState(): WindowState {
  const settings = getDb().getSettings()
  return {
    mode: currentMode,
    alwaysOnTop: settings.alwaysOnTop,
    locked,
    visible: Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible())
  }
}

function emitWindowState(): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('window:state', getWindowState())
  }
  refreshTrayMenu()
}

function setWindowMode(nextMode: WindowMode): WindowState {
  if (!mainWindow || mainWindow.isDestroyed()) return getWindowState()
  if (nextMode === currentMode) {
    emitWindowState()
    return getWindowState()
  }
  resizeStartBounds = null
  resizeDirection = null

  const oldMode = currentMode
  const oldBounds = mainWindow.getBounds()
  getDb().setSetting(`bounds.${oldMode}`, JSON.stringify(oldBounds))
  suppressBoundsUntil = Date.now() + 700

  let target: Bounds
  if (nextMode === 'collapsed') {
    const savedCollapsed = readStoredBounds('collapsed')
    target = savedCollapsed
      ? { ...savedCollapsed, width: COLLAPSED_WIDTH, height: COLLAPSED_HEIGHT }
      : {
          x: oldBounds.x + oldBounds.width - COLLAPSED_WIDTH,
          y: oldBounds.y,
          width: COLLAPSED_WIDTH,
          height: COLLAPSED_HEIGHT
        }
  } else {
    const savedExpanded = readStoredBounds('expanded')
    const desiredWidth = savedExpanded
      ? clamp(savedExpanded.width, MIN_EXPANDED_WIDTH, MAX_EXPANDED_WIDTH)
      : DEFAULT_WIDTH
    const desiredHeight = savedExpanded
      ? clamp(savedExpanded.height, MIN_EXPANDED_HEIGHT, MAX_EXPANDED_HEIGHT)
      : DEFAULT_HEIGHT
    target = savedExpanded
      ? { x: savedExpanded.x, y: savedExpanded.y, width: desiredWidth, height: desiredHeight }
      : {
          x: oldBounds.x + oldBounds.width - desiredWidth,
          y: oldBounds.y,
          width: desiredWidth,
          height: desiredHeight
        }
  }

  target = fitToNearestDisplay(target)
  currentMode = nextMode
  getDb().setSetting('windowMode', nextMode)
  applyModeConstraints(nextMode)
  mainWindow.setBounds(target)
  emitWindowState()

  setTimeout(() => {
    suppressBoundsUntil = 0
    if (!mainWindow || mainWindow.isDestroyed()) return
    try {
      getDb().setSetting(`bounds.${currentMode}`, JSON.stringify(mainWindow.getBounds()))
    } catch {
      // Ignore late geometry persistence errors.
    }
    emitWindowState()
  }, 720)

  return getWindowState()
}

// -----------------------------------------------------------------------------
// Window actions, tray & shortcuts
// -----------------------------------------------------------------------------

function showWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
  emitWindowState()
}

function hideWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return
  mainWindow.hide()
  emitWindowState()
}

function setLocked(value: boolean): WindowState {
  if (!mainWindow || mainWindow.isDestroyed()) return getWindowState()
  locked = Boolean(value)
  lockInteractive = false
  if (locked) {
    resizeStartBounds = null
    resizeDirection = null
    mainWindow.setIgnoreMouseEvents(true, { forward: true })
  } else {
    mainWindow.setIgnoreMouseEvents(false)
    if (mainWindow.isVisible()) mainWindow.focus()
  }
  emitWindowState()
  return getWindowState()
}

function setLockInteractive(active: boolean): void {
  if (!mainWindow || mainWindow.isDestroyed() || !locked) {
    lockInteractive = false
    return
  }
  const next = Boolean(active)
  if (next === lockInteractive) return
  lockInteractive = next
  if (next) {
    mainWindow.setIgnoreMouseEvents(false)
  } else {
    mainWindow.setIgnoreMouseEvents(true, { forward: true })
  }
}

function showAndUnlockFocus(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return
  if (locked) {
    locked = false
    lockInteractive = false
    mainWindow.setIgnoreMouseEvents(false)
  }
  showWindow()
}

function setAlwaysOnTop(value: boolean): WindowState {
  const settings = getDb().updateSettings({ alwaysOnTop: Boolean(value) })
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setAlwaysOnTop(settings.alwaysOnTop, 'floating')
  }
  emitWindowState()
  return getWindowState()
}

function applyWindowOpacity(opacity: number): void {
  if (!mainWindow || mainWindow.isDestroyed()) return
  const safeOpacity = Math.min(WINDOW_OPACITY_MAX, Math.max(WINDOW_OPACITY_MIN, Math.round(opacity)))
  mainWindow.setOpacity(safeOpacity / 100)
}

function isResizeDirection(value: unknown): value is ResizeDirection {
  return typeof value === 'string' && (RESIZE_DIRECTIONS as readonly string[]).includes(value)
}

function computeResizeBounds(
  start: WindowBounds,
  direction: ResizeDirection,
  dx: number,
  dy: number
): WindowBounds {
  const area = screen.getDisplayMatching(start).workArea
  let width = start.width
  let height = start.height
  if (direction.includes('e')) width = start.width + dx
  if (direction.includes('w')) width = start.width - dx
  if (direction.includes('s')) height = start.height + dy
  if (direction.includes('n')) height = start.height - dy

  const maxWidth = Math.max(MIN_EXPANDED_WIDTH, Math.min(MAX_EXPANDED_WIDTH, area.width))
  const maxHeight = Math.max(MIN_EXPANDED_HEIGHT, Math.min(MAX_EXPANDED_HEIGHT, area.height))
  width = clamp(Math.round(width), MIN_EXPANDED_WIDTH, maxWidth)
  height = clamp(Math.round(height), MIN_EXPANDED_HEIGHT, maxHeight)

  // Anchor the edge opposite to the drag so the window grows/shrinks predictably.
  let x = direction.includes('w') ? start.x + start.width - width : start.x
  let y = direction.includes('n') ? start.y + start.height - height : start.y
  x = clamp(Math.round(x), area.x, area.x + Math.max(0, area.width - width))
  y = clamp(Math.round(y), area.y, area.y + Math.max(0, area.height - height))
  return { x, y, width, height }
}

function beginWindowResize(direction: unknown): WindowBounds | null {
  if (
    !mainWindow ||
    mainWindow.isDestroyed() ||
    currentMode !== 'expanded' ||
    locked ||
    !isResizeDirection(direction)
  ) {
    return null
  }
  resizeDirection = direction
  resizeStartBounds = mainWindow.getBounds()
  return { ...resizeStartBounds }
}

function resizeWindowBy(dx: unknown, dy: unknown): WindowBounds | null {
  if (
    !mainWindow ||
    mainWindow.isDestroyed() ||
    currentMode !== 'expanded' ||
    locked ||
    !resizeStartBounds ||
    !resizeDirection
  ) {
    return null
  }
  if (typeof dx !== 'number' || typeof dy !== 'number' || !Number.isFinite(dx) || !Number.isFinite(dy)) {
    return null
  }
  const next = computeResizeBounds(resizeStartBounds, resizeDirection, dx, dy)
  mainWindow.setBounds(next)
  return next
}

function endWindowResize(): void {
  resizeStartBounds = null
  resizeDirection = null
  scheduleBoundsSave()
}

function handleGlobalShortcut(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return
  if (!mainWindow.isVisible()) {
    showAndUnlockFocus()
    return
  }
  if (locked) {
    showAndUnlockFocus()
    return
  }
  if (!mainWindow.isFocused()) {
    showAndUnlockFocus()
    return
  }
  hideWindow()
}

function handleTrayToggle(): void {
  const now = Date.now()
  if (now - lastTrayClickAt < 280) return
  lastTrayClickAt = now
  if (!mainWindow || mainWindow.isDestroyed()) return
  if (mainWindow.isVisible()) {
    hideWindow()
  } else {
    showAndUnlockFocus()
  }
}

function quickAddFromTray(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return
  if (currentMode === 'collapsed') setWindowMode('expanded')
  showAndUnlockFocus()
  setTimeout(() => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('app:quick-add')
  }, 80)
}

function focusTodoFromReminder(id: string): void {
  if (!mainWindow || mainWindow.isDestroyed()) return
  if (currentMode === 'collapsed') setWindowMode('expanded')
  showAndUnlockFocus()
  setTimeout(() => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('app:focus-todo', id)
  }, 100)
}

function refreshTrayMenu(): void {
  if (!tray || tray.isDestroyed() || !database) return
  try {
    const settings = database.getSettings()
    const visible = Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible())
    const menu = Menu.buildFromTemplate([
      {
        label: visible ? '隐藏便签' : '显示便签',
        click: () => handleTrayToggle()
      },
      {
        label: '快速新增待办',
        click: () => quickAddFromTray()
      },
      { type: 'separator' },
      {
        label: '始终置顶',
        type: 'checkbox',
        checked: settings.alwaysOnTop,
        click: (item) => setAlwaysOnTop(Boolean(item.checked))
      },
      {
        label: '鼠标穿透（锁定）',
        type: 'checkbox',
        checked: locked,
        click: (item) => setLocked(Boolean(item.checked))
      },
      {
        label: currentMode === 'collapsed' ? '展开全部待办' : '收起为小胶囊',
        click: () => {
          setWindowMode(currentMode === 'collapsed' ? 'expanded' : 'collapsed')
          if (mainWindow && !mainWindow.isVisible()) showAndUnlockFocus()
        }
      },
      { type: 'separator' },
      {
        label: '打开数据目录',
        click: () => {
          void shell.openPath(getStoreRoot())
        }
      },
      {
    label: '退出小虎斑便签',
        click: () => {
          isQuitting = true
          app.quit()
        }
      }
    ])
    tray.setContextMenu(menu)
    tray.setToolTip(`小虎斑便签${settings.alwaysOnTop ? ' · 已置顶' : ''}${locked ? ' · 鼠标已穿透' : ''}`)
  } catch {
    // The tray is optional; never let it crash the app.
  }
}

function createTray(): void {
  try {
    const iconFile = iconPath('tray.png')
    const image = fs.existsSync(iconFile) ? nativeImage.createFromPath(iconFile) : nativeImage.createEmpty()
    tray = new Tray(image)
    tray.on('click', () => handleTrayToggle())
    refreshTrayMenu()
  } catch (error) {
    console.error('Tray initialization failed:', error)
    tray = null
  }
}

function registerStartupShortcut(preferred: string): void {
  const candidates = [
    preferred,
    'Alt+Shift+Space',
    'Control+Alt+Space',
    'Control+Shift+Space'
  ].filter((value, index, list) => value && list.indexOf(value) === index)

  for (const accelerator of candidates) {
    try {
      if (globalShortcut.register(accelerator, handleGlobalShortcut)) {
        currentShortcut = accelerator
        if (accelerator !== preferred) {
          getDb().updateSettings({ shortcut: accelerator })
        }
        return
      }
    } catch {
      // Try the next candidate.
    }
  }
  currentShortcut = ''
}

function changeShortcut(accelerator: string): { ok: boolean; error?: string } {
  if (!accelerator || accelerator === currentShortcut) return { ok: true }
  const previous = currentShortcut
  if (previous) globalShortcut.unregister(previous)
  let registered = false
  try {
    registered = globalShortcut.register(accelerator, handleGlobalShortcut)
  } catch {
    registered = false
  }
  if (!registered) {
    if (previous) {
      try {
        globalShortcut.register(previous, handleGlobalShortcut)
      } catch {
        // Keep the app usable even if re-registration fails.
      }
    }
    return { ok: false, error: '这个快捷键已经被其他程序占用，请换一个。' }
  }
  currentShortcut = accelerator
  return { ok: true }
}

function applyAutoLaunch(enabled: boolean): void {
  if (process.platform !== 'win32') return
  if (process.env.FLOAT_NOTES_DISABLE_AUTOLAUNCH === '1') return
  if (!app.isPackaged && process.env.FLOAT_NOTES_ALLOW_DEV_AUTOLAUNCH !== '1') return
  try {
    if (app.isPackaged) {
      app.setLoginItemSettings({ openAtLogin: enabled, path: process.execPath, args: ['--no-sandbox'] })
    } else {
      app.setLoginItemSettings({
        openAtLogin: enabled,
        path: process.execPath,
        args: [app.getAppPath()]
      })
    }
  } catch {
    // Auto-launch is a convenience, not a critical path.
  }
}

// -----------------------------------------------------------------------------
// Reminder scheduler
// -----------------------------------------------------------------------------

function showReminderNotification(candidate: ReminderCandidate): void {
  const event: ReminderEvent = {
    id: candidate.id,
    content: candidate.content,
    remark: candidate.remark,
    dueAt: candidate.dueAt,
    remindAt: candidate.remindAt
  }
  try {
    if (Notification.isSupported()) {
      const notification = new Notification({
        title: '小虎斑便签 · 待办提醒',
        body: candidate.content,
        icon: iconPath('icon.ico'),
        timeoutType: 'default'
      })
      liveNotifications.add(notification)
      notification.on('close', () => liveNotifications.delete(notification))
      notification.on('failed', () => liveNotifications.delete(notification))
      notification.on('click', () => {
        liveNotifications.delete(notification)
        focusTodoFromReminder(candidate.id)
      })
      notification.show()
    }
  } catch (error) {
    console.error('Notification failed:', error)
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('app:reminder', event)
  }
}

function checkReminders(): void {
  if (!database || checkingReminders) return
  checkingReminders = true
  try {
    const due = database.listDueReminders()
    for (const candidate of due) {
      const changed = database.markReminderSent(candidate.id, candidate.remindAt)
      if (changed) showReminderNotification(candidate)
    }
  } catch (error) {
    console.error('Reminder check failed:', error)
  } finally {
    checkingReminders = false
  }
}

function startReminderScheduler(): void {
  if (reminderTimer) clearInterval(reminderTimer)
  reminderTimer = setInterval(() => {
    try {
      database?.backupDailyIfNeeded()
    } catch {
      // Ignore daily backup failures; the next check will retry.
    }
    checkReminders()
  }, REMINDER_INTERVAL_MS)
  checkReminders()
}

// -----------------------------------------------------------------------------
// Main window
// -----------------------------------------------------------------------------

function createWindow(): void {
  const initialMode = getModeFromSettings()
  currentMode = initialMode
  const bounds = resolveInitialBounds(initialMode)
  const settings = getDb().getSettings()

  mainWindow = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    minWidth: initialMode === 'expanded' ? MIN_EXPANDED_WIDTH : 220,
    minHeight: initialMode === 'expanded' ? MIN_EXPANDED_HEIGHT : 56,
    maxWidth: initialMode === 'expanded' ? MAX_EXPANDED_WIDTH : 560,
    maxHeight: initialMode === 'expanded' ? MAX_EXPANDED_HEIGHT : 120,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: initialMode === 'expanded',
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    autoHideMenuBar: true,
    title: '小虎斑便签',
    icon: iconPath('icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false,
      devTools: !app.isPackaged || process.env.FLOAT_NOTES_DEVTOOLS === '1'
    }
  })

  mainWindow.setAlwaysOnTop(settings.alwaysOnTop, 'floating')
  applyWindowOpacity(settings.opacity)

  mainWindow.on('ready-to-show', () => {
    if (!mainWindow) return
    if (process.env.FLOAT_NOTES_START_HIDDEN !== '1') {
      mainWindow.show()
      mainWindow.focus()
    }
    emitWindowState()
  })

  mainWindow.on('show', () => {
    applyWindowOpacity(getDb().getSettings().opacity)
    emitWindowState()
  })
  mainWindow.on('hide', () => emitWindowState())
  mainWindow.on('moved', () => scheduleBoundsSave())
  mainWindow.on('resized', () => scheduleBoundsSave())
  mainWindow.on('close', (event) => {
    if (isQuitting) return
    event.preventDefault()
    mainWindow?.hide()
  })
  mainWindow.on('closed', () => {
    mainWindow = null
  })

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const devUrl = process.env.ELECTRON_RENDERER_URL
    if (devUrl && url.startsWith(devUrl)) return
    event.preventDefault()
  })

  if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'))
  }
}

// -----------------------------------------------------------------------------
// IPC API
// -----------------------------------------------------------------------------

function buildBootstrap(): BootstrapData {
  const db = getDb()
  return {
    todos: db.listTodos(),
    tags: db.listTags(),
    settings: db.getSettings(),
    window: getWindowState(),
    appInfo: {
      version: app.getVersion(),
      dataDir: getStoreRoot(),
      backupCount: db.listBackups().length
    }
  }
}

function registerIpc(): void {
  ipcMain.handle('app:bootstrap', () => buildBootstrap())

  ipcMain.handle('todo:create', (_event, input: TodoInput) => {
    const todo = getDb().createTodo(input)
    void checkReminders()
    return todo
  })
  ipcMain.handle('todo:update', (_event, id: string, patch: TodoPatch) => {
    const todo = getDb().updateTodo(String(id), patch ?? {})
    void checkReminders()
    return todo
  })
  ipcMain.handle('todo:toggle', (_event, id: string, done: boolean) => getDb().toggleTodo(String(id), Boolean(done)))
  ipcMain.handle('todo:softDelete', (_event, id: string) => getDb().softDeleteTodo(String(id)))
  ipcMain.handle('todo:restore', (_event, id: string) => getDb().restoreTodo(String(id)))
  ipcMain.handle('todo:purge', (_event, id: string) => {
    getDb().purgeTodo(String(id))
  })
  ipcMain.handle('todo:emptyTrash', () => getDb().emptyTrash())
  ipcMain.handle('todo:reorder', (_event, ids: string[]) => getDb().reorderTodos(Array.isArray(ids) ? ids.map(String) : []))

  ipcMain.handle('window:setAlwaysOnTop', (_event, value: boolean) => setAlwaysOnTop(Boolean(value)))
  ipcMain.handle('window:setLocked', (_event, value: boolean) => setLocked(Boolean(value)))
  ipcMain.on('window:setLockInteractive', (_event, value: boolean) => setLockInteractive(Boolean(value)))
  ipcMain.handle('window:beginResize', (_event, direction: unknown) => beginWindowResize(direction))
  ipcMain.handle('window:resizeBy', (_event, dx: unknown, dy: unknown) => resizeWindowBy(dx, dy))
  ipcMain.handle('window:endResize', () => endWindowResize())
  ipcMain.handle('window:collapse', () => setWindowMode('collapsed'))
  ipcMain.handle('window:expand', () => setWindowMode('expanded'))
  ipcMain.handle('window:hide', () => hideWindow())
  ipcMain.handle('window:show', () => {
    showAndUnlockFocus()
    return getWindowState()
  })

  ipcMain.handle('settings:set', (_event, patch: Partial<UserSettings>): PreferencesResult => {
    const db = getDb()
    const current = db.getSettings()
    const safePatch: Partial<UserSettings> = {}
    if (patch && typeof patch.theme === 'string') safePatch.theme = patch.theme
    if (patch && typeof patch.launchAtLogin === 'boolean') safePatch.launchAtLogin = patch.launchAtLogin
    if (patch && typeof patch.opacity === 'number' && Number.isFinite(patch.opacity)) {
      safePatch.opacity = Math.min(WINDOW_OPACITY_MAX, Math.max(WINDOW_OPACITY_MIN, Math.round(patch.opacity)))
    }
    let warning: string | undefined

    if (patch && typeof patch.shortcut === 'string' && patch.shortcut !== current.shortcut) {
      const result = changeShortcut(patch.shortcut)
      if (!result.ok) {
        warning = result.error
      } else {
        safePatch.shortcut = patch.shortcut
      }
    }

    const settings = db.updateSettings(safePatch)
    if (typeof safePatch.launchAtLogin === 'boolean') applyAutoLaunch(safePatch.launchAtLogin)
    if (typeof safePatch.opacity === 'number') applyWindowOpacity(settings.opacity)
    emitWindowState()
    return { settings, window: getWindowState(), warning }
  })

  ipcMain.handle('app:backupNow', (): BackupResult => {
    try {
      const result = getDb().backupNow()
      return { ok: true, path: result.path, count: result.count }
    } catch (error) {
      return { ok: false, message: errorMessage(error) }
    }
  })

  ipcMain.handle('app:exportData', async (): Promise<FileActionResult> => {
    try {
      const db = getDb()
      const defaultName = `小虎斑便签-备份-${new Date().toISOString().slice(0, 10)}.json`
      const options = {
        title: '导出小虎斑便签数据',
        defaultPath: path.join(app.getPath('documents'), defaultName),
        filters: [{ name: 'JSON 备份', extensions: ['json'] }]
      }
      const result = mainWindow
        ? await dialog.showSaveDialog(mainWindow, options)
        : await dialog.showSaveDialog(options)
      if (result.canceled || !result.filePath) return { ok: false, canceled: true }
      await fs.promises.writeFile(result.filePath, JSON.stringify(db.exportSnapshot(), null, 2), 'utf8')
      return { ok: true, path: result.filePath }
    } catch (error) {
      return { ok: false, message: errorMessage(error) }
    }
  })

  ipcMain.handle('app:importData', async (): Promise<ImportResult> => {
    try {
      const db = getDb()
      const options = {
        title: '导入小虎斑便签数据',
        properties: ['openFile' as const],
        filters: [{ name: 'JSON 备份', extensions: ['json'] }]
      }
      const result = mainWindow
        ? await dialog.showOpenDialog(mainWindow, options)
        : await dialog.showOpenDialog(options)
      if (result.canceled || !result.filePaths[0]) return { ok: false, canceled: true }
      const filePath = result.filePaths[0]
      const stat = await fs.promises.stat(filePath)
      if (stat.size > 20 * 1024 * 1024) return { ok: false, message: '备份文件过大，无法导入' }
      const raw = await fs.promises.readFile(filePath, 'utf8')
      let parsed: unknown
      try {
        parsed = JSON.parse(raw)
      } catch {
        return { ok: false, message: '导入文件不是有效的 JSON' }
      }
      db.importSnapshot(parsed)
      return { ok: true, data: buildBootstrap(), path: filePath }
    } catch (error) {
      return { ok: false, message: errorMessage(error) }
    }
  })

  ipcMain.handle('app:openDataDir', async () => {
    const error = await shell.openPath(getStoreRoot())
    if (error) throw new Error(error)
  })
}

// -----------------------------------------------------------------------------
// App lifecycle
// -----------------------------------------------------------------------------

if (gotSingleInstanceLock) {
  app.on('second-instance', () => {
    showAndUnlockFocus()
  })

  app.whenReady().then(async () => {
    try {
      migrateLegacyStore()
      database = new NotesDatabase(getStoreRoot())
      await database.init()
      const settings = database.getSettings()
      currentMode = getModeFromSettings()
      registerIpc()
      createWindow()
      createTray()
      registerStartupShortcut(settings.shortcut)
      startReminderScheduler()
      if (app.isPackaged && settings.launchAtLogin) applyAutoLaunch(true)

      powerMonitor.on('resume', () => checkReminders())
      powerMonitor.on('unlock-screen', () => checkReminders())
    } catch (error) {
      console.error('Failed to start XiaoHuBanNotes:', error)
      dialog.showErrorBox('小虎斑便签启动失败', errorMessage(error))
      app.quit()
    }
  })

  app.on('activate', () => {
    showAndUnlockFocus()
  })

  app.on('window-all-closed', () => {
    // The app lives in the system tray until the user explicitly quits.
  })

  app.on('before-quit', () => {
    isQuitting = true
    if (boundsSaveTimer) {
      clearTimeout(boundsSaveTimer)
      boundsSaveTimer = null
    }
    if (reminderTimer) {
      clearInterval(reminderTimer)
      reminderTimer = null
    }
    globalShortcut.unregisterAll()
    try {
      database?.close()
    } catch {
      // Never block exit.
    }
  })
}
