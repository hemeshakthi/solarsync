/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        primary: "#3B82F6",
        solar: "#FBBF24",
        factory: "#8B5CF6",
      },
    },
  },
  plugins: [],
};
