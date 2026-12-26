import { useEffect, useRef, useState } from 'react'
import type { ResizeDirection } from '../../../shared/types'
import { useAppStore } from '../store'
import { readableError } from '../lib/errors'

const HANDLES: ResizeDirection[] = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw']

interface DragState {
  direction: ResizeDirection
  pointerId: number
  startX: number
  startY: number
}

export function ResizeHandles({ disabled }: { disabled: boolean }): React.JSX.Element {
  const showToast = useAppStore((state) => state.showToast)
  const dragRef = useRef<DragState | null>(null)
  const [resizing, setResizing] = useState<ResizeDirection | null>(null)

  useEffect(() => {
    if (!resizing) return
    const root = document.documentElement
    root.dataset.resizeDirection = resizing

    const onMove = (event: PointerEvent): void => {
      const drag = dragRef.current
      if (!drag || event.pointerId !== drag.pointerId) return
      if ((event.buttons & 1) === 0) {
        finishDrag(event)
        return
      }
      event.preventDefault()
      const dx = event.screenX - drag.startX
      const dy = event.screenY - drag.startY
      void window.floatNotes.resizeWindowBy(dx, dy).catch(() => {
        // A transient bounds update failure should not interrupt the drag.
      })
    }
    const finishDrag = (event?: PointerEvent): void => {
      const drag = dragRef.current
      if (!drag || (event && event.pointerId !== drag.pointerId)) return
      dragRef.current = null
      setResizing(null)
      void window.floatNotes.endWindowResize().catch(() => {
        // The bounds are already saved by the window's moved/resized events.
      })
    }
    const onBlur = (): void => finishDrag()

    window.addEventListener('pointermove', onMove, true)
    window.addEventListener('pointerup', finishDrag, true)
    window.addEventListener('pointercancel', finishDrag, true)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('pointermove', onMove, true)
      window.removeEventListener('pointerup', finishDrag, true)
      window.removeEventListener('pointercancel', finishDrag, true)
      window.removeEventListener('blur', onBlur)
      delete root.dataset.resizeDirection
    }
  }, [resizing])

  useEffect(() => {
    if (!disabled || !dragRef.current) return
    dragRef.current = null
    setResizing(null)
    void window.floatNotes.endWindowResize().catch(() => {})
  }, [disabled])

  useEffect(() => {
    return () => {
      if (dragRef.current) {
        dragRef.current = null
        void window.floatNotes.endWindowResize().catch(() => {})
      }
    }
  }, [])

  async function startResize(event: React.PointerEvent<HTMLDivElement>, direction: ResizeDirection): Promise<void> {
    if (disabled || dragRef.current || event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    const handle = event.currentTarget
    const pointerId = event.pointerId
    const startX = event.screenX
    const startY = event.screenY
    try {
      const bounds = await window.floatNotes.beginWindowResize(direction)
      if (!bounds) return
      dragRef.current = { direction, pointerId, startX, startY }
      try {
        handle.setPointerCapture(pointerId)
      } catch {
        // Pointer capture is best-effort; window-level listeners still track the drag.
      }
      setResizing(direction)
    } catch (error) {
      showToast({ kind: 'error', message: readableError(error) })
    }
  }

  return (
    <div className={`resize-handles ${disabled ? 'is-disabled' : ''}`} aria-hidden="true">
      {HANDLES.map((direction) => (
        <div
          key={direction}
          className={`resize-handle resize-handle--${direction}`}
          onPointerDown={(event) => void startResize(event, direction)}
          data-testid={`resize-handle-${direction}`}
          title="拖动调整窗口大小"
        />
      ))}
      <span className="resize-grip" />
    </div>
  )
}
