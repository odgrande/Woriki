/** Design tokens from the Brutalist Civic template, renamed for Woriki. */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        concrete: '#E6E6E6', // page ground
        slab: '#F2F2F2',     // raised cell
        rebar: '#1A1A1A',    // text, dark sections
        beam: '#000000',     // 2px structural lines
        signal: '#FF3300',   // the one accent: logo dots, CTAs, hover fills
        navy: '#0E3470',     // original logo ground; app icon only
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        tech: ['"Space Mono"', 'ui-monospace', 'monospace'],
        brush: ['"Caveat Brush"', '"Segoe Script"', 'cursive'],
      },
      letterSpacing: { tightest: '-0.04em' },
    },
  },
  plugins: [],
};
