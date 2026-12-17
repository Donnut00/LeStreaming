import { useEffect, useLayoutEffect, useRef, useState, type MutableRefObject, type ReactPortal } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { Info, X } from 'lucide-react'
import { it } from '@shared/i18n/it'
import type { MetaPreview, RatingScore } from '@shared/types'
import { api } from '../lib/api'
import { saveRating, titleRatingInput } from '../lib/ratings'
import { ScoreRating } from './ui/ScoreRating'

type Meta = Pick<MetaPreview, 'id' | 'type' | 'name' | 'poster' | 'year'> & Partial<Pick<MetaPreview, 'background' | 'rating' | 'genres'>>
type Box = { left: number; top: number; right: number; bottom: number; width: number; height: number }

export const shouldInterceptPrimaryClick = (e: Pick<MouseEvent, 'button' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'>): boolean =>
  e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey

export const shouldSuppressTriggerPointerDown = (e: Parameters<typeof shouldInterceptPrimaryClick>[0], onTrigger: boolean): boolean =>
  onTrigger && shouldInterceptPrimaryClick(e)

export const isExternalScrollTarget = (target: EventTarget | null, popover: Pick<Node, 'contains'> | null): boolean =>
  !(target instanceof Node && popover?.contains(target))

export const extractTitleScore = (ratings: ReadonlyArray<{ kind: string; score: RatingScore }>): RatingScore | null =>
  ratings.find((r) => r.kind === 'title')?.score ?? null

const clamp = (v: number, min: number, max: number): number => Math.min(Math.max(v, min), Math.max(min, max))

export function computePopoverPosition(
  anchor: Box,
  size: { width: number; height: number },
  viewport: { width: number; height: number },
  margin = 8,
  gap = 8
): { left: number; top: number } {
  const left = clamp(anchor.left + anchor.width / 2 - size.width / 2, margin, viewport.width - size.width - margin)
  const below = anchor.bottom + gap
  const above = anchor.top - gap - size.height
  const top = below + size.height > viewport.height - margin && above >= margin ? above : clamp(below, margin, viewport.height - size.height - margin)
  return { left, top }
}

interface PopoverProps {
  meta: Meta
  anchor: DOMRect
  detailTo: string
  linkState?: unknown
  triggerRef: MutableRefObject<HTMLElement | null>
  suppressNextClickRef: MutableRefObject<boolean>
  onClose: (restoreFocus: boolean) => void
  onOpen?: () => void
}

const ESTIMATE = { width: 320, height: 240 }
const viewport = (): { width: number; height: number } => ({ width: window.innerWidth, height: window.innerHeight })

function QuickRatingPopover({ meta, anchor, detailTo, linkState, triggerRef, suppressNextClickRef, onClose, onOpen }: PopoverProps): JSX.Element {
  const popoverRef = useRef<HTMLDivElement>(null)
  const mountedRef = useRef(true)
  const [pos, setPos] = useState(() => computePopoverPosition(anchor, ESTIMATE, viewport()))
  const [score, setScore] = useState<RatingScore | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useLayoutEffect(() => {
    const r = popoverRef.current?.getBoundingClientRect()
    if (r) setPos(computePopoverPosition(anchor, r, viewport()))
  }, [anchor])

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  useEffect(() => {
    popoverRef.current?.focus()
    const onPointerDown = (e: PointerEvent): void => {
      const target = e.target as Node
      if (popoverRef.current?.contains(target)) return
      if (shouldSuppressTriggerPointerDown(e, Boolean(triggerRef.current?.contains(target)))) {
        suppressNextClickRef.current = true
        const reset = (): void => {
          window.removeEventListener('pointerup', reset)
          window.removeEventListener('pointercancel', reset)
          setTimeout(() => { suppressNextClickRef.current = false }, 0)
        }
        window.addEventListener('pointerup', reset)
        window.addEventListener('pointercancel', reset)
      }
      onClose(false)
    }
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      onClose(true)
    }
    const close = (): void => onClose(false)
    const onScroll = (e: Event): void => { if (isExternalScrollTarget(e.target, popoverRef.current)) close() }
    const scroller = document.getElementById('main-scroll')
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    window.addEventListener('resize', close)
    window.addEventListener('scroll', onScroll, true)
    scroller?.addEventListener('scroll', onScroll)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('resize', close)
      window.removeEventListener('scroll', onScroll, true)
      scroller?.removeEventListener('scroll', onScroll)
    }
  }, [onClose, triggerRef, suppressNextClickRef])

  useEffect(() => {
    let cancelled = false
    setStatus('loading')
    api()
      .libraryGetRatings(meta.id)
      .then((ratings) => {
        if (!cancelled) { setScore(extractTitleScore(ratings)); setStatus('ready') }
      })
      .catch(() => { if (!cancelled) setStatus('error') })
    return () => { cancelled = true }
  }, [meta.id, loadAttempt])

  const persist = async (next: RatingScore | null): Promise<void> => {
    setBusy(true)
    setError(null)
    const res = await saveRating(api().librarySetRating, titleRatingInput(meta, next))
    if (!mountedRef.current) return
    if (res.ok) onClose(true)
    else { setError(it.ratings.saveFailed); setBusy(false) }
  }

  return (
    <div
      ref={popoverRef}
      role="dialog"
      aria-label={meta.name}
      tabIndex={-1}
      style={pos}
      className="fixed z-[70] w-[20rem] max-w-[calc(100vw-16px)] max-h-[calc(100vh-16px)] overflow-y-auto animate-fade-in rounded-lg border border-line-strong bg-elevated p-3.5 shadow-[0_16px_40px_rgba(0,0,0,0.6)] focus:outline-none"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="truncate text-sm font-semibold text-ink-primary">{meta.name}</div>
        <button type="button" aria-label={it.common.close} onClick={() => onClose(true)} className="rounded-md p-1 text-ink-muted hover:bg-panel-hover hover:text-ink-primary">
          <X className="h-4 w-4" />
        </button>
      </div>
      {status === 'ready' ? (
        <ScoreRating
          compact
          value={score}
          label={it.ratings.yours}
          busy={busy}
          onSave={(s) => void persist(s)}
          onRemove={score !== null ? () => void persist(null) : undefined}
        />
      ) : status === 'error' ? (
        <div className="py-6 text-center text-sm">
          <p role="alert" className="text-semantic-warn">{it.errors.loadFailed}</p>
          <button type="button" className="mt-2 text-ink-primary underline" onClick={() => { setStatus('loading'); setLoadAttempt((n) => n + 1) }}>{it.common.retry}</button>
        </div>
      ) : (
        <div className="py-6 text-center text-sm text-ink-muted">{it.common.loading}</div>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-semantic-warn">{error}</p>}
      <div className="mt-3 border-t border-line pt-2.5">
        <Link
          to={detailTo}
          state={linkState}
          onClick={() => { onClose(false); onOpen?.() }}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-line bg-panel px-3 py-2 text-sm font-medium text-ink-primary transition-colors hover:bg-panel-hover"
        >
          <Info className="h-4 w-4" />
          {it.homeFx.cardOpen}
        </Link>
      </div>
    </div>
  )
}

interface Options {
  meta: Meta
  detailTo: string
  linkState?: unknown
  onOpen?: () => void
}

export function useQuickRating({ meta, detailTo, linkState, onOpen }: Options): {
  open: (triggerEl: HTMLElement) => void
  popup: ReactPortal | null
} {
  const [anchor, setAnchor] = useState<DOMRect | null>(null)
  const triggerRef = useRef<HTMLElement | null>(null)
  const suppressNextClickRef = useRef(false)
  const sessionIdRef = useRef(0)

  const close = useRef((restoreFocus = false): void => {
    sessionIdRef.current++
    setAnchor(null)
    if (restoreFocus) triggerRef.current?.focus()
  }).current

  const open = (triggerEl: HTMLElement): void => {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false
      return
    }
    sessionIdRef.current++
    triggerRef.current = triggerEl
    setAnchor(triggerEl.getBoundingClientRect())
  }

  const sid = sessionIdRef.current
  const popup = anchor
    ? createPortal(
        <QuickRatingPopover key={sid} {...{ meta, anchor, detailTo, linkState, triggerRef, suppressNextClickRef, onOpen }} onClose={(restoreFocus) => { if (sessionIdRef.current === sid) close(restoreFocus) }} />,
        document.body
      )
    : null
  return { open, popup }
}
