import { useCallback, useRef, useState } from 'react'
import { formatTime } from '../playerLogic'
import { playerStrings } from '../strings'

interface SeekBarProps {
  positionSec: number
  durationSec: number
  bufferedSec: number
  onSeek: (positionSec: number) => void
}

export function SeekBar({
  positionSec,
  durationSec,
  bufferedSec,
  onSeek
}: SeekBarProps): JSX.Element {
  const trackRef = useRef<HTMLDivElement | null>(null)
  const [dragging, setDragging] = useState(false)
  const [dragSec, setDragSec] = useState<number | null>(null)
  const [hover, setHover] = useState<{ pct: number; sec: number } | null>(null)

  const getSecFromClientX = useCallback(
    (clientX: number): { pct: number; sec: number } => {
      const rect = trackRef.current?.getBoundingClientRect()
      if (!rect || rect.width <= 0 || durationSec <= 0) {
        return { pct: 0, sec: 0 }
      }
      const pct = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
      return { pct, sec: pct * durationSec }
    },
    [durationSec]
  )

  const effectivePos = dragging && dragSec !== null ? dragSec : positionSec
  const progressPct = durationSec > 0 ? Math.min(100, Math.max(0, (effectivePos / durationSec) * 100)) : 0
  const bufferedPct = durationSec > 0 ? Math.min(100, Math.max(progressPct, (bufferedSec / durationSec) * 100)) : 0

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (durationSec <= 0) return
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    const { pct, sec } = getSecFromClientX(e.clientX)
    setDragging(true)
    setDragSec(sec)
    setHover({ pct, sec })
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (durationSec <= 0) return
    const { pct, sec } = getSecFromClientX(e.clientX)
    setHover({ pct, sec })
    if (dragging) {
      setDragSec(sec)
    }
  }

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (!dragging) return
    e.stopPropagation()
    const { sec } = getSecFromClientX(e.clientX)
    setDragging(false)
    setDragSec(null)
    onSeek(sec)
  }

  return (
    <div
      ref={trackRef}
      role="slider"
      aria-label={playerStrings.progress}
      aria-disabled={durationSec <= 0}
      data-dragging={dragging}
      aria-valuemin={0}
      aria-valuemax={Math.round(durationSec)}
      aria-valuenow={Math.round(effectivePos)}
      aria-valuetext={`${formatTime(effectivePos)} di ${formatTime(durationSec)}`}
      tabIndex={0}
      onKeyDown={(e) => {
        if (durationSec <= 0) return
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          // Handled here (not by the global ±10 s shortcut) so a focused slider seeks once.
          e.preventDefault()
          e.stopPropagation()
          const delta = e.key === 'ArrowLeft' ? -10 : 10
          onSeek(Math.max(0, Math.min(durationSec, positionSec + delta)))
        }
      }}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onLostPointerCapture={() => {
        setDragging(false)
        setDragSec(null)
        setHover(null)
      }}
      onPointerCancel={() => {
        setDragging(false)
        setDragSec(null)
        setHover(null)
      }}
      onPointerLeave={() => {
        if (!dragging) setHover(null)
      }}
      className="player-seek"
    >
      {hover && durationSec > 0 && (
        <div
          className="player-seek-tip"
          aria-hidden="true"
          style={{ left: `clamp(calc(3.5ch + 8px), ${hover.pct * 100}%, calc(100% - 3.5ch - 8px))` }}
        >
          {formatTime(hover.sec)}
        </div>
      )}
      <div className="player-seek-line" aria-hidden="true">
        {durationSec > 0 && (
          <>
            <div className="absolute inset-y-0 left-0 rounded-full bg-white/40" style={{ width: `${bufferedPct}%` }} />
            <div className="absolute inset-y-0 left-0 rounded-full bg-accent" style={{ width: `${progressPct}%` }} />
            <div className="player-seek-thumb" style={{ left: `${progressPct}%` }} />
          </>
        )}
      </div>
    </div>
  )
}
