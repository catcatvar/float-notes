import { Lock, LockOpen, Minimize2, Pin, X } from 'lucide-react'
import { useAppStore } from '../store'
import { readableError } from '../lib/errors'
import { BrandMark } from './BrandMark'

export function TitleBar(): React.JSX.Element {
  const settings = useAppStore((state) => state.settings)
  const windowState = useAppStore((state) => state.windowState)
  const setAlwaysOnTop = useAppStore((state) => state.setAlwaysOnTop)
  const setLocked = useAppStore((state) => state.setLocked)
  const showToast = useAppStore((state) => state.showToast)

  async function togglePin(): Promise<void> {
    try {
      await setAlwaysOnTop(!settings.alwaysOnTop)
    } catch (error) {
      showToast({ kind: 'error', message: readableError(error) })
    }
  }

  async function toggleLock(): Promise<void> {
    try {
      await setLocked(!windowState.locked)
    } catch (error) {
      showToast({ kind: 'error', message: readableError(error) })
    }
  }

  async function collapse(): Promise<void> {
    try {
      await window.floatNotes.collapseWindow()
    } catch (error) {
      showToast({ kind: 'error', message: readableError(error) })
    }
  }

  async function hide(): Promise<void> {
    try {
      await window.floatNotes.hideWindow()
    } catch (error) {
      showToast({ kind: 'error', message: readableError(error) })
    }
  }

  return (
    <header className="titlebar">
      <div className="brand">
        <BrandMark size="sm" />
        <span className="brand-name">小虎斑便签</span>
        <span className="brand-sub">把小事放在手边</span>
      </div>
      <div className="window-controls" data-lock-interactive="true">
        <button
          type="button"
          className={`icon-btn ${settings.alwaysOnTop ? 'is-active' : ''}`}
          onClick={() => void togglePin()}
          title={settings.alwaysOnTop ? '取消置顶' : '始终置顶'}
          aria-label={settings.alwaysOnTop ? '取消置顶' : '始终置顶'}
          aria-pressed={settings.alwaysOnTop}
          data-testid="pin-button"
        >
          <Pin size={15} strokeWidth={2.1} />
        </button>
        <button
          type="button"
          className={`icon-btn ${windowState.locked ? 'is-active' : ''}`}
          onClick={() => void toggleLock()}
          title={windowState.locked ? '解锁鼠标操作（也可按快捷键）' : '鼠标穿透（锁定）'}
          aria-label={windowState.locked ? '解锁鼠标操作' : '鼠标穿透（锁定）'}
          aria-pressed={windowState.locked}
          data-testid="lock-button"
        >
          {windowState.locked ? <Lock size={15} strokeWidth={2.1} /> : <LockOpen size={15} strokeWidth={2.1} />}
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={() => void collapse()}
          title="收起为小胶囊"
          aria-label="收起为小胶囊"
          data-testid="collapse-button"
        >
          <Minimize2 size={15} strokeWidth={2.1} />
        </button>
        <button
          type="button"
          className="icon-btn icon-btn--close"
          onClick={() => void hide()}
          title="隐藏到系统托盘"
          aria-label="隐藏到系统托盘"
          data-testid="hide-button"
        >
          <X size={16} strokeWidth={2.1} />
        </button>
      </div>
    </header>
  )
}
