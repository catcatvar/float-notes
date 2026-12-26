import { Check } from 'lucide-react'

export function BrandMark({ size = 'md' }: { size?: 'sm' | 'md' | 'lg' }): React.JSX.Element {
  return (
    <span className={`brand-mark brand-mark--${size}`} aria-hidden="true">
      <Check strokeWidth={3.4} />
    </span>
  )
}
