import { type KeyboardEvent, type MouseEvent, type ReactPortal } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { BookmarkMinus, BookmarkPlus, Check, Info, RotateCcw } from 'lucide-react'
import { it } from '@shared/i18n/it'
import type { MetaPreview } from '@shared/types'
import { api, errorMessage } from '../lib/api'
import { useLibraryStatus, useLibraryStatusStore } from '../store/libraryStatus'
import { toast } from '../store/toastStore'
import { useContextMenu, type ContextMenuSection } from './ui/ContextMenu'

type CardMeta = Pick<MetaPreview, 'id' | 'type' | 'name' | 'poster' | 'background' | 'year'> &
  Partial<Pick<MetaPreview, 'rating' | 'genres'>>

interface CardMenu {
  onContextMenu: (e: MouseEvent<HTMLElement>) => void
  onKeyDown: (e: KeyboardEvent<HTMLElement>) => void
  /** Portal to document.body: render next to the card, never inside the (masked/scrolling) row. */
  popup: ReactPortal | null
}

/** Right-click / ContextMenu key / Shift+F10 menu shared by poster and landscape cards. */
export function useCardMenu(meta: CardMeta, enabled: boolean, onOpen?: () => void): CardMenu {
  const navigate = useNavigate()
  const menu = useContextMenu()
  useLibraryStatus(enabled ? meta.id : undefined)

  const sections = (): ContextMenuSection[] => {
    const st = useLibraryStatusStore.getState().statuses[meta.id]
    const inLater = st?.watchLater ?? false
    const isWatched = st?.watched ?? false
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
    return [{ items }]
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
