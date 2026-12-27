import { defineConfig } from "vite";
import { crx } from "@crxjs/vite-plugin";
import manifest from "./src/manifest";

export default defineConfig({
  plugins: [crx({ manifest })],
  build: {
    rollupOptions: {
      input: {
        replay: "src/replay/index.html",
        options: "src/options/options.html",
        popup: "src/popup/popup.html",
      },
      output: {
        onlyExplicitManualChunks: true,
        manualChunks(id) {
          if (
            id.endsWith("/src/shared/fonts.ts") ||
            id.endsWith("/src/content/shared/injected-attrs.ts")
          )
            return "fonts";
          if (/\/src\/shared\/profile-(read|status)\.ts$/.test(id)) return "profile-read";
        },
        entryFileNames: "assets/[name].js",
        chunkFileNames: "assets/[name].js",
        assetFileNames: "assets/[name].[ext]",
      },
    },
  },
});
