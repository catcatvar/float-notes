const DAY_MS = 86_400_000
const WEEKDAYS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六']
const SHORT_WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

export type DueTone = 'normal' | 'today' | 'overdue'

export interface FormattedTime {
  text: string
  tone: DueTone
}

export function startOfDay(timestamp: number): number {
  const date = new Date(timestamp)
  date.setHours(0, 0, 0, 0)
  return date.getTime()
}

export function endOfDay(timestamp: number): number {
  const date = new Date(timestamp)
  date.setHours(23, 59, 59, 999)
  return date.getTime()
}

export function isSameLocalDay(a: number | Date, b: number | Date): boolean {
  const da = new Date(a)
  const db = new Date(b)
  return (
    da.getFullYear() === db.getFullYear() &&
    da.getMonth() === db.getMonth() &&
    da.getDate() === db.getDate()
  )
}

export function effectiveTimestamp(todo: { dueAt: string | null; remindAt: string | null }): number | null {
  const iso = todo.dueAt ?? todo.remindAt
  if (!iso) return null
  const timestamp = new Date(iso).getTime()
  return Number.isNaN(timestamp) ? null : timestamp
}

export function isDueTodayOrOverdue(todo: { dueAt: string | null; remindAt: string | null }, now: number): boolean {
  const timestamp = effectiveTimestamp(todo)
  return timestamp !== null && timestamp <= endOfDay(now)
}

export function isUpcomingWithinWeek(todo: { dueAt: string | null; remindAt: string | null }, now: number): boolean {
  const timestamp = effectiveTimestamp(todo)
  return timestamp !== null && timestamp > endOfDay(now) && timestamp <= endOfDay(now) + 7 * DAY_MS
}

export function formatDayHeading(now: number): string {
  const date = new Date(now)
  return `${date.getMonth() + 1}月${date.getDate()}日 · ${WEEKDAYS[date.getDay()]}`
}

function clockText(date: Date): string {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function formatDue(iso: string | null, now: number, neutral = false): FormattedTime {
  if (!iso) return { text: '', tone: 'normal' }
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return { text: '', tone: 'normal' }
  const overdue = !neutral && date.getTime() < now
  const sameYear = date.getFullYear() === new Date(now).getFullYear()
  const dayLabel = isSameLocalDay(date, now)
    ? '今天'
    : isSameLocalDay(date, new Date(now).getTime() + DAY_MS)
      ? '明天'
      : sameYear
        ? `${date.getMonth() + 1}月${date.getDate()}日`
        : `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`

  if (overdue) {
    return {
      text: isSameLocalDay(date, now) ? `已逾期 · 今天 ${clockText(date)}` : `已逾期 · ${dayLabel}`,
      tone: 'overdue'
    }
  }
  return {
    text: `${dayLabel} ${clockText(date)}`,
    tone: isSameLocalDay(date, now) ? 'today' : 'normal'
  }
}

export function formatReminder(iso: string | null, now: number, sent = false): string {
  if (!iso) return ''
  if (sent) return '已提醒'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const dayLabel = isSameLocalDay(date, now)
    ? '今天'
    : isSameLocalDay(date, new Date(now).getTime() + DAY_MS)
      ? '明天'
      : date.getFullYear() === new Date(now).getFullYear()
        ? `${date.getMonth() + 1}月${date.getDate()}日`
        : `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`
  return `提醒 ${dayLabel} ${clockText(date)}`
}

export function formatFullDateTime(iso: string | null): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 ${clockText(date)}`
}

export function toDateTimeLocal(iso: string | null): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function fromDateTimeLocal(value: string): string | null {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return date.toISOString()
}

function atTime(now: number, dayOffset: number, hour: number, minute = 0): number {
  const date = new Date(now)
  date.setDate(date.getDate() + dayOffset)
  date.setHours(hour, minute, 0, 0)
  return date.getTime()
}

export interface TimePreset {
  label: string
  value: string
}

export function duePresets(now: number): TimePreset[] {
  const presets: TimePreset[] = []
  const todayEvening = atTime(now, 0, 18)
  if (todayEvening > now + 60_000) presets.push({ label: '今天 18:00', value: new Date(todayEvening).toISOString() })
  const todayNight = atTime(now, 0, 20)
  if (todayNight > now + 60_000) presets.push({ label: '今晚 20:00', value: new Date(todayNight).toISOString() })
  presets.push({ label: '明天 09:00', value: new Date(atTime(now, 1, 9)).toISOString() })
  const today = new Date(now)
  const daysUntilMonday = ((8 - today.getDay()) % 7) || 7
  presets.push({ label: '下周一 09:00', value: new Date(atTime(now, daysUntilMonday, 9)).toISOString() })
  return presets
}

export function reminderPresets(now: number): TimePreset[] {
  return [
    { label: '1 小时后', value: new Date(now + 3_600_000).toISOString() },
    { label: '3 小时后', value: new Date(now + 3 * 3_600_000).toISOString() },
    { label: '明早 09:00', value: new Date(atTime(now, 1, 9)).toISOString() }
  ]
}

export function shortWeekday(iso: string): string {
  return SHORT_WEEKDAYS[new Date(iso).getDay()]
}

export function truncateText(text: string, max = 18): string {
  return text.length > max ? `${text.slice(0, max)}…` : text
}
