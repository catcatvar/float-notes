import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { randomUUID } from 'node:crypto'
import initSqlJs, { type Database } from 'sql.js'
import {
  SHORTCUT_OPTIONS,
  THEME_IDS,
  WINDOW_OPACITY_MAX,
  WINDOW_OPACITY_MIN,
  type Priority,
  type ReminderStatus,
  type Tag,
  type ThemeId,
  type Todo,
  type TodoInput,
  type TodoPatch,
  type TodoStatus,
  type UserSettings
} from '../shared/types'

const requireFromHere = createRequire(import.meta.url)

const TAG_COLORS = ['#D97757', '#6F8C78', '#D8A04C', '#6D8DB5', '#B2769B', '#6C9A9A']
const DEFAULT_SETTINGS: UserSettings = {
  theme: 'cream',
  alwaysOnTop: true,
  launchAtLogin: false,
  shortcut: 'Alt+Shift+Space',
  opacity: WINDOW_OPACITY_MAX
}
const MAX_BACKUPS = 7
const DEFAULT_NOTE_ID = 'inbox'

/**
 * Copy a store from a previous brand name to the new userData directory.
 * The copy is staged first so an interrupted migration never leaves a partial
 * store at the destination. Existing destination data is never overwritten.
 */
export function migrateStoreDirectory(legacyStoreDir: string, newStoreDir: string): boolean {
  if (fs.existsSync(newStoreDir) || !fs.existsSync(legacyStoreDir)) return false
  const staging = `${newStoreDir}.migrating`
  try {
    fs.rmSync(staging, { recursive: true, force: true })
    fs.mkdirSync(path.dirname(newStoreDir), { recursive: true })
    fs.cpSync(legacyStoreDir, staging, { recursive: true, force: true })
    fs.renameSync(staging, newStoreDir)
    return true
  } catch (error) {
    try {
      fs.rmSync(staging, { recursive: true, force: true })
    } catch {
      // Best-effort cleanup; the original legacy store is untouched.
    }
    throw error
  }
}

interface TodoRow {
  id: string
  note_id: string
  content: string
  remark: string
  status: string
  priority: number
  due_at: string | null
  remind_at: string | null
  remind_status: string
  completed_at: string | null
  sort_order: number
  created_at: string
  updated_at: string
  deleted_at: string | null
}

interface TagRow {
  id: string
  name: string
  color: string
  created_at?: string
}

interface TagLinkRow extends TagRow {
  todo_id: string
}

type DbParam = string | number | null

export interface ReminderCandidate {
  id: string
  content: string
  remark: string
  dueAt: string | null
  remindAt: string
  priority: Priority
}

export interface ExportPayload {
  format: 'float-notes-export'
  version: 1
  exportedAt: string
  todos: Todo[]
  tags: Tag[]
}

function nowIso(): string {
  return new Date().toISOString()
}

function cleanContent(value: unknown): string {
  const content = typeof value === 'string' ? value.trim() : ''
  if (!content) throw new Error('待办内容不能为空')
  if (content.length > 500) throw new Error('待办内容不能超过 500 个字')
  return content
}

function cleanRemark(value: unknown): string {
  if (typeof value !== 'string') return ''
  const remark = value.trim()
  if (remark.length > 2000) throw new Error('备注不能超过 2000 个字')
  return remark
}

function cleanPriority(value: unknown): Priority {
  return value === 1 || value === 2 ? value : 0
}

function cleanOptionalDate(value: unknown, label: string): string | null {
  if (value === null || value === undefined || value === '') return null
  if (typeof value !== 'string' && typeof value !== 'number') throw new Error(`${label}格式不正确`)
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) throw new Error(`${label}格式不正确`)
  return date.toISOString()
}

function asTheme(value: string | null): ThemeId {
  return value && (THEME_IDS as readonly string[]).includes(value) ? (value as ThemeId) : DEFAULT_SETTINGS.theme
}

function asBoolean(value: string | null, fallback: boolean): boolean {
  if (value === 'true') return true
  if (value === 'false') return false
  return fallback
}

