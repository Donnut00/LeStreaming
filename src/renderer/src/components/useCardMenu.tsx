import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactPortal } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { BookmarkMinus, BookmarkPlus, Check, Info, RotateCcw } from 'lucide-react'
import { it } from '@shared/i18n/it'
import type { MetaPreview, RatingScore } from '@shared/types'
import { api, errorMessage } from '../lib/api'
import { useLibraryStatus, useLibraryStatusStore } from '../store/libraryStatus'
import { clampScore, saveRating, titleRatingInput } from '../lib/ratings'
import { toast } from '../store/toastStore'
import { ScoreRating } from './ui/ScoreRating'
import { useContextMenu, type ContextMenuSection } from './ui/ContextMenu'

type CardMeta = Pick<MetaPreview, 'id' | 'type' | 'name' | 'poster' | 'background' | 'year'> &
  Partial<Pick<MetaPreview, 'rating' | 'genres'>>

interface CardMenu {
  onContextMenu: (e: MouseEvent<HTMLElement>) => void
  onKeyDown: (e: KeyboardEvent<HTMLElement>) => void
  /** Portal to document.body: render next to the card, never inside the (masked/scrolling) row. */
  popup: ReactPortal | null
}

/** Quick title rating inside the menu. `initialScore` skips the fetch when the caller already knows it. */
function CardRatingControl({ meta, initialScore, onDone }: { meta: CardMeta; initialScore?: RatingScore | null; onDone: () => void }): JSX.Element {
  const [score, setScore] = useState<RatingScore | null>(initialScore == null ? null : clampScore(initialScore))
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>(initialScore === undefined ? 'loading' : 'ready')
  const [attempt, setAttempt] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const mountedRef = useRef(true)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  useEffect(() => {
    if (initialScore !== undefined) return
    let cancelled = false
    setLoadState('loading')
    api()
      .libraryGetRatings(meta.id)
      .then((ratings) => {
        if (cancelled) return
        const row = ratings.find((r) => r.kind === 'title')
        setScore(row ? clampScore(row.score) : null)
        setLoadState('ready')
      })
      .catch(() => { if (!cancelled) setLoadState('error') })
    return () => { cancelled = true }
  }, [meta.id, initialScore, attempt])

  // Focus the container first: removing the focused Riprova button would fire focusout and close the menu.
  const handleRetry = (): void => {
    containerRef.current?.focus({ preventScroll: true })
    setLoadState('loading')
    setAttempt((n) => n + 1)
  }

  const persist = async (next: RatingScore | null): Promise<void> => {
    if (busy) return
    setBusy(true)
    setError(null)
    const res = await saveRating(api().librarySetRating, titleRatingInput(meta, next))
    if (res.ok) { if (mountedRef.current) onDone() }
    else if (mountedRef.current) { setError(it.ratings.saveFailed); setBusy(false) }
  }

  if (loadState === 'loading') return <div ref={containerRef} tabIndex={-1} className="min-h-[108px] outline-none" aria-busy="true" />
  if (loadState === 'error') {
    return (
      <div ref={containerRef} tabIndex={-1} className="flex min-h-[108px] flex-col items-start justify-center gap-2 text-sm text-ink-muted outline-none">
        <p role="alert">{it.errors.loadFailed}</p>
        <button type="button" onClick={handleRetry} className="rounded-md px-2 py-1 font-semibold text-ink-primary hover:bg-panel-hover">
          {it.common.retry}
        </button>
      </div>
    )
  }
  return (
    <div>
      <ScoreRating value={score} label={it.ratings.yours} compact busy={busy} onSave={persist} onRemove={score !== null ? () => persist(null) : undefined} />
      {error && <p className="mt-1.5 text-xs text-rose-400" role="alert">{error}</p>}
    </div>
  )
}

