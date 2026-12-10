import { useRef } from 'react'

interface Tab<T extends string> {
  id: T
  label: string
}

interface Props<T extends string> {
  tabs: Tab<T>[]
  value: T
  onChange: (id: T) => void
  tourId?: string
  idPrefix?: string
  label?: string
}

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  tourId,
  idPrefix = 'tabs',
  label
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

  return (
    <div role="tablist" aria-label={label} data-tour={tourId} className="flex flex-wrap gap-2">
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
            className={`min-h-[48px] rounded-full px-6 py-2 text-lg font-semibold transition ${
              active ? 'bg-white text-black' : 'bg-white/10 text-text-primary hover:bg-white/20'
            }`}
          >
            {t.label}
          </button>
        )
      })}
    </div>
  )
}
