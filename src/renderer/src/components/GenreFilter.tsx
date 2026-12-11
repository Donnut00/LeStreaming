import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import { it } from '@shared/i18n/it'
import { genreLabelIt, isYearGenreList } from '../lib/genres'

interface GenreFilterProps {
  genres: string[]
  selected: string | undefined
  /** Show the "Tutti" option (hidden for genre-required catalogs and year lists). */
  allowAll: boolean
  rowTitle: string
  onSelect: (genre: string | undefined) => void
}

interface Option {
  value: string | undefined
  label: string
}

/**
 * One compact "Genere: Tutti" button next to the row heading. It opens a small panel with
 * every genre in a grid (all options visible at once, no long pill row, no hidden "other" list).
 * Keyboard: Enter/Space/ArrowDown open, arrows/Home/End move, letters jump, Enter picks, Esc closes.
 */
export function GenreFilter({ genres, selected, allowAll, rowTitle, onSelect }: GenreFilterProps): JSX.Element {
  const [open, setOpen] = useState(false)
  const [openUp, setOpenUp] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const listId = useId()

  const isYears = isYearGenreList(genres)
  // Italian labels sorted in Italian (addons list English names); year lists keep their order.
  const genreOptions: Option[] = genres.map((g) => ({ value: g, label: genreLabelIt(g) }))
  if (!isYears) genreOptions.sort((a, b) => a.label.localeCompare(b.label, 'it'))
  const options: Option[] = [...(allowAll ? [{ value: undefined, label: it.row.allGenres }] : []), ...genreOptions]
  const fieldLabel = isYears ? it.homeFx.yearLabel : it.homeFx.genreLabel
  const currentLabel = selected === undefined ? it.row.allGenres : genreLabelIt(selected)
  // Highlight only a real filter, not the catalog's own default (e.g. the first year).
  const filtered = selected !== (allowAll ? undefined : genres[0])

  const close = (restoreFocus: boolean): void => {
    setOpen(false)
    if (restoreFocus) buttonRef.current?.focus()
  }

  const optionEls = (): HTMLElement[] => Array.from(listRef.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])

  // Flip upward when opening near the bottom of the viewport.
  useLayoutEffect(() => {
    if (!open) {
      setOpenUp(false)
      return
    }
    const btn = buttonRef.current
    const list = listRef.current
    if (!btn || !list) return
    const btnRect = btn.getBoundingClientRect()
    const listRect = list.getBoundingClientRect()
    const spaceBelow = window.innerHeight - btnRect.bottom - 12
    const spaceAbove = btnRect.top - 12
    setOpenUp(listRect.height > spaceBelow && spaceAbove > spaceBelow)
  }, [open])

  // On open: focus the selected option and keep the panel in view; close on outside click.
  useEffect(() => {
    if (!open) return
    const els = optionEls()
    const idx = Math.max(0, options.findIndex((o) => o.value === selected))
    els[idx]?.focus({ preventScroll: false })
    listRef.current?.scrollIntoView({ block: 'nearest' })
    const onDown = (e: MouseEvent): void => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown, true)
    return () => document.removeEventListener('mousedown', onDown, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const onListKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    const els = optionEls()
    const i = els.indexOf(document.activeElement as HTMLElement)
    const go = (n: number): void => {
      e.preventDefault()
      els[(n + els.length) % els.length]?.focus()
    }
    switch (e.key) {
      case 'Escape':
        e.preventDefault()
        e.stopPropagation()
        close(true)
        return
      case 'Tab':
        setOpen(false)
        return
      case 'ArrowDown':
      case 'ArrowRight':
        go(i + 1)
        return
      case 'ArrowUp':
      case 'ArrowLeft':
        go(i - 1)
        return
      case 'Home':
        go(0)
        return
      case 'End':
        go(els.length - 1)
        return
      default:
        if (e.key.length === 1 && /\S/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
          const ch = e.key.toLowerCase()
          const start = i + 1
          for (let k = 0; k < els.length; k++) {
            const el = els[(start + k) % els.length]
            if (el.textContent?.trim().toLowerCase().startsWith(ch)) {
              e.preventDefault()
              el.focus()
              return
            }
          }
        }
    }
  }

  return (
    <div ref={rootRef} data-genre-control>
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={`${it.homeFx.genrePickerTitle(rowTitle)}. ${fieldLabel}: ${currentLabel}`}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !open) {
            e.preventDefault()
            setOpen(true)
          }
        }}
        className={`inline-flex min-h-[40px] items-center gap-2 rounded-md border px-3 text-sm font-medium transition-colors duration-150 ease-out hover:bg-white/[0.08] ${
          filtered || open ? 'border-[rgba(16,185,129,0.55)] bg-[rgba(16,185,129,0.08)]' : 'border-white/[0.22] bg-white/[0.04]'
        }`}
      >
        <span className="text-ink-muted">{fieldLabel}:</span>
        <span className={`max-w-[12rem] truncate ${filtered ? 'font-semibold text-brand' : 'text-ink-primary'}`}>
          {currentLabel}
        </span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-ink-muted transition-transform duration-150 ease-out ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>
      {open && (
        <div
          ref={listRef}
          id={listId}
          role="listbox"
          aria-label={it.homeFx.genrePickerTitle(rowTitle)}
          onKeyDown={onListKeyDown}
          className={`absolute left-0 z-30 grid max-h-[min(22rem,60vh)] w-[min(27rem,calc(100vw-2*var(--gutter)))] animate-fade-in grid-cols-[repeat(auto-fill,minmax(8rem,1fr))] gap-1 overflow-y-auto overscroll-contain rounded-lg border border-line-strong bg-elevated p-2 shadow-[0_16px_40px_rgba(0,0,0,0.6)] ${openUp ? 'bottom-full mb-2' : 'top-full mt-2'}`}
        >
          {options.map((o) => {
            const isSel = o.value === selected
            return (
              <button
                key={o.value ?? '__all__'}
                type="button"
                role="option"
                aria-selected={isSel}
                onClick={() => {
                  onSelect(o.value)
                  close(true)
                }}
                className={`flex min-h-[40px] min-w-0 items-center justify-between gap-2 rounded-md px-3 text-left text-base transition-colors duration-150 ease-out hover:bg-white/[0.08] hover:text-ink-primary focus-visible:bg-white/[0.1] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[rgba(16,185,129,0.7)] ${
                  isSel ? 'bg-white/[0.06] font-semibold text-ink-primary' : 'text-ink-muted'
                }`}
              >
                <span className="truncate">{o.label}</span>
                {isSel && <Check className="h-4 w-4 shrink-0 text-brand" strokeWidth={2.5} aria-hidden="true" />}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
