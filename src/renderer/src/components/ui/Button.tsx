import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'hero'
export type ButtonSize = 'md' | 'lg'

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
  icon?: ReactNode
  loading?: boolean
}

const VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-brand text-brand-ink hover:bg-brand-hover',
  hero: 'bg-[#F5F5F4] text-[#0D0D0E] hover:bg-white',
  secondary: 'border border-line-strong bg-white/[0.08] text-ink-primary hover:bg-white/[0.14]',
  ghost: 'bg-transparent text-ink-muted hover:bg-white/[0.08] hover:text-ink-primary',
  danger: 'border border-[#EF4444]/40 bg-[#991B1B] text-[#FEF2F2] hover:bg-[#B91C1C]'
}
const SIZES: Record<ButtonSize, string> = {
  md: 'min-h-[44px] px-4 py-2 text-base gap-2',
  lg: 'min-h-[48px] px-6 py-2.5 text-lg gap-2.5'
}

export const Button = forwardRef<HTMLButtonElement, Props>(function Button(
  { variant = 'secondary', size = 'md', icon, loading, children, className = '', disabled, type = 'button', ...rest },
  ref
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={`inline-flex select-none items-center justify-center rounded-lg font-semibold transition duration-150 ease-out active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 ${VARIANTS[variant]} ${SIZES[size]} ${className}`}
      {...rest}
    >
      {loading ? (
        <span
          className="h-4 w-4 animate-spin rounded-full border-2 border-current/30 border-t-current"
          aria-hidden="true"
        />
      ) : (
        icon
      )}
      {children}
    </button>
  )
})
