import type { Config } from "tailwindcss";
import plugin from "tailwindcss/plugin";

/** a palette colour that still works with Tailwind opacity (bg-pop/20) */
const c = (name: string) => `rgb(var(--c-${name}) / <alpha-value>)`;

const config: Config = {
  darkMode: ["class"],
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      // Every colour is a CSS variable (src/app/globals.css), so the booth and the owner's tools can
      // keep the classic palette (.look-classic) while the site wears the brand kit.
      colors: {
        // brand kit
        pop: { DEFAULT: c("pop"), dark: c("pop-dark") },
        flash: { DEFAULT: c("flash"), light: c("flash-light") },
        bubble: c("bubble"),
        blush: c("blush"),
        liner: c("liner"),
        paper: c("paper"),
        sunshine: { DEFAULT: c("sunshine"), light: c("sunshine-light") },
        "sky-brand": c("sky"),
        ink: { DEFAULT: c("ink"), soft: c("ink-soft") },
        hairline: c("hairline"),
        "cut-line": c("cut-line"),
        ok: c("ok"),
        problem: c("problem"),
        // the older names, pointing at the same palette
        primary: { DEFAULT: c("primary"), foreground: "#FFFFFF", light: c("primary-light"), dark: c("primary-dark") },
        accent: {
          pink: c("accent-pink"),
          orange: c("accent-orange"),
          yellow: c("accent-yellow"),
          green: c("accent-green"),
          cyan: c("accent-cyan"),
          blue: c("accent-blue"),
        },
        secondary: { DEFAULT: c("accent-pink"), foreground: "#FFFFFF" },
        background: c("background"),
        surface: "#FFFFFF",
        muted: { DEFAULT: c("muted"), foreground: c("muted-foreground") },
        success: c("accent-green"),
        border: c("border"),
        ring: c("ring"),
      },
      borderRadius: {
        "2xl": "1rem",
        "3xl": "1.5rem",
        "4xl": "2rem",
        lg: "0.75rem",
        md: "0.5rem",
        sm: "0.375rem",
      },
      fontFamily: {
        display: ["var(--font-display)", "system-ui", "sans-serif"],
        body: ["var(--font-body)", "system-ui", "sans-serif"],
        flash: ["var(--font-flash)", "Arial Black", "system-ui", "sans-serif"],
      },
      boxShadow: {
        glow: "var(--shadow-glow)",
        "glow-lg": "var(--shadow-glow-lg)",
        "glow-pink": "var(--shadow-glow-pink)",
        soft: "var(--shadow-soft)",
        "soft-lg": "var(--shadow-soft-lg)",
        card: "var(--shadow-card)",
        lift: "var(--shadow-lift)",
        pop: "var(--shadow-pop)",
      },
      animation: {
        float: "float 6s ease-in-out infinite",
        "float-delay": "float 6s ease-in-out 2s infinite",
        "float-slow": "float 8s ease-in-out 1s infinite",
        "pulse-soft": "pulse-soft 2s ease-in-out infinite",
        shimmer: "shimmer 2s linear infinite",
        "spin-slow": "spin 4s linear infinite",
        "bounce-in": "bounce-in 0.5s cubic-bezier(0.34, 1.56, 0.64, 1)",
        "slide-up": "slide-up 0.4s ease-out",
        wiggle: "wiggle 0.5s ease-in-out",
      },
      keyframes: {
        float: {
          "0%, 100%": { transform: "translateY(0px) rotate(0deg)" },
          "50%": { transform: "translateY(-12px) rotate(2deg)" },
        },
        "pulse-soft": {
          "0%, 100%": { opacity: "1", transform: "scale(1)" },
          "50%": { opacity: "0.8", transform: "scale(1.05)" },
        },
        shimmer: {
          "0%": { backgroundPosition: "-200% 0" },
          "100%": { backgroundPosition: "200% 0" },
        },
        "bounce-in": {
          "0%": { transform: "scale(0)", opacity: "0" },
          "50%": { transform: "scale(1.1)" },
          "100%": { transform: "scale(1)", opacity: "1" },
        },
        "slide-up": {
          "0%": { transform: "translateY(20px)", opacity: "0" },
          "100%": { transform: "translateY(0)", opacity: "1" },
        },
        wiggle: {
          "0%, 100%": { transform: "rotate(0deg)" },
          "25%": { transform: "rotate(-3deg)" },
          "75%": { transform: "rotate(3deg)" },
        },
      },
    },
  },
  plugins: [
    // `short:` — phone held sideways (with browser bars): very little height.
    // A variant, not a screen, so the max-* breakpoint variants keep working.
    plugin(({ addVariant }) => {
      addVariant("short", "@media (orientation: landscape) and (max-height: 540px)");
    }),
  ],
};
export default config;
