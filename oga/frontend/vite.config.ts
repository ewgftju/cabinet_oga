import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ".", "");
  return {
    plugins: [react()],
    server: {
      proxy: {
        // Host не подменяется: бэкенд сверяет Origin изменяющих запросов с адресом кабинета
        "/api": { target: env.VITE_DEV_API_TARGET || "http://127.0.0.1:8000", changeOrigin: false },
      },
    },
    build: { outDir: "dist", emptyOutDir: true },
  };
});
