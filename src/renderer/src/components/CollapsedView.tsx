import { ChevronDown } from 'lucide-react'
import { useAppStore } from '../store'
import { effectiveTimestamp, truncateText } from '../lib/date'
import { BrandMark } from './BrandMark'

export function CollapsedView({ now }: { now: number }): React.JSX.Element {
  const todos = useAppStore((state) => state.todos)
  const open = todos
    .filter((todo) => !todo.deletedAt && todo.status === 'open')
    .sort((a, b) => a.sortOrder - b.sortOrder)
  const doneCount = todos.filter((todo) => !todo.deletedAt && todo.status === 'done').length

  let title: string
  let subtitle: string
  if (open.length > 0) {
    title = `还有 ${open.length} 件待完成`
    const scheduled = open
      .filter((todo) => effectiveTimestamp(todo) !== null)
      .sort((a, b) => (effectiveTimestamp(a) ?? 0) - (effectiveTimestamp(b) ?? 0))[0]
    subtitle = scheduled ? `最近：${truncateText(scheduled.content, 13)}` : '慢慢来，一件一件完成'
  } else if (doneCount > 0) {
    title = '全部完成，真不错'
    subtitle = `已经收好 ${doneCount} 件小事`
  } else {
    title = '今天也清空啦'
    subtitle = '点开记下一件小事'
  }

  async function expand(): Promise<void> {
    await window.floatNotes.expandWindow()
  }

  return (
    <div className="collapsed-card" data-testid="collapsed-view">
      <BrandMark size="sm" />
      <div className="collapsed-copy">
        <div className="collapsed-title">{title}</div>
        <div className="collapsed-sub">{subtitle}</div>
      </div>
      <button
        type="button"
        className="collapsed-expand"
        onClick={() => void expand()}
        title="展开便签"
        aria-label="展开便签"
        data-testid="expand-button"
        data-lock-interactive="true"
      >
        <ChevronDown size={17} strokeWidth={2.2} />
      </button>
    </div>
  )
}