/** Right-click / ContextMenu key / Shift+F10 menu shared by poster and landscape cards. */
export function useCardMenu(
  meta: CardMeta,
  enabled: boolean,
  onOpen?: () => void,
  options?: { watched?: boolean; score?: RatingScore | null }
): CardMenu {
  const navigate = useNavigate()
  const menu = useContextMenu()
  useLibraryStatus(enabled ? meta.id : undefined)

  const sections = (): ContextMenuSection[] => {
    const st = useLibraryStatusStore.getState().statuses[meta.id]
    const inLater = st?.watchLater ?? false
    const isWatched =
      meta.type === 'movie'
        ? (st?.watched ?? Boolean(options?.watched))
        : Boolean(options?.watched)
    const run = async (
      action: () => Promise<void>,
      okMessage: string,
      optimistic?: () => () => void
    ): Promise<void> => {
      const rollback = optimistic?.()
      try {
        await action()
        toast.success(okMessage)
      } catch (e) {
        rollback?.()
        toast.error(errorMessage(e, it.homeFx.cardActionFailed))
      }
    }
    const toggleLater = (): Promise<void> => {
      const { setOptimistic } = useLibraryStatusStore.getState()
      if (inLater) {
        return run(
          () => api().libraryRemoveWatchLater(meta.id).then(() => undefined),
          it.homeFx.cardRemovedLater(meta.name),
          () => setOptimistic(meta.id, { watchLater: false })
        )
      }
      return run(
        () =>
          api()
            .libraryAddWatchLater({
              id: meta.id,
              type: meta.type,
              name: meta.name,
              poster: meta.poster,
              background: meta.background,
              year: meta.year,
              rating: meta.rating,
              genres: meta.genres
            })
            .then(() => undefined),
        it.homeFx.cardAddedLater(meta.name),
        () => setOptimistic(meta.id, { watchLater: true })
      )
    }
    const items: ContextMenuSection['items'] = [
      {
        id: 'open',
        label: it.homeFx.cardOpen,
        icon: <Info aria-hidden="true" />,
        onSelect: () => {
          onOpen?.()
          navigate(`/detail/${meta.type}/${encodeURIComponent(meta.id)}`)
        }
      },
      {
        id: 'later',
        label: inLater ? it.homeFx.cardRemoveLater : it.homeFx.cardAddLater,
        icon: inLater ? <BookmarkMinus aria-hidden="true" /> : <BookmarkPlus aria-hidden="true" />,
        onSelect: () => void toggleLater()
      }
    ]
    if (meta.type === 'movie') {
      const { setOptimistic } = useLibraryStatusStore.getState()
      items.push({
        id: 'watched',
        label: isWatched ? it.common.markUnwatched : it.homeFx.cardMarkWatched,
        icon: isWatched ? <RotateCcw aria-hidden="true" /> : <Check aria-hidden="true" />,
        onSelect: () =>
          void run(
            () => (isWatched ? api().libraryMarkUnwatched(meta.id, meta.id) : api().libraryMarkWatched(meta.id, meta.id)),
            isWatched ? it.homeFx.cardMarkedUnwatched(meta.name) : it.homeFx.cardMarkedWatched(meta.name),
            () => setOptimistic(meta.id, { watched: !isWatched, inProgress: false })
          )
      })
    }
    const main: ContextMenuSection = { items }
    return isWatched
      ? [
          {
            title: it.ratings.yours,
            content: <CardRatingControl key={meta.id} meta={meta} initialScore={options?.score} onDone={menu.close} />
          },
          main
        ]
      : [main]
  }

  const keyHandler = menu.keyHandler(sections)

  const onContextMenu = (e: MouseEvent<HTMLElement>): void => {
    if (!enabled) return
    e.stopPropagation()
    const { clientX, clientY } = e
    e.preventDefault()
    const store = useLibraryStatusStore.getState()
    if (store.statuses[meta.id]) {
      menu.openAt(clientX, clientY, sections())
      return
    }
    void store
      .fetchNow([meta.id])
      .catch(() => undefined)
      .then(() => menu.openAt(clientX, clientY, sections()))
  }

  return {
    onContextMenu,
    onKeyDown: (e) => {
      if (enabled) keyHandler(e)
    },
    popup: menu.element ? createPortal(menu.element, document.body) : null
  }
}
