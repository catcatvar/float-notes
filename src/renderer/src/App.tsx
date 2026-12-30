import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import {
  CornerDownLeft,
  LoaderCircle,
  Palette,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Trash2,
  X
} from 'lucide-react'
import type { ThemeId, Todo } from '../../shared/types'
import { useAppStore, type ViewId } from './store'
import { readableError } from './lib/errors'
import {
  effectiveTimestamp,
  formatDayHeading,
  isDueTodayOrOverdue,
  isUpcomingWithinWeek,
  truncateText
} from './lib/date'
import { BrandMark } from './components/BrandMark'
import { CollapsedView } from './components/CollapsedView'
import { ConfirmDialog } from './components/ConfirmDialog'
import { EmptyState } from './components/EmptyState'
import { ProgressRing } from './components/ProgressRing'
import { ResizeHandles } from './components/ResizeHandles'
import { SettingsSheet } from './components/SettingsSheet'
import { TitleBar } from './components/TitleBar'
import { Toast } from './components/Toast'
import { TodoEditor } from './components/TodoEditor'
import { TodoItem } from './components/TodoItem'

type TabView = Exclude<ViewId, 'trash'>
type ConfirmAction = { kind: 'purge'; todo: Todo } | { kind: 'emptyTrash' }

const VIEW_TABS: Array<{ id: TabView; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'today', label: '今日' },
  { id: 'upcoming', label: '近期' },
  { id: 'done', label: '已完成' }
]

const THEME_CYCLE: ThemeId[] = ['cream', 'mint', 'rose', 'night']
const THEME_NAMES: Record<ThemeId, string> = {
  cream: '晨光',
  mint: '薄荷',
  rose: '樱粉',
  night: '夜幕'
}

