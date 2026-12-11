import { useRef } from 'react'

interface Tab<T extends string> {
  id: T
  label: string
  count?: number
  muted?: boolean
}

interface Props<T extends string> {
  tabs: Tab<T>[]
  value: T
  onChange: (id: T) => void
  tourId?: string
  idPrefix?: string
  label?: string
  variant?: 'underline' | 'segmented'
}

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  tourId,
  idPrefix = 'tabs',
  label,
  variant = 'underline'
}: Props<T>): JSX.Element {
  const btnRefs = useRef<Array<HTMLButtonElement | null>>([])

  const onKeyDown = (e: React.KeyboardEvent, idx: number): void => {
    if (tabs.length === 0) return
    let nextIdx: number | null = null
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length
    else if (e.key === 'Home') nextIdx = 0
    else if (e.key === 'End') nextIdx = tabs.length - 1
    if (nextIdx === null) return
    e.preventDefault()
    onChange(tabs[nextIdx].id)
    btnRefs.current[nextIdx]?.focus()
  }

  const isSegmented = variant === 'segmented'

  return (
    <div
      role="tablist"
      aria-label={label}
      data-tour={tourId}
      className={
        isSegmented
          ? 'inline-flex flex-wrap gap-1 rounded-lg border border-line bg-panel p-1'
          : 'flex flex-wrap gap-6 border-b border-line'
      }
    >
      {tabs.map((t, i) => {
        const active = value === t.id
        return (
          <button
            key={t.id}
            ref={(el) => {
              btnRefs.current[i] = el
            }}
            id={`${idPrefix}-tab-${t.id}`}
            role="tab"
            type="button"
            tabIndex={active ? 0 : -1}
            aria-selected={active}
            aria-controls={`${idPrefix}-panel-${t.id}`}
            onClick={() => onChange(t.id)}
            onKeyDown={(e) => onKeyDown(e, i)}
            className={
              isSegmented
                ? `inline-flex min-h-[40px] items-center gap-2 rounded-md px-3.5 py-1.5 text-base font-medium transition-colors duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                    active
                      ? 'bg-elevated text-ink-primary shadow-sm'
                      : t.muted
                        ? 'text-ink-subtle opacity-60 hover:text-ink-muted'
                        : 'text-ink-muted hover:text-ink-primary'
                  }`
                : `-mb-px inline-flex min-h-[44px] items-center gap-2 rounded-t-sm border-b-2 px-1 py-2.5 text-base font-medium transition-colors duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                    active
                      ? t.muted
                        ? 'border-brand font-semibold text-ink-primary opacity-75'
                        : 'border-brand font-semibold text-ink-primary'
                      : t.muted
                        ? 'border-transparent text-ink-subtle opacity-60 hover:border-line hover:text-ink-muted'
                        : 'border-transparent text-ink-muted hover:border-line-strong hover:text-ink-primary'
                  }`
            }
          >
            <span>{t.label}</span>
            {typeof t.count === 'number' && (
              <span className="font-mono text-xs tabular-nums text-ink-subtle">{t.count}</span>
            )}
          </button>
        )
      })}
    </div>
  )
}
