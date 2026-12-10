export function Skeleton({ className = '' }: { className?: string }): JSX.Element {
  return (
    <div className={`relative overflow-hidden rounded-xl bg-white/[0.06] ${className}`} aria-hidden="true">
      <div className="absolute inset-0 -translate-x-full animate-shimmer bg-gradient-to-r from-transparent via-white/10 to-transparent" />
    </div>
  )
}
