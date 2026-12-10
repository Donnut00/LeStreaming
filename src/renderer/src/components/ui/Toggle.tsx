interface Props {
  checked: boolean
  onChange: (v: boolean) => void
  label: string
  disabled?: boolean
}

/** Accessible on/off switch with visible state text. */
export function Toggle({ checked, onChange, label, disabled }: Props): JSX.Element {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="inline-flex min-h-[44px] shrink-0 items-center gap-3 rounded-lg disabled:cursor-not-allowed disabled:opacity-45"
    >
      <span
        className={`text-sm font-semibold ${
          checked ? 'text-semantic-good' : 'text-ink-muted'
        }`}
      >
        {checked ? 'Sì' : 'No'}
      </span>
      <span
        className={`relative h-7 w-12 rounded-full border transition-colors duration-150 ease-out ${
          checked ? 'border-brand bg-brand' : 'border-line-strong bg-elevated'
        }`}
      >
        <span
          className={`absolute top-0.5 h-5 w-5 rounded-full shadow-sm transition-all duration-150 ease-out ${
            checked ? 'left-6 bg-[#09090B]' : 'left-0.5 bg-ink-muted'
          }`}
        />
      </span>
    </button>
  )
}
