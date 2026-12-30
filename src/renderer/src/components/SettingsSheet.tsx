import { useEffect, useRef, useState, type CSSProperties } from 'react'
import {
  AlertTriangle,
  Database,
  Download,
  Droplets,
  FolderOpen,
  HardDrive,
  Keyboard,
  Pin,
  ShieldCheck,
  Sparkles,
  Upload,
  X
} from 'lucide-react'
import {
  SHORTCUT_OPTIONS,
  WINDOW_OPACITY_MAX,
  WINDOW_OPACITY_MIN,
  WINDOW_OPACITY_STEP,
  type ThemeId
} from '../../../shared/types'
import { useAppStore } from '../store'
import { readableError } from '../lib/errors'

interface SettingsSheetProps {
  onClose: () => void
}

const THEMES: Array<{ id: ThemeId; label: string; hint: string }> = [
  { id: 'cream', label: '晨光', hint: '暖纸杏色' },
  { id: 'mint', label: '薄荷', hint: '清爽青绿' },
  { id: 'rose', label: '樱粉', hint: '柔和粉调' },
  { id: 'night', label: '夜幕', hint: '深色夜间' }
]

function Toggle({
  checked,
  onChange,
  label,
  disabled
}: {
  checked: boolean
  onChange: (next: boolean) => void
  label: string
  disabled?: boolean
}): React.JSX.Element {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={`switch ${checked ? 'is-on' : ''}`}
      onClick={() => onChange(!checked)}
      disabled={disabled}
    >
      <span className="switch-thumb" />
    </button>
  )
}

