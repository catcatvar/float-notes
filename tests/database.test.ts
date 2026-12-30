import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { NotesDatabase, migrateStoreDirectory } from '../src/main/database'

const TEST_ROOT = process.env.FLOAT_NOTES_TEST_ROOT || path.join(os.tmpdir(), 'float-notes-tests')
let db: NotesDatabase
let dir: string

beforeEach(async () => {
  fs.mkdirSync(TEST_ROOT, { recursive: true })
  dir = fs.mkdtempSync(path.join(TEST_ROOT, 'unit-'))
  db = new NotesDatabase(dir)
  await db.init()
})

afterEach(() => {
  try {
    db.close()
  } catch {
    // already closed
  }
  fs.rmSync(dir, { recursive: true, force: true })
})

function openTodos(): ReturnType<NotesDatabase['listTodos']> {
  return db.listTodos().filter((todo) => !todo.deletedAt && todo.status === 'open')
}

describe('NotesDatabase', () => {
  it('首次启动写入欢迎示例与默认设置', () => {
    const todos = db.listTodos()
    expect(todos).toHaveLength(4)
    expect(todos.filter((todo) => todo.status === 'open')).toHaveLength(3)
    expect(todos.filter((todo) => todo.status === 'done')).toHaveLength(1)
    expect(db.listTags().map((tag) => tag.name)).toContain('上手')
    expect(db.getSettings()).toMatchObject({
      theme: 'cream',
      alwaysOnTop: true,
      launchAtLogin: false,
      shortcut: 'Alt+Shift+Space',
      opacity: 100
    })
  })

  it('快速新增放在列表顶部，并保存优先级、时间和标签', () => {
    const due = new Date(Date.now() + 3_600_000).toISOString()
    const remind = new Date(Date.now() + 1_800_000).toISOString()
    const todo = db.createTodo({
      content: '  提交周报  ',
      remark: '先整理数据',
      priority: 2,
      dueAt: due,
      remindAt: remind,
      tags: ['工作', '本周']
    })
    expect(todo.content).toBe('提交周报')
    expect(todo.priority).toBe(2)
    expect(todo.remindStatus).toBe('pending')
    expect(todo.tags.map((tag) => tag.name)).toEqual(expect.arrayContaining(['工作', '本周']))
    expect(openTodos()[0].id).toBe(todo.id)
    expect(openTodos()).toHaveLength(4)
  })

  it('拒绝空内容、超长内容和已经过去的提醒时间', () => {
    expect(() => db.createTodo({ content: '   ' })).toThrow('待办内容不能为空')
    expect(() => db.createTodo({ content: 'x'.repeat(501) })).toThrow('不能超过 500')
    expect(() => db.createTodo({ content: '过期提醒', remindAt: new Date(Date.now() - 1000).toISOString() })).toThrow(
      '提醒时间需要晚于当前时间'
    )
  })

  it('编辑待办并替换标签，旧的未使用标签会被清理', () => {
    const todo = db.createTodo({ content: '原内容', tags: ['旧标签'] })
    const next = db.updateTodo(todo.id, {
      content: '新内容',
      remark: '补充备注',
      priority: 1,
      tags: ['新标签', '新标签', ' 第二标签 ']
    })
    expect(next.content).toBe('新内容')
    expect(next.remark).toBe('补充备注')
    expect(next.priority).toBe(1)
    expect(next.tags.map((tag) => tag.name).sort()).toEqual(['新标签', '第二标签'].sort())
    expect(db.listTags().map((tag) => tag.name)).not.toContain('旧标签')
  })

  it('完成、恢复、软删除、还原与彻底删除', () => {
    const todo = db.createTodo({ content: '生命周期测试' })
    const done = db.toggleTodo(todo.id, true)
    expect(done.status).toBe('done')
    expect(done.completedAt).toBeTruthy()
    const reopened = db.toggleTodo(todo.id, false)
    expect(reopened.status).toBe('open')
    expect(reopened.completedAt).toBeNull()

    const deleted = db.softDeleteTodo(todo.id)
    expect(deleted.deletedAt).toBeTruthy()
    expect(db.restoreTodo(todo.id).deletedAt).toBeNull()

    db.softDeleteTodo(todo.id)
    db.purgeTodo(todo.id)
    expect(db.listTodos().some((item) => item.id === todo.id)).toBe(false)
  })

  it('清空回收站只删除回收站中的待办', () => {
    const before = db.listTodos().length
    const trashed = db.softDeleteTodo(openTodos()[0].id)
    expect(db.listTodos().filter((todo) => todo.deletedAt)).toHaveLength(1)
    db.emptyTrash()
    expect(db.listTodos()).toHaveLength(before - 1)
    expect(db.listTodos().some((todo) => todo.id === trashed.id)).toBe(false)
  })

  it('拖拽排序只在未完成待办之间生效，并保持数量一致', () => {
    const open = openTodos()
    expect(open.length).toBeGreaterThanOrEqual(3)
    const reversed = open.map((todo) => todo.id).reverse()
    const result = db.reorderTodos(reversed)
    expect(result.filter((todo) => todo.status === 'open' && !todo.deletedAt).map((todo) => todo.id)).toEqual(reversed)
    expect(result.filter((todo) => todo.status === 'done')).toHaveLength(1)
    expect(() => db.reorderTodos(['missing-id'])).toThrow('排序列表已经过期')
  })

  it('提醒到点只触发一次，更改提醒时间后可以再次触发', async () => {
    const todo = db.createTodo({ content: '该喝水了', remindAt: new Date(Date.now() + 250).toISOString() })
    expect(db.listDueReminders()).toHaveLength(0)
    await new Promise((resolve) => setTimeout(resolve, 320))
    const due = db.listDueReminders()
    expect(due.map((item) => item.id)).toEqual([todo.id])
    expect(db.markReminderSent(todo.id, due[0].remindAt)).toBe(true)
    expect(db.markReminderSent(todo.id, due[0].remindAt)).toBe(false)
    expect(db.listDueReminders()).toHaveLength(0)
    expect(db.getTodo(todo.id).remindStatus).toBe('sent')

    const next = new Date(Date.now() + 400).toISOString()
    const updated = db.updateTodo(todo.id, { remindAt: next })
    expect(updated.remindStatus).toBe('pending')
    await new Promise((resolve) => setTimeout(resolve, 480))
    expect(db.listDueReminders().map((item) => item.id)).toEqual([todo.id])
  })

  it('已删除或已完成的待办不会触发提醒', async () => {
    const deletedTodo = db.createTodo({ content: '已删除', remindAt: new Date(Date.now() + 200).toISOString() })
    const doneTodo = db.createTodo({ content: '已完成', remindAt: new Date(Date.now() + 200).toISOString() })
    db.softDeleteTodo(deletedTodo.id)
    db.toggleTodo(doneTodo.id, true)
    await new Promise((resolve) => setTimeout(resolve, 280))
    expect(db.listDueReminders()).toHaveLength(0)
  })

  it('修改设置只接受受支持的键值', () => {
    const settings = db.updateSettings({
      theme: 'night',
      alwaysOnTop: false,
      launchAtLogin: true,
      shortcut: 'Control+Alt+Space',
      opacity: 65
    })
    expect(settings).toMatchObject({
      theme: 'night',
      alwaysOnTop: false,
      launchAtLogin: true,
      shortcut: 'Control+Alt+Space',
      opacity: 65
    })
    const invalid = db.updateSettings({ theme: 'nonsense' as never, shortcut: 'Bad+Key' })
    expect(invalid.theme).toBe('cream')
    expect(invalid.shortcut).toBe('Alt+Shift+Space')
    expect(invalid.opacity).toBe(65)
    expect(db.updateSettings({ opacity: 10 }).opacity).toBe(30)
    expect(db.updateSettings({ opacity: 250 }).opacity).toBe(100)
    expect(db.updateSettings({ opacity: 64.6 }).opacity).toBe(65)
    expect(db.updateSettings({ opacity: 'nonsense' as never }).opacity).toBe(100)
    expect(db.getSettings().opacity).toBe(100)
  })

  it('导出与导入完整往返，错误文件不会破坏现有数据', () => {
    db.createTodo({ content: '导出前的任务', priority: 1, tags: ['备份'] })
    const before = db.listTodos()
    const exported = JSON.parse(JSON.stringify(db.exportSnapshot())) as unknown
    db.softDeleteTodo(before[0].id)
    db.createTodo({ content: '导入后应消失' })
    db.importSnapshot(exported)
    const after = db.listTodos()
    expect(after.map((todo) => todo.id)).toEqual(before.map((todo) => todo.id))
    expect(after.find((todo) => todo.content === '导出前的任务')?.tags[0].name).toBe('备份')

    const countBeforeBadImport = db.listTodos().length
    expect(() => db.importSnapshot({ format: 'wrong', version: 1, todos: [] })).toThrow('格式不匹配')
    expect(() => db.importSnapshot(null)).toThrow('不是有效的小虎斑便签备份')
    expect(db.listTodos()).toHaveLength(countBeforeBadImport)
  })

  it('手动备份与每日备份写入文件并保留备份数量', () => {
    const first = db.backupNow()
    expect(fs.existsSync(first.path)).toBe(true)
    expect(first.count).toBeGreaterThanOrEqual(1)
    const second = db.backupNow()
    expect(fs.existsSync(second.path)).toBe(true)
    expect(db.listBackups().length).toBe(second.count)
    db.backupDailyIfNeeded()
    expect(db.listBackups().some((backup) => backup.name.startsWith('float-notes-daily-'))).toBe(true)
  })

  it('关闭再打开后数据仍然存在', async () => {
    const todo = db.createTodo({ content: '重启之后还在', tags: ['持久化'] })
    db.close()
    const reopened = new NotesDatabase(dir)
    await reopened.init()
    const found = reopened.getTodo(todo.id)
    expect(found.content).toBe('重启之后还在')
    expect(found.tags[0].name).toBe('持久化')
    reopened.close()
  })

  it('旧品牌数据目录可以迁移到新目录且不覆盖已有数据', () => {
    const legacy = path.join(dir, 'legacy-store')
    const target = path.join(dir, 'new-store')
    fs.mkdirSync(path.join(legacy, 'data'), { recursive: true })
    fs.mkdirSync(path.join(legacy, 'backups'), { recursive: true })
    fs.writeFileSync(path.join(legacy, 'data', 'db.bin'), 'legacy-db')
    fs.writeFileSync(path.join(legacy, 'backups', 'b.sqlite'), 'backup')
    expect(migrateStoreDirectory(legacy, target)).toBe(true)
    expect(fs.readFileSync(path.join(target, 'data', 'db.bin'), 'utf8')).toBe('legacy-db')
    expect(fs.existsSync(path.join(target, 'backups', 'b.sqlite'))).toBe(true)

    fs.writeFileSync(path.join(target, 'data', 'db.bin'), 'new-db')
    expect(migrateStoreDirectory(legacy, target)).toBe(false)
    expect(fs.readFileSync(path.join(target, 'data', 'db.bin'), 'utf8')).toBe('new-db')
    expect(migrateStoreDirectory(path.join(dir, 'missing-store'), path.join(dir, 'unused'))).toBe(false)
  })
})
