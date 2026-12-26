import { CheckCheck, Inbox, Search, Sparkles } from 'lucide-react'
import type { ViewId } from '../store'

interface EmptyStateProps {
  view: ViewId
  hasSearch: boolean
}

const COPY: Record<ViewId, { title: string; subtitle: string }> = {
  all: { title: '这里还空着', subtitle: '在上方写下一件想做的事，回车就能记住。' },
  today: { title: '今天暂时没有到期的事', subtitle: '给待办加个截止时间或提醒，它就会出现在这里。' },
  upcoming: { title: '未来七天很轻松', subtitle: '有截止时间或提醒的待办，会在这里提前排队。' },
  done: { title: '还没有完成的任务', subtitle: '每完成一件小事，都可以在这里找到它。' },
  trash: { title: '回收站是空的', subtitle: '删除的待办会先来到这里，随时可以找回。' }
}

export function EmptyState({ view, hasSearch }: EmptyStateProps): React.JSX.Element {
  if (hasSearch) {
    return (
      <div className="empty-state" data-testid="empty-search">
        <div className="empty-icon">
          <Search size={23} strokeWidth={1.8} />
        </div>
        <div className="empty-title">没有找到相关的待办</div>
        <div className="empty-sub">换个关键词试试，或者清空搜索。</div>
      </div>
    )
  }

  const copy = COPY[view]
  return (
    <div className="empty-state" data-testid={`empty-state-${view}`}>
      {view === 'all' ? (
        <div className="empty-illustration" aria-hidden="true">
          <div className="empty-paper">
            <CheckCheck size={24} strokeWidth={1.8} />
          </div>
          <Sparkles className="empty-spark empty-spark--one" size={15} />
          <Sparkles className="empty-spark empty-spark--two" size={10} />
        </div>
      ) : (
        <div className="empty-icon">
          <Inbox size={23} strokeWidth={1.8} />
        </div>
      )}
      <div className="empty-title">{copy.title}</div>
      <div className="empty-sub">{copy.subtitle}</div>
    </div>
  )
}