function asOpacity(value: unknown, fallback = WINDOW_OPACITY_MAX): number {
  if (value === null || value === undefined || value === '') return fallback
  const numeric = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(numeric)) return fallback
  return Math.min(WINDOW_OPACITY_MAX, Math.max(WINDOW_OPACITY_MIN, Math.round(numeric)))
}

function localStamp(date = new Date()): string {
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
}

function localDateStamp(date = new Date()): string {
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export class NotesDatabase {
  private db!: Database
  private readonly dbDir: string
  private readonly dbPath: string
  private readonly backupsDir: string
  readonly dataDir: string

  constructor(dataDir: string) {
    this.dataDir = dataDir
    this.dbDir = path.join(dataDir, 'data')
    this.dbPath = path.join(this.dbDir, 'float-notes.sqlite')
    this.backupsDir = path.join(dataDir, 'backups')
  }

  async init(): Promise<void> {
    fs.mkdirSync(this.dbDir, { recursive: true })
    fs.mkdirSync(this.backupsDir, { recursive: true })

    const sqlJsDist = path.dirname(requireFromHere.resolve('sql.js'))
    const SQL = await initSqlJs({ locateFile: (file: string) => path.join(sqlJsDist, file) })

    let opened = false
    if (fs.existsSync(this.dbPath)) {
      try {
        this.db = new SQL.Database(fs.readFileSync(this.dbPath))
        this.db.run('PRAGMA foreign_keys = ON')
        this.migrate()
        opened = true
      } catch {
        try {
          this.db?.close()
        } catch {
          // Ignore cleanup errors while recovering.
        }
        const corruptPath = `${this.dbPath}.corrupt-${Date.now()}`
        try {
          fs.copyFileSync(this.dbPath, corruptPath)
        } catch {
          // Recovery should still continue with a backup or a new database.
        }
      }
    }

    if (!opened) {
      for (const backup of this.listBackups()) {
        try {
          this.db = new SQL.Database(fs.readFileSync(backup.path))
          this.db.run('PRAGMA foreign_keys = ON')
          this.migrate()
          opened = true
          break
        } catch {
          try {
            this.db?.close()
          } catch {
            // Try the next backup.
          }
        }
      }
    }

    if (!opened) {
      this.db = new SQL.Database()
      this.db.run('PRAGMA foreign_keys = ON')
      this.migrate()
    }

    const seeded = this.getSetting('seeded')
    if (seeded === null) {
      const count = this.scalar('SELECT COUNT(*) AS count FROM todos') ?? 0
      if (count === 0) this.seedWelcome()
      this.setSetting('seeded', '1')
    }

    this.persist()
    this.backupDailyIfNeeded()
  }

  close(): void {
    try {
      this.persist()
      this.db.close()
    } catch {
      // The process is exiting; avoid blocking shutdown.
    }
  }

  // ---------------------------------------------------------------------------
  // Schema & low-level helpers
  // ---------------------------------------------------------------------------

  private migrate(): void {
    this.db.run(`
      CREATE TABLE IF NOT EXISTS notes (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        color TEXT NOT NULL DEFAULT 'cream',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS todos (
        id TEXT PRIMARY KEY,
        note_id TEXT NOT NULL DEFAULT 'inbox' REFERENCES notes(id) ON DELETE CASCADE,
        content TEXT NOT NULL,
        remark TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done')),
        priority INTEGER NOT NULL DEFAULT 0,
        due_at TEXT,
        remind_at TEXT,
        remind_status TEXT NOT NULL DEFAULT 'none' CHECK (remind_status IN ('none', 'pending', 'sent')),
        completed_at TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_todos_status ON todos(status, deleted_at);
      CREATE INDEX IF NOT EXISTS idx_todos_remind ON todos(remind_status, remind_at);
      CREATE TABLE IF NOT EXISTS tags (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        color TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_tags_name ON tags(name COLLATE NOCASE);
      CREATE TABLE IF NOT EXISTS todo_tags (
        todo_id TEXT NOT NULL REFERENCES todos(id) ON DELETE CASCADE,
        tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
        PRIMARY KEY (todo_id, tag_id)
      );
      CREATE TABLE IF NOT EXISTS reminder_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        todo_id TEXT NOT NULL,
        planned_at TEXT NOT NULL,
        triggered_at TEXT NOT NULL,
        UNIQUE (todo_id, planned_at)
      );
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
      PRAGMA user_version = 1;
    `)
    const now = nowIso()
    this.db.run(
      `INSERT OR IGNORE INTO notes (id, title, color, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`,
      [DEFAULT_NOTE_ID, '我的待办', 'cream', now, now]
    )
  }

  private seedWelcome(): void {
    const now = Date.now()
    const samples: Array<{
      content: string
      remark: string
      priority: Priority
      status: TodoStatus
      dueOffsetHours?: number
      completedOffsetMinutes?: number
      tags: string[]
    }> = [
      {
        content: '点一下左边的圆圈，完成这条待办',
        remark: '完成后的任务会收进「已完成」，随时可以取消完成。',
        priority: 0,
        status: 'open',
        tags: ['上手']
      },
      {
        content: '点开铅笔，设置截止时间和提醒',
        remark: '给待办设个时间，到点会通过系统通知提醒你。记得让小虎斑便签常驻托盘。',
        priority: 1,
        status: 'open',
        dueOffsetHours: 3,
        tags: ['上手']
      },
      {
        content: '拖动顶部标题栏，把小窗放到顺手的位置',
        remark: '图钉控制置顶，锁图标可以让小窗鼠标穿透；Alt+Shift+空格 可随时呼出或隐藏。',
        priority: 0,
        status: 'open',
        tags: ['上手']
      },
      {
        content: '欢迎使用小虎斑便签',
        remark: '这是你的第一条已完成待办，可以点圆圈恢复。',
        priority: 0,
        status: 'done',
        completedOffsetMinutes: 15,
        tags: []
      }
    ]

    this.tx(() => {
      samples.forEach((sample, index) => {
        const id = randomUUID()
        const createdAt = new Date(now - (samples.length - index) * 60_000).toISOString()
        const dueAt = sample.dueOffsetHours ? new Date(now + sample.dueOffsetHours * 3_600_000).toISOString() : null
        const completedAt = sample.completedOffsetMinutes
          ? new Date(now - sample.completedOffsetMinutes * 60_000).toISOString()
          : null
        this.db.run(
          `INSERT INTO todos
            (id, note_id, content, remark, status, priority, due_at, remind_at, remind_status, completed_at, sort_order, created_at, updated_at, deleted_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, NULL, 'none', ?, ?, ?, ?, NULL)`,
          [
            id,
            DEFAULT_NOTE_ID,
            sample.content,
            sample.remark,
            sample.status,
            sample.priority,
            dueAt,
            completedAt,
            index,
            createdAt,
            createdAt
          ]
        )
        this.setTodoTags(id, sample.tags)
      })
    })
  }

  private all<T>(sql: string, params: DbParam[] = []): T[] {
    const statement = this.db.prepare(sql)
    try {
      statement.bind(params)
      const rows: T[] = []
      while (statement.step()) rows.push(statement.getAsObject() as unknown as T)
      return rows
    } finally {
      statement.free()
    }
  }

  private one<T>(sql: string, params: DbParam[] = []): T | null {
    return this.all<T>(sql, params)[0] ?? null
  }

  private scalar(sql: string, params: DbParam[] = []): number | null {
    const row = this.one<Record<string, unknown>>(sql, params)
    if (!row) return null
    const value = Object.values(row)[0]
    return typeof value === 'number' ? value : Number(value)
  }

  private tx<T>(fn: () => T): T {
    this.db.run('BEGIN IMMEDIATE')
    try {
      const result = fn()
      this.db.run('COMMIT')
      this.persist()
      return result
    } catch (error) {
      try {
        this.db.run('ROLLBACK')
      } catch {
        // Ignore rollback errors.
      }
      throw error
    }
  }

  private persist(): void {
    const tmpPath = `${this.dbPath}.tmp`
    fs.writeFileSync(tmpPath, Buffer.from(this.db.export()))
    try {
      fs.renameSync(tmpPath, this.dbPath)
    } catch {
      fs.copyFileSync(tmpPath, this.dbPath)
      fs.rmSync(tmpPath, { force: true })
    }
  }

  // ---------------------------------------------------------------------------
  // Settings
  // ---------------------------------------------------------------------------

  getSetting(key: string): string | null {
    const row = this.one<{ value: string }>('SELECT value FROM settings WHERE key = ?', [key])
    return row ? row.value : null
  }

  setSetting(key: string, value: string): void {
    this.tx(() => {
      this.db.run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [key, value])
    })
  }

  getSettings(): UserSettings {
    const shortcut = this.getSetting('shortcut')
    return {
      theme: asTheme(this.getSetting('theme')),
      alwaysOnTop: asBoolean(this.getSetting('alwaysOnTop'), DEFAULT_SETTINGS.alwaysOnTop),
      launchAtLogin: asBoolean(this.getSetting('launchAtLogin'), DEFAULT_SETTINGS.launchAtLogin),
      shortcut:
        shortcut && SHORTCUT_OPTIONS.some((option) => option.value === shortcut)
          ? shortcut
          : DEFAULT_SETTINGS.shortcut,
      opacity: asOpacity(this.getSetting('opacity'))
    }
  }

  updateSettings(patch: Partial<UserSettings>): UserSettings {
    const next: UserSettings = { ...this.getSettings(), ...patch }
    if (!(THEME_IDS as readonly string[]).includes(next.theme)) next.theme = DEFAULT_SETTINGS.theme
    if (!SHORTCUT_OPTIONS.some((option) => option.value === next.shortcut)) {
      next.shortcut = DEFAULT_SETTINGS.shortcut
    }
    next.opacity = asOpacity(next.opacity)
    this.tx(() => {
      for (const key of ['theme', 'alwaysOnTop', 'launchAtLogin', 'shortcut', 'opacity'] as const) {
        this.db.run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [key, String(next[key])])
      }
    })
    return next
  }

  // ---------------------------------------------------------------------------
  // Todos & tags
  // ---------------------------------------------------------------------------

  listTodos(): Todo[] {
    const rows = this.all<TodoRow>(
      'SELECT * FROM todos ORDER BY sort_order ASC, created_at ASC'
    )
    const links = this.all<TagLinkRow>(
      `SELECT tt.todo_id, t.id, t.name, t.color
       FROM todo_tags tt JOIN tags t ON t.id = tt.tag_id
       ORDER BY t.created_at ASC, t.name ASC`
    )
    const tagsByTodo = new Map<string, Tag[]>()
    for (const link of links) {
      const list = tagsByTodo.get(link.todo_id) ?? []
      list.push({ id: link.id, name: link.name, color: link.color })
      tagsByTodo.set(link.todo_id, list)
    }
    return rows.map((row) => this.mapTodo(row, tagsByTodo.get(row.id) ?? []))
  }

  listTags(): Tag[] {
    return this.all<TagRow>('SELECT id, name, color FROM tags ORDER BY created_at ASC, name ASC').map(
      (row) => ({ id: row.id, name: row.name, color: row.color })
    )
  }

  getTodo(id: string): Todo {
    const todo = this.listTodos().find((item) => item.id === id)
    if (!todo) throw new Error('这条待办已经不存在了')
    return todo
  }

  private mapTodo(row: TodoRow, tags: Tag[]): Todo {
    return {
      id: row.id,
      content: row.content,
      remark: row.remark ?? '',
      status: row.status === 'done' ? 'done' : 'open',
      priority: cleanPriority(row.priority),
      dueAt: row.due_at,
      remindAt: row.remind_at,
      remindStatus: (['none', 'pending', 'sent'].includes(row.remind_status)
        ? row.remind_status
        : 'none') as ReminderStatus,
      completedAt: row.completed_at,
      sortOrder: row.sort_order,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      deletedAt: row.deleted_at,
      tags
    }
  }

  createTodo(input: TodoInput): Todo {
    const content = cleanContent(input.content)
    const remark = cleanRemark(input.remark)
    const priority = cleanPriority(input.priority)
    const dueAt = cleanOptionalDate(input.dueAt, '截止时间')
    const remindAt = cleanOptionalDate(input.remindAt, '提醒时间')
    if (remindAt && new Date(remindAt).getTime() <= Date.now()) {
      throw new Error('提醒时间需要晚于当前时间')
    }
    const id = randomUUID()
    const now = nowIso()
    // New tasks go to the top of the list so a quick capture is immediately visible.
    const nextSort = (this.scalar('SELECT COALESCE(MIN(sort_order), 1) - 1 AS next FROM todos') ?? -1) as number

    this.tx(() => {
      this.db.run(
        `INSERT INTO todos
          (id, note_id, content, remark, status, priority, due_at, remind_at, remind_status, completed_at, sort_order, created_at, updated_at, deleted_at)
         VALUES (?, ?, ?, ?, 'open', ?, ?, ?, ?, NULL, ?, ?, ?, NULL)`,
        [id, DEFAULT_NOTE_ID, content, remark, priority, dueAt, remindAt, remindAt ? 'pending' : 'none', nextSort, now, now]
      )
      this.setTodoTags(id, input.tags ?? [])
    })
    return this.getTodo(id)
  }

  updateTodo(id: string, patch: TodoPatch): Todo {
    const row = this.one<TodoRow>('SELECT * FROM todos WHERE id = ?', [id])
    if (!row) throw new Error('这条待办已经不存在了')

    const has = (key: keyof TodoPatch): boolean => Object.prototype.hasOwnProperty.call(patch, key)
    const content = has('content') ? cleanContent(patch.content) : row.content
    const remark = has('remark') ? cleanRemark(patch.remark) : row.remark ?? ''
    const priority = has('priority') ? cleanPriority(patch.priority) : cleanPriority(row.priority)
    const dueAt = has('dueAt') ? cleanOptionalDate(patch.dueAt, '截止时间') : row.due_at
    const remindAt = has('remindAt') ? cleanOptionalDate(patch.remindAt, '提醒时间') : row.remind_at
    const remindChanged = (remindAt ?? null) !== (row.remind_at ?? null)

    if (remindChanged && remindAt && new Date(remindAt).getTime() <= Date.now()) {
      throw new Error('提醒时间需要晚于当前时间')
    }
    if (has('content') && !content) throw new Error('待办内容不能为空')

    const remindStatus: ReminderStatus = remindChanged ? (remindAt ? 'pending' : 'none') : (row.remind_status as ReminderStatus)
    const updatedAt = nowIso()

    this.tx(() => {
      this.db.run(
        `UPDATE todos
         SET content = ?, remark = ?, priority = ?, due_at = ?, remind_at = ?, remind_status = ?, updated_at = ?
         WHERE id = ?`,
        [content, remark, priority, dueAt, remindAt, remindStatus, updatedAt, id]
      )
      if (remindChanged) {
        this.db.run('DELETE FROM reminder_logs WHERE todo_id = ?', [id])
      }
      if (has('tags')) {
        this.setTodoTags(id, patch.tags ?? [])
      }
    })
    return this.getTodo(id)
  }

  toggleTodo(id: string, done: boolean): Todo {
    const row = this.one<TodoRow>('SELECT * FROM todos WHERE id = ?', [id])
    if (!row) throw new Error('这条待办已经不存在了')
    const now = nowIso()
    let remindStatus = row.remind_status
    if (!done && remindStatus === 'pending' && row.remind_at && new Date(row.remind_at).getTime() <= Date.now()) {
      remindStatus = 'none'
    }
    this.tx(() => {
      this.db.run(
        'UPDATE todos SET status = ?, completed_at = ?, remind_status = ?, updated_at = ? WHERE id = ?',
        [done ? 'done' : 'open', done ? now : null, remindStatus, now, id]
      )
    })
    return this.getTodo(id)
  }

  softDeleteTodo(id: string): Todo {
    const now = nowIso()
    const result = this.tx(() => {
      this.db.run('UPDATE todos SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL', [now, now, id])
      return this.db.getRowsModified()
    })
    if (!result) throw new Error('这条待办已经不存在或已在回收站')
    return this.getTodo(id)
  }

  restoreTodo(id: string): Todo {
    const row = this.one<TodoRow>('SELECT * FROM todos WHERE id = ?', [id])
    if (!row) throw new Error('这条待办已经不存在了')
    const now = nowIso()
    let remindStatus = row.remind_status
    if (remindStatus === 'pending' && row.remind_at && new Date(row.remind_at).getTime() <= Date.now()) {
      remindStatus = 'none'
    }
    this.tx(() => {
      this.db.run('UPDATE todos SET deleted_at = NULL, remind_status = ?, updated_at = ? WHERE id = ?', [remindStatus, now, id])
    })
    return this.getTodo(id)
  }

  purgeTodo(id: string): void {
    this.tx(() => {
      this.db.run('DELETE FROM reminder_logs WHERE todo_id = ?', [id])
      this.db.run('DELETE FROM todo_tags WHERE todo_id = ?', [id])
      this.db.run('DELETE FROM todos WHERE id = ?', [id])
      this.pruneUnusedTags()
    })
  }

  emptyTrash(): void {
    const rows = this.all<{ id: string }>('SELECT id FROM todos WHERE deleted_at IS NOT NULL')
    if (!rows.length) return
    this.tx(() => {
      for (const row of rows) this.db.run('DELETE FROM reminder_logs WHERE todo_id = ?', [row.id])
      this.db.run('DELETE FROM todo_tags WHERE todo_id IN (SELECT id FROM todos WHERE deleted_at IS NOT NULL)')
      this.db.run('DELETE FROM todos WHERE deleted_at IS NOT NULL')
      this.pruneUnusedTags()
    })
  }

  reorderTodos(ids: string[]): Todo[] {
    if (new Set(ids).size !== ids.length) throw new Error('排序列表包含重复项')
    const rows = this.all<{ id: string }>(
      `SELECT id FROM todos WHERE status = 'open' AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC`
    )
    const positions = rows.map((row, index) => (ids.includes(row.id) ? index : -1)).filter((index) => index >= 0)
    if (positions.length !== ids.length) throw new Error('排序列表已经过期，请再试一次')
    const next = rows.map((row) => row.id)
    positions.forEach((position, index) => {
      next[position] = ids[index]
    })
    this.tx(() => {
      next.forEach((id, index) => {
        this.db.run('UPDATE todos SET sort_order = ? WHERE id = ?', [index, id])
      })
    })
    return this.listTodos()
  }

  private setTodoTags(todoId: string, names: string[]): void {
    const uniqueNames: string[] = []
    for (const rawName of names) {
      const name = String(rawName ?? '').trim().slice(0, 20)
      if (!name) continue
      if (!uniqueNames.some((item) => item.toLowerCase() === name.toLowerCase())) uniqueNames.push(name)
    }
    const tagIds: string[] = []
    for (const name of uniqueNames.slice(0, 8)) {
      let tag = this.one<TagRow>('SELECT id, name, color FROM tags WHERE name = ? COLLATE NOCASE', [name])
      if (!tag) {
        const id = randomUUID()
        const count = this.scalar('SELECT COUNT(*) AS count FROM tags') ?? 0
        const color = TAG_COLORS[count % TAG_COLORS.length]
        this.db.run('INSERT INTO tags (id, name, color, created_at) VALUES (?, ?, ?, ?)', [id, name, color, nowIso()])
        tag = { id, name, color }
      }
      tagIds.push(tag.id)
    }
    this.db.run('DELETE FROM todo_tags WHERE todo_id = ?', [todoId])
    for (const tagId of tagIds) {
      this.db.run('INSERT OR IGNORE INTO todo_tags (todo_id, tag_id) VALUES (?, ?)', [todoId, tagId])
    }
    this.pruneUnusedTags()
  }

  private pruneUnusedTags(): void {
    this.db.run('DELETE FROM tags WHERE id NOT IN (SELECT DISTINCT tag_id FROM todo_tags)')
  }

  // ---------------------------------------------------------------------------
  // Reminders
  // ---------------------------------------------------------------------------

  listDueReminders(now = nowIso()): ReminderCandidate[] {
    return this.all<TodoRow>(
      `SELECT t.* FROM todos t
       WHERE t.status = 'open' AND t.deleted_at IS NULL
         AND t.remind_at IS NOT NULL AND t.remind_at <= ? AND t.remind_status = 'pending'
         AND NOT EXISTS (
           SELECT 1 FROM reminder_logs l WHERE l.todo_id = t.id AND l.planned_at = t.remind_at
         )
       ORDER BY t.remind_at ASC`,
      [now]
    ).map((row) => ({
      id: row.id,
      content: row.content,
      remark: row.remark ?? '',
      dueAt: row.due_at,
      remindAt: row.remind_at as string,
      priority: cleanPriority(row.priority)
    }))
  }

  markReminderSent(id: string, plannedAt: string): boolean {
    let changed = false
    this.tx(() => {
      this.db.run(
        `UPDATE todos SET remind_status = 'sent', updated_at = ?
         WHERE id = ? AND remind_at = ? AND remind_status = 'pending' AND status = 'open' AND deleted_at IS NULL`,
        [nowIso(), id, plannedAt]
      )
      changed = this.db.getRowsModified() > 0
      if (changed) {
        this.db.run('INSERT OR IGNORE INTO reminder_logs (todo_id, planned_at, triggered_at) VALUES (?, ?, ?)', [
          id,
          plannedAt,
          nowIso()
        ])
      }
    })
    return changed
  }

  // ---------------------------------------------------------------------------
  // Backups, export & import
  // ---------------------------------------------------------------------------

  listBackups(): Array<{ path: string; name: string; mtimeMs: number }> {
    if (!fs.existsSync(this.backupsDir)) return []
    return fs
      .readdirSync(this.backupsDir)
      .filter((name) => name.endsWith('.sqlite'))
      .map((name) => {
        const fullPath = path.join(this.backupsDir, name)
        const stat = fs.statSync(fullPath)
        return { path: fullPath, name, mtimeMs: stat.mtimeMs }
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs)
  }

  private pruneBackups(): void {
    const backups = this.listBackups()
    for (const backup of backups.slice(MAX_BACKUPS)) {
      try {
        fs.rmSync(backup.path, { force: true })
      } catch {
        // A locked old backup should not break the app.
      }
    }
  }

  backupNow(): { path: string; count: number } {
    const base = `float-notes-${localStamp()}`
    let fileName = `${base}.sqlite`
    let target = path.join(this.backupsDir, fileName)
    let suffix = 1
    while (fs.existsSync(target)) {
      fileName = `${base}-${suffix}.sqlite`
      target = path.join(this.backupsDir, fileName)
      suffix += 1
    }
    fs.writeFileSync(target, Buffer.from(this.db.export()))
    this.pruneBackups()
    return { path: target, count: this.listBackups().length }
  }

  backupDailyIfNeeded(): void {
    const target = path.join(this.backupsDir, `float-notes-daily-${localDateStamp()}.sqlite`)
    if (fs.existsSync(target)) return
    fs.writeFileSync(target, Buffer.from(this.db.export()))
    this.pruneBackups()
  }

  exportSnapshot(): ExportPayload {
    return {
      format: 'float-notes-export',
      version: 1,
      exportedAt: nowIso(),
      todos: this.listTodos(),
      tags: this.listTags()
    }
  }

  importSnapshot(payload: unknown): void {
    if (!payload || typeof payload !== 'object') throw new Error('导入文件不是有效的小虎斑便签备份')
    const data = payload as Partial<ExportPayload>
    if (data.format !== 'float-notes-export' || data.version !== 1 || !Array.isArray(data.todos)) {
      throw new Error('导入文件格式不匹配或版本不受支持')
    }
    if (data.todos.length > 10_000) throw new Error('导入的待办数量过多')
    const now = nowIso()
    const nowMs = Date.now()
    const seenIds = new Set<string>()
    const normalized: Todo[] = data.todos.map((raw) => {
      if (!raw || typeof raw !== 'object') throw new Error('导入文件中包含无效的待办')
      const item = raw as Partial<Todo>
      const id = typeof item.id === 'string' && item.id.length <= 80 ? item.id : randomUUID()
      if (seenIds.has(id)) throw new Error('导入文件中包含重复的待办 ID')
      seenIds.add(id)
      const status: TodoStatus = item.status === 'done' ? 'done' : 'open'
      let remindStatus: ReminderStatus = item.remindStatus === 'sent' ? 'sent' : item.remindAt ? 'pending' : 'none'
      let remindAt: string | null = null
      try {
        remindAt = cleanOptionalDate(item.remindAt, '提醒时间')
      } catch {
        remindAt = null
      }
      if (remindAt && remindStatus === 'pending' && new Date(remindAt).getTime() <= nowMs) remindStatus = 'none'
      if (!remindAt) remindStatus = 'none'
      let dueAt: string | null = null
      try {
        dueAt = cleanOptionalDate(item.dueAt, '截止时间')
      } catch {
        dueAt = null
      }
      const createdAt = typeof item.createdAt === 'string' && !Number.isNaN(new Date(item.createdAt).getTime()) ? new Date(item.createdAt).toISOString() : now
      const updatedAt = typeof item.updatedAt === 'string' && !Number.isNaN(new Date(item.updatedAt).getTime()) ? new Date(item.updatedAt).toISOString() : now
      const completedAt = status === 'done'
        ? (typeof item.completedAt === 'string' && !Number.isNaN(new Date(item.completedAt).getTime()) ? new Date(item.completedAt).toISOString() : now)
        : null
      const deletedAt = typeof item.deletedAt === 'string' && !Number.isNaN(new Date(item.deletedAt).getTime()) ? new Date(item.deletedAt).toISOString() : null
      return {
        id,
        content: cleanContent(item.content),
        remark: cleanRemark(item.remark),
        status,
        priority: cleanPriority(item.priority),
        dueAt,
        remindAt,
        remindStatus,
        completedAt,
        sortOrder: typeof item.sortOrder === 'number' && Number.isFinite(item.sortOrder) ? item.sortOrder : 0,
        createdAt,
        updatedAt,
        deletedAt,
        tags: Array.isArray(item.tags)
          ? item.tags
              .filter((tag): tag is Tag => Boolean(tag) && typeof tag === 'object' && typeof tag.name === 'string')
              .map((tag) => ({ id: tag.id, name: tag.name, color: tag.color }))
          : []
      }
    })
    const colorByName = new Map<string, string>()
    if (Array.isArray(data.tags)) {
      for (const tag of data.tags) {
        if (tag && typeof tag.name === 'string' && typeof tag.color === 'string') colorByName.set(tag.name.toLowerCase(), tag.color)
      }
    }

    this.tx(() => {
      this.db.run('DELETE FROM reminder_logs')
      this.db.run('DELETE FROM todo_tags')
      this.db.run('DELETE FROM tags')
      this.db.run('DELETE FROM todos')
      for (const item of normalized) {
        this.db.run(
          `INSERT INTO todos
            (id, note_id, content, remark, status, priority, due_at, remind_at, remind_status, completed_at, sort_order, created_at, updated_at, deleted_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            item.id,
            DEFAULT_NOTE_ID,
            item.content,
            item.remark,
            item.status,
            item.priority,
            item.dueAt,
            item.remindAt,
            item.remindStatus,
            item.completedAt,
            item.sortOrder,
            item.createdAt,
            item.updatedAt,
            item.deletedAt
          ]
        )
        for (const tag of item.tags.slice(0, 8)) {
          const name = tag.name.trim().slice(0, 20)
          if (!name) continue
          const existing = this.one<TagRow>('SELECT id, name, color FROM tags WHERE name = ? COLLATE NOCASE', [name])
          let tagId: string
          if (existing) {
            tagId = existing.id
          } else {
            tagId = randomUUID()
            const fallbackColor = TAG_COLORS[(this.scalar('SELECT COUNT(*) AS count FROM tags') ?? 0) % TAG_COLORS.length]
            const color = colorByName.get(name.toLowerCase()) ?? fallbackColor ?? TAG_COLORS[0]
            this.db.run('INSERT INTO tags (id, name, color, created_at) VALUES (?, ?, ?, ?)', [tagId, name, color, now])
          }
          this.db.run('INSERT OR IGNORE INTO todo_tags (todo_id, tag_id) VALUES (?, ?)', [item.id, tagId])
        }
      }
      this.db.run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', ['seeded', '1'])
    })
  }
}
