/** @type {import('tailwindcss').Config} */
// Colours come from CSS variables; color-mix makes Tailwind opacity modifiers (bg-brand/30) work with them.
const v = (name) => `color-mix(in srgb, var(${name}) calc(<alpha-value> * 100%), transparent)`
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
        canvas: v('--bg-canvas'),
        panel: v('--bg-surface'),
        elevated: v('--bg-surface-2'),
        'panel-hover': v('--bg-surface-hover'),
        line: {
          DEFAULT: v('--border-subtle'),
          strong: v('--border-strong')
        },
        ink: {
          primary: v('--text-primary'),
          muted: v('--text-muted'),
          subtle: v('--text-subtle')
        },
        brand: {
          DEFAULT: v('--accent'),
          hover: v('--accent-hover'),
          ink: v('--accent-ink')
        },
        semantic: {
          good: v('--state-good'),
          warn: v('--state-warn'),
          danger: v('--state-danger'),
          info: v('--state-info')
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
