/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        primary: {
          DEFAULT: 'var(--primary)',
          dark: 'var(--primary-press)',
          main: 'var(--primary)',
          light: 'var(--primary-soft)',
          mist: 'var(--primary-soft)',
          glow: 'var(--primary-glow)',
        },
        accent: {
          DEFAULT: 'var(--primary)',
          dark: 'var(--primary-press)',
          main: 'var(--primary)',
          light: 'var(--primary-soft)',
        },
        surface: {
          deep: 'var(--bg)',
          dark: 'var(--surface-2)',
          main: 'var(--surface)',
          light: 'var(--surface-2)',
        },
        text: {
          DEFAULT: 'var(--text)',
          dark: 'var(--text-2)',
          main: 'var(--text)',
          light: 'var(--text)',
        },
      },
      fontFamily: {
        title: ['"site-title"', '-apple-system', '"PingFang SC"', '"HarmonyOS Sans SC"', '"MiSans"', '"Microsoft YaHei"', 'sans-serif'],
        body: ['"site-body"', '-apple-system', '"PingFang SC"', '"HarmonyOS Sans SC"', '"MiSans"', '"Microsoft YaHei"', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
      animation: {
        'fade-up': 'fade-up 0.32s cubic-bezier(.2,.8,.2,1) both',
      },
      keyframes: {
        'fade-up': {
          '0%': { opacity: '0', transform: 'translateY(10px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
      },
    },
  },
  plugins: [],
}
