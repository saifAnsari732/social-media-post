/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', '"Plus Jakarta Sans"', 'system-ui', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'Roboto', 'sans-serif'],
      },
      colors: {
        brand: {
          50: '#F1F0FF',
          100: '#E4E2FF',
          200: '#CBC7FE',
          300: '#A9A2FC',
          400: '#8B5CF6',
          500: '#6D4AFF',
          600: '#5145E5',
          700: '#4338CA',
          800: '#3025A8',
          900: '#261D82',
          950: '#17172E',
        },
      },
      boxShadow: {
        '3xs': '0 1px 2px 0 rgba(23, 23, 46, 0.02)',
        '2xs': '0 1px 2px 0 rgba(23, 23, 46, 0.04)',
        'xs': '0 1px 3px 0 rgba(23, 23, 46, 0.06)',
        'subtle': '0 1px 3px 0 rgba(23, 23, 46, 0.05)',
        'card': '0 1px 3px 0 rgba(23, 23, 46, 0.04), 0 1px 2px -1px rgba(23, 23, 46, 0.02)',
        'card-hover': '0 10px 24px -4px rgba(81, 69, 229, 0.08), 0 4px 6px -2px rgba(23, 23, 46, 0.03)',
        'glow-brand': '0 0 20px -4px rgba(109, 74, 255, 0.35)',
      },
    },
  },
  plugins: [],
};
