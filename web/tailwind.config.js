/** Design tokens from the Brutalist Civic template, renamed for Woriki. */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Theme-able tokens (see :root in index.css). The public site always
        // uses the light values; the merchant dashboard can switch to dark.
        concrete: 'rgb(var(--c-concrete) / <alpha-value>)', // page ground
        slab: 'rgb(var(--c-slab) / <alpha-value>)',         // raised cell
        rebar: 'rgb(var(--c-rebar) / <alpha-value>)',       // text
        paper: 'rgb(var(--c-paper) / <alpha-value>)',       // card / input fill
        ink: 'rgb(var(--c-ink) / <alpha-value>)',           // 2px beams, solid blocks
        beam: 'rgb(var(--c-ink) / <alpha-value>)',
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
