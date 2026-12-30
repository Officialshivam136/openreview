import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{js,ts,jsx,tsx,mdx}'],
  theme: {
    extend: {
      colors: {
        paper: '#FAF7F2',
        surface: '#FFFFFF',
        stoneLine: '#E6DEC9',
        ink: '#1F1B16',
        inkMuted: '#635A4E',
        terracotta: '#B8472A',
        terracottaDark: '#96371F',
        sage: '#1E6B52',
        sageSoft: '#EBF4F0',
        ochre: '#C57F1E',
        ochreSoft: '#FBF3E4',
      },
      fontFamily: {
        sans: ['var(--font-sans)', 'system-ui', 'sans-serif'],
        serif: ['var(--font-serif)', 'Georgia', 'serif'],
      },
    },
  },
  plugins: [],
};

export default config;
