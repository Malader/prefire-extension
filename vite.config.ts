/// <reference types="vitest" />
import { defineConfig } from "vite";
import { crx } from "@crxjs/vite-plugin";
import manifest from "./src/manifest";

export default defineConfig({
  plugins: [crx({ manifest })],
  build: {
    // Stable filenames so the Chrome extension can be reloaded cleanly
    // without having to clear cached references. Important for local dev:
    // crxjs's default hashed names cause stale-cache 404s on dev reloads.
    rollupOptions: {
      input: {
        options: "src/options/options.html",
        popup: "src/popup/popup.html",
      },
      output: {
        entryFileNames: "assets/[name].js",
        chunkFileNames: "assets/[name].js",
        assetFileNames: "assets/[name].[ext]",
      },
    },
  },
  test: {
    environment: "happy-dom",
    globals: true,
    include: ["tests/unit/**/*.test.ts"],
    // Pins the i18n auto-detection to ru (SOURCE_LANGUAGE) so string-asserting
    // tests stay in Russian — see tests/setup.ts.
    setupFiles: ["./tests/setup.ts"],
  },
});
