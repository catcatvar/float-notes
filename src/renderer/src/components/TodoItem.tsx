import type { CSSProperties, DragEvent } from 'react'
import { Bell, Check, Clock, GripVertical, Pencil, RotateCcw, Trash2 } from 'lucide-react'
import type { Todo } from '../../../shared/types'
import type { ViewId } from '../store'
import { formatDue, formatFullDateTime, formatReminder } from '../lib/date'

interface TodoItemProps {
  todo: Todo
  now: number
  view: ViewId
  canDrag: boolean
  isDragging: boolean
  isDropTarget: boolean
  onToggle: (todo: Todo) => void
  onEdit: (todo: Todo) => void
  onDelete: (todo: Todo) => void
  onRestore: (todo: Todo) => void
  onPurge: (todo: Todo) => void
  onTagClick: (name: string) => void
  onDragStart: (id: string) => void
  onDragOver: (id: string) => void
  onDrop: (id: string) => void
  onDragEnd: () => void
}

export function TodoItem({
  todo,
  now,
  view,
  canDrag,
  isDragging,
  isDropTarget,
  onToggle,
  onEdit,
  onDelete,
  onRestore,
  onPurge,
  onTagClick,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd
}: TodoItemProps): React.JSX.Element {
  const done = todo.status === 'done'
  const inTrash = view === 'trash'
  const due = formatDue(todo.dueAt, now, done)
  const reminder = formatReminder(todo.remindAt, now, todo.remindStatus === 'sent')
  const visibleTags = todo.tags.slice(0, 3)
  const extraTagCount = todo.tags.length - visibleTags.length
  const hasMeta = Boolean(todo.dueAt || todo.remindAt || todo.priority > 0 || todo.tags.length > 0)

  function handleDragStart(event: DragEvent<HTMLButtonElement>): void {
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', todo.id)
    onDragStart(todo.id)
  }

  return (
    <article
      className={[
        'todo-item',
        `todo-item--p${todo.priority}`,
        done ? 'is-done' : '',
        inTrash ? 'is-trash' : '',
        isDragging ? 'is-dragging' : '',
        isDropTarget ? 'is-drop-target' : ''
      ]
        .filter(Boolean)
        .join(' ')}
      data-testid="todo-item"
      data-todo-id={todo.id}
      data-status={todo.status}
      onDragOver={(event) => {
        if (!canDrag) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
        onDragOver(todo.id)
      }}
      onDrop={(event) => {
        if (!canDrag) return
        event.preventDefault()
        onDrop(todo.id)
      }}
    >
      {canDrag && (
        <button
          type="button"
          className="drag-handle"
          draggable
          onDragStart={handleDragStart}
          onDragEnd={onDragEnd}
          title="拖动排序"
          aria-label="拖动排序"
          tabIndex={-1}
        >
          <GripVertical size={14} strokeWidth={2} />
        </button>
      )}

      {inTrash ? (
        <span className={`checkbox checkbox--static ${done ? 'is-checked' : ''}`} aria-hidden="true">
          {done && <Check size={12} strokeWidth={3} />}
        </span>
      ) : (
        <button
          type="button"
          className={`checkbox ${done ? 'is-checked' : ''}`}
          onClick={() => onToggle(todo)}
          aria-label={done ? '标记为未完成' : '标记为已完成'}
          aria-pressed={done}
          data-testid="todo-checkbox"
        >
          {done && <Check size={12} strokeWidth={3} />}
        </button>
      )}

      <div
        className="todo-main"
        onDoubleClick={() => {
          if (!inTrash) onEdit(todo)
        }}
      >
        <div className="todo-content">{todo.content}</div>
        {todo.remark && !inTrash && !done && <div className="todo-remark">{todo.remark}</div>}
        {hasMeta && (
          <div className="todo-meta">
            {todo.priority > 0 && (
              <span className={`meta-chip meta-chip--priority meta-chip--p${todo.priority}`}>
                {todo.priority === 2 ? '紧急' : '重要'}
              </span>
            )}
            {todo.dueAt && (
              <span
                className={`meta-chip meta-chip--due meta-chip--${due.tone}`}
                title={`截止时间：${formatFullDateTime(todo.dueAt)}`}
              >
                <Clock size={11} strokeWidth={2.1} />
                {due.text}
              </span>
            )}
            {todo.remindAt && (
              <span
                className={`meta-chip meta-chip--remind ${todo.remindStatus === 'sent' ? 'is-sent' : ''}`}
                title={`提醒时间：${formatFullDateTime(todo.remindAt)}`}
              >
                <Bell size={11} strokeWidth={2.1} />
                {reminder}
              </span>
            )}
            {visibleTags.map((tag) => (
              <button
                key={tag.id}
                type="button"
                className="tag-chip"
                style={{ '--tag-color': tag.color } as CSSProperties}
                title={`搜索标签：${tag.name}`}
                onClick={(event) => {
                  event.stopPropagation()
                  onTagClick(tag.name)
                }}
              >
                {tag.name}
              </button>
            ))}
            {extraTagCount > 0 && <span className="tag-more">+{extraTagCount}</span>}
          </div>
        )}
      </div>

      <div className="todo-actions">
        {inTrash ? (
          <>
            <button
              type="button"
              className="row-action"
              onClick={() => onRestore(todo)}
              title="恢复到待办"
              aria-label="恢复到待办"
              data-testid="restore-todo"
            >
              <RotateCcw size={14} strokeWidth={2.1} />
            </button>
            <button
              type="button"
              className="row-action row-action--danger"
              onClick={() => onPurge(todo)}
              title="彻底删除"
              aria-label="彻底删除"
              data-testid="purge-todo"
            >
              <Trash2 size={14} strokeWidth={2.1} />
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="row-action"
              onClick={() => onEdit(todo)}
              title="编辑待办"
              aria-label="编辑待办"
              data-testid="edit-todo"
            >
              <Pencil size={14} strokeWidth={2.1} />
            </button>
            <button
              type="button"
              className="row-action row-action--danger"
              onClick={() => onDelete(todo)}
              title="移到回收站"
              aria-label="移到回收站"
              data-testid="delete-todo"
            >
              <Trash2 size={14} strokeWidth={2.1} />
            </button>
          </>
        )}
      </div>
    </article>
  )
}
