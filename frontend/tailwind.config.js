/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        dark: {
          50: 'rgb(var(--color-dark-50) / <alpha-value>)',
          100: 'rgb(var(--color-dark-100) / <alpha-value>)',
          200: 'rgb(var(--color-dark-200) / <alpha-value>)',
          300: 'rgb(var(--color-dark-300) / <alpha-value>)',
          400: 'rgb(var(--color-dark-400) / <alpha-value>)',
          500: 'rgb(var(--color-dark-500) / <alpha-value>)',
          600: 'rgb(var(--color-dark-600) / <alpha-value>)',
          700: 'rgb(var(--color-dark-700) / <alpha-value>)',
          750: 'rgb(var(--color-dark-750) / <alpha-value>)',
          800: 'rgb(var(--color-dark-800) / <alpha-value>)',
          805: 'rgb(var(--color-dark-805) / <alpha-value>)',
          850: 'rgb(var(--color-dark-850) / <alpha-value>)',
          900: 'rgb(var(--color-dark-900) / <alpha-value>)',
          950: 'rgb(var(--color-dark-950) / <alpha-value>)',
          955: 'rgb(var(--color-dark-955) / <alpha-value>)',
        },
        slate: {
          350: '#cbd5e1',
          450: '#94a3b8',
          455: '#8fa0b5',
          555: '#64748b',
        },
        primary: {
          50: 'rgb(var(--color-primary-50) / <alpha-value>)',
          100: 'rgb(var(--color-primary-100) / <alpha-value>)',
          200: 'rgb(var(--color-primary-200) / <alpha-value>)',
          300: 'rgb(var(--color-primary-300) / <alpha-value>)',
          400: 'rgb(var(--color-primary-400) / <alpha-value>)',
          450: 'rgb(var(--color-primary-400) / <alpha-value>)',
          455: 'rgb(var(--color-primary-400) / <alpha-value>)',
          500: 'rgb(var(--color-primary-500) / <alpha-value>)',
          550: 'rgb(var(--color-primary-600) / <alpha-value>)',
          600: 'rgb(var(--color-primary-600) / <alpha-value>)',
          650: 'rgb(var(--color-primary-700) / <alpha-value>)',
          700: 'rgb(var(--color-primary-700) / <alpha-value>)',
          800: 'rgb(var(--color-primary-800) / <alpha-value>)',
          900: 'rgb(var(--color-primary-900) / <alpha-value>)',
          950: 'rgb(var(--color-primary-950) / <alpha-value>)',
        },
        emerald: {
          450: '#34d399',
          555: '#10b981',
        },
        rose: {
          350: '#fda4af',
          450: '#f43f5e',
          455: '#e11d48',
        },
        amber: {
          455: '#f59e0b',
          555: '#d97706',
        },
        indigo: {
          350: '#a78bfa',
          550: '#7c3aed',
          650: '#6d28d9',
        }
      },
      fontFamily: {
        sans: ['Outfit', 'Inter', 'sans-serif'],
        outfit: ['Outfit', 'sans-serif'],
      },
      animation: {
        'pulse-slow': 'pulse 3s cubic-bezier(0.4, 0, 0.6, 1) infinite',
      }
    },
  },
  plugins: [],
}
