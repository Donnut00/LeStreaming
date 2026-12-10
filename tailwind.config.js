/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/renderer/index.html', './src/renderer/src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: '#0b0b0f',
        surface: '#16161d',
        'surface-2': '#1d1d27',
        'surface-hover': '#1f1f29',
        accent: '#e50914',
        'accent-hover': '#f6121d',
        'text-primary': '#f4f4f6',
        'text-muted': '#a1a1b3',
        good: '#3ecf8e'
      },
      keyframes: {
        shimmer: { '100%': { transform: 'translateX(100%)' } },
        fadeIn: { from: { opacity: '0', transform: 'translateY(6px)' }, to: { opacity: '1', transform: 'none' } }
      },
      animation: {
        shimmer: 'shimmer 1.6s infinite',
        'fade-in': 'fadeIn 0.25s ease-out both'
      }
    }
  },
  plugins: []
}
