import type { Config } from 'tailwindcss';

const config: Config = {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        paper: '#F5F0E6',
        ink: '#18181B',
        muted: '#6E6A63',
        aura: {
          periwinkle: '#8E96F0',
          cerulean: '#3A9BDC',
          emerald: '#34D399',
          amber: '#FFCC33',
          tangerine: '#FF6B2C',
        },
      },
      fontFamily: {
        sans: ['var(--font-inter)', 'system-ui', 'sans-serif'],
        mono: ['var(--font-space-mono)', 'monospace'],
      },
      boxShadow: {
        glass: '0 12px 36px rgba(24, 24, 27, 0.05)',
        'glass-sm': '0 4px 16px rgba(24, 24, 27, 0.04)',
      },
      borderRadius: {
        glass: '28px',
      },
    },
  },
  plugins: [],
};

export default config;
