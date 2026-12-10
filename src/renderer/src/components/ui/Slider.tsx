interface Props {
  value: number
  min: number
  max: number
  step?: number
  onChange: (v: number) => void
  label: string
  format?: (v: number) => string
}

export function Slider({ value, min, max, step = 1, onChange, label, format }: Props): JSX.Element {
  return (
    <div className="flex items-center gap-4">
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-2 w-60 cursor-pointer accent-brand"
      />
      <span className="min-w-[4.5rem] font-mono text-base font-semibold tabular-nums text-ink-primary">
        {format ? format(value) : value}
      </span>
    </div>
  )
}
