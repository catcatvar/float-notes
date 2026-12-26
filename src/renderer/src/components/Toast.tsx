import { useEffect } from 'react'
import { AlertTriangle, Bell, Check, Sparkles, X } from 'lucide-react'
import { useAppStore } from '../store'
import { readableError } from '../lib/errors'

export function Toast(): React.JSX.Element {
  const toast = useAppStore((state) => state.toast)
  const dismissToast = useAppStore((state) => state.dismissToast)
  const showToast = useAppStore((state) => state.showToast)

  useEffect(() => {
    if (!toast) return
    const duration = toast.duration ?? (toast.kind === 'error' ? 5200 : 4200)
    const timer = window.setTimeout(() => dismissToast(toast.id), duration)
    return () => window.clearTimeout(timer)
  }, [toast, dismissToast])

  async function handleAction(): Promise<void> {
    if (!toast?.action) return
    const currentId = toast.id
    try {
      await toast.action()
      dismissToast(currentId)
    } catch (error) {
      showToast({ kind: 'error', message: readableError(error) })
    }
  }

  return (
    <div className="toast-layer" aria-live="polite">
      {toast && (
        <div className={`toast toast--${toast.kind}`} role="status" data-testid="toast">
          <span className="toast-icon" aria-hidden="true">
            {toast.kind === 'success' && <Check size={14} strokeWidth={3} />}
            {toast.kind === 'error' && <AlertTriangle size={14} />}
            {toast.kind === 'reminder' && <Bell size={14} />}
            {toast.kind === 'info' && <Sparkles size={14} />}
          </span>
          <span className="toast-message">{toast.message}</span>
          {toast.actionLabel && (
            <button type="button" className="toast-action" onClick={() => void handleAction()}>
              {toast.actionLabel}
            </button>
          )}
          <button
            type="button"
            className="toast-close"
            onClick={() => dismissToast(toast.id)}
            aria-label="关闭提示"
          >
            <X size={13} />
          </button>
        </div>
      )}
    </div>
  )
}
