export const THEME_IDS = ['cream', 'mint', 'rose', 'night'] as const
export type ThemeId = (typeof THEME_IDS)[number]

/** Native window opacity, kept as a whole percentage so it is easy to persist. */
export const WINDOW_OPACITY_MIN = 30
export const WINDOW_OPACITY_MAX = 100
export const WINDOW_OPACITY_STEP = 5

export const SHORTCUT_OPTIONS = [
  { value: 'Alt+Shift+Space', label: 'Alt + Shift + 空格' },
  { value: 'Control+Alt+Space', label: 'Ctrl + Alt + 空格' },
  { value: 'Control+Shift+Space', label: 'Ctrl + Shift + 空格' },
  { value: 'Alt+Shift+N', label: 'Alt + Shift + N' }
] as const

export type Priority = 0 | 1 | 2
export type TodoStatus = 'open' | 'done'
export type ReminderStatus = 'none' | 'pending' | 'sent'
export type WindowMode = 'expanded' | 'collapsed'
export const RESIZE_DIRECTIONS = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'] as const
export type ResizeDirection = (typeof RESIZE_DIRECTIONS)[number]

export interface WindowBounds {
  x: number
  y: number
  width: number
  height: number
}

export interface Tag {
  id: string
  name: string
  color: string
}

export interface Todo {
  id: string
  content: string
  remark: string
  status: TodoStatus
  priority: Priority
  dueAt: string | null
  remindAt: string | null
  remindStatus: ReminderStatus
  completedAt: string | null
  sortOrder: number
  createdAt: string
  updatedAt: string
  deletedAt: string | null
  tags: Tag[]
}

export interface TodoInput {
  content: string
  remark?: string | null
  priority?: Priority
  dueAt?: string | null
  remindAt?: string | null
  tags?: string[]
}

export interface TodoPatch {
  content?: string
  remark?: string | null
  priority?: Priority
  dueAt?: string | null
  remindAt?: string | null
  tags?: string[]
}

export interface UserSettings {
  theme: ThemeId
  alwaysOnTop: boolean
  launchAtLogin: boolean
  shortcut: string
  /** Whole percentage: 30 means mostly transparent, 100 means fully solid. */
  opacity: number
}

export interface WindowState {
  mode: WindowMode
  alwaysOnTop: boolean
  locked: boolean
  visible: boolean
}

export interface AppInfo {
  version: string
  dataDir: string
  backupCount: number
}

export interface BootstrapData {
  todos: Todo[]
  tags: Tag[]
  settings: UserSettings
  window: WindowState
  appInfo: AppInfo
}

export interface PreferencesResult {
  settings: UserSettings
  window: WindowState
  warning?: string
}

export interface BackupResult {
  ok: boolean
  path?: string
  count?: number
  message?: string
}

export interface FileActionResult {
  ok: boolean
  canceled?: boolean
  message?: string
  path?: string
}

export interface ImportResult extends FileActionResult {
  data?: BootstrapData
}

export interface ReminderEvent {
  id: string
  content: string
  remark: string
  dueAt: string | null
  remindAt: string | null
}

export interface FloatNotesApi {
  bootstrap: () => Promise<BootstrapData>
  createTodo: (input: TodoInput) => Promise<Todo>
  updateTodo: (id: string, patch: TodoPatch) => Promise<Todo>
  toggleTodo: (id: string, done: boolean) => Promise<Todo>
  softDeleteTodo: (id: string) => Promise<Todo>
  restoreTodo: (id: string) => Promise<Todo>
  purgeTodo: (id: string) => Promise<void>
  emptyTrash: () => Promise<void>
  reorderTodos: (ids: string[]) => Promise<Todo[]>
  setAlwaysOnTop: (value: boolean) => Promise<WindowState>
  setLocked: (value: boolean) => Promise<WindowState>
  /** While locked, tell the main process when the pointer is over an interactive control. */
  setLockInteractive: (active: boolean) => void
  setPreferences: (
    patch: Partial<Pick<UserSettings, 'theme' | 'launchAtLogin' | 'shortcut' | 'opacity'>>
  ) => Promise<PreferencesResult>
  backupNow: () => Promise<BackupResult>
  exportData: () => Promise<FileActionResult>
  importData: () => Promise<ImportResult>
  openDataDir: () => Promise<void>
  collapseWindow: () => Promise<WindowState>
  expandWindow: () => Promise<WindowState>
  hideWindow: () => Promise<void>
  showWindow: () => Promise<WindowState>
  beginWindowResize: (direction: ResizeDirection) => Promise<WindowBounds | null>
  resizeWindowBy: (dx: number, dy: number) => Promise<WindowBounds | null>
  endWindowResize: () => Promise<void>
  onWindowState: (callback: (state: WindowState) => void) => () => void
  onFocusTodo: (callback: (id: string) => void) => () => void
  onQuickAdd: (callback: () => void) => () => void
  onReminder: (callback: (event: ReminderEvent) => void) => () => void
}