export function SettingsSheet({ onClose }: SettingsSheetProps): React.JSX.Element {
  const settings = useAppStore((state) => state.settings)
  const windowState = useAppStore((state) => state.windowState)
  const appInfo = useAppStore((state) => state.appInfo)
  const setTheme = useAppStore((state) => state.setTheme)
  const setAlwaysOnTop = useAppStore((state) => state.setAlwaysOnTop)
  const setPreferences = useAppStore((state) => state.setPreferences)
  const setOpacity = useAppStore((state) => state.setOpacity)
  const backupNow = useAppStore((state) => state.backupNow)
  const applyBootstrap = useAppStore((state) => state.applyBootstrap)
  const setView = useAppStore((state) => state.setView)
  const showToast = useAppStore((state) => state.showToast)

  const [busy, setBusy] = useState<string | null>(null)
  const [warning, setWarning] = useState<string | null>(null)
  const [confirmImport, setConfirmImport] = useState(false)
  const [opacityPreview, setOpacityPreview] = useState(settings.opacity)
  const opacityPendingRef = useRef(0)

  useEffect(() => {
    if (opacityPendingRef.current === 0) setOpacityPreview(settings.opacity)
  }, [settings.opacity])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || busy) return
      if (confirmImport) setConfirmImport(false)
      else onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [busy, confirmImport, onClose])

  function fail(error: unknown): void {
    showToast({ kind: 'error', message: readableError(error) })
  }

  async function changeTheme(theme: ThemeId): Promise<void> {
    if (busy || theme === settings.theme) return
    setBusy('theme')
    try {
      await setTheme(theme)
    } catch (error) {
      fail(error)
    } finally {
      setBusy(null)
    }
  }

  async function toggleAlwaysOnTop(next: boolean): Promise<void> {
    if (busy) return
    setBusy('pin')
    try {
      await setAlwaysOnTop(next)
    } catch (error) {
      fail(error)
    } finally {
      setBusy(null)
    }
  }

  async function changeOpacity(raw: number): Promise<void> {
    if (busy) return
    const next = Math.min(WINDOW_OPACITY_MAX, Math.max(WINDOW_OPACITY_MIN, Math.round(raw)))
    if (next === opacityPreview && next === settings.opacity) return
    setOpacityPreview(next)
    opacityPendingRef.current += 1
    try {
      await setOpacity(next)
    } catch (error) {
      fail(error)
    } finally {
      opacityPendingRef.current -= 1
      if (opacityPendingRef.current === 0) {
        const current = useAppStore.getState().settings.opacity
        setOpacityPreview(current)
      }
    }
  }

  async function toggleLaunch(next: boolean): Promise<void> {
    if (busy) return
    setBusy('launch')
    try {
      const result = await setPreferences({ launchAtLogin: next })
      if (result.warning) {
        setWarning(result.warning)
      } else {
        showToast({
          kind: 'success',
          message: next ? '已开启开机自启' : '已关闭开机自启',
          duration: 2200
        })
      }
    } catch (error) {
      fail(error)
    } finally {
      setBusy(null)
    }
  }

  async function changeShortcut(shortcut: string): Promise<void> {
    if (busy || shortcut === settings.shortcut) return
    setWarning(null)
    setBusy('shortcut')
    try {
      const result = await setPreferences({ shortcut })
      if (result.warning) {
        setWarning(result.warning)
        showToast({ kind: 'error', message: result.warning })
      } else {
        showToast({ kind: 'success', message: '快捷键已更新', duration: 2200 })
      }
    } catch (error) {
      fail(error)
    } finally {
      setBusy(null)
    }
  }

  async function handleBackup(): Promise<void> {
    if (busy) return
    setBusy('backup')
    try {
      await backupNow()
    } catch (error) {
      fail(error)
    } finally {
      setBusy(null)
    }
  }

  async function handleExport(): Promise<void> {
    if (busy) return
    setBusy('export')
    try {
      const result = await window.floatNotes.exportData()
      if (result.ok && result.path) {
        const name = result.path.split(/[\\/]/).pop() ?? 'JSON 备份'
        showToast({ kind: 'success', message: `已导出：${name}`, duration: 3200 })
      } else if (!result.canceled) {
        showToast({ kind: 'error', message: result.message ?? '导出没有成功' })
      }
    } catch (error) {
      fail(error)
    } finally {
      setBusy(null)
    }
  }

  async function handleImport(): Promise<void> {
    if (busy) return
    setBusy('import')
    try {
      const result = await window.floatNotes.importData()
      if (result.ok && result.data) {
        applyBootstrap(result.data)
        setView('all')
        setConfirmImport(false)
        showToast({ kind: 'success', message: '导入完成，数据已恢复' })
      } else if (!result.canceled) {
        showToast({ kind: 'error', message: result.message ?? '导入没有成功' })
      }
    } catch (error) {
      fail(error)
    } finally {
      setBusy(null)
    }
  }

  async function openDataDir(): Promise<void> {
    try {
      await window.floatNotes.openDataDir()
    } catch (error) {
      fail(error)
    }
  }

  const dataDir = appInfo?.dataDir ?? ''
  const backupCount = appInfo?.backupCount ?? 0
  const opacityFill =
    ((opacityPreview - WINDOW_OPACITY_MIN) / (WINDOW_OPACITY_MAX - WINDOW_OPACITY_MIN)) * 100

  return (
    <div
      className="sheet-overlay settings-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose()
      }}
    >
      <section
        className="sheet settings-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        aria-busy={busy !== null}
        data-testid="settings-sheet"
      >
        <div className="sheet-head">
          <div>
            <div className="sheet-eyebrow">偏好设置</div>
            <h2 id="settings-title">把小窗调成顺手的样子</h2>
          </div>
          <button type="button" className="icon-btn sheet-close" onClick={onClose} aria-label="关闭设置" disabled={busy !== null}>
            <X size={16} />
          </button>
        </div>

        <div className="sheet-body settings-body">
          <section className="settings-section">
            <div className="section-title">便签主题</div>
            <div className="theme-grid" role="group" aria-label="便签主题">
              {THEMES.map((theme) => (
                <button
                  key={theme.id}
                  type="button"
                  className={`theme-card ${settings.theme === theme.id ? 'is-active' : ''}`}
                  onClick={() => void changeTheme(theme.id)}
                  aria-pressed={settings.theme === theme.id}
                  aria-label={`${theme.label}主题`}
                  disabled={busy !== null}
                  data-testid={`theme-${theme.id}`}
                >
                  <span className={`theme-swatch theme-swatch--${theme.id}`} aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </span>
                  <span className="theme-label">{theme.label}</span>
                  <span className="theme-hint">{theme.hint}</span>
                </button>
              ))}
            </div>
          </section>

          <section className="settings-section">
            <div className="section-title">窗口与快捷键</div>
            <div className="settings-card">
              <div className="settings-row settings-row--column opacity-row">
                <div className="settings-row-top">
                  <span className="settings-icon"><Droplets size={15} /></span>
                  <div className="settings-copy">
                    <div className="settings-name">窗口不透明度</div>
                    <div className="settings-desc">调低后小窗更透，能看见后面的内容</div>
                  </div>
                  <span className="opacity-value" data-testid="opacity-value" aria-live="polite">
                    {opacityPreview}%
                  </span>
                </div>
                <input
                  type="range"
                  className="opacity-slider"
                  min={WINDOW_OPACITY_MIN}
                  max={WINDOW_OPACITY_MAX}
                  step={WINDOW_OPACITY_STEP}
                  value={opacityPreview}
                  onChange={(event) => void changeOpacity(Number(event.target.value))}
                  disabled={busy !== null}
                  aria-label="窗口不透明度"
                  aria-valuetext={`${opacityPreview}%`}
                  data-testid="opacity-slider"
                  style={{ '--opacity-fill': `${opacityFill}%` } as CSSProperties}
                />
                <div className="opacity-scale" aria-hidden="true">
                  <span>更透</span>
                  <span>更清晰</span>
                </div>
              </div>
              <div className="settings-row">
                <span className="settings-icon"><Pin size={15} /></span>
                <div className="settings-copy">
                  <div className="settings-name">始终置顶</div>
                  <div className="settings-desc">让小窗一直待在其它窗口上方</div>
                </div>
                <Toggle
                  checked={settings.alwaysOnTop}
                  onChange={(next) => void toggleAlwaysOnTop(next)}
                  label="始终置顶"
                  disabled={busy !== null}
                />
              </div>
              <div className="settings-row">
                <span className="settings-icon"><Sparkles size={15} /></span>
                <div className="settings-copy">
                  <div className="settings-name">开机自动启动</div>
                  <div className="settings-desc">登录 Windows 后自动在托盘待命</div>
                </div>
                <Toggle
                  checked={settings.launchAtLogin}
                  onChange={(next) => void toggleLaunch(next)}
                  label="开机自动启动"
                  disabled={busy !== null}
                />
              </div>
              <div className="settings-row settings-row--column">
                <div className="settings-row-top">
                  <span className="settings-icon"><Keyboard size={15} /></span>
                  <div className="settings-copy">
                    <div className="settings-name">呼出 / 隐藏快捷键</div>
                    <div className="settings-desc">窗口隐藏或鼠标锁定时，按快捷键可重新呼出</div>
                  </div>
                </div>
                <select
                  className="select-input"
                  value={settings.shortcut}
                  onChange={(event) => void changeShortcut(event.target.value)}
                  disabled={busy !== null}
                  aria-label="呼出快捷键"
                  data-testid="shortcut-select"
                >
                  {SHORTCUT_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                {windowState.locked && (
                  <p className="field-hint field-hint--warning">
                    鼠标当前已锁定穿透，可按快捷键解锁，或右键托盘图标取消。
                  </p>
                )}
                {warning && (
                  <p className="field-warning" role="alert">
                    <AlertTriangle size={13} />
                    {warning}
                  </p>
                )}
              </div>
            </div>
          </section>

          <section className="settings-section">
            <div className="section-title">数据与备份</div>
            <div className="settings-card data-card">
              <div className="data-head">
                <span className="settings-icon"><HardDrive size={15} /></span>
                <div className="settings-copy">
                  <div className="settings-name">本地数据</div>
                  <div className="settings-desc">已保留 {backupCount} 份自动 / 手动备份</div>
                </div>
              </div>
              <div className="data-path" title={dataDir}>{dataDir}</div>
              <div className="data-actions">
                <button type="button" className="soft-btn" onClick={() => void handleBackup()} disabled={busy !== null}>
                  <Database size={14} />
                  立即备份
                </button>
                <button type="button" className="soft-btn" onClick={() => void handleExport()} disabled={busy !== null}>
                  <Download size={14} />
                  导出 JSON
                </button>
                <button type="button" className="soft-btn" onClick={() => setConfirmImport(true)} disabled={busy !== null}>
                  <Upload size={14} />
                  导入 JSON
                </button>
                <button type="button" className="soft-btn" onClick={() => void openDataDir()} disabled={busy !== null}>
                  <FolderOpen size={14} />
                  打开目录
                </button>
              </div>

              {confirmImport && (
                <div className="inline-confirm" role="alert">
                  <div className="inline-confirm-title">导入会替换当前的全部待办、标签和回收站</div>
                  <div className="inline-confirm-desc">建议先点「立即备份」。确定要从 JSON 备份恢复吗？</div>
                  <div className="inline-confirm-actions">
                    <button type="button" className="btn btn--ghost btn--small" onClick={() => setConfirmImport(false)} disabled={busy !== null}>
                      取消
                    </button>
                    <button type="button" className="btn btn--danger btn--small" onClick={() => void handleImport()} disabled={busy !== null}>
                      {busy === 'import' ? '导入中…' : '选择备份文件'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>

          <div className="about-line">
            <ShieldCheck size={13} />
            <span>小虎斑便签 v{appInfo?.version ?? '0.1.0'} · 所有数据只保存在这台电脑</span>
          </div>
        </div>
      </section>
    </div>
  )
}
