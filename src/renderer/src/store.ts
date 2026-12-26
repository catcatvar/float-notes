import { create } from 'zustand'
import {
  WINDOW_OPACITY_MAX,
  type AppInfo,
  type BackupResult,
  type BootstrapData,
  type PreferencesResult,
  type Tag,
  type ThemeId,
  type Todo,
  type TodoInput,
  type TodoPatch,
  type UserSettings,
  type WindowState
} from '../../shared/types'
import { readableError } from './lib/errors'

export type ViewId = 'all' | 'today' | 'upcoming' | 'done' | 'trash'
export type ToastKind = 'success' | 'error' | 'info' | 'reminder'

export interface ToastItem {
  id: number
  kind: ToastKind
  message: string
  actionLabel?: string
  action?: () => void | Promise<void>
  duration?: number
}

interface AppStore {
  ready: boolean
  fatalError: string | null
  todos: Todo[]
  tags: Tag[]
  settings: UserSettings
  windowState: WindowState
  appInfo: AppInfo | null
  view: ViewId
  searchOpen: boolean
  searchQuery: string
  toast: ToastItem | null

  init: () => Promise<void>
  refresh: () => Promise<void>
  applyBootstrap: (data: BootstrapData) => void
  handleWindowState: (state: WindowState) => void

  createTodo: (input: TodoInput) => Promise<Todo>
  updateTodo: (id: string, patch: TodoPatch) => Promise<Todo>
  toggleTodo: (id: string, done: boolean) => Promise<Todo>
  deleteTodo: (id: string) => Promise<Todo>
  restoreTodo: (id: string) => Promise<Todo>
  purgeTodo: (id: string) => Promise<void>
  emptyTrash: () => Promise<void>
  reorderTodos: (ids: string[]) => Promise<void>

  setAlwaysOnTop: (value: boolean) => Promise<void>
  setLocked: (value: boolean) => Promise<void>
  setTheme: (theme: ThemeId) => Promise<void>
  setOpacity: (opacity: number) => Promise<PreferencesResult>
  setPreferences: (
    patch: Partial<Pick<UserSettings, 'theme' | 'launchAtLogin' | 'shortcut' | 'opacity'>>
  ) => Promise<PreferencesResult>

  backupNow: () => Promise<BackupResult>
  setView: (view: ViewId) => void
  toggleSearch: () => void
  setSearchQuery: (query: string) => void
  showToast: (toast: Omit<ToastItem, 'id'>) => void
  dismissToast: (id?: number) => void
}

const DEFAULT_SETTINGS: UserSettings = {
  theme: 'cream',
  alwaysOnTop: true,
  launchAtLogin: false,
  shortcut: 'Alt+Shift+Space',
  opacity: WINDOW_OPACITY_MAX
}
const DEFAULT_WINDOW: WindowState = {
  mode: 'expanded',
  alwaysOnTop: true,
  locked: false,
  visible: true
}

let toastSequence = 0
let opacityRequestSequence = 0

function collectTags(todos: Todo[]): Tag[] {
  const map = new Map<string, Tag>()
  for (const todo of todos) {
    for (const tag of todo.tags) {
      if (!map.has(tag.id)) map.set(tag.id, tag)
    }
  }
  return [...map.values()]
}

function mergeTodo(todos: Todo[], todo: Todo): Todo[] {
  const index = todos.findIndex((item) => item.id === todo.id)
  if (index < 0) return [...todos, todo]
  const next = [...todos]
  next[index] = todo
  return next
}

