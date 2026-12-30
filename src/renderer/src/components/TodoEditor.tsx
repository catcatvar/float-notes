import { useEffect, useState, type CSSProperties, type FormEvent, type KeyboardEvent } from 'react'
import { Bell, Check, Clock, Plus, Trash2, X } from 'lucide-react'
import type { Priority, Todo } from '../../../shared/types'
import { useAppStore } from '../store'
import { readableError } from '../lib/errors'
import { duePresets, fromDateTimeLocal, reminderPresets, toDateTimeLocal } from '../lib/date'

interface TodoEditorProps {
  todo: Todo
  onClose: () => void
  onDelete: (todo: Todo) => void
}

const PRIORITIES: Array<{ value: Priority; label: string; hint: string }> = [
  { value: 0, label: '普通', hint: '按自己的节奏' },
  { value: 1, label: '重要', hint: '记得优先处理' },
  { value: 2, label: '紧急', hint: '尽快完成' }
]

export function TodoEditor({ todo, onClose, onDelete }: TodoEditorProps): React.JSX.Element {
  const tags = useAppStore((state) => state.tags)
  const updateTodo = useAppStore((state) => state.updateTodo)
  const showToast = useAppStore((state) => state.showToast)

  const [content, setContent] = useState(todo.content)
  const [remark, setRemark] = useState(todo.remark)
  const [priority, setPriority] = useState<Priority>(todo.priority)
  const [dueValue, setDueValue] = useState(toDateTimeLocal(todo.dueAt))
  const [remindValue, setRemindValue] = useState(toDateTimeLocal(todo.remindAt))
  const [selectedTags, setSelectedTags] = useState<string[]>(todo.tags.map((tag) => tag.name))
  const [tagDraft, setTagDraft] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    const onKeyDown = (event: KeyboardEventInit): void => {
      if (event.key === 'Escape' && !saving) onClose()
    }
    window.addEventListener('keydown', onKeyDown as EventListener)
    return () => window.removeEventListener('keydown', onKeyDown as EventListener)
  }, [onClose, saving])

  const availableTags = tags.filter(
    (tag) => !selectedTags.some((name) => name.toLowerCase() === tag.name.toLowerCase())
  )

  function addTag(raw: string): void {
    const name = raw.trim()
    if (!name) return
    if (name.length > 20) {
      setError('标签名称不能超过 20 个字')
      return
    }
    if (selectedTags.some((item) => item.toLowerCase() === name.toLowerCase())) {
      setTagDraft('')
      return
    }
    if (selectedTags.length >= 8) {
      setError('每条待办最多添加 8 个标签')
      return
    }
    setError(null)
    setSelectedTags((current) => [...current, name])
    setTagDraft('')
  }

  function toggleTag(name: string): void {
    setSelectedTags((current) => {
      if (current.some((item) => item.toLowerCase() === name.toLowerCase())) {
        return current.filter((item) => item.toLowerCase() !== name.toLowerCase())
      }
      if (current.length >= 8) {
        setError('每条待办最多添加 8 个标签')
        return current
      }
      setError(null)
      return [...current, name]
    })
  }

  function handleTagKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key !== 'Enter') return
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    event.preventDefault()
    addTag(tagDraft)
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    if (saving) return
    setError(null)
    const trimmed = content.trim()
    if (!trimmed) {
      setError('先写下要做什么')
      return
    }
    const dueAt = dueValue ? fromDateTimeLocal(dueValue) : null
    if (dueValue && !dueAt) {
      setError('截止时间格式不正确')
      return
    }
    const remindAt = remindValue ? fromDateTimeLocal(remindValue) : null
    if (remindValue && !remindAt) {
      setError('提醒时间格式不正确')
      return
    }
    if (remindAt && remindAt !== todo.remindAt && new Date(remindAt).getTime() <= Date.now()) {
      setError('提醒时间需要晚于当前时间')
      return
    }
    setSaving(true)
    try {
      await updateTodo(todo.id, {
        content: trimmed,
        remark,
        priority,
        dueAt,
        remindAt,
        tags: selectedTags
      })
      showToast({ kind: 'success', message: '已保存', duration: 2200 })
      onClose()
    } catch (submitError) {
      setError(readableError(submitError))
    } finally {
      setSaving(false)
    }
  }

  const now = Date.now()

  return (
    <div
      className="sheet-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) onClose()
      }}
    >
      <section className="sheet editor-sheet" role="dialog" aria-modal="true" aria-labelledby="editor-title" data-testid="editor-sheet">
        <div className="sheet-head">
          <div>
            <div className="sheet-eyebrow">待办详情</div>
            <h2 id="editor-title">把这件事安排清楚</h2>
          </div>
          <button type="button" className="icon-btn sheet-close" onClick={onClose} aria-label="关闭编辑" disabled={saving}>
            <X size={16} />
          </button>
        </div>

        <form className="editor-form" onSubmit={(event) => void handleSubmit(event)}>
          <div className="sheet-body">
            <div className="field">
              <label className="field-label" htmlFor="editor-content">要做什么</label>
              <input
                id="editor-content"
                className="text-input text-input--content"
                value={content}
                onChange={(event) => setContent(event.target.value)}
                placeholder="写下一件具体的小事…"
                maxLength={500}
                autoFocus
                autoComplete="off"
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="editor-remark">备注 <span className="field-optional">可选</span></label>
              <textarea
                id="editor-remark"
                className="text-input text-area"
                value={remark}
                onChange={(event) => setRemark(event.target.value)}
                placeholder="补充一点细节，之后会更容易想起来。"
                rows={2}
                maxLength={2000}
              />
            </div>

            <div className="field">
              <div className="field-label">优先级</div>
              <div className="priority-options" role="group" aria-label="优先级">
                {PRIORITIES.map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    className={`priority-option priority-option--${item.value} ${priority === item.value ? 'is-selected' : ''}`}
                    onClick={() => setPriority(item.value)}
                    aria-pressed={priority === item.value}
                    title={item.hint}
                  >
                    <span className="priority-dot" />
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <label className="field-label" htmlFor="editor-due">
                <span className="label-icon"><Clock size={13} /></span>截止时间 <span className="field-optional">可选</span>
              </label>
              <div className="datetime-control">
                <input
                  id="editor-due"
                  type="datetime-local"
                  className="text-input datetime-input"
                  value={dueValue}
                  onChange={(event) => setDueValue(event.target.value)}
                />
                {dueValue && (
                  <button type="button" className="clear-input" onClick={() => setDueValue('')} aria-label="清除截止时间" title="清除">
                    <X size={13} />
                  </button>
                )}
              </div>
              <div className="preset-row">
                {duePresets(now).map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    className="preset-chip"
                    onClick={() => setDueValue(toDateTimeLocal(preset.value))}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <label className="field-label" htmlFor="editor-remind">
                <span className="label-icon"><Bell size={13} /></span>提醒时间 <span className="field-optional">可选</span>
              </label>
              <div className="datetime-control">
                <input
                  id="editor-remind"
                  type="datetime-local"
                  className="text-input datetime-input"
                  value={remindValue}
                  onChange={(event) => setRemindValue(event.target.value)}
                />
                {remindValue && (
                  <button type="button" className="clear-input" onClick={() => setRemindValue('')} aria-label="清除提醒时间" title="清除">
                    <X size={13} />
                  </button>
                )}
              </div>
              <div className="preset-row">
                {reminderPresets(now).map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    className="preset-chip"
                    onClick={() => setRemindValue(toDateTimeLocal(preset.value))}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              <p className="field-hint">到点会通过系统通知提醒你；请让小虎斑便签保持托盘运行。</p>
            </div>

            <div className="field">
              <div className="field-label">标签 <span className="field-optional">最多 8 个</span></div>
              {selectedTags.length > 0 && (
                <div className="selected-tags">
                  {selectedTags.map((name) => {
                    const known = tags.find((tag) => tag.name.toLowerCase() === name.toLowerCase())
                    return (
                      <button
                        key={name}
                        type="button"
                        className="tag-selected"
                        style={{ '--tag-color': known?.color ?? 'var(--accent)' } as CSSProperties}
                        onClick={() => toggleTag(name)}
                        title="点击移除标签"
                      >
                        {name}
                        <X size={11} strokeWidth={2.4} />
                      </button>
                    )
                  })}
                </div>
              )}
              <div className="tag-input-row">
                <input
                  id="editor-tags"
                  className="text-input tag-input"
                  value={tagDraft}
                  onChange={(event) => setTagDraft(event.target.value)}
                  onKeyDown={handleTagKeyDown}
                  placeholder="输入新标签后回车"
                  maxLength={20}
                  autoComplete="off"
                />
                <button type="button" className="tag-add-btn" onClick={() => addTag(tagDraft)} disabled={!tagDraft.trim()} aria-label="添加标签">
                  <Plus size={15} />
                </button>
              </div>
              {availableTags.length > 0 && (
                <div className="tag-suggestions">
                  {availableTags.map((tag) => (
                    <button
                      key={tag.id}
                      type="button"
                      className="tag-suggestion"
                      style={{ '--tag-color': tag.color } as CSSProperties}
                      onClick={() => toggleTag(tag.name)}
                    >
                      <Plus size={10} strokeWidth={2.4} />
                      {tag.name}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {error && (
              <div className="form-error" role="alert">
                {error}
              </div>
            )}
          </div>

          <div className="editor-footer">
            <button type="button" className="btn btn--quiet-danger" onClick={() => onDelete(todo)} disabled={saving}>
              <Trash2 size={14} />
              删除
            </button>
            <div className="editor-footer-actions">
              <button type="button" className="btn btn--ghost" onClick={onClose} disabled={saving}>
                取消
              </button>
              <button type="submit" className="btn btn--primary" disabled={saving} data-testid="save-todo">
                {saving ? (
                  '保存中…'
                ) : (
                  <>
                    <Check size={15} strokeWidth={2.4} />
                    保存修改
                  </>
                )}
              </button>
            </div>
          </div>
        </form>
      </section>
    </div>
  )
}
