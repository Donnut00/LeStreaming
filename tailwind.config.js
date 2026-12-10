/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/renderer/index.html', './src/renderer/src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        display: ["'Plus Jakarta Sans Variable'", 'system-ui', '-apple-system', 'sans-serif'],
        sans: ["'DM Sans Variable'", 'system-ui', '-apple-system', 'sans-serif'],
        mono: ["'JetBrains Mono Variable'", 'ui-monospace', 'SFMono-Regular', 'monospace']
      },
      colors: {
        canvas: 'var(--bg-canvas)',
        panel: 'var(--bg-surface)',
        elevated: 'var(--bg-surface-2)',
        'panel-hover': 'var(--bg-surface-hover)',
        line: {
          DEFAULT: 'var(--border-subtle)',
          strong: 'var(--border-strong)'
        },
        ink: {
          primary: 'var(--text-primary)',
          muted: 'var(--text-muted)',
          subtle: 'var(--text-subtle)'
        },
        brand: {
          DEFAULT: 'var(--accent)',
          hover: 'var(--accent-hover)',
          ink: 'var(--accent-ink)'
        },
        semantic: {
          good: 'var(--state-good)',
          warn: 'var(--state-warn)',
          danger: 'var(--state-danger)',
          info: 'var(--state-info)'
        },
      },
      transitionTimingFunction: {
        out: 'cubic-bezier(0.16, 1, 0.3, 1)'
      },
      keyframes: {
        shimmer: { '100%': { transform: 'translateX(100%)' } },
        fadeIn: { from: { opacity: '0', transform: 'translateY(4px)' }, to: { opacity: '1', transform: 'none' } }
      },
      animation: {
        shimmer: 'shimmer 1.6s infinite',
        'fade-in': 'fadeIn 0.2s cubic-bezier(0.16, 1, 0.3, 1) both'
      }
    }
  },
  plugins: []
}
