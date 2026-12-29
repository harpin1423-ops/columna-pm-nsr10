/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"IBM Plex Sans"', '"Inter"', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['"JetBrains Mono"', '"IBM Plex Mono"', 'ui-monospace', 'monospace'],
      },
      colors: {
        cad: {
          bg: 'var(--bg-primary)',
          panel: 'var(--bg-panel)',
          elevated: 'var(--bg-elevated)',
          border: 'var(--border-subtle)',
          borderStrong: 'var(--border-strong)',
          text: 'var(--text-primary)',
          muted: 'var(--text-muted)',
          accent: 'var(--accent-primary)',
          accentHover: 'var(--accent-hover)',
          ok: 'var(--status-ok)',
          warn: 'var(--status-warn)',
          err: 'var(--status-err)',
        },
      },
    },
  },
  plugins: [],
};
