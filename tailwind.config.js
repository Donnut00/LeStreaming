/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/renderer/index.html', './src/renderer/src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: '#0b0b0f',
        surface: '#16161d',
        'surface-hover': '#1f1f29',
        accent: '#e50914',
        'accent-hover': '#f6121d',
        'text-primary': '#f4f4f6',
        'text-muted': '#a1a1b3'
      }
    }
  },
  plugins: []
}
