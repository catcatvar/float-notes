interface ProgressRingProps {
  done: number
  total: number
}

export function ProgressRing({ done, total }: ProgressRingProps): React.JSX.Element {
  const percent = total > 0 ? Math.min(1, Math.max(0, done / total)) : 0
  const radius = 22
  const stroke = 4.6
  const circumference = 2 * Math.PI * radius
  return (
    <div
      className="progress-ring"
      role="img"
      aria-label={total > 0 ? `已完成 ${done} / ${total}` : '还没有待办'}
      title={total > 0 ? `已完成 ${done} / ${total}` : '还没有待办'}
    >
      <svg width="56" height="56" viewBox="0 0 56 56" aria-hidden="true">
        <circle className="progress-ring-track" cx="28" cy="28" r={radius} fill="none" strokeWidth={stroke} />
        <circle
          className="progress-ring-value"
          cx="28"
          cy="28"
          r={radius}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - percent)}
          transform="rotate(-90 28 28)"
        />
      </svg>
      <span className="progress-ring-label">{Math.round(percent * 100)}%</span>
    </div>
  )
}
