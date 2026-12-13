import type { Config } from 'tailwindcss';

/**
 * Tokens re-derived from computed styles of the reference product and
 * reimplemented here. Values are CSS variables so the light/dark swap stays in
 * one place (app/globals.css).
 */
export default {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        paper: 'var(--paper)',
        surface: 'var(--surface)',
        'surface-2': 'var(--surface-2)',
        ink: 'var(--ink)',
        muted: 'var(--muted)',
        moss: 'var(--moss)',
        line: 'var(--line)',
        danger: 'var(--danger)',
        warn: 'var(--warn)',
      },
      fontFamily: {
        display: ['Familjen Grotesk', 'Segoe UI', 'system-ui', 'sans-serif'],
        sans: ['Instrument Sans', 'Segoe UI', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'Consolas', 'monospace'],
      },
      borderRadius: {
        card: '22px',
        pill: '999px',
      },
      boxShadow: {
        card: '0 1px 2px rgba(15,22,17,0.04), 0 10px 30px -18px rgba(15,22,17,0.22)',
        lift: '0 18px 50px -24px rgba(15,22,17,0.35)',
      },
      maxWidth: {
        reading: '46rem',
      },
      keyframes: {
        rise: {
          '0%': { opacity: '0', transform: 'translateY(6px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        pulseSoft: {
          '0%, 100%': { opacity: '0.55' },
          '50%': { opacity: '1' },
        },
      },
      animation: {
        rise: 'rise 260ms ease-out both',
        pulseSoft: 'pulseSoft 1.6s ease-in-out infinite',
      },
    },
  },
  plugins: [],
} satisfies Config;