export default function App(): React.JSX.Element {
  const state = useAppStore()
  const {
    ready,
    fatalError,
    todos,
    settings,
    windowState,
    view,
    searchOpen,
    searchQuery,
    init,
    refresh,
    createTodo,
    toggleTodo,
    deleteTodo,
    restoreTodo,
    purgeTodo,
    emptyTrash,
    reorderTodos,
    setTheme,
    setView,
    toggleSearch,
    setSearchQuery,
    showToast,
    handleWindowState
  } = state

  const [now, setNow] = useState(() => Date.now())
  const [editingId, setEditingId] = useState<string | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [quickValue, setQuickValue] = useState('')
  const [quickError, setQuickError] = useState<string | null>(null)
  const [quickBusy, setQuickBusy] = useState(false)
  const [draggedId, setDraggedId] = useState<string | null>(null)
  const [overId, setOverId] = useState<string | null>(null)
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)
  const quickInputRef = useRef<HTMLInputElement | null>(null)
  const searchInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    void init()
  }, [init])

  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme
  }, [settings.theme])

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    const api = window.floatNotes
    const offWindowState = api.onWindowState((nextState) => handleWindowState(nextState))
    const offFocusTodo = api.onFocusTodo((id) => {
      const store = useAppStore.getState()
      const target = store.todos.find((todo) => todo.id === id && !todo.deletedAt)
      if (!target) return
      store.setView('all')
      if (store.searchOpen) store.toggleSearch()
      setSettingsOpen(false)
      setConfirmAction(null)
      setEditingId(id)
    })
    const offQuickAdd = api.onQuickAdd(() => {
      setSettingsOpen(false)
      setEditingId(null)
      setConfirmAction(null)
      window.setTimeout(() => quickInputRef.current?.focus(), 90)
    })
    const offReminder = api.onReminder((event) => {
      useAppStore.getState().showToast({
        kind: 'reminder',
        message: `提醒：${truncateText(event.content, 24)}`,
        actionLabel: '查看',
        duration: 8000,
        action: () => {
          const store = useAppStore.getState()
          const target = store.todos.find((todo) => todo.id === event.id && !todo.deletedAt)
          if (!target) return
          store.setView('all')
          if (store.searchOpen) store.toggleSearch()
          setSettingsOpen(false)
          setConfirmAction(null)
          setEditingId(event.id)
        }
      })
    })
    return () => {
      offWindowState()
      offFocusTodo()
      offQuickAdd()
      offReminder()
    }
  }, [handleWindowState])

  useEffect(() => {
    const onFocus = (): void => {
      if (useAppStore.getState().ready) void refresh()
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [refresh])

  useEffect(() => {
    // In mouse-locked mode only the explicit unlock/collapse controls should
    // receive hover. Disabling pointer hit-testing for the rest of the frame
    // keeps todo rows, buttons, tags and toasts completely still.
    document.documentElement.toggleAttribute('data-mouse-locked', windowState.locked)
    return () => document.documentElement.removeAttribute('data-mouse-locked')
  }, [windowState.locked])

  useEffect(() => {
    if (!windowState.locked) {
      window.floatNotes.setLockInteractive(false)
      return
    }
    let active = false
    const isInteractive = (target: EventTarget | null): boolean =>
      target instanceof Element && target.closest('[data-lock-interactive="true"]') !== null
    const setActive = (next: boolean): void => {
      if (next === active) return
      active = next
      window.floatNotes.setLockInteractive(next)
    }
    const onMouseMove = (event: MouseEvent): void => setActive(isInteractive(event.target))
    const onMouseOut = (event: MouseEvent): void => {
      if (!event.relatedTarget) setActive(false)
    }
    const onLeave = (): void => setActive(false)
    window.addEventListener('mousemove', onMouseMove, true)
    window.addEventListener('mouseout', onMouseOut, true)
    window.addEventListener('blur', onLeave)
    // Locking is usually triggered by clicking the lock button, so the pointer
    // is already over a control. Keep that control usable without moving first.
    const alreadyHovered = Array.from(document.querySelectorAll(':hover')).some(
      (element) => element.closest('[data-lock-interactive="true"]') !== null
    )
    setActive(alreadyHovered)
    return () => {
      window.removeEventListener('mousemove', onMouseMove, true)
      window.removeEventListener('mouseout', onMouseOut, true)
      window.removeEventListener('blur', onLeave)
      window.floatNotes.setLockInteractive(false)
    }
  }, [windowState.locked])

  useEffect(() => {
    if (windowState.mode === 'collapsed') {
      setEditingId(null)
      setSettingsOpen(false)
      setConfirmAction(null)
      setDraggedId(null)
      setOverId(null)
    }
  }, [windowState.mode])

  useEffect(() => {
    if (!searchOpen) return
    const timer = window.setTimeout(() => searchInputRef.current?.focus(), 60)
    return () => window.clearTimeout(timer)
  }, [searchOpen])

  const derived = useMemo(() => {
    const active = todos.filter((todo) => !todo.deletedAt)
    const open = active.filter((todo) => todo.status === 'open')
    const done = active.filter((todo) => todo.status === 'done')
    const trash = todos
      .filter((todo) => Boolean(todo.deletedAt))
      .sort((a, b) => (b.deletedAt ?? '').localeCompare(a.deletedAt ?? ''))
    const counts: Record<TabView, number> = {
      all: open.length,
      today: open.filter((todo) => isDueTodayOrOverdue(todo, now)).length,
      upcoming: open.filter((todo) => isUpcomingWithinWeek(todo, now)).length,
      done: done.length
    }
    const query = searchQuery.trim().toLowerCase()
    const matches = (todo: Todo): boolean => {
      if (!query) return true
      return (
        todo.content.toLowerCase().includes(query) ||
        todo.remark.toLowerCase().includes(query) ||
        todo.tags.some((tag) => tag.name.toLowerCase().includes(query))
      )
    }

    let list: Todo[]
    if (view === 'all') {
      list = open.filter(matches).sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt))
    } else if (view === 'today') {
      list = open
        .filter((todo) => isDueTodayOrOverdue(todo, now) && matches(todo))
        .sort(
          (a, b) =>
            (effectiveTimestamp(a) ?? Number.POSITIVE_INFINITY) -
              (effectiveTimestamp(b) ?? Number.POSITIVE_INFINITY) || a.sortOrder - b.sortOrder
        )
    } else if (view === 'upcoming') {
      list = open
        .filter((todo) => isUpcomingWithinWeek(todo, now) && matches(todo))
        .sort(
          (a, b) =>
            (effectiveTimestamp(a) ?? Number.POSITIVE_INFINITY) -
              (effectiveTimestamp(b) ?? Number.POSITIVE_INFINITY) || a.sortOrder - b.sortOrder
        )
    } else if (view === 'done') {
      list = done
        .filter(matches)
        .sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''))
    } else {
      list = trash.filter(matches)
    }

    return {
      open,
      done,
      trash,
      counts,
      visible: list,
      total: open.length + done.length,
      searchActive: query.length > 0
    }
  }, [todos, now, view, searchQuery])

  const editingTodo = editingId ? todos.find((todo) => todo.id === editingId && !todo.deletedAt) ?? null : null
  const canDrag = view === 'all' && !derived.searchActive
  const percent = derived.total > 0 ? derived.done.length / derived.total : 0
  let summary: string
  if (derived.open.length > 0) {
    summary = `还有 ${derived.open.length} 件待完成`
    if (derived.counts.today > 0) summary += ` · 今日 ${derived.counts.today} 件`
  } else if (derived.total > 0) {
    summary = '全部完成，给自己一点掌声'
  } else {
    summary = '从一件小事开始吧'
  }

  async function submitQuick(): Promise<void> {
    if (quickBusy) return
    const content = quickValue.trim()
    if (!content) {
      setQuickError('先写下一件要做的事')
      quickInputRef.current?.focus()
      return
    }
    setQuickBusy(true)
    setQuickError(null)
    try {
      await createTodo({ content })
      setQuickValue('')
      const store = useAppStore.getState()
      if (store.view !== 'all') store.setView('all')
      if (store.searchOpen) store.toggleSearch()
      showToast({ kind: 'success', message: '已记下', duration: 1800 })
      requestAnimationFrame(() => listRef.current?.scrollTo({ top: 0, behavior: 'smooth' }))
    } catch (error) {
      setQuickError(readableError(error))
    } finally {
      setQuickBusy(false)
      quickInputRef.current?.focus()
    }
  }

  function handleQuickKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key !== 'Enter' || event.shiftKey) return
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    event.preventDefault()
    void submitQuick()
  }

  async function handleToggle(todo: Todo): Promise<void> {
    const markDone = todo.status !== 'done'
    try {
      await toggleTodo(todo.id, markDone)
      if (markDone) {
        showToast({
          kind: 'success',
          message: `已完成「${truncateText(todo.content, 14)}」`,
          actionLabel: '撤销',
          duration: 4800,
          action: async () => {
            await useAppStore.getState().toggleTodo(todo.id, false)
          }
        })
      } else {
        showToast({ kind: 'info', message: '已恢复为待办', duration: 2000 })
      }
    } catch (error) {
      showToast({ kind: 'error', message: readableError(error) })
    }
  }

  async function handleDelete(todo: Todo): Promise<void> {
    setEditingId((current) => (current === todo.id ? null : current))
    try {
      await deleteTodo(todo.id)
      showToast({
        kind: 'info',
        message: '已移到回收站',
        actionLabel: '撤销',
        duration: 5000,
        action: async () => {
          await useAppStore.getState().restoreTodo(todo.id)
          useAppStore.getState().showToast({ kind: 'success', message: '已恢复到待办', duration: 2000 })
        }
      })
    } catch (error) {
      showToast({ kind: 'error', message: readableError(error) })
    }
  }

  async function handleRestore(todo: Todo): Promise<void> {
    try {
      await restoreTodo(todo.id)
      showToast({ kind: 'success', message: '已恢复到待办', duration: 2200 })
    } catch (error) {
      showToast({ kind: 'error', message: readableError(error) })
    }
  }

  async function handleConfirmAction(): Promise<void> {
    if (!confirmAction) return
    try {
      if (confirmAction.kind === 'purge') {
        await purgeTodo(confirmAction.todo.id)
        showToast({ kind: 'success', message: '已彻底删除', duration: 2200 })
      } else {
        await emptyTrash()
        showToast({ kind: 'success', message: '回收站已清空', duration: 2200 })
      }
      setConfirmAction(null)
    } catch (error) {
      showToast({ kind: 'error', message: readableError(error) })
    }
  }

  function handleDragOver(id: string): void {
    if (!draggedId || draggedId === id) return
    if (overId !== id) setOverId(id)
  }

  async function handleDrop(targetId: string): Promise<void> {
    const sourceId = draggedId
    setDraggedId(null)
    setOverId(null)
    if (!sourceId || sourceId === targetId) return
    const ids = derived.visible.filter((todo) => todo.status === 'open').map((todo) => todo.id)
    const from = ids.indexOf(sourceId)
    const to = ids.indexOf(targetId)
    if (from < 0 || to < 0) return
    ids.splice(from, 1)
    ids.splice(to, 0, sourceId)
    try {
      await reorderTodos(ids)
    } catch (error) {
      showToast({ kind: 'error', message: readableError(error) })
      void refresh()
    }
  }

  function handleTagClick(name: string): void {
    const store = useAppStore.getState()
    if (!store.searchOpen) store.toggleSearch()
    store.setSearchQuery(name)
    window.setTimeout(() => searchInputRef.current?.focus(), 60)
  }

  async function cycleTheme(): Promise<void> {
    const index = THEME_CYCLE.indexOf(settings.theme)
    const next = THEME_CYCLE[(index + 1) % THEME_CYCLE.length]
    try {
      await setTheme(next)
      showToast({ kind: 'info', message: `已切换到「${THEME_NAMES[next]}」`, duration: 1600 })
    } catch (error) {
      showToast({ kind: 'error', message: readableError(error) })
    }
  }

  function openSettings(): void {
    setEditingId(null)
    setConfirmAction(null)
    setSettingsOpen(true)
  }

  function openEditor(todo: Todo): void {
    setSettingsOpen(false)
    setConfirmAction(null)
    setEditingId(todo.id)
  }

  if (!ready) {
    return (
      <div className="app-frame">
        <div className="boot-card">
          <BrandMark size="lg" />
          {fatalError ? (
            <>
              <div className="boot-title">没能打开便签</div>
              <div className="boot-sub">{fatalError}</div>
              <button type="button" className="btn btn--primary" onClick={() => void init()}>
                再试一次
              </button>
            </>
          ) : (
            <>
              <div className="boot-title">小虎斑便签</div>
              <div className="boot-sub">正在整理手边的小事…</div>
              <LoaderCircle size={18} className="spin boot-spinner" />
            </>
          )}
        </div>
        <Toast />
      </div>
    )
  }

  return (
    <div className="app-frame">
      {windowState.mode === 'collapsed' ? (
        <CollapsedView now={now} />
      ) : (
        <main className="note-card" data-testid="note-card">
          <TitleBar />

          <section className="hero">
            <div className="hero-copy">
              <div className="hero-date">{formatDayHeading(now)}</div>
              <h1>今天，要做什么？</h1>
              <p>{summary}</p>
            </div>
            <ProgressRing done={derived.done.length} total={derived.total} />
          </section>

          <section className="quick-add-wrap">
            <div className={`quick-add ${quickError ? 'has-error' : ''}`}>
              <Plus size={17} className="quick-add-plus" strokeWidth={2.2} aria-hidden="true" />
              <input
                ref={quickInputRef}
                className="quick-add-input"
                value={quickValue}
                onChange={(event) => {
                  setQuickValue(event.target.value)
                  if (quickError) setQuickError(null)
                }}
                onKeyDown={handleQuickKeyDown}
                placeholder="记下一件要做的事…"
                maxLength={500}
                autoComplete="off"
                aria-label="快速新增待办"
                data-testid="quick-add-input"
              />
              <button
                type="button"
                className="quick-add-btn"
                onClick={() => void submitQuick()}
                disabled={quickBusy}
                title="添加待办（回车）"
                aria-label="添加待办"
                data-testid="quick-add-button"
              >
                {quickBusy ? <LoaderCircle size={16} className="spin" /> : <CornerDownLeft size={16} />}
              </button>
            </div>
            {quickError && (
              <div className="quick-error" role="alert">
                {quickError}
              </div>
            )}
          </section>

          {searchOpen && (
            <div className="search-row">
              <Search size={14} strokeWidth={2.1} aria-hidden="true" />
              <input
                ref={searchInputRef}
                className="search-input"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="搜索待办、备注或标签…"
                aria-label="搜索待办"
                data-testid="search-input"
              />
              {searchQuery && (
                <button
                  type="button"
                  className="search-clear"
                  onClick={() => {
                    setSearchQuery('')
                    searchInputRef.current?.focus()
                  }}
                  aria-label="清除搜索"
                  title="清除搜索"
                >
                  <X size={13} />
                </button>
              )}
            </div>
          )}

          <nav className="view-tabs" role="tablist" aria-label="待办视图">
            {VIEW_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={view === tab.id}
                className={`view-tab ${view === tab.id ? 'is-active' : ''}`}
                onClick={() => setView(tab.id)}
                data-testid={`tab-${tab.id}`}
              >
                {tab.label}
                <span className="tab-count">{derived.counts[tab.id]}</span>
              </button>
            ))}
          </nav>

          {view === 'trash' && derived.trash.length > 0 && (
            <div className="trash-toolbar">
              <span className="trash-toolbar-label">
                <Trash2 size={12} />
                回收站 · {derived.trash.length} 条
              </span>
              <button
                type="button"
                className="text-danger-btn"
                onClick={() => setConfirmAction({ kind: 'emptyTrash' })}
                data-testid="empty-trash"
              >
                清空回收站
              </button>
            </div>
          )}

          <div className={`todo-list ${canDrag ? 'is-draggable' : ''}`} ref={listRef} data-testid="todo-list">
            {derived.visible.length === 0 ? (
              <EmptyState view={view} hasSearch={derived.searchActive} />
            ) : (
              derived.visible.map((todo) => (
                <TodoItem
                  key={todo.id}
                  todo={todo}
                  now={now}
                  view={view}
                  canDrag={canDrag}
                  isDragging={draggedId === todo.id}
                  isDropTarget={overId === todo.id && draggedId !== todo.id}
                  onToggle={(item) => void handleToggle(item)}
                  onEdit={openEditor}
                  onDelete={(item) => void handleDelete(item)}
                  onRestore={(item) => void handleRestore(item)}
                  onPurge={(item) => setConfirmAction({ kind: 'purge', todo: item })}
                  onTagClick={handleTagClick}
                  onDragStart={(id) => {
                    setDraggedId(id)
                    setOverId(null)
                  }}
                  onDragOver={handleDragOver}
                  onDrop={(id) => void handleDrop(id)}
                  onDragEnd={() => {
                    setDraggedId(null)
                    setOverId(null)
                  }}
                />
              ))
            )}
          </div>

          <footer className="footer">
            <div className="footer-status">
              <ShieldCheck size={13} />
              <span>{derived.total} 条 · 仅保存在本机</span>
            </div>
            <div className="footer-actions">
              <button
                type="button"
                className={`footer-btn ${searchOpen ? 'is-active' : ''}`}
                onClick={toggleSearch}
                title={searchOpen ? '关闭搜索' : '搜索待办'}
                aria-label={searchOpen ? '关闭搜索' : '搜索待办'}
                aria-pressed={searchOpen}
                data-testid="search-button"
              >
                <Search size={16} />
              </button>
              <button
                type="button"
                className={`footer-btn ${view === 'trash' ? 'is-active' : ''}`}
                onClick={() => setView(view === 'trash' ? 'all' : 'trash')}
                title="回收站"
                aria-label="回收站"
                aria-pressed={view === 'trash'}
                data-testid="trash-button"
              >
                <Trash2 size={16} />
                {derived.trash.length > 0 && <span className="footer-badge">{derived.trash.length}</span>}
              </button>
              <button
                type="button"
                className="footer-btn"
                onClick={() => void cycleTheme()}
                title={`切换主题（当前：${THEME_NAMES[settings.theme]}）`}
                aria-label="切换主题"
                data-testid="theme-button"
              >
                <Palette size={16} />
              </button>
              <button
                type="button"
                className={`footer-btn ${settingsOpen ? 'is-active' : ''}`}
                onClick={openSettings}
                title="设置"
                aria-label="设置"
                data-testid="settings-button"
              >
                <Settings size={16} />
              </button>
            </div>
          </footer>

          {editingTodo && (
            <TodoEditor
              key={editingTodo.id}
              todo={editingTodo}
              onClose={() => setEditingId(null)}
              onDelete={(todo) => void handleDelete(todo)}
            />
          )}
          {settingsOpen && <SettingsSheet onClose={() => setSettingsOpen(false)} />}
        </main>
      )}

      {windowState.mode === 'expanded' && (
        <ResizeHandles disabled={windowState.locked || settingsOpen || Boolean(editingId) || confirmAction !== null} />
      )}

      {confirmAction && (
        <ConfirmDialog
          title={confirmAction.kind === 'purge' ? '彻底删除这条待办？' : '清空回收站？'}
          message={
            confirmAction.kind === 'purge'
              ? `「${truncateText(confirmAction.todo.content, 30)}」删除后将无法恢复。`
              : `回收站里的 ${derived.trash.length} 条待办将被永久删除，无法恢复。`
          }
          confirmLabel={confirmAction.kind === 'purge' ? '彻底删除' : '清空回收站'}
          onCancel={() => setConfirmAction(null)}
          onConfirm={() => handleConfirmAction()}
        />
      )}
      <Toast />
    </div>
  )
}
