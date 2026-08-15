import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { autoPhotoGlassesPlugin } from "./vite/autoPhotoGlassesPlugin.ts";
import { autoLeadsPlugin } from "./vite/autoLeadsPlugin.ts";

export default defineConfig({
  plugins: [react(), tailwindcss(), autoPhotoGlassesPlugin(), autoLeadsPlugin()],
  server: {
    allowedHosts: ["vision.enspirit.us"],
  },
  preview: {
    allowedHosts: ["vision.enspirit.us"],
  },
});
