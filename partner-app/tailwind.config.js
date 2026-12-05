/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'Inter', 'system-ui', 'sans-serif'],
      },
      colors: {
        brand: 'rgb(var(--brand-primary-rgb) / <alpha-value>)',
        accent: 'rgb(var(--brand-accent-rgb) / <alpha-value>)',
      },
    },
  },
  plugins: [],
};
