import defaultTheme from "tailwindcss/defaultTheme";

/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      fontFamily: { sans: ['"Inter Variable"', ...defaultTheme.fontFamily.sans] },
      // Two corner sizes: `rounded` for controls (buttons, inputs) and
      // `rounded-xl` for the cards and menus that hold them.
      borderRadius: { DEFAULT: "0.5rem" },
      // Short and small on purpose - enough to show where something came
      // from, never enough to wait for. index.css switches all of it off for
      // anyone whose system asks for reduced motion.
      keyframes: {
        rise: { from: { opacity: "0", transform: "translateY(8px)" } },
        pop: { from: { opacity: "0", transform: "scale(0.95) translateY(-4px)" } },
        grow: { from: { transform: "scaleX(0)" } },
      },
      animation: {
        // `backwards` so a delayed (staggered) item starts hidden instead of
        // flashing into place and then animating.
        rise: "rise 250ms ease-out backwards",
        pop: "pop 120ms ease-out",
        grow: "grow 600ms cubic-bezier(0.16, 1, 0.3, 1) backwards",
      },
    },
  },
  plugins: [],
};
