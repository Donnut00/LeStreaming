interface Tab<T extends string> {
  id: T
  label: string
}

interface Props<T extends string> {
  tabs: Tab<T>[]
  value: T
  onChange: (id: T) => void
  tourId?: string
}

export function Tabs<T extends string>({ tabs, value, onChange, tourId }: Props<T>): JSX.Element {
  return (
    <div role="tablist" data-tour={tourId} className="flex flex-wrap gap-2">
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          type="button"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={`min-h-[48px] rounded-full px-6 py-2 text-lg font-semibold transition ${
            value === t.id ? 'bg-white text-black' : 'bg-white/10 text-text-primary hover:bg-white/20'
          }`}
        >
          {t.label}
        </button>
      ))}
    </div>
  )
}
