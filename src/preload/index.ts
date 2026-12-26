import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { FloatNotesApi, ReminderEvent, WindowState } from '../shared/types'

function subscribe<T>(channel: string, callback: (payload: T) => void): () => void {
  const listener = (_event: IpcRendererEvent, payload: T): void => callback(payload)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

const api: FloatNotesApi = {
  bootstrap: () => ipcRenderer.invoke('app:bootstrap'),
  createTodo: (input) => ipcRenderer.invoke('todo:create', input),
  updateTodo: (id, patch) => ipcRenderer.invoke('todo:update', id, patch),
  toggleTodo: (id, done) => ipcRenderer.invoke('todo:toggle', id, done),
  softDeleteTodo: (id) => ipcRenderer.invoke('todo:softDelete', id),
  restoreTodo: (id) => ipcRenderer.invoke('todo:restore', id),
  purgeTodo: (id) => ipcRenderer.invoke('todo:purge', id),
  emptyTrash: () => ipcRenderer.invoke('todo:emptyTrash'),
  reorderTodos: (ids) => ipcRenderer.invoke('todo:reorder', ids),
  setAlwaysOnTop: (value) => ipcRenderer.invoke('window:setAlwaysOnTop', value),
  setLocked: (value) => ipcRenderer.invoke('window:setLocked', value),
  setLockInteractive: (active) => ipcRenderer.send('window:setLockInteractive', active),
  setPreferences: (patch) => ipcRenderer.invoke('settings:set', patch),
  backupNow: () => ipcRenderer.invoke('app:backupNow'),
  exportData: () => ipcRenderer.invoke('app:exportData'),
  importData: () => ipcRenderer.invoke('app:importData'),
  openDataDir: () => ipcRenderer.invoke('app:openDataDir'),
  collapseWindow: () => ipcRenderer.invoke('window:collapse'),
  expandWindow: () => ipcRenderer.invoke('window:expand'),
  hideWindow: () => ipcRenderer.invoke('window:hide'),
  showWindow: () => ipcRenderer.invoke('window:show'),
  beginWindowResize: (direction) => ipcRenderer.invoke('window:beginResize', direction),
  resizeWindowBy: (dx, dy) => ipcRenderer.invoke('window:resizeBy', dx, dy),
  endWindowResize: () => ipcRenderer.invoke('window:endResize'),
  onWindowState: (callback) => subscribe<WindowState>('window:state', callback),
  onFocusTodo: (callback) => subscribe<string>('app:focus-todo', callback),
  onQuickAdd: (callback) => subscribe<void>('app:quick-add', () => callback()),
  onReminder: (callback) => subscribe<ReminderEvent>('app:reminder', callback)
}

contextBridge.exposeInMainWorld('floatNotes', api)
