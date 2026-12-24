/** @type {import('tailwindcss').Config} */
export default {
  // O tema escuro é ligado pelo atributo data-theme="dark" no <html> (hook useTheme)
  darkMode: ['class', '[data-theme="dark"]'],
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Archivo', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
      },
      fontSize: {
        xs: ['12.5px', '17px'],
        sm: ['13.5px', '19px'],
        base: ['14px', '21px'],
        lg: ['17px', '24px'],
        xl: ['20px', '27px'],
        '2xl': ['24px', '30px'],
      },
      fontWeight: { heavy: '650' },
      colors: {
        canvas: 'var(--canvas)',
        surface: { DEFAULT: 'var(--surface)', 2: 'var(--surface-2)', 3: 'var(--surface-3)' },
        line: { DEFAULT: 'var(--line)', strong: 'var(--line-strong)' },
        ink: { DEFAULT: 'var(--ink)', 2: 'var(--ink-2)', 3: 'var(--ink-3)' },
        brand: { DEFAULT: 'var(--brand)', hover: 'var(--brand-hover)', soft: 'var(--brand-soft)', ink: 'var(--brand-ink)' },
        pos: { DEFAULT: 'var(--pos)', soft: 'var(--pos-soft)' },
        neg: { DEFAULT: 'var(--neg)', soft: 'var(--neg-soft)' },
        warn: { DEFAULT: 'var(--warn)', soft: 'var(--warn-soft)' },
        done: { DEFAULT: 'var(--done)', ink: 'var(--done-ink)' },
        cell: { input: 'var(--cell-input)', line: 'var(--cell-input-line)' },
        sidebar: { DEFAULT: 'var(--sidebar)', ink: 'var(--sidebar-ink)', 'ink-2': 'var(--sidebar-ink-2)', active: 'var(--sidebar-active)', line: 'var(--sidebar-line)' },
        money: {
          revenue: 'var(--m-revenue)', tax: 'var(--m-tax)', buy: 'var(--m-buy)', sell: 'var(--m-sell)', cost: 'var(--m-cost)', profit: 'var(--m-profit)', loss: 'var(--m-loss)',
        },
      },
      boxShadow: { pop: 'var(--shadow-lg)' },
    },
  },
  plugins: [],
};
