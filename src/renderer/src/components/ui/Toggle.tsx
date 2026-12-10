interface Props {
  checked: boolean
  onChange: (v: boolean) => void
  label: string
  disabled?: boolean
}

/** Big on/off switch with visible state text. */
export function Toggle({ checked, onChange, label, disabled }: Props): JSX.Element {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="flex shrink-0 items-center gap-3 rounded-full disabled:opacity-50"
    >
      <span
        className={`relative h-9 w-16 rounded-full transition-colors ${checked ? 'bg-good' : 'bg-white/20'}`}
      >
        <span
          className={`absolute top-1 h-7 w-7 rounded-full bg-white shadow transition-all ${checked ? 'left-8' : 'left-1'}`}
        />
      </span>
      <span className={`w-14 text-left text-base font-semibold ${checked ? 'text-good' : 'text-text-muted'}`}>
        {checked ? 'Sì' : 'No'}
      </span>
    </button>
  )
}
