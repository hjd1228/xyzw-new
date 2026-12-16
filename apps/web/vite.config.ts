import path from "node:path";
import { bundledH5, localH5 } from "../../deploy/h5Dev";
import { defineConfig, type Connect } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// Keep missing client files out of the workbench HTML fallback, as in Nginx.
const gameAssets: Connect.NextHandleFunction = (req, _res, next) => {
  if (req.url?.startsWith("/game/")) req.headers.accept = "application/octet-stream";
  next();
};

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: "game-static-files",
      generateBundle() {
        for (const [name, source] of bundledH5()) {
          this.emitFile({ type: "asset", fileName: "game/" + name, source });
        }
      },
      configureServer(server) {
        server.middlewares.use(localH5);
        server.middlewares.use(gameAssets);
      },
      configurePreviewServer(server) {
        server.middlewares.use(gameAssets);
      },
    },
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) return undefined;
          if (
            id.includes("/react/") ||
            id.includes("/react-dom/") ||
            id.includes("/scheduler/") ||
            id.includes("/react-router/")
          ) {
            return "vendor-react";
          }
          if (id.includes("/@tanstack/")) {
            return "vendor-query";
          }
          if (id.includes("/zod/")) {
            return "vendor-zod";
          }
          if (id.includes("/@radix-ui/")) {
            return "vendor-radix";
          }
          if (id.includes("/lucide-react/")) {
            return "vendor-icons";
          }
          return undefined;
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:3001",
        changeOrigin: true,
      },
      "/ws": {
        target: "ws://127.0.0.1:3001",
        ws: true,
      },
    },
  },
});
