import { useEffect, useId, useRef, useState, type RefObject } from 'react'
import { Clock, Search, X } from 'lucide-react'
import { it } from '@shared/i18n/it'
import { useSearchHistory } from '../store/searchHistory'

interface Props {
  value: string
  onChange: (value: string) => void
  onSubmitQuery: (query: string) => void
  placeholder: string
  ariaLabel: string
  inputRef?: RefObject<HTMLInputElement>
  size?: 'sm' | 'lg'
  dropdownAlign?: 'left' | 'right'
}

export function SearchInputWithHistory({
  value,
  onChange,
  onSubmitQuery,
  placeholder,
  ariaLabel,
  inputRef,
  size = 'sm',
  dropdownAlign = 'left'
}: Props): JSX.Element {
  const items = useSearchHistory((s) => s.items)
  const remove = useSearchHistory((s) => s.remove)
  const clear = useSearchHistory((s) => s.clear)
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)
  const rootRef = useRef<HTMLDivElement>(null)
  const listboxId = useId()

  const isOpen = open && value === '' && items.length > 0

  useEffect(() => {
    if (!isOpen) {
      setActiveIndex(-1)
      return
    }
    const onDown = (e: MouseEvent): void => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false)
        setActiveIndex(-1)
      }
    }
    document.addEventListener('mousedown', onDown, true)
    return () => document.removeEventListener('mousedown', onDown, true)
  }, [isOpen])

  const selectItem = (query: string): void => {
    onChange(query)
    setOpen(false)
    setActiveIndex(-1)
    onSubmitQuery(query)
  }

  const openIfEmpty = (): void => {
    if (value === '' && items.length > 0) setOpen(true)
  }

  const iconClass =
    size === 'lg'
      ? 'pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-muted'
      : 'pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted'

  const inputClass =
    size === 'lg'
      ? 'h-14 w-full rounded-lg border border-line-strong bg-panel pl-12 pr-4 text-lg text-ink-primary placeholder:text-ink-subtle transition-[border-color,background-color] duration-150 ease-out hover:border-white/25 focus:border-ink-primary focus:outline-none'
      : 'h-10 w-full rounded-lg border border-line-strong bg-panel/90 pl-9 pr-3 text-sm text-ink-primary placeholder:text-ink-muted/80 transition-[border-color,background-color] duration-150 ease-out hover:border-white/25 focus:border-ink-primary focus:bg-panel focus:outline-none'

  return (
    <div ref={rootRef} className="relative w-full">
      <Search className={iconClass} aria-hidden="true" />
      <input
        ref={inputRef}
        type="search"
        name="q"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={isOpen}
        aria-controls={isOpen ? listboxId : undefined}
        aria-activedescendant={isOpen && activeIndex >= 0 && items[activeIndex] ? `${listboxId}-opt-${activeIndex}` : undefined}
        autoComplete="off"
        spellCheck={false}
        value={value}
        onFocus={openIfEmpty}
        onClick={openIfEmpty}
        onChange={(e) => {
          const next = e.target.value
          onChange(next)
          if (next !== '') {
            setOpen(false)
            setActiveIndex(-1)
          } else if (items.length > 0) {
            setOpen(true)
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            if (value === '' && items.length > 0) {
              e.preventDefault()
              if (!isOpen) {
                setOpen(true)
                setActiveIndex(0)
              } else {
                setActiveIndex((i) => (i + 1) % items.length)
              }
            }
            return
          }
          if (e.key === 'ArrowUp') {
            if (isOpen && items.length > 0) {
              e.preventDefault()
              setActiveIndex((i) => (i <= 0 ? items.length - 1 : i - 1))
            }
            return
          }
          if (e.key === 'Enter') {
            if (isOpen && activeIndex >= 0 && items[activeIndex]) {
              e.preventDefault()
              selectItem(items[activeIndex])
            } else {
              e.preventDefault()
              setOpen(false)
              setActiveIndex(-1)
              onSubmitQuery(value)
            }
            return
          }
          if (e.key === 'Escape') {
            if (isOpen) {
              e.preventDefault()
              e.stopPropagation()
              setOpen(false)
              setActiveIndex(-1)
            }
            return
          }
          if (e.key === 'Tab') {
            setOpen(false)
            setActiveIndex(-1)
          }
        }}
        placeholder={placeholder}
        aria-label={ariaLabel}
        className={inputClass}
      />
      {isOpen && (
        <div
          id={listboxId}
          role="listbox"
          aria-label={it.search.recentTitle}
          className={`absolute top-full z-50 mt-2 w-full min-w-[20rem] max-w-[calc(100vw-2*var(--gutter))] animate-fade-in overflow-hidden rounded-lg border border-line-strong bg-elevated shadow-[0_16px_40px_rgba(0,0,0,0.6)] ${
            dropdownAlign === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          <div className="border-b border-line px-4 py-2 text-xs font-semibold uppercase tracking-wider text-ink-muted">
            {it.search.recentTitle}
          </div>
          <div className="py-1">
            {items.map((q, idx) => {
              const active = activeIndex === idx
              return (
                <div
                  key={q}
                  id={`${listboxId}-opt-${idx}`}
                  role="option"
                  aria-selected={active}
                  className={`flex min-h-[44px] items-center justify-between gap-2 pl-4 pr-1.5 transition-colors duration-150 ease-out ${
                    active ? 'bg-white/[0.08] text-ink-primary' : 'text-ink-primary hover:bg-white/[0.06]'
                  }`}
                >
                  <button
                    type="button"
                    tabIndex={-1}
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => selectItem(q)}
                    className="flex min-h-[44px] min-w-0 flex-1 items-center gap-3 text-left text-base focus:outline-none"
                  >
                    <Clock className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" />
                    <span className="truncate">{q}</span>
                  </button>
                  <button
                    type="button"
                    tabIndex={-1}
                    aria-label={it.search.removeRecent(q)}
                    title={it.search.removeRecent(q)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={(e) => {
                      e.stopPropagation()
                      remove(q)
                      setActiveIndex(-1)
                    }}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-ink-muted transition-colors duration-150 ease-out hover:bg-white/[0.08] hover:text-ink-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink-primary"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              )
            })}
          </div>
          <div className="border-t border-line p-1.5">
            <button
              type="button"
              tabIndex={-1}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                clear()
                setOpen(false)
                setActiveIndex(-1)
              }}
              className="flex min-h-[44px] w-full items-center justify-center rounded-md px-3 text-sm font-medium text-ink-muted transition-colors duration-150 ease-out hover:bg-white/[0.06] hover:text-ink-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink-primary"
            >
              {it.search.clearHistory}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
