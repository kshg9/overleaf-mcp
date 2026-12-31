import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import solid from "@solidjs/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { viteSingleFile } from "vite-plugin-singlefile";

const root = path.dirname(fileURLToPath(import.meta.url));

const labEnabled = process.env.OVERLEAF_LAB === "1";

const clientConfig = {
  root: path.resolve(root, "src/client"),
  publicDir: path.resolve(root, "public"),
  define: {
    __OVERLEAF_LAB__: JSON.stringify(labEnabled),
  },
  plugins: [solid(), tailwindcss()],
  build: {
    outDir: path.resolve(root, "dist/client"),
    emptyOutDir: true,
    target: "es2022",
    cssCodeSplit: false,
    rollupOptions: {
      input: path.resolve(root, "src/client/index.tsx"),
      output: {
        entryFileNames: "assets/app.js",
        chunkFileNames: "assets/[name].js",
        assetFileNames: (assetInfo: { names?: string[]; name?: string }) => {
          const name = assetInfo.names?.[0] ?? assetInfo.name ?? "";
          return name.endsWith(".css") ? "assets/app.css" : "assets/[name][extname]";
        },
      },
    },
  },
};

const appConfig = {
  root: path.resolve(root, "src/client/app"),
  publicDir: false,
  plugins: [solid(), viteSingleFile()],
  build: {
    outDir: path.resolve(root, "dist/app"),
    emptyOutDir: true,
    target: "es2022",
    cssCodeSplit: false,
    assetsInlineLimit: 100000000,
    rollupOptions: {
      input: path.resolve(root, "src/client/app/compile-app.html"),
      output: {
        inlineDynamicImports: true,
        assetFileNames: "compile-app.[ext]",
      },
    },
  },
};

export default defineConfig(({ mode }) =>
  mode === "mcp-app" || process.env.MCP_APP_BUILD === "1" ? appConfig : clientConfig,
);
