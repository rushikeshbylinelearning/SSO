/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        primary: {
          DEFAULT: '#dc2626', // Red-600
          light: '#fee2e2', // Red-100
          dark: '#b91c1c', // Red-700
          darker: '#991b1b', // Red-800
          darkest: '#7f1d1d', // Red-900
          50: '#fef2f2',
          100: '#fee2e2',
          200: '#fecaca',
          300: '#fca5a5',
          400: '#f87171',
          500: '#ef4444',
          600: '#dc2626',
          700: '#b91c1c',
          800: '#991b1b',
          900: '#7f1d1d',
        },
        darkText: '#1f1f1f',
        lightGray: '#fafafa',
        white: '#ffffff',
      },
      fontFamily: {
        sans: ['Inter', 'Roboto', 'Poppins', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        'soft': '0 2px 8px rgba(220, 38, 38, 0.1)',
        'medium': '0 4px 16px rgba(220, 38, 38, 0.15)',
        'large': '0 8px 32px rgba(220, 38, 38, 0.2)',
        'red': '0 4px 20px rgba(220, 38, 38, 0.25)',
        'red-lg': '0 10px 40px rgba(220, 38, 38, 0.3)',
      },
      backgroundImage: {
        'gradient-red': 'linear-gradient(135deg, #dc2626 0%, #b91c1c 50%, #991b1b 100%)',
        'gradient-red-light': 'linear-gradient(135deg, #fee2e2 0%, #fecaca 100%)',
        'gradient-white-red': 'linear-gradient(135deg, #ffffff 0%, #fee2e2 100%)',
      },
    },
  },
  plugins: [],
}