import { useEffect, type KeyboardEvent, type MouseEvent, type ReactPortal } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { BookmarkMinus, BookmarkPlus, Check, Info } from 'lucide-react'
import { it } from '@shared/i18n/it'
import type { MetaPreview } from '@shared/types'
import { api, errorMessage } from '../lib/api'
import { isInWatchLaterList, watchLaterIdsToRemove } from '../lib/watchLater'
import { ensureWatchLaterIds, useWatchLaterIds } from '../store/watchLaterIds'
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

  useEffect(() => {
    if (enabled) ensureWatchLaterIds()
  }, [enabled])

  const sections = (): ContextMenuSection[] => {
    const list = useWatchLaterIds.getState().ids.map((id) => ({ id }))
    const inLater = isInWatchLaterList(list, meta.id)
    const run = async (action: () => Promise<void>, okMessage: string): Promise<void> => {
      try {
        await action()
        toast.success(okMessage)
      } catch (e) {
        toast.error(errorMessage(e, it.homeFx.cardActionFailed))
      }
    }
    const toggleLater = (): Promise<void> => {
      if (inLater) {
        return run(async () => {
          for (const target of watchLaterIdsToRemove(list, meta.id)) await api().libraryRemoveWatchLater(target)
        }, it.homeFx.cardRemovedLater(meta.name))
      }
      return run(async () => {
        await api().libraryAddWatchLater({
          id: meta.id,
          type: meta.type,
          name: meta.name,
          poster: meta.poster,
          background: meta.background,
          year: meta.year,
          rating: meta.rating,
          genres: meta.genres
        })
      }, it.homeFx.cardAddedLater(meta.name))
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
      items.push({
        id: 'watched',
        label: it.homeFx.cardMarkWatched,
        icon: <Check aria-hidden="true" />,
        onSelect: () =>
          void run(() => api().libraryMarkWatched(meta.id, meta.id), it.homeFx.cardMarkedWatched(meta.name))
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
    if (useWatchLaterIds.getState().loaded) {
      menu.openAt(clientX, clientY, sections())
      // Refresh in the background: next opening reflects any change made elsewhere.
      void useWatchLaterIds.getState().refresh().catch(() => undefined)
      return
    }
    // First use: wait for the list so the "Aggiungi/Rimuovi" entry is right.
    void useWatchLaterIds
      .getState()
      .refresh()
      .catch(() => [])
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
