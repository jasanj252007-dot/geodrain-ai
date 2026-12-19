import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "tailwindcss";

export default defineConfig({
  build: {
    rollupOptions: {
      output: {
        manualChunks: { leaflet: ["leaflet", "react-leaflet"], icons: ["lucide-react"] },
      },
    },
  },
  plugins: [react()],
  server: {
    host: "0.0.0.0",
    port: 5173,
    strictPort: true,
  },
});
