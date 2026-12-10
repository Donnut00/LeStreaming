export function ProgressBar({ value, className = '' }: { value: number; className?: string }): JSX.Element {
  return (
    <div
      className={`h-1.5 w-full overflow-hidden rounded-full bg-white/20 ${className}`}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value)}
    >
      <div className="h-full rounded-full bg-accent" style={{ width: `${Math.min(100, Math.max(0, value))}%` }} />
    </div>
  )
}
