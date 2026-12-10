export function ProgressBar({
  value,
  label = 'Avanzamento',
  className = ''
}: {
  value: number
  label?: string
  className?: string
}): JSX.Element {
  return (
    <div
      className={`h-1 w-full overflow-hidden rounded-full bg-white/20 ${className}`}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value)}
    >
      <div
        className="h-full rounded-full bg-brand transition-[width] duration-150 ease-out"
        style={{ width: `${Math.min(100, Math.max(0, value))}%` }}
      />
    </div>
  )
}