export const useAppStore = create<AppStore>((set, get) => ({
  ready: false,
  fatalError: null,
  todos: [],
  tags: [],
  settings: DEFAULT_SETTINGS,
  windowState: DEFAULT_WINDOW,
  appInfo: null,
  view: 'all',
  searchOpen: false,
  searchQuery: '',
  toast: null,

  init: async () => {
    try {
      const data = await window.floatNotes.bootstrap()
      get().applyBootstrap(data)
    } catch (error) {
      set({ fatalError: readableError(error) })
    }
  },

  refresh: async () => {
    try {
      const data = await window.floatNotes.bootstrap()
      get().applyBootstrap(data)
    } catch {
      // A transient refresh failure should never wipe the visible list.
    }
  },

  applyBootstrap: (data) => {
    set({
      ready: true,
      fatalError: null,
      todos: data.todos,
      tags: data.tags,
      settings: data.settings,
      windowState: data.window,
      appInfo: data.appInfo
    })
  },

  handleWindowState: (state) => {
    const previous = get().windowState
    set({
      windowState: state,
      settings: { ...get().settings, alwaysOnTop: state.alwaysOnTop }
    })
    if (state.visible && !previous.visible && get().ready) void get().refresh()
  },

  createTodo: async (input) => {
    const todo = await window.floatNotes.createTodo(input)
    const todos = [...get().todos, todo]
    set({ todos, tags: collectTags(todos) })
    return todo
  },

  updateTodo: async (id, patch) => {
    const todo = await window.floatNotes.updateTodo(id, patch)
    const todos = mergeTodo(get().todos, todo)
    set({ todos, tags: collectTags(todos) })
    return todo
  },

  toggleTodo: async (id, done) => {
    const todo = await window.floatNotes.toggleTodo(id, done)
    const todos = mergeTodo(get().todos, todo)
    set({ todos, tags: collectTags(todos) })
    return todo
  },

  deleteTodo: async (id) => {
    const todo = await window.floatNotes.softDeleteTodo(id)
    const todos = mergeTodo(get().todos, todo)
    set({ todos })
    return todo
  },

  restoreTodo: async (id) => {
    const todo = await window.floatNotes.restoreTodo(id)
    const todos = mergeTodo(get().todos, todo)
    set({ todos, tags: collectTags(todos) })
    return todo
  },

  purgeTodo: async (id) => {
    await window.floatNotes.purgeTodo(id)
    const todos = get().todos.filter((todo) => todo.id !== id)
    set({ todos, tags: collectTags(todos) })
  },

  emptyTrash: async () => {
    await window.floatNotes.emptyTrash()
    const todos = get().todos.filter((todo) => !todo.deletedAt)
    set({ todos, tags: collectTags(todos) })
  },

  reorderTodos: async (ids) => {
    const todos = await window.floatNotes.reorderTodos(ids)
    set({ todos, tags: collectTags(todos) })
  },

  setAlwaysOnTop: async (value) => {
    const state = await window.floatNotes.setAlwaysOnTop(value)
    set({
      windowState: state,
      settings: { ...get().settings, alwaysOnTop: state.alwaysOnTop }
    })
  },

  setLocked: async (value) => {
    const state = await window.floatNotes.setLocked(value)
    set({ windowState: state })
  },

  setTheme: async (theme) => {
    await get().setPreferences({ theme })
  },

  setOpacity: async (opacity) => {
    const request = ++opacityRequestSequence
    const result = await window.floatNotes.setPreferences({ opacity })
    // A quick slider drag can leave older responses in flight. Keep the UI
    // pinned to the most recent value instead of flashing back to stale ones.
    if (request === opacityRequestSequence) {
      set({
        settings: result.settings,
        windowState: result.window
      })
    }
    return result
  },

  setPreferences: async (patch) => {
    const result = await window.floatNotes.setPreferences(patch)
    set({
      settings: result.settings,
      windowState: result.window
    })
    return result
  },

  backupNow: async () => {
    const result = await window.floatNotes.backupNow()
    if (result.ok && typeof result.count === 'number') {
      const info = get().appInfo
      if (info) set({ appInfo: { ...info, backupCount: result.count } })
      get().showToast({ kind: 'success', message: '备份完成，数据已经稳稳收好', duration: 2600 })
    } else {
      get().showToast({ kind: 'error', message: result.message || '备份没有成功' })
    }
    return result
  },

  setView: (view) => set({ view }),
  toggleSearch: () => {
    const next = !get().searchOpen
    set({ searchOpen: next, searchQuery: next ? get().searchQuery : '' })
  },
  setSearchQuery: (query) => set({ searchQuery: query }),

  showToast: (toast) => {
    toastSequence += 1
    set({ toast: { ...toast, id: toastSequence } })
  },

  dismissToast: (id) => {
    const current = get().toast
    if (!current) return
    if (id === undefined || current.id === id) set({ toast: null })
  }
}))
